#import "GujoDevice.h"
#import <Security/Security.h>
#import <LocalAuthentication/LocalAuthentication.h>
#include <fcntl.h>
#include <sys/file.h>
#include <unistd.h>

#define L(en, ko) (self.korean ? (ko) : (en))
static NSString *const DeviceAPI = @"https://api.gujo.io/api/cli/device/";

static NSDictionary *keychainQuery(void) {
    return @{(__bridge id)kSecClass: (__bridge id)kSecClassGenericPassword,
             (__bridge id)kSecAttrService: @"com.dalsoop.opencodex-bar.gujo-updates",
             (__bridge id)kSecAttrAccount: @"buyer"};
}

// Coordinate app instances only while changing the item, never across a network
// round trip. Kernel locks are released on exit, including a crash during logout.
static OSStatus withStoreLock(OSStatus (^change)(void)) {
    NSFileManager *files = NSFileManager.defaultManager;
    NSURL *support = [files URLsForDirectory:NSApplicationSupportDirectory inDomains:NSUserDomainMask].firstObject;
    NSURL *folder = [support URLByAppendingPathComponent:@"com.dalsoop.opencodex-bar" isDirectory:YES];
    if (!folder || ![files createDirectoryAtURL:folder withIntermediateDirectories:YES attributes:nil error:nil])
        return errSecIO;
    NSURL *file = [folder URLByAppendingPathComponent:@"gujo-updates.lock"];
    int fd = open(file.fileSystemRepresentation, O_RDWR | O_CREAT | O_CLOEXEC | O_NOFOLLOW, 0600);
    if (fd < 0) return errSecIO;
    OSStatus status = flock(fd, LOCK_EX) == 0 ? change() : errSecIO;
    close(fd);
    return status;
}

static OSStatus readItem(NSData **data, NSData **reference) {
    NSMutableDictionary *query = keychainQuery().mutableCopy;
    query[(__bridge id)kSecReturnData] = @YES;
    query[(__bridge id)kSecReturnPersistentRef] = @YES;
    LAContext *context = [LAContext new];
    context.interactionNotAllowed = YES;
    query[(__bridge id)kSecUseAuthenticationContext] = context;
    CFTypeRef result = NULL;
    OSStatus status = SecItemCopyMatching((__bridge CFDictionaryRef)query, &result);
    NSDictionary *item = CFBridgingRelease(result);
    if (status != errSecSuccess) return status;
    *data = item[(__bridge id)kSecValueData];
    *reference = item[(__bridge id)kSecValuePersistentRef];
    return *data && *reference ? errSecSuccess : errSecDecode;
}

// A different instance may already have replaced a revoked or corrupt entry.
static OSStatus deleteMatchingItem(NSData *expected) {
    NSData *current = nil, *reference = nil;
    OSStatus status = readItem(&current, &reference);
    if (status != errSecSuccess) return status;
    if (![current isEqualToData:expected]) return errSecDuplicateItem;
    NSDictionary *query = @{(__bridge id)kSecMatchItemList: @[reference]};
    return SecItemDelete((__bridge CFDictionaryRef)query);
}

static BOOL validToken(NSString *token) {
    return [token isKindOfClass:NSString.class] && token.length > 0 &&
        [token rangeOfCharacterFromSet:NSCharacterSet.whitespaceAndNewlineCharacterSet].location == NSNotFound &&
        [token rangeOfCharacterFromSet:NSCharacterSet.controlCharacterSet].location == NSNotFound;
}

// Never pass a server-supplied URL to Launch Services unless it is the account approval
// screen for this very code. The server may include the current locale in the path.
static NSURL *approvalURL(NSDictionary *reply) {
    NSString *code = reply[@"user_code"];
    NSString *url = reply[@"verification_uri_complete"] ?: reply[@"verification_uri"];
    if (![code isKindOfClass:NSString.class] || ![url isKindOfClass:NSString.class] ||
        ![code rangeOfString:@"^[A-Z0-9]{4}-[A-Z0-9]{4}\\z" options:NSRegularExpressionSearch].length) return nil;
    NSString *pattern = @"^https://account\\.gujo\\.io/((en|ko)/)?cli/device/approve";
    if (reply[@"verification_uri_complete"]) pattern = [pattern stringByAppendingFormat:@"\\?code=%@", code];
    return [url rangeOfString:[pattern stringByAppendingString:@"\\z"] options:NSRegularExpressionSearch].length
        ? [NSURL URLWithString:url] : nil;
}

