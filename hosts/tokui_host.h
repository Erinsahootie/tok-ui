/* tok-ui platform host layer -- one small interface every OS
 * implements so the same .tui app runs on Linux (Wayland),
 * Windows (Win32), macOS (Cocoa), and later Android/iOS.
 *
 * Model: the host owns the window and the event loop. The app
 * owns pixels: whenever the host needs a frame (first show,
 * resize, or after an event handler returns "dirty") it calls
 * app->render with an RGBA8 buffer (4 bytes/px, stride given,
 * top-left origin, alpha ignored by most hosts -- paint
 * opaque). Input arrives as TokuiHostEvent values; text input
 * is separate from key presses (IME/composition is the host's
 * job, the app only sees committed UTF-32 codepoints).
 *
 * Coordinates are logical points at scale 1.0; hosts with
 * HiDPI report scale in RESIZE and size the frame buffer in
 * device pixels (w*scale). The demo clamps to tokui caps
 * (1920x1200) -- a real app composites tiles past that.
 *
 * Clipboard is UTF-8 text only in stage 1. Cursor is a small
 * named set; hosts map to native cursors, unknown = arrow.
 *
 * Threading: single thread, host loop thread only, matching
 * libtokui's model. Errors are return codes, never exit.
 */
#ifndef TOKUI_HOST_H
#define TOKUI_HOST_H

#include <stdint.h>
#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef enum {
  TOKUI_EV_NONE = 0,
  TOKUI_EV_QUIT,        /* window close requested */
  TOKUI_EV_RESIZE,      /* w,h = new device px, scale */
  TOKUI_EV_POINTER_MOVE,
  TOKUI_EV_POINTER_DOWN,
  TOKUI_EV_POINTER_UP,
  TOKUI_EV_SCROLL,      /* dx,dy in logical points */
  TOKUI_EV_KEY_DOWN,    /* key = TOKUI_KEY_*, mods */
  TOKUI_EV_KEY_UP,
  TOKUI_EV_TEXT,        /* ch = committed UTF-32 */
  TOKUI_EV_TOUCH_DOWN,  /* touch_id distinguishes fingers */
  TOKUI_EV_TOUCH_MOVE,
  TOKUI_EV_TOUCH_UP,
  TOKUI_EV_FOCUS        /* focused = 1/0 */
} TokuiHostEventType;

typedef enum {
  TOKUI_KEY_NONE = 0,
  TOKUI_KEY_ESCAPE, TOKUI_KEY_ENTER, TOKUI_KEY_TAB,
  TOKUI_KEY_BACKSPACE, TOKUI_KEY_DELETE,
  TOKUI_KEY_LEFT, TOKUI_KEY_RIGHT, TOKUI_KEY_UP, TOKUI_KEY_DOWN,
  TOKUI_KEY_HOME, TOKUI_KEY_END, TOKUI_KEY_PAGE_UP, TOKUI_KEY_PAGE_DOWN,
  TOKUI_KEY_SPACE,
  TOKUI_KEY_A, TOKUI_KEY_B, TOKUI_KEY_C, TOKUI_KEY_D, TOKUI_KEY_E,
  TOKUI_KEY_F, TOKUI_KEY_G, TOKUI_KEY_H, TOKUI_KEY_I, TOKUI_KEY_J,
  TOKUI_KEY_K, TOKUI_KEY_L, TOKUI_KEY_M, TOKUI_KEY_N, TOKUI_KEY_O,
  TOKUI_KEY_P, TOKUI_KEY_Q, TOKUI_KEY_R, TOKUI_KEY_S, TOKUI_KEY_T,
  TOKUI_KEY_U, TOKUI_KEY_V, TOKUI_KEY_W, TOKUI_KEY_X, TOKUI_KEY_Y,
  TOKUI_KEY_Z,
  TOKUI_KEY_0, TOKUI_KEY_1, TOKUI_KEY_2, TOKUI_KEY_3, TOKUI_KEY_4,
  TOKUI_KEY_5, TOKUI_KEY_6, TOKUI_KEY_7, TOKUI_KEY_8, TOKUI_KEY_9,
  TOKUI_KEY_F1, TOKUI_KEY_F2, TOKUI_KEY_F3, TOKUI_KEY_F4,
  TOKUI_KEY_F5, TOKUI_KEY_F6, TOKUI_KEY_F7, TOKUI_KEY_F8,
  TOKUI_KEY_F9, TOKUI_KEY_F10, TOKUI_KEY_F11, TOKUI_KEY_F12
} TokuiHostKey;

