#import <AppKit/AppKit.h>

// All state and callbacks are main-thread only. No Hub, Cloud Apps, or webview credentials.
@interface OCBGujoDevice : NSObject <NSURLSessionTaskDelegate>
@property(nonatomic) BOOL korean;
@property(nonatomic, readonly) NSString *authorization;
@property(nonatomic, readonly) BOOL busy;
- (void)restore:(void (^)(void))completion;
- (void)signIn:(void (^)(void))completion;
- (void)signOut:(void (^)(void))completion;
- (void)showMessage:(NSString *)message;
- (void)verifyFeed:(NSURL *)url completion:(void (^)(NSInteger status))completion;
@end