typedef void (^Response)(NSInteger, NSDictionary *);

@interface OCBGujoDevice ()
@property(nonatomic, copy) NSString *authorization;
@property(nonatomic) BOOL busy;
@property(nonatomic) BOOL keychainUnavailable;
@property(nonatomic, copy) NSData *corruptItem;
@property(nonatomic, strong) NSURLSession *session;
@property(nonatomic, strong) NSDate *expires;
@property(nonatomic) NSTimeInterval interval;
@end

@implementation OCBGujoDevice
- (instancetype)init {
    if ((self = [super init])) {
        NSURLSessionConfiguration *config = NSURLSessionConfiguration.ephemeralSessionConfiguration;
        config.HTTPShouldSetCookies = NO;
        config.URLCredentialStorage = nil;
        config.timeoutIntervalForRequest = 20;
        _session = [NSURLSession sessionWithConfiguration:config delegate:self delegateQueue:NSOperationQueue.mainQueue];
    }
    return self;
}

- (BOOL)ask:(NSString *)message action:(NSString *)action {
    NSAlert *alert = [NSAlert new];
    alert.messageText = L(@"GUJO OpenCodex Bar Updates", @"GUJO OpenCodex Bar 업데이트");
    alert.informativeText = message;
    [alert addButtonWithTitle:action ?: L(@"OK", @"확인")];
    if (action) [alert addButtonWithTitle:L(@"Cancel", @"취소")];
    [NSApp activateIgnoringOtherApps:YES];
    return [alert runModal] == NSAlertFirstButtonReturn;
}

- (void)showMessage:(NSString *)message { [self ask:message action:nil]; }

- (void)restore:(void (^)(void))completion {
    self.busy = YES;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        NSData *data = nil, *reference = nil;
        OSStatus status = readItem(&data, &reference);
        NSString *token = status == errSecSuccess ? [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding] : nil;
        dispatch_async(dispatch_get_main_queue(), ^{
            self.busy = NO;
            self.keychainUnavailable = status != errSecSuccess && status != errSecItemNotFound;
            self.corruptItem = status == errSecSuccess && !validToken(token) ? data : nil;
            self.authorization = validToken(token) ? [@"Bearer " stringByAppendingString:token] : nil;
            completion();
        });
    });
}

- (void)removeItem:(NSData *)expected completion:(void (^)(void))completion {
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        OSStatus status = withStoreLock(^{ return deleteMatchingItem(expected); });
        dispatch_async(dispatch_get_main_queue(), ^{
            self.busy = NO;
            if (status == errSecSuccess || status == errSecItemNotFound) {
                self.corruptItem = nil;
                completion();
            } else {
                self.keychainUnavailable = YES;
                [self showMessage:L(@"The saved sign-in changed or Keychain could not remove it. Restart GUJO OpenCodex Bar before retrying.",
                                    @"저장된 로그인이 변경되었거나 키체인에서 지우지 못했습니다. GUJO OpenCodex Bar를 재시작하세요.")];
            }
        });
    });
}

// Never forward a device code or Authorization header through an API redirect.
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task
    willPerformHTTPRedirection:(NSHTTPURLResponse *)response newRequest:(NSURLRequest *)request
    completionHandler:(void (^)(NSURLRequest *))completionHandler {
    completionHandler(nil);
}

- (void)post:(NSString *)path json:(NSDictionary *)body bearer:(NSString *)bearer completion:(Response)completion {
    NSURL *url = [NSURL URLWithString:[DeviceAPI stringByAppendingString:path]];
    NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:url];
    request.HTTPMethod = @"POST";
    [request setValue:@"application/json" forHTTPHeaderField:@"Accept"];
    [request setValue:@"application/json" forHTTPHeaderField:@"Content-Type"];
    [request setValue:bearer forHTTPHeaderField:@"Authorization"];
    request.HTTPBody = [NSJSONSerialization dataWithJSONObject:body options:0 error:nil];
    [[self.session dataTaskWithRequest:request completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
        id reply = data.length ? [NSJSONSerialization JSONObjectWithData:data options:0 error:nil] : nil;
        completion(error ? 0 : ((NSHTTPURLResponse *)response).statusCode,
                   [reply isKindOfClass:NSDictionary.class] ? reply : @{});
    }] resume];
}

