/* tok-ui iPhone/iPadOS host (UIKit, Objective-C). Stage 1.
 *
 * UIWindow + UIView drawing the app RGBA frame via
 * CGImageCreateWithDataProvider, same blit shape as the macOS
 * host (no Metal needed for a CPU rasterizer; CAMetalLayer is
 * the stage-2 swap if profiling asks). Touch (incl. Pencil)
 * is TOKUI_EV_TOUCH_* with stable per-finger ids, indirect
 * pointer (iPad trackpad/mouse) is TOKUI_EV_POINTER_*.
 * Hardware keyboards arrive as UIPress/UIKey (HID usages ->
 * TOKUI_KEY_*, see tokui_host.h); committed text -- software
 * keyboard, dictation, hardware typing alike -- arrives via
 * UIKeyInput insertText: as UTF-32 TOKUI_EV_TEXT. Resize
 * covers rotation, iPad split-view and display-scale changes
 * (device px + scale); safe-area and software-keyboard
 * insets are queryable extras, re-asked after a RESIZE that
 * may repeat the same size. Clipboard is UIPasteboard.
 *
 * Entry seam mirrors Android: the host provides main() and
 * calls the app's tokui_ios_entry() from the app delegate;
 * the entry calls tokui_host_run(), which registers the app,
 * attaches the view and RETURNS (UIKit owns the loop --
 * blocking in didFinishLaunching would trip the launch
 * watchdog). So TokuiHostApp/user must outlive the call,
 * title and initial w/h are advisory (the screen decides),
 * and tokui_host_quit() only delivers TOKUI_EV_QUIT for
 * state-saving: iOS apps do not terminate themselves, so the
 * demo's Esc does not exit here (swipe up / Home does).
 *
 * Honest partials, stage 1:
 * - Cursor is a no-op: touch has no cursor, and iPad pointer
 *   styling (UIPointerInteraction) is stage 2. The requested
 *   cursor is stored, like Android.
 * - No TOKUI_EV_SCROLL: touch drags are TOUCH_MOVE (apps
 *   scroll from those); indirect-pointer wheel deltas are not
 *   exposed through touches. Stage 2 if a wheel source shows.
 * - Classic app-delegate lifecycle, no UIScene: the app's
 *   Info.plist must not declare a scene manifest yet
 *   (hosts/ios/Info.plist is the template). Scene delegate,
 *   multiple windows and external displays are stage 2.
 * - The view stays first responder with a suppressed (empty)
 *   input view so hardware keys always land; the software
 *   keyboard only appears via tokui_host_ios_show_keyboard().
 *   Enter/Tab/Backspace can arrive twice for hardware keys
 *   (UIPress + UIKeyInput); a 50 ms same-key guard dedupes
 *   them -- a deliberate double-press faster than that is
 *   eaten. This ordering is NOT device-proven (see below).
 * - Proof status: syntax/type-checked in the sandbox against
 *   stub UIKit headers (hosts/tests/run_ios_fake.sh, stubs in
 *   hosts/tests/ios_fake/ are NOT the iOS SDK). This file has
 *   not yet been compiled with Xcode/the real SDK, signed, or
 *   run on a device/simulator -- see hosts/README.md. The
 *   demo also needs a libtokui object for arm64 iOS, which
 *   Tok cannot emit yet (no arm64-ios target); any C app
 *   implementing render/event links today.
 *
 * Build (on a Mac with Xcode; signing team required to run
 * on a device, simulator needs none):
 *   xcrun --sdk iphoneos clang -arch arm64 -O2 -fobjc-arc \
 *     host_demo.c ios_uikit.m tokui_lib.s \
 *     -framework UIKit -framework Foundation \
 *     -framework CoreGraphics -o TokuiDemo.app/TokuiDemo
 *   cp ios/Info.plist TokuiDemo.app/Info.plist
 * Simulator: --sdk iphonesimulator, -arch arm64 (Apple
 * Silicon) or x86_64 (Intel). CI compile proof route:
 * hosts/ci/hosts.yml.draft (macos runner, SDK compile only;
 * device proof stays manual).
 */
#import <UIKit/UIKit.h>
#if __has_include(<UniformTypeIdentifiers/UniformTypeIdentifiers.h>)
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#endif
#include <math.h>
#include <stdlib.h>
#include <string.h>
#include "tokui_host.h"
#include "host_v2_common.h"

static TokuiHostApp *g_app;
static TokuiHostCursor g_cursor = TOKUI_CURSOR_ARROW;
static int g_keyboard_shown;
static int g_fs_on; /* contract v2 fullscreen request */
static int g_keyboard_height_px; /* device px, 0 = hidden */

