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
#include "host_v2_common.h"

static TokuiHostApp *g_app;
static int g_dirty = 1;
static NSWindow *g_win; /* set in tokui_host_run */

@interface TokuiView : NSView
@end

@implementation TokuiView
/* isFlipped: reports a flipped (top-left origin) coordinate system. */
/* UI: host seam — window and input events. */
- (BOOL)isFlipped { return YES; } /* top-left origin */
/* acceptsFirstResponder: accepts first-responder status for key events. */
/* UI: host seam — window and input events. */
- (BOOL)acceptsFirstResponder { return YES; }

/* send: sends one host event to the application. */
/* UI: host seam — window and input events. */
- (void)send:(TokuiHostEvent *)ev {
  if (g_app && g_app->event(g_app->user, ev)) {
    g_dirty = 1;
    [self setNeedsDisplay:YES];
  }
}

/* drawRect: draws the application frame into the view. */
/* UI: host seam — window and input events. */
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

/* fillPoint: fills an event point from a platform event. */
/* UI: host seam — window and input events. */
- (void)fillPoint:(TokuiHostEvent *)ev from:(NSEvent *)event {
  NSPoint p = [self convertPoint:[event locationInWindow]
                        fromView:nil];
  CGFloat scale = [[self window] backingScaleFactor];
  if (scale <= 0) scale = 1;
  ev->x = (int)(p.x * scale);
  ev->y = (int)(p.y * scale);
  ev->scale = scale;
}

/* modsFrom: returns the modifier-key mask from a platform event. */
/* UI: host seam — window and input events. */
- (int)modsFrom:(NSEvent *)event {
  NSEventModifierFlags f = [event modifierFlags];
  int m = 0;
  if (f & NSEventModifierFlagShift) m |= TOKUI_MOD_SHIFT;
  if (f & NSEventModifierFlagControl) m |= TOKUI_MOD_CTRL;
  if (f & NSEventModifierFlagOption) m |= TOKUI_MOD_ALT;
  if (f & NSEventModifierFlagCommand) m |= TOKUI_MOD_SUPER;
  return m;
}

