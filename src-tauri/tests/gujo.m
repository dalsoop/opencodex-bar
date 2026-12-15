// Build and run with tests/gujo.py on macOS. No real credentials, GUI or Gujo requests.
#import <Foundation/Foundation.h>
#import <Security/Security.h>
#include <assert.h>

// Replace the native APIs at compile time in this test executable only.
static NSData *stored;
static OSStatus storeStatus;
static OSStatus mockRead(CFDictionaryRef query, CFTypeRef *result) {
    if (storeStatus != errSecSuccess) return storeStatus;
    if (!stored) return errSecItemNotFound;
    *result = CFBridgingRetain(@{(__bridge id)kSecValueData: stored,
                                 (__bridge id)kSecValuePersistentRef: @"fixture-ref"});
    return errSecSuccess;
}
static OSStatus mockDelete(CFDictionaryRef query) {
    NSArray *refs = ((__bridge NSDictionary *)query)[(__bridge id)kSecMatchItemList];
    assert(refs.count == 1 && [refs.firstObject isEqual:@"fixture-ref"]);
    stored = nil;
    return errSecSuccess;
}
#define SecItemCopyMatching mockRead
#define SecItemDelete mockDelete
#define SecItemAdd(query, result) (abort(), errSecIO)
#import "../src/gujo/GujoDevice.m"
#undef L
#import "../src/gujo/GujoUpdates.m"

@interface TestItem : NSObject <OCBItem>
@property(nonatomic, strong) NSURL *fileURL;
@end
@implementation TestItem
@end

@interface TestUpdater : NSObject <OCBUpdater, OCBController>
@property(nonatomic, copy) NSDictionary *httpHeaders;
@property(nonatomic) BOOL sessionInProgress, canCheckForUpdates, sendsSystemProfile;
@property(nonatomic) int starts, checks;
@end
@implementation TestUpdater
- (instancetype)initWithStartingUpdater:(BOOL)start updaterDelegate:(id)delegate userDriverDelegate:(id)driver {
    return [super init];
}
- (id<OCBUpdater>)updater { return self; }
- (void)startUpdater { assert([self.httpHeaders[@"Authorization"] isEqual:@"Bearer synthetic"]); self.starts++; }
- (void)checkForUpdates:(id)sender { self.checks++; }
@end

@interface TestDevice : OCBGujoDevice
@property(nonatomic) NSInteger response, approvals, alerts;
@property(nonatomic, copy) void (^pending)(NSInteger);
@property(nonatomic, copy) Response logout;
@end
@implementation TestDevice
- (void)verifyFeed:(NSURL *)url completion:(void (^)(NSInteger))completion {
    assert([url.absoluteString isEqual:Feed]);
    if (self.response == -1) self.pending = completion;
    else completion(self.response);
}
- (BOOL)ask:(NSString *)message action:(NSString *)action { return self.approvals-- > 0; }
- (void)showMessage:(NSString *)message { self.alerts++; }
- (void)post:(NSString *)path json:(NSDictionary *)body bearer:(NSString *)bearer completion:(Response)completion {
    assert([path isEqual:@"logout"] && [bearer isEqual:@"Bearer synthetic"]);
    self.logout = completion;
}
- (void)removeItem:(NSData *)expected completion:(void (^)(void))completion {
    self.busy = NO;
    if (deleteMatchingItem(expected) == errSecSuccess) {
        self.corruptItem = nil;
        completion();
    }
}
@end

static void restoreSync(TestDevice *device) {
    __block BOOL done = NO;
    [device restore:^{ done = YES; }];
    NSDate *deadline = [NSDate dateWithTimeIntervalSinceNow:5];
    while (!done && deadline.timeIntervalSinceNow > 0)
        [NSRunLoop.mainRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.01]];
    assert(done);
}