@interface TokuiView : UIView <UIKeyInput> {
  UIView *_suppressed_input_view;
  int _sent_w, _sent_h;
  double _sent_scale;
  int _sent_inset_l, _sent_inset_t, _sent_inset_r, _sent_inset_b;
}
/* hostAttach: handles the host attach platform callback. */
/* UI: host seam — window and input events. */
- (void)hostAttach;
/* hostScale: handles the host scale platform callback. */
/* UI: host seam — window and input events. */
- (CGFloat)hostScale;
/* sendResize: handles the send resize platform callback. */
/* UI: host seam — window and input events. */
- (void)sendResize:(BOOL)force;
@end

static TokuiView *g_view; /* owned by the view controller */

/* send_event: sends one host event to the application. */
static void send_event(TokuiHostEvent *ev) {
  if (g_app && g_app->event(g_app->user, ev) && g_view)
    [g_view setNeedsDisplay];
}

/* Enter/Tab/Backspace dedupe (see header comment): whichever
 * of UIPress / UIKeyInput arrives first wins, the twin inside
 * 50 ms is dropped. Printable text has one source
 * (insertText:) and key codes one source (UIPress), so only
 * these three synthesised keys need the guard. */
static TokuiHostKey g_special_key = TOKUI_KEY_NONE;
static double g_special_at;
/* special_key_wins: returns the special key wins. */
static int special_key_wins(TokuiHostKey key) {
  double now = CFAbsoluteTimeGetCurrent();
  if (key == g_special_key && now - g_special_at < 0.050)
    return 0;
  g_special_key = key;
  g_special_at = now;
  return 1;
}

/* is_special: returns the is special. */
static int is_special(TokuiHostKey key) {
  return key == TOKUI_KEY_ENTER || key == TOKUI_KEY_TAB ||
         key == TOKUI_KEY_BACKSPACE;
}

@implementation TokuiView

/* initWithFrame: handles the init with frame platform callback. */
/* UI: host seam — window and input events. */
- (instancetype)initWithFrame:(CGRect)frame {
  self = [super initWithFrame:frame];
  if (self) {
    self.opaque = YES;
    self.backgroundColor = [UIColor blackColor];
    self.contentMode = UIViewContentModeRedraw;
    self.multipleTouchEnabled = YES;
    CGFloat scale = [[UIScreen mainScreen] nativeScale];
    if (scale > 0) self.contentScaleFactor = scale;
    /* Empty input view: first responder (hardware keys land)
     * without the software keyboard popping up. */
    _suppressed_input_view =
        [[UIView alloc] initWithFrame:CGRectZero];
    NSNotificationCenter *nc = [NSNotificationCenter defaultCenter];
    [nc addObserver:self
           selector:@selector(keyboardFrameChanged:)
               name:UIKeyboardWillChangeFrameNotification
             object:nil];
    [nc addObserver:self
           selector:@selector(keyboardFrameChanged:)
               name:UIKeyboardWillHideNotification
             object:nil];
  }
  return self;
}

/* dealloc: handles the dealloc platform callback. */
/* UI: host seam — window and input events. */
- (void)dealloc {
  [[NSNotificationCenter defaultCenter] removeObserver:self];
}

/* canBecomeFirstResponder: handles the can become first responder platform callback. */
/* UI: host seam — window and input events. */
- (BOOL)canBecomeFirstResponder { return YES; }

/* inputView: handles the input view platform callback. */
/* UI: host seam — window and input events. */
- (UIView *)inputView {
  return g_keyboard_shown ? nil : _suppressed_input_view;
}

/* hostScale: handles the host scale platform callback. */
/* UI: host seam — window and input events. */
- (CGFloat)hostScale {
  CGFloat scale = self.traitCollection.displayScale;
  if (scale <= 0) scale = self.contentScaleFactor;
  if (scale <= 0) scale = [[UIScreen mainScreen] nativeScale];
  return scale > 0 ? scale : 1;
}

/* hostAttach: handles the host attach platform callback. */
/* UI: host seam — window and input events. */
- (void)hostAttach {
  [self sendResize:YES];
  [self setNeedsDisplay];
  if (![self isFirstResponder]) [self becomeFirstResponder];
}

/* RESIZE in device px + scale. Sent on real size/scale/
 * safe-area change, and forced (same size allowed) when the
 * keyboard height changes so apps re-query the insets. */
- (void)sendResize:(BOOL)force {
  if (!g_app) return;
  CGFloat scale = [self hostScale];
  CGSize size = self.bounds.size;
  int w = (int)lround(size.width * scale);
  int h = (int)lround(size.height * scale);
  if (w <= 0 || h <= 0) return;
  UIEdgeInsets in = self.safeAreaInsets;
  int il = (int)lround(in.left * scale);
  int it = (int)lround(in.top * scale);
  int ir = (int)lround(in.right * scale);
  int ib = (int)lround(in.bottom * scale);
  if (!force && w == _sent_w && h == _sent_h &&
      scale == _sent_scale && il == _sent_inset_l &&
      it == _sent_inset_t && ir == _sent_inset_r &&
      ib == _sent_inset_b)
    return;
  _sent_w = w; _sent_h = h; _sent_scale = scale;
  _sent_inset_l = il; _sent_inset_t = it;
  _sent_inset_r = ir; _sent_inset_b = ib;
  TokuiHostEvent ev;
  memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_RESIZE;
  ev.w = w; ev.h = h; ev.scale = scale;
  send_event(&ev);
}