/* mouseMoved: handles mouse movement as a host pointer event. */
/* UI: host seam — window and input events. */
- (void)mouseMoved:(NSEvent *)event {
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_POINTER_MOVE;
  [self fillPoint:&ev from:event];
  [self send:&ev];
}
/* mouseDown: handles a mouse press as a host pointer event. */
/* UI: host seam — window and input events. */
- (void)mouseDown:(NSEvent *)event {
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_POINTER_DOWN; ev.button = 0;
  [self fillPoint:&ev from:event];
  [self send:&ev];
}
/* rightMouseDown: handles a right mouse press as a host pointer event. */
/* UI: host seam — window and input events. */
- (void)rightMouseDown:(NSEvent *)event {
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_POINTER_DOWN; ev.button = 1;
  [self fillPoint:&ev from:event];
  [self send:&ev];
}
/* mouseUp: handles a mouse release as a host pointer event. */
/* UI: host seam — window and input events. */
- (void)mouseUp:(NSEvent *)event {
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_POINTER_UP; ev.button = 0;
  [self fillPoint:&ev from:event];
  [self send:&ev];
}
/* scrollWheel: handles scroll-wheel input as a host scroll event. */
/* UI: host seam — window and input events. */
- (void)scrollWheel:(NSEvent *)event {
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_SCROLL;
  ev.dx = (int)-[event scrollingDeltaX];
  ev.dy = (int)-[event scrollingDeltaY];
  [self fillPoint:&ev from:event];
  [self send:&ev];
}
/* keyDown: handles a key press as host key and text events. */
/* UI: host seam — window and input events. */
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
/* keyUp: handles a key release as a host key event. */
/* UI: host seam — window and input events. */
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
/* applicationShouldTerminateAfterLastWindowClosed: terminates the application when the last window closes. */
/* UI: host seam — window and input events. */
- (BOOL)applicationShouldTerminateAfterLastWindowClosed:
    (NSApplication *)sender {
  (void)sender;
  return YES;
}
/* windowWillClose: handles the window closing: quits the host loop. */
/* UI: host seam — window and input events. */
- (void)windowWillClose:(NSNotification *)note {
  (void)note;
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_QUIT;
  if (g_app) g_app->event(g_app->user, &ev);
}
/* sendFullscreen: sends a full-screen state change event. */
/* UI: host seam — window and input events. */
- (void)sendFullscreen:(int)state {
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_FULLSCREEN;
  ev.fullscreen_state = state;
  ev.output_id = tokui_host_fullscreen_output();
  if (g_app) g_app->event(g_app->user, &ev);
}
/* windowDidEnterFullScreen: handles entering full screen. */
/* UI: host seam — window and input events. */
- (void)windowDidEnterFullScreen:(NSNotification *)note {
  (void)note;
  NSScreen *screen = [[note object] screen];
  int idx = screen
      ? (int)[[NSScreen screens] indexOfObject:screen]
      : -1;
  if (tokui_v2_fs_set(TOKUI_FS_FULLSCREEN, idx))
    [self sendFullscreen:TOKUI_FS_FULLSCREEN];
}
/* windowDidExitFullScreen: handles exiting full screen. */
/* UI: host seam — window and input events. */
- (void)windowDidExitFullScreen:(NSNotification *)note {
  (void)note;
  if (tokui_v2_fs_set(TOKUI_FS_WINDOWED, -1))
    [self sendFullscreen:TOKUI_FS_WINDOWED];
}
/* windowDidFailToEnterFullScreen: handles a failed full-screen request. */
/* UI: host seam — window and input events. */
- (void)windowDidFailToEnterFullScreen:
    (NSNotification *)note {
  (void)note;
  if (tokui_v2_fs_set(TOKUI_FS_WINDOWED, -1))
    [self sendFullscreen:TOKUI_FS_WINDOWED];
}
/* screenParametersChanged: handles display configuration changes. */
/* UI: host seam — window and input events. */
- (void)screenParametersChanged:(NSNotification *)note {
  (void)note;
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_OUTPUTS;
  ev.output_id = -1;
  if (g_win && [g_win screen])
    ev.output_id = (int)[[NSScreen screens]
        indexOfObject:[g_win screen]];
  if (g_app) g_app->event(g_app->user, &ev);
}
/* windowDidResize: handles the window did resize platform callback. */
/* UI: host seam — window and input events. */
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

/* tokui_host_run: runs the host window and event loop for an application. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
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
    g_win = win;
    [[NSNotificationCenter defaultCenter]
        addObserver:delegate
           selector:@selector(screenParametersChanged:)
               name:
      NSApplicationDidChangeScreenParametersNotification
             object:nil];
    [win center];
    [win makeKeyAndOrderFront:nil];
    [win makeFirstResponder:view];
    [nsapp activateIgnoringOtherApps:YES];
    [nsapp run];
  }
  return 0;
}

/* tokui_host_quit: asks the host event loop to quit. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
void tokui_host_quit(void) {
  [NSApp terminate:nil];
}

/* tokui_host_set_cursor: sets the named host cursor. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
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

/* tokui_host_clipboard_get: reads the host clipboard text into a buffer. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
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

/* tokui_host_clipboard_set: sets the host clipboard text. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_clipboard_set(const char *utf8, long len) {
  NSPasteboard *pb = [NSPasteboard generalPasteboard];
  NSString *s = [[NSString alloc] initWithBytes:utf8
      length:(NSUInteger)len encoding:NSUTF8StringEncoding];
  if (!s) return -1;
  [pb clearContents];
  return [pb setString:s forType:NSPasteboardTypeString] ? 0 : -1;
}

/* ---- host contract v2 ----
 * Fullscreen via NSWindow toggleFullScreen, confirmed
 * by the windowDidEnter/ExitFullScreen delegate
 * callbacks (pending until then). Outputs from
 * NSScreen; Cocoa global coordinates are bottom-left
 * origin, flipped here to the contract's top-left
 * space using the primary screen height. The file
 * dialog is NSOpenPanel/NSSavePanel runModal (modal
 * loop; call from the host loop thread, not render),
 * completion delivered as TOKUI_EV_FILE_DIALOG. */