enum {
  TOKUI_MOD_SHIFT = 1, TOKUI_MOD_CTRL = 2,
  TOKUI_MOD_ALT = 4,   TOKUI_MOD_SUPER = 8
};

typedef enum {
  TOKUI_CURSOR_ARROW = 0, TOKUI_CURSOR_TEXT, TOKUI_CURSOR_POINTER,
  TOKUI_CURSOR_RESIZE_NS, TOKUI_CURSOR_RESIZE_EW, TOKUI_CURSOR_WAIT
} TokuiHostCursor;

typedef struct {
  TokuiHostEventType type;
  int x, y;          /* pointer/touch, device px */
  int button;        /* 0 left, 1 right, 2 middle */
  int dx, dy;        /* scroll */
  TokuiHostKey key;
  int mods;
  uint32_t ch;       /* TEXT codepoint */
  int w, h;          /* RESIZE device px */
  double scale;      /* RESIZE: device px per point */
  int touch_id;
  int focused;
} TokuiHostEvent;

typedef struct {
  void *user;
  /* Paint RGBA8 into rgba (stride bytes/row), w x h device px.
   * Return 0 ok. Called on the host loop thread. */
  int (*render)(void *user, uint8_t *rgba, int w, int h, int stride);
  /* Handle one event. Return nonzero if a repaint is needed. */
  int (*event)(void *user, const TokuiHostEvent *ev);
} TokuiHostApp;

/* Run the window + loop until QUIT. Returns 0 on clean exit,
 * nonzero if the platform host could not start. Exactly one
 * host implementation is linked per binary. */
int tokui_host_run(const char *title, int w, int h,
                   TokuiHostApp *app);

/* Clipboard UTF-8. get returns bytes needed (copying min(cap)
 * bytes, no NUL added); set returns 0 ok. Stage-1 hosts may
 * return -1 where the platform needs a pasteboard dance the
 * demo does not drive yet -- callers must cope. */
long tokui_host_clipboard_get(char *buf, long cap);
int tokui_host_clipboard_set(const char *utf8, long len);

void tokui_host_set_cursor(TokuiHostCursor cursor);
void tokui_host_quit(void); /* ask the loop to exit */

/* ---- key translation (pure, unit-tested) ---- */
/* Windows virtual-key codes. */
static inline TokuiHostKey tokui_key_from_win32_vk(int vk) {
  if (vk >= 'A' && vk <= 'Z') return (TokuiHostKey)(TOKUI_KEY_A + vk - 'A');
  if (vk >= '0' && vk <= '9') return (TokuiHostKey)(TOKUI_KEY_0 + vk - '0');
  if (vk >= 0x70 && vk <= 0x7B) return (TokuiHostKey)(TOKUI_KEY_F1 + vk - 0x70);
  switch (vk) {
    case 0x1B: return TOKUI_KEY_ESCAPE;
    case 0x0D: return TOKUI_KEY_ENTER;
    case 0x09: return TOKUI_KEY_TAB;
    case 0x08: return TOKUI_KEY_BACKSPACE;
    case 0x2E: return TOKUI_KEY_DELETE;
    case 0x25: return TOKUI_KEY_LEFT;
    case 0x27: return TOKUI_KEY_RIGHT;
    case 0x26: return TOKUI_KEY_UP;
    case 0x28: return TOKUI_KEY_DOWN;
    case 0x24: return TOKUI_KEY_HOME;
    case 0x23: return TOKUI_KEY_END;
    case 0x21: return TOKUI_KEY_PAGE_UP;
    case 0x22: return TOKUI_KEY_PAGE_DOWN;
    case 0x20: return TOKUI_KEY_SPACE;
    default: return TOKUI_KEY_NONE;
  }
}

/* macOS virtual keycodes (kVK_*), layout-independent positions
 * for letters/digits follow the ANSI map. */