/* layoutSubviews: handles the layout subviews platform callback. */
/* UI: host seam — window and input events. */
- (void)layoutSubviews {
  [super layoutSubviews];
  [self sendResize:NO];
}

/* safeAreaInsetsDidChange: handles the safe area insets did change platform callback. */
/* UI: host seam — window and input events. */
- (void)safeAreaInsetsDidChange {
  [super safeAreaInsetsDidChange];
  [self sendResize:NO];
}

/* traitCollectionDidChange: handles the trait collection did change platform callback. */
/* UI: host seam — window and input events. */
- (void)traitCollectionDidChange:(UITraitCollection *)previous {
  [super traitCollectionDidChange:previous];
  CGFloat scale = [self hostScale];
  if (scale != self.contentScaleFactor)
    self.contentScaleFactor = scale;
  [self sendResize:NO];
}

/* keyboardFrameChanged: handles the keyboard frame changed platform callback. */
/* UI: host seam — window and input events. */
- (void)keyboardFrameChanged:(NSNotification *)note {
  CGRect frame = CGRectZero;
  NSValue *value =
      [[note userInfo] objectForKey:UIKeyboardFrameEndUserInfoKey];
  if (value) frame = [value CGRectValue];
  CGFloat screen_h = [[UIScreen mainScreen] bounds].size.height;
  CGFloat height = frame.origin.y < screen_h ? frame.size.height : 0;
  int px = (int)lround(height * [self hostScale]);
  if (px == g_keyboard_height_px) return;
  g_keyboard_height_px = px;
  [self sendResize:YES]; /* same size; re-query insets */
  [self setNeedsDisplay];
}

/* drawRect: draws the application frame into the view. */
/* UI: host seam — window and input events. */
- (void)drawRect:(CGRect)dirty {
  (void)dirty;
  if (!g_app) return;
  CGFloat scale = [self hostScale];
  CGSize size = self.bounds.size;
  int w = (int)lround(size.width * scale);
  int h = (int)lround(size.height * scale);
  if (w <= 0 || h <= 0) return;
  uint8_t *rgba = (uint8_t *)malloc((size_t)w * h * 4);
  if (!rgba) return;
  if (g_app->render(g_app->user, rgba, w, h, w * 4) != 0) {
    free(rgba);
    return;
  }
  CGColorSpaceRef space = CGColorSpaceCreateDeviceRGB();
  CGDataProviderRef provider = CGDataProviderCreateWithData(
      NULL, rgba, (size_t)w * h * 4, NULL);
  CGImageRef image = CGImageCreate(
      (size_t)w, (size_t)h, 8, 32, (size_t)w * 4, space,
      kCGImageAlphaNoneSkipLast | kCGBitmapByteOrder32Big,
      provider, NULL, false, kCGRenderingIntentDefault);
  CGContextRef ctx = UIGraphicsGetCurrentContext();
  if (ctx && image) {
    /* UIKit's context is pre-flipped (top-left origin);
     * CGImage drawing is not, so flip back -- same dance as
     * the macOS host. */
    CGContextSaveGState(ctx);
    CGContextTranslateCTM(ctx, 0, size.height);
    CGContextScaleCTM(ctx, 1, -1);
    CGContextDrawImage(ctx, CGRectMake(0, 0, size.width,
                                       size.height),
                       image);
    CGContextRestoreGState(ctx);
  }
  if (image) CGImageRelease(image);
  CGDataProviderRelease(provider);
  CGColorSpaceRelease(space);
  free(rgba);
}

/* ---- touch / indirect pointer ---- */

/* Stable small ids per live UITouch (contract touch_id).
 * 16 simultaneous touches; extras are dropped, not aliased. */
static const void *g_touch_slots[16];

/* touch_slot: returns the touch slot. */
static int touch_slot(UITouch *touch, int allocate) {
  int free_slot = -1;
  for (int i = 0; i < 16; i++) {
    if (g_touch_slots[i] == (__bridge const void *)touch) return i;
    if (!g_touch_slots[i] && free_slot < 0) free_slot = i;
  }
  if (!allocate || free_slot < 0) return -1;
  g_touch_slots[free_slot] = (__bridge const void *)touch;
  return free_slot;
}

