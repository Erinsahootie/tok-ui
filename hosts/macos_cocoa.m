/* tok-ui macOS host (Cocoa/AppKit, Objective-C). Stage 1.
 *
 * NSWindow + NSView drawing the app RGBA frame via
 * CGImageCreateWithDataProvider (no Metal needed for a CPU
 * rasterizer; swap in a CAMetalLayer blit later if profiling
 * asks). Pointer/scroll/key/text (charactersIgnoringModifiers
 * for keys, characters for committed text), NSPasteboard
 * clipboard, named cursors, backing scale for Retina.
 *
 * Build (on a Mac, x86_64 or arm64):
 *   clang -O2 host_demo.c macos_cocoa.m tokui_lib.s \
 *     -framework Cocoa -o tokui-demo
 * tokui_lib.s: tokc tokui_lib.tok --lib --target x86_64-macos
 *              tokc tokui_lib.tok --lib --target arm64-macos
 * (arm64-macos Tok codegen is cross-built, not yet executed --
 * first run on Apple Silicon is a proof owed, see README.)
 * Cross-check from Linux needs the macOS SDK headers, which
 * are not redistributable here; CI on macos runners is the
 * compile proof (hosts/ci/hosts.yml.draft).
 */
#import <Cocoa/Cocoa.h>
#include <stdlib.h>
#include <string.h>
#include "tokui_host.h"

static TokuiHostApp *g_app;
static int g_dirty = 1;

@interface TokuiView : NSView
@end

@implementation TokuiView
- (BOOL)isFlipped { return YES; } /* top-left origin */
- (BOOL)acceptsFirstResponder { return YES; }

- (void)send:(TokuiHostEvent *)ev {
  if (g_app && g_app->event(g_app->user, ev)) {
    g_dirty = 1;
    [self setNeedsDisplay:YES];
  }
}

- (void)drawRect:(NSRect)dirty {
  (void)dirty;
  NSSize size = [self bounds].size;
  CGFloat scale = [[self window] backingScaleFactor];
  if (scale <= 0) scale = 1;
  int w = (int)(size.width * scale);
  int h = (int)(size.height * scale);
  if (w <= 0 || h <= 0 || !g_app) return;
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
      w, h, 8, 32, w * 4, space,
      kCGImageAlphaNoneSkipLast | kCGBitmapByteOrder32Big,
      provider, NULL, false, kCGRenderingIntentDefault);
  CGContextRef ctx = [[NSGraphicsContext currentContext] CGContext];
  CGContextSaveGState(ctx);
  CGContextTranslateCTM(ctx, 0, size.height);
  CGContextScaleCTM(ctx, 1, -1);
  CGContextDrawImage(ctx, CGRectMake(0, 0, size.width, size.height),
                     image);
  CGContextRestoreGState(ctx);
  CGImageRelease(image);
  CGDataProviderRelease(provider);
  CGColorSpaceRelease(space);
  free(rgba);
  g_dirty = 0;
}

- (void)fillPoint:(TokuiHostEvent *)ev from:(NSEvent *)event {
  NSPoint p = [self convertPoint:[event locationInWindow]
                        fromView:nil];
  CGFloat scale = [[self window] backingScaleFactor];
  if (scale <= 0) scale = 1;
  ev->x = (int)(p.x * scale);
  ev->y = (int)(p.y * scale);
  ev->scale = scale;
}

- (int)modsFrom:(NSEvent *)event {
  NSEventModifierFlags f = [event modifierFlags];
  int m = 0;
  if (f & NSEventModifierFlagShift) m |= TOKUI_MOD_SHIFT;
  if (f & NSEventModifierFlagControl) m |= TOKUI_MOD_CTRL;
  if (f & NSEventModifierFlagOption) m |= TOKUI_MOD_ALT;
  if (f & NSEventModifierFlagCommand) m |= TOKUI_MOD_SUPER;
  return m;
}