static int cocoa_flip_y(NSRect rect) {
  NSArray<NSScreen *> *screens = [NSScreen screens];
  CGFloat primary_h =
      screens.count ? [screens[0] frame].size.height : 0;
  return (int)(primary_h -
               (rect.origin.y + rect.size.height));
}
/* cocoa_current_output: returns the cocoa current index output display. */
static int cocoa_current_output(void) {
  if (!g_win || ![g_win screen]) return -1;
  NSUInteger idx =
      [[NSScreen screens] indexOfObject:[g_win screen]];
  return idx == NSNotFound ? -1 : (int)idx;
}

/* tokui_host_capabilities: returns the host capability bits. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_capabilities(void) {
  return TOKUI_HOST_CAP_FULLSCREEN |
         TOKUI_HOST_CAP_OUTPUTS |
         TOKUI_HOST_CAP_FILE_DIALOG_OPEN |
         TOKUI_HOST_CAP_FILE_DIALOG_SAVE |
         TOKUI_HOST_CAP_PLACEMENT;
}

/* tokui_host_fullscreen_set: requests host full-screen on an output. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_fullscreen_set(int on, int output_id) {
  if (!g_win) return TOKUI_HOST_NOT_READY;
  NSArray<NSScreen *> *screens = [NSScreen screens];
  if (output_id >= (int)screens.count)
    return TOKUI_HOST_INVALID;
  int is_fs = ([g_win styleMask] &
               NSWindowStyleMaskFullScreen) != 0;
  int state = tokui_host_fullscreen_state();
  if (on && is_fs &&
      (output_id < 0 ||
       output_id == cocoa_current_output()))
    return TOKUI_HOST_OK;
  if (!on && !is_fs &&
      state != TOKUI_FS_PENDING_ENTER)
    return TOKUI_HOST_OK;
  if (on && output_id >= 0 &&
      output_id != cocoa_current_output() && !is_fs) {
    /* Fullscreen takes the window's screen: move the
     * window onto the requested screen first. */
    NSRect vf = [screens[output_id] visibleFrame];
    NSRect frame = [g_win frame];
    frame.origin.x = vf.origin.x;
    frame.origin.y = vf.origin.y + vf.size.height -
                     frame.size.height;
    [g_win setFrame:frame display:YES];
  }
  [g_win toggleFullScreen:nil];
  int pending =
      tokui_host_fullscreen_pending_state(state, on);
  if (tokui_v2_fs_set(pending,
                      on ? (output_id >= 0
                                ? output_id
                                : cocoa_current_output())
                         : -1)) {
    TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
    ev.type = TOKUI_EV_FULLSCREEN;
    ev.fullscreen_state = pending;
    ev.output_id = tokui_host_fullscreen_output();
    if (g_app) g_app->event(g_app->user, &ev);
  }
  return TOKUI_HOST_OK;
}