/* dispatchTouches: handles the dispatch touches platform callback. */
/* UI: host seam — window and input events. */
- (void)dispatchTouches:(NSSet *)touches
                   type:(TokuiHostEventType)type {
  CGFloat scale = [self hostScale];
  NSArray *all = [touches allObjects];
  for (NSUInteger i = 0; i < [all count]; i++) {
    UITouch *touch = [all objectAtIndex:i];
    int down = type == TOKUI_EV_TOUCH_DOWN;
    int slot = touch_slot(touch, down);
    if (slot < 0 && down) continue; /* >16 fingers: drop */
    CGPoint p = [touch locationInView:self];
    TokuiHostEvent ev;
    memset(&ev, 0, sizeof ev);
    ev.scale = scale;
    ev.x = (int)lround(p.x * scale);
    ev.y = (int)lround(p.y * scale);
    ev.touch_id = slot;
    if ([touch type] == UITouchTypeIndirectPointer) {
      /* iPad trackpad/mouse: pointer, primary button. */
      ev.type = type == TOKUI_EV_TOUCH_DOWN ? TOKUI_EV_POINTER_DOWN
                : type == TOKUI_EV_TOUCH_UP ? TOKUI_EV_POINTER_UP
                                            : TOKUI_EV_POINTER_MOVE;
      ev.button = 0;
    } else {
      ev.type = type; /* direct + Pencil: touch, like Android */
    }
    send_event(&ev);
    if (type == TOKUI_EV_TOUCH_UP && slot >= 0)
      g_touch_slots[slot] = NULL;
  }
}

/* touchesBegan: handles the touches began platform callback. */
/* UI: host seam — window and input events. */
- (void)touchesBegan:(NSSet *)touches withEvent:(UIEvent *)event {
  (void)event;
  [self dispatchTouches:touches type:TOKUI_EV_TOUCH_DOWN];
}
/* touchesMoved: handles the touches moved platform callback. */
/* UI: host seam — window and input events. */
- (void)touchesMoved:(NSSet *)touches withEvent:(UIEvent *)event {
  (void)event;
  [self dispatchTouches:touches type:TOKUI_EV_TOUCH_MOVE];
}
/* touchesEnded: handles the touches ended platform callback. */
/* UI: host seam — window and input events. */
- (void)touchesEnded:(NSSet *)touches withEvent:(UIEvent *)event {
  (void)event;
  [self dispatchTouches:touches type:TOKUI_EV_TOUCH_UP];
}
/* touchesCancelled: handles the touches cancelled platform callback. */
/* UI: host seam — window and input events. */
- (void)touchesCancelled:(NSSet *)touches withEvent:(UIEvent *)event {
  (void)event;
  /* Cancel is an up: the finger is gone either way. */
  [self dispatchTouches:touches type:TOKUI_EV_TOUCH_UP];
}

/* ---- hardware keyboard (UIPress/UIKey) ---- */

/* dispatchPresses: handles the dispatch presses platform callback. */
/* UI: host seam — window and input events. */
- (void)dispatchPresses:(NSSet *)presses
                   type:(TokuiHostEventType)type {
  NSArray *all = [presses allObjects];
  for (NSUInteger i = 0; i < [all count]; i++) {
    UIPress *press = [all objectAtIndex:i];
    UIKey *key = [press key];
    if (!key) continue;
    TokuiHostEvent ev;
    memset(&ev, 0, sizeof ev);
    ev.type = type;
    ev.key = tokui_key_from_ios_hid_usage((int)[key keyCode]);
    ev.mods = tokui_mods_from_ios_modifier_flags(
        (long)[key modifierFlags]);
    ev.scale = [self hostScale];
    if (ev.key == TOKUI_KEY_NONE) continue;
    if (type == TOKUI_EV_KEY_DOWN && is_special(ev.key) &&
        !special_key_wins(ev.key))
      continue; /* UIKeyInput twin already sent it */
    send_event(&ev);
    /* Printable TEXT comes from insertText: only, so a
     * hardware letter is KEY_DOWN here + TEXT there, once. */
  }
}

/* pressesBegan: handles the presses began platform callback. */
/* UI: host seam — window and input events. */
- (void)pressesBegan:(NSSet *)presses withEvent:(UIPressesEvent *)event {
  (void)event;
  [self dispatchPresses:presses type:TOKUI_EV_KEY_DOWN];
}
/* pressesEnded: handles the presses ended platform callback. */
/* UI: host seam — window and input events. */
- (void)pressesEnded:(NSSet *)presses withEvent:(UIPressesEvent *)event {
  (void)event;
  [self dispatchPresses:presses type:TOKUI_EV_KEY_UP];
}
/* pressesCancelled: handles the presses cancelled platform callback. */
/* UI: host seam — window and input events. */
- (void)pressesCancelled:(NSSet *)presses
               withEvent:(UIPressesEvent *)event {
  (void)event;
  [self dispatchPresses:presses type:TOKUI_EV_KEY_UP];
}