static void testSession(void) {
    TestDevice *device = [TestDevice new];
    stored = [@"synthetic" dataUsingEncoding:NSUTF8StringEncoding];
    restoreSync(device);
    assert([device.authorization isEqual:@"Bearer synthetic"]);
    __block int cleared = 0;
    void (^startLogout)(void) = ^{
        device.approvals = 1;
        [device signOut:^{ cleared++; }];
        assert(device.busy && stored && device.authorization);
    };
    startLogout();
    device.logout(0, @{});
    assert(!device.busy && !cleared && stored && device.authorization);
    startLogout();
    device.logout(401, @{@"error": @"missing_api_key"});
    assert(!cleared && stored && device.authorization);
    startLogout();
    NSData *replacement = [@"newer" dataUsingEncoding:NSUTF8StringEncoding];
    stored = replacement;
    device.logout(204, @{});
    assert(cleared == 1 && !device.authorization && [stored isEqual:replacement]);
    stored = [@"synthetic" dataUsingEncoding:NSUTF8StringEncoding];
    restoreSync(device);
    startLogout();
    device.logout(401, @{@"error": @"invalid_api_key"});
    assert(cleared == 2 && !device.authorization && !stored);
    storeStatus = errSecInteractionNotAllowed;
    restoreSync(device);
    assert(device.keychainUnavailable && !device.corruptItem && !device.authorization);
    storeStatus = errSecSuccess;
    stored = [NSData dataWithBytes:"\xff" length:1];
    restoreSync(device);
    assert(!device.keychainUnavailable && device.corruptItem && !device.authorization);
    device.approvals = 0;
    [device signIn:^{ abort(); }];
    assert(stored && device.corruptItem);
    device.approvals = 1; // confirm local repair; decline the separate sign-in prompt
    [device signIn:^{ abort(); }];
    assert(!stored && !device.corruptItem && !device.authorization);
}

static void testPolicy(void) {
    assert(!ocb_gujo_setup(false));
    NSString *key = [[NSMutableData dataWithLength:32] base64EncodedStringWithOptions:0];
    assert(!stamped(@{}));
    assert(!stamped((@{@"SUFeedURL": Feed, @"SUPublicEDKey": @"invalid"})));
    assert(!stamped((@{@"SUFeedURL": [Feed stringByAppendingString:@"?channel=dev"], @"SUPublicEDKey": key})));
    assert(stamped((@{@"SUFeedURL": Feed, @"SUPublicEDKey": key})));
    assert(!validToken(@"abc\r\nx: hi"));
    NSDictionary *auth = @{@"user_code": @"BCDF-GHJK", @"verification_uri_complete": @"https://account.gujo.io/ko/cli/device/approve?code=BCDF-GHJK"};
    assert(approvalURL(auth));
    for (NSString *url in @[@"https://account.gujo.io.evil.test/cli/device/approve?code=BCDF-GHJK",
                            @"https://account.gujo.io/cli/device/approve?code=BCDF-GHJK&next=evil",
                            @"https://account.gujo.io/cli/device/approve?code=BCDF-XXXX"]) {
        assert(!approvalURL((@{@"user_code": auth[@"user_code"], @"verification_uri_complete": url})));
    }
    OCBGujoUpdates *updates = [OCBGujoUpdates new];
    TestDevice *device = [TestDevice new];
    TestUpdater *sparkle = [TestUpdater new];
    updates.controller = sparkle;
    updates.device = device;
    [updates authorizeUpdater];
    assert(!sparkle.starts && ![updates updater:sparkle mayPerformUpdateCheck:0 error:nil]);
    device.authorization = @"Bearer synthetic";
    [updates authorizeUpdater];
    assert([updates updater:sparkle mayPerformUpdateCheck:1 error:nil]);
    assert([[updates feedURLStringForUpdater:sparkle] isEqual:Feed]);
    TestItem *item = [TestItem new];
    item.fileURL = [NSURL URLWithString:@"https://app.gujo.io/distribution/v1/releases/123/download"];
    assert([updates updater:sparkle shouldProceedWithUpdate:item updateCheck:0 error:nil]);
    assert(![updates updater:sparkle shouldDownloadReleaseNotesForUpdate:item]);
    NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:item.fileURL];
    [updates updater:sparkle willDownloadUpdate:item withRequest:request];
    assert([[request valueForHTTPHeaderField:@"Authorization"] isEqual:device.authorization]);
    for (NSString *url in @[@"https://app.gujo.io.evil.test/distribution/v1/releases/1/download",
                            @"https://app.gujo.io@evil.test/distribution/v1/releases/1/download",
                            @"https://app.gujo.io/distribution/v1/releases/1/download?redirect=1",
                            @"https://app.gujo.io/distribution/v1/releases/../download",
                            @"http://app.gujo.io/distribution/v1/releases/1/download"]) {
        request.URL = [NSURL URLWithString:url];
        request.allHTTPHeaderFields = sparkle.httpHeaders;
        [updates updater:sparkle willDownloadUpdate:item withRequest:request];
        assert(![request valueForHTTPHeaderField:@"Authorization"]);
        item.fileURL = request.URL;
        assert(![updates updater:sparkle shouldProceedWithUpdate:item updateCheck:0 error:nil]);
    }
    NSError *failure = [NSError errorWithDomain:@"SUSparkleErrorDomain" code:2001 userInfo:nil];
    device.response = 503;
    [updates updater:sparkle didAbortWithError:failure];
    assert(!updates.accessDenied);
    device.response = 404;
    [updates updater:sparkle didAbortWithError:failure];
    assert(updates.accessDenied && !sparkle.httpHeaders && ![updates updater:sparkle mayPerformUpdateCheck:1 error:nil]);
    device.response = 200;
    [updates action:NO];
    assert(!updates.accessDenied && sparkle.checks == 1 && sparkle.httpHeaders);
    device.response = -1;
    [updates updater:sparkle didAbortWithError:failure];
    [updates updater:sparkle didFinishLoadingAppcast:nil];
    device.pending(404);
    assert(!updates.accessDenied && sparkle.httpHeaders);
    [updates updater:sparkle didAbortWithError:failure];
    void (^older)(NSInteger) = device.pending;
    [updates updater:sparkle didAbortWithError:failure];
    device.pending(200);
    older(404);
    assert(!updates.accessDenied && sparkle.httpHeaders);
    device.authorization = nil;
    [updates authorizeUpdater];
    assert(!sparkle.httpHeaders && ![updates updater:sparkle mayPerformUpdateCheck:0 error:nil]);
    device.authorization = @"Bearer synthetic";
    [updates authorizeUpdater];
    assert(sparkle.starts == 1 && [updates updater:sparkle mayPerformUpdateCheck:1 error:nil]);
}