/* tokui_host_output_count: returns how many host outputs there are. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_output_count(void) {
  return (int)[NSScreen screens].count;
}
/* tokui_host_output_get: reads one host output description. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_output_get(int index,
                          TokuiHostOutput *out) {
  if (!out || index < 0) return TOKUI_HOST_INVALID;
  NSArray<NSScreen *> *screens = [NSScreen screens];
  if (index >= (int)screens.count)
    return TOKUI_HOST_INVALID;
  NSScreen *screen = screens[index];
  NSRect frame = [screen frame];
  NSRect work = [screen visibleFrame];
  memset(out, 0, sizeof *out);
  out->id = index;
  out->x = (int)frame.origin.x;
  out->y = cocoa_flip_y(frame);
  out->w = (int)frame.size.width;
  out->h = (int)frame.size.height;
  out->work_x = (int)work.origin.x;
  out->work_y = cocoa_flip_y(work);
  out->work_w = (int)work.size.width;
  out->work_h = (int)work.size.height;
  out->scale = [screen backingScaleFactor];
  if (out->scale <= 0) out->scale = 1;
  out->primary = index == 0 ? 1 : 0;
  out->current = index == cocoa_current_output() ? 1 : 0;
  if ([screen respondsToSelector:
          @selector(localizedName)]) {
    const char *name = [[screen localizedName] UTF8String];
    if (name) {
      size_t n = strlen(name);
      if (n >= sizeof out->name) n = sizeof out->name - 1;
      memcpy(out->name, name, n);
    }
  }
  return TOKUI_HOST_OK;
}
/* tokui_host_window_placement: reads the host window placement. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_window_placement(TokuiHostPlacement *out) {
  if (!out) return TOKUI_HOST_INVALID;
  if (!g_win) return TOKUI_HOST_NOT_READY;
  NSRect frame = [g_win frame];
  memset(out, 0, sizeof *out);
  out->x = (int)frame.origin.x;
  out->y = cocoa_flip_y(frame);
  out->w = (int)frame.size.width;
  out->h = (int)frame.size.height;
  out->has_position = 1;
  out->output_id = cocoa_current_output();
  out->scale = [g_win backingScaleFactor];
  if (out->scale <= 0) out->scale = 1;
  out->fullscreen =
      ([g_win styleMask] & NSWindowStyleMaskFullScreen)
          ? 1 : 0;
  return TOKUI_HOST_OK;
}

/* tokui_host_file_dialog: requests a native host file dialog. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_file_dialog(
    const TokuiHostFileDialogRequest *req,
    int *request_id_out) {
  int rc = tokui_v2_dialog_begin(req, request_id_out);
  if (rc != TOKUI_HOST_OK) return rc;
  int id = tokui_v2_dialog_id();
  int result = TOKUI_HOST_FAILED;
  @autoreleasepool {
    /* Extensions from the portable filters; "*" means
     * no restriction. allowedFileTypes is deprecated
     * in favour of UTType content types but remains
     * functional; it is the spelling that needs no
     * extra framework import. */
    NSMutableArray<NSString *> *exts =
        [NSMutableArray array];
    int unrestricted = 0;
    char ext[64];
    for (int i = 0;; i++) {
      long n = tokui_host_filter_ext_at(
          req->filters, i, ext, sizeof ext - 1);
      if (n < 0) break;
      if (n >= (long)sizeof ext) continue;
      ext[n] = '\0';
      if (strcmp(ext, "*") == 0) unrestricted = 1;
      else
        [exts addObject:
            [NSString stringWithUTF8String:ext]];
    }
    NSSavePanel *panel;
    if (req->kind == TOKUI_DIALOG_OPEN) {
      NSOpenPanel *open = [NSOpenPanel openPanel];
      open.canChooseFiles = YES;
      open.canChooseDirectories = NO;
      open.allowsMultipleSelection =
          req->multiple ? YES : NO;
      panel = open;
    } else {
      panel = [NSSavePanel savePanel];
      if (req->initial_name)
        panel.nameFieldStringValue =
            [NSString stringWithUTF8String:
                          req->initial_name];
    }
    if (!unrestricted && exts.count > 0)
      panel.allowedFileTypes = exts;
    if (req->title)
      panel.title =
          [NSString stringWithUTF8String:req->title];
    if (req->initial_dir)
      panel.directoryURL = [NSURL
          fileURLWithPath:
              [NSString stringWithUTF8String:
                            req->initial_dir]];
    NSModalResponse response = [panel runModal];
    if (response == NSModalResponseOK) {
      result = TOKUI_HOST_OK;
      if (req->kind == TOKUI_DIALOG_OPEN) {
        for (NSURL *url in [(NSOpenPanel *)panel URLs]) {
          const char *path = [[url path] UTF8String];
          if (!path ||
              tokui_v2_dialog_add_path(path) !=
                  TOKUI_HOST_OK)
            result = TOKUI_HOST_FAILED;
        }
      } else {
        const char *path =
            [[[panel URL] path] UTF8String];
        if (!path ||
            tokui_v2_dialog_add_path(path) !=
                TOKUI_HOST_OK)
          result = TOKUI_HOST_FAILED;
      }
    } else if (response == NSModalResponseCancel) {
      result = TOKUI_HOST_CANCELLED;
    }
  }
  result = tokui_v2_dialog_finish(result);
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_FILE_DIALOG;
  ev.dialog_request_id = id;
  ev.dialog_result = result;
  if (g_app) g_app->event(g_app->user, &ev);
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