/* ---- committed text (UIKeyInput) ---- */

/* hasText: handles the has text platform callback. */
/* UI: host seam — window and input events. */
- (BOOL)hasText {
  /* No backing store: always allow deleteBackward through. */
  return YES;
}

/* sendSpecialKey: handles the send special key platform callback. */
/* UI: host seam — window and input events. */
- (void)sendSpecialKey:(TokuiHostKey)key {
  if (!special_key_wins(key)) return; /* UIPress twin sent it */
  TokuiHostEvent ev;
  memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_KEY_DOWN;
  ev.key = key;
  ev.scale = [self hostScale];
  send_event(&ev);
  ev.type = TOKUI_EV_KEY_UP;
  send_event(&ev);
}

/* insertText: handles the insert text platform callback. */
/* UI: host seam — window and input events. */
- (void)insertText:(NSString *)text {
  NSUInteger n = [text length];
  for (NSUInteger i = 0; i < n; i++) {
    unichar c = [text characterAtIndex:i];
    if (c == '\n' || c == '\r') {
      [self sendSpecialKey:TOKUI_KEY_ENTER];
      continue;
    }
    if (c == '\t') {
      [self sendSpecialKey:TOKUI_KEY_TAB];
      continue;
    }
    if (c < 32 || c == 127) continue;
    TokuiHostEvent ev;
    memset(&ev, 0, sizeof ev);
    ev.type = TOKUI_EV_TEXT;
    ev.ch = c;
    ev.scale = [self hostScale];
    if (c >= 0xD800 && c <= 0xDBFF && i + 1 < n) {
      unichar lo = [text characterAtIndex:++i];
      if (lo >= 0xDC00 && lo <= 0xDFFF)
        ev.ch = 0x10000 + (((uint32_t)c - 0xD800) << 10) +
                (lo - 0xDC00);
      else
        ev.ch = 0xFFFD;
    } else if (c >= 0xDC00 && c <= 0xDFFF) {
      ev.ch = 0xFFFD;
    }
    send_event(&ev);
  }
}

/* deleteBackward: handles the delete backward platform callback. */
/* UI: host seam — window and input events. */
- (void)deleteBackward {
  [self sendSpecialKey:TOKUI_KEY_BACKSPACE];
}

/* UITextInputTraits: raw typing, no autocorrect rewriting
 * what the app receives (apps do their own editing). */
- (UIKeyboardType)keyboardType { return UIKeyboardTypeDefault; }
/* autocorrectionType: handles the autocorrection type platform callback. */
/* UI: host seam — window and input events. */
- (UITextAutocorrectionType)autocorrectionType {
  return UITextAutocorrectionTypeNo;
}
/* autocapitalizationType: handles the autocapitalization type platform callback. */
/* UI: host seam — window and input events. */
- (UITextAutocapitalizationType)autocapitalizationType {
  return UITextAutocapitalizationTypeNone;
}
/* spellCheckingType: handles the spell checking type platform callback. */
/* UI: host seam — window and input events. */
- (UITextSpellCheckingType)spellCheckingType {
  return UITextSpellCheckingTypeNo;
}
/* smartQuotesType: handles the smart quotes type platform callback. */
/* UI: host seam — window and input events. */
- (UITextSmartQuotesType)smartQuotesType {
  return UITextSmartQuotesTypeNo;
}
/* smartDashesType: handles the smart dashes type platform callback. */
/* UI: host seam — window and input events. */
- (UITextSmartDashesType)smartDashesType {
  return UITextSmartDashesTypeNo;
}
/* returnKeyType: handles the return key type platform callback. */
/* UI: host seam — window and input events. */
- (UIReturnKeyType)returnKeyType { return UIReturnKeyDefault; }

@end

@interface TokuiViewController : UIViewController
@end

@implementation TokuiViewController
/* loadView: handles the load view platform callback. */
/* UI: host seam — window and input events. */
- (void)loadView {
  TokuiView *view = [[TokuiView alloc]
      initWithFrame:[[UIScreen mainScreen] bounds]];
  self.view = view;
  g_view = view;
}
/* viewDidLoad: handles the view did load platform callback. */
/* UI: host seam — window and input events. */
- (void)viewDidLoad {
  [super viewDidLoad];
  if (g_app) [g_view hostAttach];
}
/* prefersStatusBarHidden: handles the prefers status bar hidden platform callback. */
/* UI: host seam — window and input events. */
- (BOOL)prefersStatusBarHidden { return g_fs_on != 0; }
/* prefersHomeIndicatorAutoHidden: handles the prefers home indicator auto hidden platform callback. */
/* UI: host seam — window and input events. */
- (BOOL)prefersHomeIndicatorAutoHidden {
  return g_fs_on != 0;
}
@end

@interface TokuiAppDelegate : NSObject <UIApplicationDelegate>
@property (nonatomic, strong) UIWindow *window;
@end

