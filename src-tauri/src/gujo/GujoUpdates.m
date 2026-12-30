#import "GujoDevice.h"
#include <stdbool.h>

// Minimal Sparkle 2 API. No link dependency or framework search path: only Gujo's
// signed app bundle includes the framework, inserted after Tauri builds the app.
@protocol OCBUpdater <NSObject>
@property(nonatomic, copy) NSDictionary *httpHeaders;
@property(nonatomic, readonly) BOOL sessionInProgress;
@property(nonatomic, readonly) BOOL canCheckForUpdates;
@property(nonatomic) BOOL sendsSystemProfile;
@end
@protocol OCBController <NSObject>
- (instancetype)initWithStartingUpdater:(BOOL)start updaterDelegate:(id)delegate userDriverDelegate:(id)driver;
@property(nonatomic, readonly) id<OCBUpdater> updater;
- (void)startUpdater;
- (void)checkForUpdates:(id)sender;
@end
@protocol OCBItem <NSObject>
@property(nonatomic, readonly) NSURL *fileURL;
@end

static NSString *const Feed = @"https://app.gujo.io/distribution/v1/products/295/appcast.xml";
static BOOL stamped(NSDictionary *info) {
    NSString *key = info[@"SUPublicEDKey"];
    return [info[@"SUFeedURL"] isEqual:Feed] && [key isKindOfClass:NSString.class] &&
        [[NSData alloc] initWithBase64EncodedString:key options:0].length == 32;
}

static Class embeddedController(NSBundle *app) {
    if (!stamped(app.infoDictionary)) return Nil;
    NSString *path = [app.bundlePath.stringByResolvingSymlinksInPath
        stringByAppendingPathComponent:@"Contents/Frameworks/Sparkle.framework"];
    NSBundle *framework = [NSBundle bundleWithPath:path];
    NSString *binary = framework.executablePath.stringByResolvingSymlinksInPath;
    NSString *version = framework.infoDictionary[@"CFBundleShortVersionString"];
    // Reject a framework or version symlink leading outside the signed embedded copy.
    if (![binary isEqual:[path stringByAppendingPathComponent:@"Versions/B/Sparkle"]] ||
        ![framework.bundleIdentifier isEqual:@"org.sparkle-project.Sparkle"] ||
        ![version isKindOfClass:NSString.class] || ![version hasPrefix:@"2."] ||
        [version compare:@"2.11.0" options:NSNumericSearch] == NSOrderedAscending || ![framework load]) return Nil;
    Class cls = [framework classNamed:@"SPUStandardUpdaterController"];
    return cls && [[NSBundle bundleForClass:cls] isEqual:framework] ? cls : Nil;
}

static BOOL enclosure(NSURL *url) {
    NSString *pattern = @"^https://app\\.gujo\\.io/distribution/v1/releases/[1-9][0-9]*/download\\z";
    return [url.absoluteString rangeOfString:pattern options:NSRegularExpressionSearch].length > 0;
}

static NSString *const UpdatedWithoutWindow = @"GujoUpdatedWithoutWindow";
#define L(en, ko) (self.device.korean ? (ko) : (en))
@interface OCBGujoUpdates : NSObject
@property(nonatomic, strong) id<OCBController> controller;
@property(nonatomic, strong) OCBGujoDevice *device;
@property(nonatomic) BOOL started;
@property(nonatomic) BOOL accessDenied;
@property(nonatomic) NSUInteger verification;
- (void)verifyAccess:(BOOL)manual;
@end

@implementation OCBGujoUpdates
- (void)authorizeUpdater {
    self.verification++;
    id<OCBUpdater> updater = self.controller.updater;
    updater.httpHeaders = self.device.authorization ? @{@"Authorization": self.device.authorization} : nil;
    self.accessDenied = NO;
    if (!self.started && self.device.authorization) {
        self.started = YES;
        updater.sendsSystemProfile = NO;
        [self.controller startUpdater];
    }
}

- (void)action:(BOOL)account {
    if (self.device.busy) {
        [self.device showMessage:L(@"A Gujo sign-in or sign-out is already in progress.", @"Gujo 로그인 또는 로그아웃을 진행하고 있습니다.")];
    } else if (!self.device.authorization) {
        [self.device signIn:^{
            [self authorizeUpdater];
            [self.controller checkForUpdates:nil];
        }];
    } else if (account) {
        if (self.controller.updater.sessionInProgress) {
            [self.device showMessage:L(@"Finish the update before signing out.", @"업데이트를 마친 뒤 로그아웃하세요.")];
            return;
        }
        [self.device signOut:^{ [self authorizeUpdater]; }];
    } else if (self.accessDenied) {
        [self verifyAccess:YES];
    } else if (self.controller.updater.canCheckForUpdates) {
        [self.controller checkForUpdates:nil];
    } else {
        [self.device showMessage:L(@"An update check is already in progress.", @"이미 업데이트를 확인하고 있습니다.")];
    }
}

// Override Sparkle's persisted feed preference: a buyer key may never follow it.
- (NSString *)feedURLStringForUpdater:(id)updater { return Feed; }