static inline TokuiHostKey tokui_key_from_macos_keycode(int code) {
  switch (code) {
    case 0: return TOKUI_KEY_A; case 1: return TOKUI_KEY_S;
    case 2: return TOKUI_KEY_D; case 3: return TOKUI_KEY_F;
    case 4: return TOKUI_KEY_H; case 5: return TOKUI_KEY_G;
    case 6: return TOKUI_KEY_Z; case 7: return TOKUI_KEY_X;
    case 8: return TOKUI_KEY_C; case 9: return TOKUI_KEY_V;
    case 11: return TOKUI_KEY_B; case 12: return TOKUI_KEY_Q;
    case 13: return TOKUI_KEY_W; case 14: return TOKUI_KEY_E;
    case 15: return TOKUI_KEY_R; case 16: return TOKUI_KEY_Y;
    case 17: return TOKUI_KEY_T; case 18: return TOKUI_KEY_1;
    case 19: return TOKUI_KEY_2; case 20: return TOKUI_KEY_3;
    case 21: return TOKUI_KEY_4; case 22: return TOKUI_KEY_6;
    case 23: return TOKUI_KEY_5; case 25: return TOKUI_KEY_9;
    case 26: return TOKUI_KEY_7; case 28: return TOKUI_KEY_8;
    case 29: return TOKUI_KEY_0; case 31: return TOKUI_KEY_O;
    case 32: return TOKUI_KEY_U; case 34: return TOKUI_KEY_I;
    case 35: return TOKUI_KEY_P; case 37: return TOKUI_KEY_L;
    case 38: return TOKUI_KEY_J; case 40: return TOKUI_KEY_K;
    case 45: return TOKUI_KEY_N; case 46: return TOKUI_KEY_M;
    case 36: case 76: return TOKUI_KEY_ENTER;
    case 48: return TOKUI_KEY_TAB;
    case 49: return TOKUI_KEY_SPACE;
    case 51: return TOKUI_KEY_BACKSPACE;
    case 53: return TOKUI_KEY_ESCAPE;
    case 117: return TOKUI_KEY_DELETE;
    case 123: return TOKUI_KEY_LEFT;
    case 124: return TOKUI_KEY_RIGHT;
    case 125: return TOKUI_KEY_DOWN;
    case 126: return TOKUI_KEY_UP;
    case 115: return TOKUI_KEY_HOME;
    case 119: return TOKUI_KEY_END;
    case 116: return TOKUI_KEY_PAGE_UP;
    case 121: return TOKUI_KEY_PAGE_DOWN;
    case 122: return TOKUI_KEY_F1; case 120: return TOKUI_KEY_F2;
    case 99: return TOKUI_KEY_F3; case 118: return TOKUI_KEY_F4;
    case 96: return TOKUI_KEY_F5; case 97: return TOKUI_KEY_F6;
    case 98: return TOKUI_KEY_F7; case 100: return TOKUI_KEY_F8;
    case 101: return TOKUI_KEY_F9; case 109: return TOKUI_KEY_F10;
    case 103: return TOKUI_KEY_F11; case 111: return TOKUI_KEY_F12;
    default: return TOKUI_KEY_NONE;
  }
}

/* XKB keysyms (Linux/Wayland; also X11). */
static inline TokuiHostKey tokui_key_from_xkb_keysym(uint32_t sym) {
  if (sym >= 'a' && sym <= 'z') return (TokuiHostKey)(TOKUI_KEY_A + sym - 'a');
  if (sym >= 'A' && sym <= 'Z') return (TokuiHostKey)(TOKUI_KEY_A + sym - 'A');
  if (sym >= '0' && sym <= '9') return (TokuiHostKey)(TOKUI_KEY_0 + sym - '0');
  if (sym >= 0xFFBE && sym <= 0xFFC9)
    return (TokuiHostKey)(TOKUI_KEY_F1 + sym - 0xFFBE);
  switch (sym) {
    case 0xFF1B: return TOKUI_KEY_ESCAPE;
    case 0xFF0D: case 0xFF8D: return TOKUI_KEY_ENTER;
    case 0xFF09: return TOKUI_KEY_TAB;
    case 0xFF08: return TOKUI_KEY_BACKSPACE;
    case 0xFFFF: return TOKUI_KEY_DELETE;
    case 0xFF51: return TOKUI_KEY_LEFT;
    case 0xFF53: return TOKUI_KEY_RIGHT;
    case 0xFF52: return TOKUI_KEY_UP;
    case 0xFF54: return TOKUI_KEY_DOWN;
    case 0xFF50: return TOKUI_KEY_HOME;
    case 0xFF57: return TOKUI_KEY_END;
    case 0xFF55: return TOKUI_KEY_PAGE_UP;
    case 0xFF56: return TOKUI_KEY_PAGE_DOWN;
    case 0x20: return TOKUI_KEY_SPACE;
    default: return TOKUI_KEY_NONE;
  }
}

#ifdef __cplusplus
}
#endif
#endif