@implementation TokuiAppDelegate

/* application: handles the application platform callback. */
/* UI: host seam — window and input events. */
- (BOOL)application:(UIApplication *)application
    didFinishLaunchingWithOptions:(NSDictionary *)options {
  (void)application; (void)options;
  UIWindow *window = [[UIWindow alloc]
      initWithFrame:[[UIScreen mainScreen] bounds]];
  window.backgroundColor = [UIColor blackColor];
  window.rootViewController = [[TokuiViewController alloc] init];
  self.window = window;
  [window makeKeyAndOrderFront:nil];
  int rc = tokui_ios_entry();
  if (rc != 0)
    NSLog(@"tokui: tokui_ios_entry returned %d", rc);
  return YES;
}

/* applicationDidBecomeActive: handles the application did become active platform callback. */
/* UI: host seam — window and input events. */
- (void)applicationDidBecomeActive:(UIApplication *)application {
  (void)application;
  TokuiHostEvent ev;
  memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_FOCUS;
  ev.focused = 1;
  if (g_view) ev.scale = [g_view hostScale];
  send_event(&ev);
  if (g_view) [g_view setNeedsDisplay];
}

/* applicationWillResignActive: handles the application will resign active platform callback. */
/* UI: host seam — window and input events. */
- (void)applicationWillResignActive:(UIApplication *)application {
  (void)application;
  TokuiHostEvent ev;
  memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_FOCUS;
  ev.focused = 0;
  if (g_view) ev.scale = [g_view hostScale];
  send_event(&ev);
}

/* applicationWillTerminate: handles the application will terminate platform callback. */
/* UI: host seam — window and input events. */
- (void)applicationWillTerminate:(UIApplication *)application {
  (void)application;
  TokuiHostEvent ev;
  memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_QUIT;
  if (g_app) g_app->event(g_app->user, &ev);
}

@end

/* Weak default so a missing entry is a visible log line and a
 * black window, not a link error the app author chases. */
__attribute__((weak)) int tokui_ios_entry(void) {
  NSLog(@"tokui: no tokui_ios_entry() linked");
  return 1;
}

/* main: program entry point. */
int main(int argc, char *argv[]) {
  @autoreleasepool {
    return UIApplicationMain(
        argc, argv, nil,
        NSStringFromClass([TokuiAppDelegate class]));
  }
}

/* ---- contract entry points ---- */

int tokui_host_run(const char *title, int w, int h,
                   TokuiHostApp *app) {
  (void)w; (void)h; /* screen decides; see header comment */
  if (!app || !app->render || !app->event) return 1;
  g_app = app;
  if (title && g_view)
    [[g_view window] rootViewController].title =
        [NSString stringWithUTF8String:title];
  /* Attach now if the view exists (normal entry path); if
   * called before launch, viewDidLoad attaches instead.
   * Returns immediately either way: UIKit owns the loop. */
  if (g_view) [g_view hostAttach];
  return 0;
}

/* tokui_host_quit: asks the host event loop to quit. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
void tokui_host_quit(void) {
  /* iOS apps do not terminate themselves (App Store rule);
   * deliver QUIT so the app can save state, stay running. */
  NSLog(@"tokui: tokui_host_quit (iOS stays running)");
  TokuiHostEvent ev;
  memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_QUIT;
  if (g_view) ev.scale = [g_view hostScale];
  send_event(&ev);
}

/* tokui_host_set_cursor: sets the named host cursor. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
void tokui_host_set_cursor(TokuiHostCursor cursor) {
  g_cursor = cursor; /* touch first; iPad pointer is stage 2 */
  (void)g_cursor;
}

/* tokui_host_clipboard_get: reads the host clipboard text into a buffer. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long tokui_host_clipboard_get(char *buf, long cap) {
  /* Note: iOS shows a paste banner / may prompt when reading
   * another app's pasteboard content. */
  NSString *s = [[UIPasteboard generalPasteboard] string];
  if (!s) return -1;
  const char *utf8 = [s UTF8String];
  if (!utf8) return -1;
  long need = (long)strlen(utf8);
  if (buf && cap > 0)
    memcpy(buf, utf8, (size_t)(cap < need ? cap : need));
  return need;
}

/* tokui_host_clipboard_set: sets the host clipboard text. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_clipboard_set(const char *utf8, long len) {
  if (!utf8 || len < 0) return -1;
  NSString *s = [[NSString alloc] initWithBytes:utf8
      length:(NSUInteger)len encoding:NSUTF8StringEncoding];
  if (!s) return -1;
  [UIPasteboard generalPasteboard].string = s;
  return 0;
}

/* ---- iOS extras ---- */

void tokui_host_ios_show_keyboard(int show) {
  g_keyboard_shown = show ? 1 : 0;
  if (!g_view) return;
  if (![g_view isFirstResponder]) [g_view becomeFirstResponder];
  [g_view reloadInputViews];
}