// Sparkle 2.11's Downloader/SPUDownloader.m uses a default session with a per-request
// header and no redirect override. Exercise both the feed and archive task types.
static void testRedirect(NSURL *source, BOOL download) {
    NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:source];
    [request setValue:@"Bearer synthetic" forHTTPHeaderField:@"Authorization"];
    NSURLSession *session = [NSURLSession sessionWithConfiguration:NSURLSessionConfiguration.defaultSessionConfiguration];
    dispatch_semaphore_t done = dispatch_semaphore_create(0);
    void (^finish)(id, NSURLResponse *, NSError *) = ^(id result, NSURLResponse *response, NSError *error) {
        assert(!error && ((NSHTTPURLResponse *)response).statusCode == 200);
        dispatch_semaphore_signal(done);
    };
    NSURLSessionTask *task = download ? (NSURLSessionTask *)[session downloadTaskWithRequest:request completionHandler:finish]
                                      : [session dataTaskWithRequest:request completionHandler:finish];
    [task resume];
    assert(!dispatch_semaphore_wait(done, dispatch_time(DISPATCH_TIME_NOW, 10 * NSEC_PER_SEC)));
    [session finishTasksAndInvalidate];
}

int main(int argc, char **argv) {
    @autoreleasepool {
        testSession();
        testPolicy();
        NSURL *source = [NSURL URLWithString:@(argv[1])];
        testRedirect(source, NO);
        testRedirect(source, YES);
        if (argc == 3) {
            Class cls = embeddedController([NSBundle bundleWithPath:@(argv[2])]);
            assert(cls && [cls instancesRespondToSelector:@selector(initWithStartingUpdater:updaterDelegate:userDriverDelegate:)]);
            assert([cls instancesRespondToSelector:@selector(startUpdater)]);
            assert([cls instancesRespondToSelector:@selector(checkForUpdates:)]);
        }
    }
    return 0;
}