- (BOOL)updater:(id)updater mayPerformUpdateCheck:(NSInteger)check error:(NSError **)error {
    if (self.device.authorization && !self.device.busy && !self.accessDenied) {
        self.verification++;
        return YES;
    }
    if (error) *error = [NSError errorWithDomain:@"GujoUpdates" code:1 userInfo:@{
        NSLocalizedDescriptionKey: L(@"Sign in to Gujo to check for updates.", @"업데이트를 확인하려면 Gujo에 로그인하세요.")}];
    return NO;
}

- (BOOL)updater:(id)updater shouldProceedWithUpdate:(id<OCBItem>)item updateCheck:(NSInteger)check error:(NSError **)error {
    if (self.device.authorization && enclosure(item.fileURL)) return YES;
    if (error) *error = [NSError errorWithDomain:@"GujoUpdates" code:2 userInfo:@{
        NSLocalizedDescriptionKey: L(@"Invalid Gujo update download.", @"유효하지 않은 Gujo 업데이트 다운로드입니다.")}];
    return NO;
}

- (BOOL)updater:(id)updater shouldDownloadReleaseNotesForUpdate:(id)item { return NO; }

- (void)updater:(id)updater willDownloadUpdate:(id<OCBItem>)item withRequest:(NSMutableURLRequest *)request {
    // Also check the actual request (including delta fallback). NSURLSession strips
    // request Authorization on the cross-origin 302 to the signed storage URL.
    BOOL allowed = enclosure(request.URL) && [request.URL.absoluteString isEqual:item.fileURL.absoluteString];
    [request setValue:allowed ? self.device.authorization : nil forHTTPHeaderField:@"Authorization"];
}

// The start after this opens no window unless one was open: only then is the app in the Dock.
- (void)updaterWillRelaunchApplication:(id)updater {
    BOOL open = NSApp.activationPolicy == NSApplicationActivationPolicyRegular;
    [NSUserDefaults.standardUserDefaults setObject:open ? nil : NSDate.date forKey:UpdatedWithoutWindow];
}

- (void)updater:(id)updater didFinishLoadingAppcast:(id)appcast {
    self.verification++; // a successful feed supersedes an older diagnostic request
}

- (void)updater:(id)updater didAbortWithError:(NSError *)error {
    // Sparkle 2 surfaces HTTP failures as SUDownloadError, not an HTTP status.
    if (error.code == 2001 && self.device.authorization && !self.accessDenied) [self verifyAccess:NO];
}

- (void)verifyAccess:(BOOL)manual {
    // A 404 masks entitlement failures. Allow an explicit retry after renewal,
    // without restarting the app or creating a second device login.
    NSUInteger generation = ++self.verification;
    [self.device verifyFeed:[NSURL URLWithString:Feed] completion:^(NSInteger status) {
        if (generation != self.verification || self.device.busy || !self.device.authorization) return;
        if (status == 401 || status == 403 || status == 404) {
            self.accessDenied = YES;
            self.controller.updater.httpHeaders = nil;
            if (manual) [self.device showMessage:L(@"Gujo could not confirm access. Check your subscription or sign out in Gujo Update Account and sign in again.",
                                                   @"Gujo 업데이트 접근 권한을 확인할 수 없습니다. 구독 상태를 확인하거나 Gujo 업데이트 계정에서 로그아웃한 뒤 다시 로그인하세요.")];
        } else if (manual && status == 200) {
            [self authorizeUpdater];
            [self.controller checkForUpdates:nil];
        } else if (manual) {
            [self.device showMessage:L(@"Could not reach the Gujo update feed. Try again later.", @"Gujo 업데이트에 연결할 수 없습니다. 나중에 다시 시도하세요.")];
        }
    }];
}
@end

// SPUStandardUpdaterController keeps its updater delegate weakly. Retain both for
// the app lifetime, even when a user signs out and later reconnects.
static OCBGujoUpdates *host;
bool ocb_gujo_setup(bool korean) {
    if (!NSThread.isMainThread) return false;
    if (host) return true;
    if (@available(macOS 12.0, *)) {
        Class cls = embeddedController(NSBundle.mainBundle);
        if (!cls) return false;
        OCBGujoUpdates *updates = [OCBGujoUpdates new];
        updates.controller = [[cls alloc] initWithStartingUpdater:NO updaterDelegate:updates userDriverDelegate:nil];
        if (!updates.controller) return false;
        host = updates;
        host.device = [OCBGujoDevice new];
        host.device.korean = korean;
        [host.device restore:^{ [host authorizeUpdater]; }];
        return true;
    }
    return false;
}

bool ocb_gujo_updated_without_window(void) {
    NSUserDefaults *kept = NSUserDefaults.standardUserDefaults;
    NSDate *at = [kept objectForKey:UpdatedWithoutWindow];
    [kept removeObjectForKey:UpdatedWithoutWindow];
    // An update that did not come through must not keep the window away at a person's next start.
    NSTimeInterval ago = [at isKindOfClass:NSDate.class] ? -at.timeIntervalSinceNow : -1;
    return ago >= 0 && ago < 300;
}

void ocb_gujo_action(bool account, bool korean) {
    if (!NSThread.isMainThread) return;
    host.device.korean = korean;
    [host action:account];
}