/* tokui_host_ios_safe_area_insets: returns the host ios safe area insets. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
void tokui_host_ios_safe_area_insets(int *left, int *top,
                                     int *right, int *bottom) {
  UIEdgeInsets in = g_view ? [g_view safeAreaInsets]
                           : UIEdgeInsetsZero;
  CGFloat scale = g_view ? [g_view hostScale] : 1;
  if (left) *left = (int)lround(in.left * scale);
  if (top) *top = (int)lround(in.top * scale);
  if (right) *right = (int)lround(in.right * scale);
  if (bottom) *bottom = (int)lround(in.bottom * scale);
}

/* tokui_host_ios_keyboard_height: returns the host ios keyboard height. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_ios_keyboard_height(void) {
  return g_keyboard_height_px;
}

/* ---- host contract v2 ----
 * The app already owns the whole screen; fullscreen
 * here hides the status bar and home indicator
 * (prefersStatusBarHidden /
 * prefersHomeIndicatorAutoHidden on the view
 * controller), applied synchronously. Outputs are
 * UIScreen.screens (main plus any external display;
 * bounds are logical points, scale is nativeScale).
 * The file dialog is UIDocumentPickerViewController
 * for open (import semantics: picked files are copied
 * into the app sandbox / security-scoped; access is
 * held until the next dialog request, and paths are
 * UTF-8). Save is unsupported: the document picker's
 * export mode needs an existing source file URL, and
 * the contract request carries only a proposed name
 * -- returning a fake path would be worse than the
 * plain unsupported code. */
static NSMutableArray *g_scoped_urls;
static id g_picker_delegate; /* retained while presented */

static void ios_dialog_finish(int code) {
  int id = tokui_v2_dialog_id();
  code = tokui_v2_dialog_finish(code);
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_FILE_DIALOG;
  ev.dialog_request_id = id;
  ev.dialog_result = code;
  if (g_view) ev.scale = [g_view hostScale];
  send_event(&ev);
}

@interface TokuiDocumentPickerDelegate
    : NSObject <UIDocumentPickerDelegate>
@end
@implementation TokuiDocumentPickerDelegate
/* documentPicker: handles the document picker platform callback. */
/* UI: host seam — window and input events. */
- (void)documentPicker:
            (UIDocumentPickerViewController *)controller
    didPickDocumentsAtURLs:(NSArray *)urls {
  (void)controller;
  int result = TOKUI_HOST_OK;
  if (!g_scoped_urls)
    g_scoped_urls = [NSMutableArray array];
  for (NSUInteger i = 0; i < [urls count]; i++) {
    NSURL *url = [urls objectAtIndex:i];
    [url startAccessingSecurityScopedResource];
    [g_scoped_urls addObject:url];
    const char *path = [[url path] UTF8String];
    if (!path ||
        tokui_v2_dialog_add_path(path) != TOKUI_HOST_OK)
      result = TOKUI_HOST_FAILED;
  }
  g_picker_delegate = nil;
  ios_dialog_finish(result);
}
/* documentPickerWasCancelled: handles the document picker was cancelled platform callback. */
/* UI: host seam — window and input events. */
- (void)documentPickerWasCancelled:
    (UIDocumentPickerViewController *)controller {
  (void)controller;
  g_picker_delegate = nil;
  ios_dialog_finish(TOKUI_HOST_CANCELLED);
}
@end

/* tokui_host_capabilities: returns the host capability bits. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_capabilities(void) {
  return TOKUI_HOST_CAP_FULLSCREEN |
         TOKUI_HOST_CAP_OUTPUTS |
         TOKUI_HOST_CAP_FILE_DIALOG_OPEN |
         TOKUI_HOST_CAP_PLACEMENT;
}

/* ios_current_output: returns the ios current index output display. */
static int ios_current_output(void) {
  if (!g_view || ![g_view window] ||
      ![[g_view window] screen])
    return -1;
  NSUInteger idx = [[UIScreen screens]
      indexOfObject:[[g_view window] screen]];
  return idx == NSNotFound ? -1 : (int)idx;
}