- (void)verifyFeed:(NSURL *)url completion:(void (^)(NSInteger))completion {
    NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:url];
    [request setValue:self.authorization forHTTPHeaderField:@"Authorization"];
    [[self.session dataTaskWithRequest:request completionHandler:^(__unused NSData *data, NSURLResponse *response, NSError *error) {
        completion(error ? 0 : ((NSHTTPURLResponse *)response).statusCode);
    }] resume];
}

- (void)fail:(NSString *)message {
    self.busy = NO;
    [self showMessage:message];
}

- (void)saveToken:(NSString *)token completion:(void (^)(void))completion {
    NSString *bearer = [@"Bearer " stringByAppendingString:token];
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        NSMutableDictionary *query = keychainQuery().mutableCopy;
        query[(__bridge id)kSecValueData] = [token dataUsingEncoding:NSUTF8StringEncoding];
        OSStatus status = withStoreLock(^{ return SecItemAdd((__bridge CFDictionaryRef)query, NULL); });
        dispatch_async(dispatch_get_main_queue(), ^{
            if (status != errSecSuccess) {
                // A device slot was issued but this app cannot use it on the next launch.
                [self post:@"logout" json:@{} bearer:bearer completion:^(__unused NSInteger code, __unused NSDictionary *reply) {
                    [self fail:L(@"Could not save your sign-in to Keychain. Check your Gujo devices before retrying.",
                                 @"키체인에 로그인을 저장하지 못했습니다. 다시 시도하기 전에 Gujo 기기 목록을 확인하세요.")];
                }];
                return;
            }
            self.authorization = bearer;
            self.busy = NO;
            completion();
        });
    });
}

- (void)poll:(NSString *)deviceCode completion:(void (^)(void))completion {
    NSTimeInterval delay = MIN(self.interval, MAX(0, self.expires.timeIntervalSinceNow));
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(delay * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
        NSString *expired = L(@"The sign-in code expired. Check for updates to try again.", @"로그인 코드가 만료되었습니다. 업데이트 확인에서 다시 시도하세요.");
        if (self.expires.timeIntervalSinceNow <= 0) { [self fail:expired]; return; }
        [self post:@"token" json:@{@"device_code": deviceCode} bearer:nil completion:^(NSInteger status, NSDictionary *reply) {
            id error = reply[@"error"];
            if (status == 200 && validToken(reply[@"account_token"])) {
                [self saveToken:reply[@"account_token"] completion:completion];
            } else if ((status == 202 || status == 400 || status == 428 || status == 429) && [error isEqual:@"slow_down"]) {
                self.interval += 5;
                [self poll:deviceCode completion:completion];
            } else if (status == 202 || status == 428 || (status == 400 && [error isEqual:@"authorization_pending"])) {
                [self poll:deviceCode completion:completion];
            } else if (status == 410 || [error isEqual:@"expired_token"]) {
                [self fail:expired];
            } else if ([error isEqual:@"device_limit_reached"]) {
                [self fail:L(@"Your Gujo device limit has been reached.", @"Gujo 기기 등록 한도에 도달했습니다.")];
            } else {
                [self fail:L(@"Gujo sign-in was denied or interrupted.", @"Gujo 로그인이 거절되었거나 중단되었습니다.")];
            }
        }];
    });
}