- (void)mouseMoved:(NSEvent *)event {
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_POINTER_MOVE;
  [self fillPoint:&ev from:event];
  [self send:&ev];
}
- (void)mouseDown:(NSEvent *)event {
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_POINTER_DOWN; ev.button = 0;
  [self fillPoint:&ev from:event];
  [self send:&ev];
}
- (void)rightMouseDown:(NSEvent *)event {
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_POINTER_DOWN; ev.button = 1;
  [self fillPoint:&ev from:event];
  [self send:&ev];
}
- (void)mouseUp:(NSEvent *)event {
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_POINTER_UP; ev.button = 0;
  [self fillPoint:&ev from:event];
  [self send:&ev];
}
- (void)scrollWheel:(NSEvent *)event {
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_SCROLL;
  ev.dx = (int)-[event scrollingDeltaX];
  ev.dy = (int)-[event scrollingDeltaY];
  [self fillPoint:&ev from:event];
  [self send:&ev];
}
- (void)keyDown:(NSEvent *)event {
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_KEY_DOWN;
  ev.key = tokui_key_from_macos_keycode((int)[event keyCode]);
  ev.mods = [self modsFrom:event];
  [self send:&ev];
  NSString *chars = [event characters];
  if (chars && !(ev.mods & (TOKUI_MOD_CTRL | TOKUI_MOD_SUPER))) {
    NSUInteger n = [chars length];
    for (NSUInteger i = 0; i < n; i++) {
      unichar c = [chars characterAtIndex:i];
      if (c < 32 || c == 127) continue;
      TokuiHostEvent tev; memset(&tev, 0, sizeof tev);
      tev.type = TOKUI_EV_TEXT;
      tev.ch = c;
      if (c >= 0xD800 && c <= 0xDBFF && i + 1 < n) {
        unichar lo = [chars characterAtIndex:++i];
        tev.ch = 0x10000 + (((uint32_t)c - 0xD800) << 10) +
                 (lo - 0xDC00);
      }
      [self send:&tev];
    }
  }
}
- (void)keyUp:(NSEvent *)event {
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_KEY_UP;
  ev.key = tokui_key_from_macos_keycode((int)[event keyCode]);
  ev.mods = [self modsFrom:event];
  [self send:&ev];
}
@end

@interface TokuiDelegate : NSObject <NSApplicationDelegate,
                                     NSWindowDelegate>
@property (nonatomic, assign) TokuiView *view;
@end

@implementation TokuiDelegate
- (BOOL)applicationShouldTerminateAfterLastWindowClosed:
    (NSApplication *)sender {
  (void)sender;
  return YES;
}
- (void)windowWillClose:(NSNotification *)note {
  (void)note;
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_QUIT;
  if (g_app) g_app->event(g_app->user, &ev);
}
- (void)windowDidResize:(NSNotification *)note {
  NSWindow *win = [note object];
  NSSize size = [[win contentView] bounds].size;
  CGFloat scale = [win backingScaleFactor];
  if (scale <= 0) scale = 1;
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_RESIZE;
  ev.w = (int)(size.width * scale);
  ev.h = (int)(size.height * scale);
  ev.scale = scale;
  if (g_app) g_app->event(g_app->user, &ev);
  g_dirty = 1;
  [self.view setNeedsDisplay:YES];
}
@end

int tokui_host_run(const char *title, int w, int h,
                   TokuiHostApp *app) {
  g_app = app;
  @autoreleasepool {
    NSApplication *nsapp = [NSApplication sharedApplication];
    [nsapp setActivationPolicy:NSApplicationActivationPolicyRegular];
    NSRect frame = NSMakeRect(0, 0, w, h);
    NSWindow *win = [[NSWindow alloc]
        initWithContentRect:frame
        styleMask:(NSWindowStyleMaskTitled |
                   NSWindowStyleMaskClosable |
                   NSWindowStyleMaskMiniaturizable |
                   NSWindowStyleMaskResizable)
        backing:NSBackingStoreBuffered defer:NO];
    [win setTitle:[NSString stringWithUTF8String:title]];
    TokuiView *view = [[TokuiView alloc] initWithFrame:frame];
    [win setContentView:view];
    TokuiDelegate *delegate = [[TokuiDelegate alloc] init];
    delegate.view = view;
    [win setDelegate:delegate];
    [nsapp setDelegate:delegate];
    [win center];
    [win makeKeyAndOrderFront:nil];
    [win makeFirstResponder:view];
    [nsapp activateIgnoringOtherApps:YES];
    [nsapp run];
  }
  return 0;
}

void tokui_host_quit(void) {
  [NSApp terminate:nil];
}

void tokui_host_set_cursor(TokuiHostCursor cursor) {
  NSCursor *c = [NSCursor arrowCursor];
  if (cursor == TOKUI_CURSOR_TEXT) c = [NSCursor IBeamCursor];
  else if (cursor == TOKUI_CURSOR_POINTER)
    c = [NSCursor pointingHandCursor];
  else if (cursor == TOKUI_CURSOR_RESIZE_NS)
    c = [NSCursor resizeUpDownCursor];
  else if (cursor == TOKUI_CURSOR_RESIZE_EW)
    c = [NSCursor resizeLeftRightCursor];
  [c set];
}

long tokui_host_clipboard_get(char *buf, long cap) {
  NSPasteboard *pb = [NSPasteboard generalPasteboard];
  NSString *s = [pb stringForType:NSPasteboardTypeString];
  if (!s) return -1;
  const char *utf8 = [s UTF8String];
  long need = (long)strlen(utf8);
  if (buf && cap > 0)
    memcpy(buf, utf8, (size_t)(cap < need ? cap : need));
  return need;
}

int tokui_host_clipboard_set(const char *utf8, long len) {
  NSPasteboard *pb = [NSPasteboard generalPasteboard];
  NSString *s = [[NSString alloc] initWithBytes:utf8
      length:(NSUInteger)len encoding:NSUTF8StringEncoding];
  if (!s) return -1;
  [pb clearContents];
  return [pb setString:s forType:NSPasteboardTypeString] ? 0 : -1;
}