/* tokui_host_fullscreen_set: requests host full-screen on an output. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_fullscreen_set(int on, int output_id) {
  if (!g_view) return TOKUI_HOST_NOT_READY;
  if (output_id >= (int)[[UIScreen screens] count])
    return TOKUI_HOST_INVALID;
  g_fs_on = on ? 1 : 0;
  UIViewController *vc =
      [[g_view window] rootViewController];
  [vc setNeedsStatusBarAppearanceUpdate];
  int out = on ? (output_id >= 0 ? output_id
                                 : ios_current_output())
               : -1;
  if (tokui_v2_fs_set(on ? TOKUI_FS_FULLSCREEN
                         : TOKUI_FS_WINDOWED, out)) {
    TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
    ev.type = TOKUI_EV_FULLSCREEN;
    ev.fullscreen_state = tokui_host_fullscreen_state();
    ev.output_id = tokui_host_fullscreen_output();
    ev.scale = [g_view hostScale];
    send_event(&ev);
  }
  return TOKUI_HOST_OK;
}

/* tokui_host_output_count: returns how many host outputs there are. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_output_count(void) {
  return (int)[[UIScreen screens] count];
}
/* tokui_host_output_get: reads one host output description. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_output_get(int index,
                          TokuiHostOutput *out) {
  if (!out || index < 0) return TOKUI_HOST_INVALID;
  NSArray *screens = [UIScreen screens];
  if (index >= (int)[screens count])
    return TOKUI_HOST_INVALID;
  UIScreen *screen = [screens objectAtIndex:(NSUInteger)index];
  CGRect bounds = [screen bounds];
  memset(out, 0, sizeof *out);
  out->id = index;
  out->x = (int)lround(bounds.origin.x);
  out->y = (int)lround(bounds.origin.y);
  out->w = (int)lround(bounds.size.width);
  out->h = (int)lround(bounds.size.height);
  out->work_x = out->x;
  out->work_y = out->y;
  out->work_w = out->w;
  out->work_h = out->h;
  out->scale = [screen nativeScale];
  if (out->scale <= 0) out->scale = 1;
  out->primary = screen == [UIScreen mainScreen] ? 1 : 0;
  out->current = index == ios_current_output() ? 1 : 0;
  return TOKUI_HOST_OK;
}
/* tokui_host_window_placement: reads the host window placement. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_window_placement(TokuiHostPlacement *out) {
  if (!out) return TOKUI_HOST_INVALID;
  if (!g_view) return TOKUI_HOST_NOT_READY;
  CGRect frame = [[g_view window] frame];
  memset(out, 0, sizeof *out);
  out->x = (int)lround(frame.origin.x);
  out->y = (int)lround(frame.origin.y);
  out->w = (int)lround(frame.size.width);
  out->h = (int)lround(frame.size.height);
  out->has_position = 1;
  out->output_id = ios_current_output();
  out->scale = [g_view hostScale];
  out->fullscreen = g_fs_on;
  return TOKUI_HOST_OK;
}

/* tokui_host_file_dialog: requests a native host file dialog. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_file_dialog(
    const TokuiHostFileDialogRequest *req,
    int *request_id_out) {
  int rc = tokui_host_dialog_validate(req);
  if (rc != TOKUI_HOST_OK) return rc;
  if (req->kind == TOKUI_DIALOG_SAVE) {
    if (request_id_out) *request_id_out = 0;
    return TOKUI_HOST_UNSUPPORTED; /* see section note */
  }
  if (!g_view) return TOKUI_HOST_NOT_READY;
  rc = tokui_v2_dialog_begin(req, request_id_out);
  if (rc != TOKUI_HOST_OK) return rc;
  /* Release the previous pick's security scope. */
  if (g_scoped_urls) {
    for (NSUInteger i = 0; i < [g_scoped_urls count]; i++)
      [[g_scoped_urls objectAtIndex:i]
          stopAccessingSecurityScopedResource];
    [g_scoped_urls removeAllObjects];
  }
  NSMutableArray *types = [NSMutableArray array];
  char ext[64];
  for (int i = 0;; i++) {
    long n = tokui_host_filter_ext_at(
        req->filters, i, ext, sizeof ext - 1);
    if (n < 0) break;
    if (n >= (long)sizeof ext) continue;
    ext[n] = '\0';
    if (strcmp(ext, "*") == 0) {
      [types removeAllObjects];
      [types addObject:UTTypeData];
      break;
    }
    UTType *type = [UTType
        typeWithFilenameExtension:
            [NSString stringWithUTF8String:ext]];
    if (type) [types addObject:type];
  }
  if ([types count] == 0) [types addObject:UTTypeData];
  UIDocumentPickerViewController *picker =
      [[UIDocumentPickerViewController alloc]
          initForOpeningContentTypes:types];
  picker.allowsMultipleSelection =
      req->multiple ? YES : NO;
  g_picker_delegate =
      [[TokuiDocumentPickerDelegate alloc] init];
  picker.delegate = g_picker_delegate;
  UIViewController *vc =
      [[g_view window] rootViewController];
  [vc presentViewController:picker
                   animated:YES
                 completion:nil];
  return TOKUI_HOST_OK;
}

/* Window controls: not wired on this host yet. */
int tokui_host_minimize(void) { return -1; }
/* tokui_host_maximize_toggle: toggles the host window between maximised and restored. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_maximize_toggle(void) { return -1; }
/* tokui_host_window_op: performs a host window operation. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_window_op(int op) { (void)op; return -1; }