- (void)signIn:(void (^)(void))completion {
    if (self.keychainUnavailable) {
        [self showMessage:L(@"Unlock your login Keychain and restart GUJO OpenCodex Bar.", @"로그인 키체인을 잠금 해제하고 GUJO OpenCodex Bar를 재시작하세요.")];
        return;
    }
    if (self.corruptItem) {
        self.busy = YES;
        if (![self ask:L(@"This app’s saved Gujo key is unreadable. Remove just this damaged entry and sign in again? You may also need to remove the old device in Gujo.",
                         @"이 앱에 저장된 Gujo 기기 키가 손상되었습니다. 손상된 항목만 지우고 다시 로그인할까요? Gujo 기기 목록에서도 이전 기기를 해제해야 할 수 있습니다.")
                 action:L(@"Remove Damaged Entry", @"손상된 항목 지우기")]) { self.busy = NO; return; }
        [self removeItem:self.corruptItem completion:^{ [self signIn:completion]; }];
        return;
    }
    self.busy = YES;
    if (![self ask:L(@"Gujo requires an account-wide device sign-in, not just access to this product. This app saves its own device key in Keychain for automatic update checks and downloads. You can sign out in Gujo Update Account.",
                     @"Gujo 업데이트에는 이 상품에만 한정되지 않는 계정 전체 기기 로그인이 필요합니다. 자동 업데이트 확인과 다운로드를 위해 이 앱 전용 기기 키를 키체인에 저장합니다. Gujo 업데이트 계정에서 로그아웃할 수 있습니다.")
             action:L(@"Sign In to Gujo", @"Gujo 로그인")]) { self.busy = NO; return; }
    [self post:@"authorize" json:@{@"client_name": @"GUJO OpenCodex Bar Updates"} bearer:nil completion:^(NSInteger status, NSDictionary *reply) {
        NSURL *url = approvalURL(reply);
        NSNumber *ttl = reply[@"expires_in"], *interval = reply[@"interval"];
        if (status < 200 || status >= 300 || !url || !validToken(reply[@"device_code"]) ||
            ![ttl isKindOfClass:NSNumber.class] || ttl.integerValue <= 0 || ttl.integerValue > 3600) {
            [self fail:L(@"Gujo did not return a valid sign-in request.", @"Gujo에서 유효한 로그인 요청을 받지 못했습니다.")];
            return;
        }
        self.expires = [NSDate dateWithTimeIntervalSinceNow:ttl.integerValue];
        self.interval = [interval isKindOfClass:NSNumber.class] ? MAX(1, interval.integerValue) : 5;
        NSString *prompt = [NSString stringWithFormat:L(@"Approve only if the code in your browser matches %@.", @"브라우저의 코드가 %@와 일치할 때만 승인하세요."), reply[@"user_code"]];
        if (![self ask:prompt action:L(@"Open Browser", @"브라우저 열기")]) { self.busy = NO; return; }
        if (self.expires.timeIntervalSinceNow <= 0 || ![NSWorkspace.sharedWorkspace openURL:url]) {
            [self fail:L(@"Could not open the approval page. Try again.", @"승인 화면을 열 수 없습니다. 다시 시도하세요.")];
            return;
        }
        [self poll:reply[@"device_code"] completion:completion];
    }];
}

- (void)signOut:(void (^)(void))completion {
    self.busy = YES;
    if (![self ask:L(@"Sign out and revoke this app’s Gujo device key? Update checks will stop until you sign in again.",
                     @"로그아웃하고 이 앱의 Gujo 기기 키를 폐기할까요? 다시 로그인할 때까지 업데이트 확인이 중단됩니다.")
             action:L(@"Sign Out", @"로그아웃")]) { self.busy = NO; return; }
    // Keep the sole copy recoverable until Gujo confirms revocation. A prior
    // logout interrupted after the server committed returns invalid_api_key.
    NSString *bearer = self.authorization;
    [self post:@"logout" json:@{} bearer:bearer completion:^(NSInteger code, NSDictionary *reply) {
        if (code != 204 && !(code == 401 && [reply[@"error"] isEqual:@"invalid_api_key"])) {
            [self fail:L(@"Gujo could not confirm sign-out. Your sign-in is still saved. Try signing out again when online.",
                         @"Gujo가 로그아웃을 확인하지 못했습니다. 로그인 정보는 그대로 두었습니다. 온라인 상태에서 다시 로그아웃하세요.")];
            return;
        }
        self.authorization = nil;
        completion(); // drop Sparkle's headers before touching the local item
        NSData *expected = [[bearer substringFromIndex:@"Bearer ".length] dataUsingEncoding:NSUTF8StringEncoding];
        [self removeItem:expected completion:^{
            [self showMessage:L(@"Signed out of Gujo updates.", @"Gujo 업데이트에서 로그아웃했습니다.")];
        }];
    }];
}
@end
