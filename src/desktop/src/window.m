#import <AppKit/AppKit.h>
#import <WebKit/WebKit.h>

// Keep window dragging local to this WKWebView. No Tauri permissions are
// granted to the loopback page. Only a real mouse-down can start a drag.
@interface SVDragHandler : NSObject <WKScriptMessageHandler>
@property(nonatomic, strong) NSEvent *mouseDown;
@property(nonatomic, strong) id monitor;
@end

@implementation SVDragHandler
- (void)dealloc {
    if (_monitor) [NSEvent removeMonitor:_monitor];
}
- (void)userContentController:(WKUserContentController *)controller
      didReceiveScriptMessage:(WKScriptMessage *)message {
    NSEvent *event = self.mouseDown;
    NSWindow *window = message.webView.window;
    if (!message.frameInfo.mainFrame || !window || event.window != window ||
        !(NSEvent.pressedMouseButtons & 1)) return;
    self.mouseDown = nil;
    [window performWindowDragWithEvent:event];
}
@end

void sv_configure_window(void *view) {
    WKWebView *web = (__bridge WKWebView *)view;
    NSWindow *window = web.window;
    window.collectionBehavior = (window.collectionBehavior &
        ~(NSWindowCollectionBehaviorFullScreenPrimary | NSWindowCollectionBehaviorFullScreenAuxiliary))
        | NSWindowCollectionBehaviorFullScreenNone;
    [window standardWindowButton:NSWindowZoomButton].enabled = NO;
    window.titlebarSeparatorStyle = NSTitlebarSeparatorStyleNone;

    SVDragHandler *handler = [SVDragHandler new];
    __weak SVDragHandler *weakHandler = handler;
    __weak NSWindow *weakWindow = window;
    handler.monitor = [NSEvent addLocalMonitorForEventsMatchingMask:
        NSEventMaskLeftMouseDown | NSEventMaskLeftMouseUp handler:^NSEvent *(NSEvent *event) {
        weakHandler.mouseDown = event.window == weakWindow && event.type == NSEventTypeLeftMouseDown
            ? event : nil;
        return event;
    }];
    [web.configuration.userContentController addScriptMessageHandler:handler name:@"svDrag"];
}
