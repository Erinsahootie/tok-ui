/* tok-ui platform host layer -- one small interface every OS
 * implements so the same .tui app runs on Linux (Wayland),
 * Windows (Win32), macOS (Cocoa), Android (NDK NativeActivity)
 * and iPhone/iPadOS (UIKit).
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
  TOKUI_EV_FOCUS,       /* focused = 1/0 */
  /* Host contract v2 (additive; see the v2 section below
   * the cursor enum). FULLSCREEN: fullscreen_state +
   * output_id carry the host-confirmed state. OUTPUTS:
   * the output list changed; re-query count/get and the
   * placement. FILE_DIALOG: dialog_request_id +
   * dialog_result carry the completed request; paths are
   * read with tokui_host_file_dialog_result_path. */
  TOKUI_EV_FULLSCREEN,
  TOKUI_EV_OUTPUTS,
  TOKUI_EV_FILE_DIALOG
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
  /* Contract v2 fields (zero on v1 events). */
  int fullscreen_state;  /* TokuiHostFullscreenState */
  int output_id;         /* output concerned, -1 = none */
  int dialog_request_id; /* FILE_DIALOG request id */
  int dialog_result;     /* TokuiHostStatus result code */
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
/* tokui_host_clipboard_set: sets the host clipboard text. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_clipboard_set(const char *utf8, long len);

/* tokui_host_set_cursor: sets the named host cursor. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
void tokui_host_set_cursor(TokuiHostCursor cursor);
/* tokui_host_quit: asks the host event loop to quit. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
void tokui_host_quit(void); /* ask the loop to exit */
/* Window controls (the app's own titlebar buttons):
 * minimize / maximize-restore toggle. 0 accepted,
 * -1 unsupported on this host, -4 not ready. The
 * compositor/OS confirms via RESIZE/state events. */
int tokui_host_minimize(void);
/* tokui_host_maximize_toggle: toggles the host window between
 * maximised and restored. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_maximize_toggle(void);
/* Window ops from the app-icon menu: 1 focus, 2 move
 * (interactive, uses the last input serial), 3 bring
 * forward, 4 push back. 0 = requested, -1 = the
 * platform/compositor does not allow it (Wayland owns
 * focus and stacking; move is the one client request). */
int tokui_host_window_op(int op);

/* ---- host contract v2: fullscreen, outputs, dialogs ----
 * Additive over v1: a v1 app links unchanged. Every v2
 * call returns a plain status code; a host that cannot
 * do something returns TOKUI_HOST_UNSUPPORTED, never a
 * silent no-op and never a fake success. The same numeric
 * codes and state values are used by the core/runtime
 * seam (tu_host_* in tokui.tok, tokui_* in tokui.h) and
 * the Rust crate mirror, so a request can cross all three
 * layers without translation.
 *
 * Geometry is logical points in the platform's global
 * coordinate space where the platform exposes one
 * (Win32 virtual screen, Cocoa global space with the
 * origin flipped to top-left by the host, Wayland
 * wl_output geometry). Scale is device px per point.
 * Where a platform does not expose a fact (Wayland gives
 * clients no window position and no primary output), the
 * contract says so in the data (has_position = 0,
 * primary = 0 on every output) instead of inventing one.
 *
 * Fullscreen is a request, not a fact: set() returns OK
 * when the host accepted the request, the state reads
 * PENDING_ENTER/PENDING_EXIT until the platform confirms
 * (TOKUI_EV_FULLSCREEN), and the confirmed state is the
 * platform's truth -- a compositor refusal or a user exit
 * through the OS lands as WINDOWED. Hosts whose platform
 * applies the change synchronously may confirm before
 * set() returns. output_id -1 means the output the
 * window is currently on (or the primary/first output).
 *
 * The file dialog is asynchronous and single-flight: one
 * request at a time (a second returns BUSY), completion
 * arrives as TOKUI_EV_FILE_DIALOG, and result paths stay
 * readable until the next accepted request. Result codes
 * are OK (paths follow), CANCELLED (user dismissed; zero
 * paths -- not an error), UNSUPPORTED or FAILED. Filters
 * use one portable spelling on every host:
 * "Label|*.png;*.jpg|Text|*.txt" -- label/pattern pairs
 * separated by '|', patterns separated by ';', each
 * pattern "*.<ext>" or "*" for all files. NULL or empty
 * filters means all files. multiple is open-only; a save
 * request with multiple set is INVALID, as is a filter
 * string that does not parse. Paths are UTF-8. On
 * sandboxed platforms a returned path may be a
 * security-scoped location the app must open promptly
 * through the platform API; the contract does not hide
 * that. */
typedef enum {
  TOKUI_HOST_OK = 0,
  TOKUI_HOST_UNSUPPORTED = -1, /* platform/host cannot */
  TOKUI_HOST_INVALID = -2,     /* bad argument/request */
  TOKUI_HOST_BUSY = -3,        /* one already in flight */
  TOKUI_HOST_NOT_READY = -4,   /* no window/output yet */
  TOKUI_HOST_FAILED = -5,      /* platform call failed */
  TOKUI_HOST_CANCELLED = -6    /* dialog: user dismissed */
} TokuiHostStatus;

enum {
  TOKUI_HOST_CAP_FULLSCREEN = 1,
  TOKUI_HOST_CAP_OUTPUTS = 2,
  TOKUI_HOST_CAP_FILE_DIALOG_OPEN = 4,
  TOKUI_HOST_CAP_FILE_DIALOG_SAVE = 8,
  TOKUI_HOST_CAP_PLACEMENT = 16
};

typedef enum {
  TOKUI_FS_WINDOWED = 0,
  TOKUI_FS_FULLSCREEN = 1,
  TOKUI_FS_PENDING_ENTER = 2,
  TOKUI_FS_PENDING_EXIT = 3
} TokuiHostFullscreenState;

#define TOKUI_HOST_MAX_OUTPUTS 16
#define TOKUI_HOST_MAX_DIALOG_PATHS 64

typedef struct {
  int id;            /* stable while listed; -1 invalid */
  int x, y, w, h;    /* logical bounds, global space */
  int work_x, work_y, work_w, work_h; /* usable area;
                       equals bounds where unknown */
  double scale;      /* device px per logical point */
  int primary;       /* 1 primary, 0 not/unknown */
  int current;       /* 1 window is on this output */
  char name[64];     /* UTF-8, NUL-terminated, may be "" */
} TokuiHostOutput;

typedef struct {
  int x, y, w, h;    /* logical; x/y valid iff
                        has_position */
  int has_position;  /* platform exposes position */
  int output_id;     /* output the window is on, -1
                        unknown/none */
  double scale;      /* device px per point */
  int fullscreen;    /* confirmed fullscreen 1/0 */
} TokuiHostPlacement;

typedef enum {
  TOKUI_DIALOG_OPEN = 0,
  TOKUI_DIALOG_SAVE = 1
} TokuiHostDialogKind;

typedef struct {
  TokuiHostDialogKind kind;
  int multiple;           /* open only */
  const char *title;      /* UTF-8 or NULL */
  const char *initial_dir;  /* UTF-8 path or NULL */
  const char *initial_name; /* save file name or NULL */
  const char *filters;    /* portable spelling, above */
} TokuiHostFileDialogRequest;

/* Capability bitmask (TOKUI_HOST_CAP_*). A capability
 * bit means the host implements the call; the call can
 * still return NOT_READY before the window exists. */
int tokui_host_capabilities(void);
/* tokui_host_fullscreen_set: requests host full-screen on an output. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_fullscreen_set(int on, int output_id);
/* tokui_host_fullscreen_state: returns the confirmed host full-screen
 * state. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_fullscreen_state(void);
/* tokui_host_fullscreen_output: returns the output the host window is
 * full-screen on. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_fullscreen_output(void);
/* tokui_host_output_count: returns how many host outputs there are. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_output_count(void);
/* tokui_host_output_get: reads one host output description. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_output_get(int index, TokuiHostOutput *out);
/* tokui_host_window_placement: reads the host window placement. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_window_placement(TokuiHostPlacement *out);
/* tokui_host_file_dialog: requests a native host file dialog. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_file_dialog(
    const TokuiHostFileDialogRequest *req,
    int *request_id_out);
/* Last dialog outcome: NOT_READY before any request,
 * BUSY while one is in flight, otherwise its result. */
int tokui_host_file_dialog_result_code(void);
/* tokui_host_file_dialog_result_count: returns how many paths the file
 * dialog chose. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_file_dialog_result_count(void);
/* Bytes needed for path index (copying min(cap), no NUL
 * added, like clipboard get); -1 for a bad index. */
long tokui_host_file_dialog_result_path(int index,
                                        char *buf,
                                        long cap);

/* ---- contract v2 pure helpers (unit-tested) ---- */
/* State after an accepted request, before confirmation:
 * already there (or already heading there) keeps the
 * state; a reversal replaces the pending direction. */
static inline int tokui_host_fullscreen_pending_state(
    int state, int on) {
  if (on)
    return state == TOKUI_FS_FULLSCREEN ||
                   state == TOKUI_FS_PENDING_ENTER
               ? state
               : TOKUI_FS_PENDING_ENTER;
  return state == TOKUI_FS_WINDOWED ||
                 state == TOKUI_FS_PENDING_EXIT
             ? state
             : TOKUI_FS_PENDING_EXIT;
}
/* tokui_host_output_contains: returns the host output display
 * contains. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
static inline int tokui_host_output_contains(
    const TokuiHostOutput *out, int x, int y) {
  return out && x >= out->x && y >= out->y &&
         x < out->x + out->w && y < out->y + out->h;
}
/* Index of the output with the largest overlap area
 * with the rect (ties: lowest index), -1 for no
 * overlap. This is the placement rule: a window belongs
 * to the output it mostly covers. */
static inline int tokui_host_pick_output(
    const TokuiHostOutput *outs, int n,
    int x, int y, int w, int h) {
  int best = -1;
  long best_area = 0;
  if (!outs || w <= 0 || h <= 0) return -1;
  for (int i = 0; i < n; i++) {
    int x0 = x > outs[i].x ? x : outs[i].x;
    int y0 = y > outs[i].y ? y : outs[i].y;
    int x1 = x + w < outs[i].x + outs[i].w
                 ? x + w : outs[i].x + outs[i].w;
    int y1 = y + h < outs[i].y + outs[i].h
                 ? y + h : outs[i].y + outs[i].h;
    if (x1 <= x0 || y1 <= y0) continue;
    long area = (long)(x1 - x0) * (long)(y1 - y0);
    if (area > best_area) { best_area = area; best = i; }
  }
  return best;
}
/* Logical points for a device-pixel size at a scale in
 * thousandths (1250 = 1.25), rounded to nearest; 0 for
 * non-positive input. */
static inline int tokui_host_logical_size(int device_px,
                                          int scale_milli) {
  if (device_px <= 0 || scale_milli <= 0) return 0;
  return (int)(((long)device_px * 1000 +
                scale_milli / 2) / scale_milli);
}
/* Filter spelling check: 1 valid (NULL/empty = all
 * files), 0 invalid. Pairs must be complete, labels
 * non-empty, patterns "*.<ext>" or "*". */
static inline int tokui_host_filter_validate(
    const char *filters) {
  if (!filters || !filters[0]) return 1;
  const char *p = filters;
  for (;;) {
    const char *bar = p;
    while (*bar && *bar != '|') bar++;
    if (bar == p || !*bar) return 0; /* empty label */
    p = bar + 1;
    if (!*p || *p == '|') return 0;  /* empty patterns */
    for (;;) {
      if (*p != '*') return 0;
      p++;
      if (*p == '.') {
        p++;
        if (!((*p >= 'a' && *p <= 'z') ||
              (*p >= 'A' && *p <= 'Z') ||
              (*p >= '0' && *p <= '9')))
          return 0;
        while ((*p >= 'a' && *p <= 'z') ||
               (*p >= 'A' && *p <= 'Z') ||
               (*p >= '0' && *p <= '9') ||
               *p == '-' || *p == '_' || *p == '+')
          p++;
      }
      if (*p == ';') { p++; continue; }
      break;
    }
    if (!*p) return 1;
    if (*p != '|') return 0;
    p++;
    if (!*p) return 0; /* trailing separator */
  }
}
/* Extension index i across all filter groups, without
 * "*." ("*" itself for all-files): bytes needed, copying
 * min(cap) with no NUL; -1 when there is no such index
 * or the filters are invalid. Hosts whose dialog API
 * takes extensions (Cocoa, iOS) build their list here. */
static inline long tokui_host_filter_ext_at(
    const char *filters, int index, char *buf, long cap) {
  if (!tokui_host_filter_validate(filters) || index < 0)
    return -1;
  if (!filters || !filters[0]) {
    if (index != 0) return -1;
    if (buf && cap > 0) buf[0] = '*';
    return 1;
  }
  const char *p = filters;
  int seen = 0;
  for (;;) {
    while (*p && *p != '|') p++; /* label */
    p++;                          /* patterns */
    for (;;) {
      p++; /* '*' */
      const char *ext = p;
      long len;
      if (*p == '.') {
        ext = ++p;
        while (*p && *p != ';' && *p != '|') p++;
        len = p - ext;
      } else {
        ext = "*";
        len = 1;
      }
      if (seen == index) {
        if (buf && cap > 0) {
          long n = cap < len ? cap : len;
          for (long k = 0; k < n; k++) buf[k] = ext[k];
        }
        return len;
      }
      seen++;
      if (*p == ';') { p++; continue; }
      break;
    }
    if (!*p) return -1;
    p++; /* next label */
  }
}
/* Request validation shared by every host and the core
 * seam: OK or INVALID, before capability/busy checks. */
static inline int tokui_host_dialog_validate(
    const TokuiHostFileDialogRequest *req) {
  if (!req) return TOKUI_HOST_INVALID;
  if (req->kind != TOKUI_DIALOG_OPEN &&
      req->kind != TOKUI_DIALOG_SAVE)
    return TOKUI_HOST_INVALID;
  if (req->multiple && req->kind == TOKUI_DIALOG_SAVE)
    return TOKUI_HOST_INVALID;
  if (!tokui_host_filter_validate(req->filters))
    return TOKUI_HOST_INVALID;
  return TOKUI_HOST_OK;
}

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

/* Android AKEYCODE_* (android/keycodes.h). BACK maps to
 * ESCAPE: the contract has no BACK, and "leave this screen"
 * is what apps already do on Escape. DPAD centre = ENTER.
 * Numpad digits fold onto the digit row. */
static inline TokuiHostKey tokui_key_from_android_keycode(int code) {
  if (code >= 29 && code <= 54)   /* AKEYCODE_A..Z */
    return (TokuiHostKey)(TOKUI_KEY_A + code - 29);
  if (code >= 7 && code <= 16)    /* AKEYCODE_0..9 */
    return (TokuiHostKey)(TOKUI_KEY_0 + code - 7);
  if (code >= 144 && code <= 153) /* AKEYCODE_NUMPAD_0..9 */
    return (TokuiHostKey)(TOKUI_KEY_0 + code - 144);
  if (code >= 131 && code <= 142) /* AKEYCODE_F1..F12 */
    return (TokuiHostKey)(TOKUI_KEY_F1 + code - 131);
  switch (code) {
    case 4:   /* BACK */
    case 111: return TOKUI_KEY_ESCAPE;
    case 66:  /* ENTER */
    case 160: /* NUMPAD_ENTER */
    case 23:  return TOKUI_KEY_ENTER;   /* DPAD_CENTER */
    case 61:  return TOKUI_KEY_TAB;
    case 67:  return TOKUI_KEY_BACKSPACE; /* DEL */
    case 112: return TOKUI_KEY_DELETE;    /* FORWARD_DEL */
    case 21:  return TOKUI_KEY_LEFT;      /* DPAD_LEFT */
    case 22:  return TOKUI_KEY_RIGHT;
    case 19:  return TOKUI_KEY_UP;
    case 20:  return TOKUI_KEY_DOWN;
    case 122: return TOKUI_KEY_HOME;      /* MOVE_HOME */
    case 123: return TOKUI_KEY_END;       /* MOVE_END */
    case 92:  return TOKUI_KEY_PAGE_UP;
    case 93:  return TOKUI_KEY_PAGE_DOWN;
    case 62:  return TOKUI_KEY_SPACE;
    default:  return TOKUI_KEY_NONE;
  }
}

/* Android AMETA_* meta state -> TOKUI_MOD_*. */
static inline int tokui_mods_from_android_meta(int meta) {
  int m = 0;
  if (meta & 0x01)    m |= TOKUI_MOD_SHIFT; /* AMETA_SHIFT_ON */
  if (meta & 0x1000)  m |= TOKUI_MOD_CTRL;  /* AMETA_CTRL_ON */
  if (meta & 0x02)    m |= TOKUI_MOD_ALT;   /* AMETA_ALT_ON */
  if (meta & 0x10000) m |= TOKUI_MOD_SUPER; /* AMETA_META_ON */
  return m;
}

/* Printable ASCII for a hardware key press, 0 = none. The NDK
 * exposes no unicode char for key events and NativeActivity
 * has no InputConnection, so stage 1 synthesises TEXT only
 * for hardware keyboards; soft-keyboard committed text needs
 * a Java InputConnection shim (stage 2). Shift follows the
 * US layout, matching the macOS ANSI assumption above. */
static inline uint32_t tokui_text_from_android_keycode(int code,
                                                       int mods) {
  int shift = (mods & TOKUI_MOD_SHIFT) != 0;
  if (mods & (TOKUI_MOD_CTRL | TOKUI_MOD_ALT | TOKUI_MOD_SUPER))
    return 0;
  if (code >= 29 && code <= 54)
    return (uint32_t)((shift ? 'A' : 'a') + code - 29);
  if (code >= 7 && code <= 16) {
    static const char shifted[] = ")!@#$%^&*(";
    return (uint32_t)(shift ? shifted[code - 7] : '0' + code - 7);
  }
  if (code >= 144 && code <= 153) return (uint32_t)('0' + code - 144);
  switch (code) {
    case 62: return ' ';
    case 55: return shift ? '<' : ',';
    case 56: return shift ? '>' : '.';
    case 68: return shift ? '~' : '`';
    case 69: return shift ? '_' : '-';
    case 70: return shift ? '+' : '=';
    case 71: return shift ? '{' : '[';
    case 72: return shift ? '}' : ']';
    case 73: return shift ? '|' : '\\';
    case 74: return shift ? ':' : ';';
    case 75: return shift ? '"' : '\'';
    case 76: return shift ? '?' : '/';
    case 77: return '@';
    case 81: return '+';
    case 154: return '/';  /* NUMPAD_DIVIDE */
    case 155: return '*';  /* NUMPAD_MULTIPLY */
    case 156: return '-';  /* NUMPAD_SUBTRACT */
    case 157: return '+';  /* NUMPAD_ADD */
    case 158: return '.';  /* NUMPAD_DOT */
    case 159: return ',';  /* NUMPAD_COMMA */
    default: return 0;
  }
}

/* iOS hardware-keyboard key codes: UIKey.keyCode is a USB HID
 * usage (keyboard page 0x07), layout-independent positions.
 * Letters/digits follow the HID order, not the printed cap. */
static inline TokuiHostKey tokui_key_from_ios_hid_usage(int usage) {
  if (usage >= 4 && usage <= 29)    /* a..z */
    return (TokuiHostKey)(TOKUI_KEY_A + usage - 4);
  if (usage >= 30 && usage <= 38)   /* 1..9 */
    return (TokuiHostKey)(TOKUI_KEY_1 + usage - 30);
  if (usage >= 58 && usage <= 69)   /* F1..F12 */
    return (TokuiHostKey)(TOKUI_KEY_F1 + usage - 58);
  switch (usage) {
    case 39: return TOKUI_KEY_0;
    case 40: return TOKUI_KEY_ENTER;      /* Return */
    case 41: return TOKUI_KEY_ESCAPE;
    case 42: return TOKUI_KEY_BACKSPACE;  /* Delete (backwards) */
    case 43: return TOKUI_KEY_TAB;
    case 44: return TOKUI_KEY_SPACE;
    /* 73 Insert: contract has no code, stays NONE. */
    case 74: return TOKUI_KEY_HOME;
    case 75: return TOKUI_KEY_PAGE_UP;
    case 76: return TOKUI_KEY_DELETE;     /* Delete Forward */
    case 77: return TOKUI_KEY_END;
    case 78: return TOKUI_KEY_PAGE_DOWN;
    case 79: return TOKUI_KEY_RIGHT;
    case 80: return TOKUI_KEY_LEFT;
    case 81: return TOKUI_KEY_DOWN;
    case 82: return TOKUI_KEY_UP;
    case 88: return TOKUI_KEY_ENTER;      /* keypad Enter */
    default: return TOKUI_KEY_NONE;
  }
}

/* iOS UIKeyModifierFlags -> TOKUI_MOD_*. Command is SUPER,
 * Option is ALT, matching the macOS host. */
static inline int tokui_mods_from_ios_modifier_flags(long flags) {
  int m = 0;
  if (flags & (1L << 17)) m |= TOKUI_MOD_SHIFT; /* Shift */
  if (flags & (1L << 18)) m |= TOKUI_MOD_CTRL;  /* Control */
  if (flags & (1L << 19)) m |= TOKUI_MOD_ALT;   /* Alternate */
  if (flags & (1L << 20)) m |= TOKUI_MOD_SUPER; /* Command */
  return m;
}

/* ---- UTF-8 <-> UTF-16 (pure, unit-tested) ----
 * For hosts whose clipboard is UTF-16 (Android JNI, Windows).
 * Each returns the units/bytes needed, copying min(cap);
 * out may be NULL to size first. utf16_from_utf8 returns -1
 * on invalid UTF-8 (overlong, surrogate, > U+10FFFF, cut
 * short). utf8_from_utf16 replaces unpaired surrogates with
 * U+FFFD, like every platform converter. No NUL added. */
static inline long tokui_utf16_from_utf8(const char *utf8, long len,
                                         uint16_t *out, long cap) {
  long i = 0, n = 0;
  while (i < len) {
    unsigned char c = (unsigned char)utf8[i];
    uint32_t cp; int extra;
    if (c < 0x80) { cp = c; extra = 0; }
    else if (c >= 0xC2 && c <= 0xDF) { cp = c & 0x1F; extra = 1; }
    else if (c >= 0xE0 && c <= 0xEF) { cp = c & 0x0F; extra = 2; }
    else if (c >= 0xF0 && c <= 0xF4) { cp = c & 0x07; extra = 3; }
    else return -1;
    if (i + extra >= len && extra > 0) return -1;
    for (int k = 1; k <= extra; k++) {
      unsigned char cc = (unsigned char)utf8[i + k];
      if ((cc & 0xC0) != 0x80) return -1;
      cp = (cp << 6) | (cc & 0x3F);
    }
    if ((extra == 2 && cp < 0x800) || (extra == 3 && cp < 0x10000) ||
        cp > 0x10FFFF || (cp >= 0xD800 && cp <= 0xDFFF))
      return -1;
    i += extra + 1;
    if (cp < 0x10000) {
      if (out && n < cap) out[n] = (uint16_t)cp;
      n++;
    } else {
      cp -= 0x10000;
      if (out && n < cap) out[n] = (uint16_t)(0xD800 + (cp >> 10));
      if (out && n + 1 < cap)
        out[n + 1] = (uint16_t)(0xDC00 + (cp & 0x3FF));
      n += 2;
    }
  }
  return n;
}

/* tokui_utf8_from_utf16: returns the utf8 from utf16. */
static inline long tokui_utf8_from_utf16(const uint16_t *in, long len,
                                         char *out, long cap) {
  long i = 0, n = 0;
  while (i < len) {
    uint32_t cp = in[i++];
    if (cp >= 0xD800 && cp <= 0xDBFF) {
      if (i < len && in[i] >= 0xDC00 && in[i] <= 0xDFFF) {
        cp = 0x10000 + ((cp - 0xD800) << 10) + (in[i++] - 0xDC00);
      } else cp = 0xFFFD;
    } else if (cp >= 0xDC00 && cp <= 0xDFFF) cp = 0xFFFD;
    char tmp[4]; int bytes;
    if (cp < 0x80) { tmp[0] = (char)cp; bytes = 1; }
    else if (cp < 0x800) {
      tmp[0] = (char)(0xC0 | (cp >> 6));
      tmp[1] = (char)(0x80 | (cp & 0x3F)); bytes = 2;
    } else if (cp < 0x10000) {
      tmp[0] = (char)(0xE0 | (cp >> 12));
      tmp[1] = (char)(0x80 | ((cp >> 6) & 0x3F));
      tmp[2] = (char)(0x80 | (cp & 0x3F)); bytes = 3;
    } else {
      tmp[0] = (char)(0xF0 | (cp >> 18));
      tmp[1] = (char)(0x80 | ((cp >> 12) & 0x3F));
      tmp[2] = (char)(0x80 | ((cp >> 6) & 0x3F));
      tmp[3] = (char)(0x80 | (cp & 0x3F)); bytes = 4;
    }
    for (int k = 0; k < bytes; k++) {
      if (out && n < cap) out[n] = tmp[k];
      n++;
    }
  }
  return n;
}

/* ---- Wayland host helpers (pure, unit-tested) ----
 * Decision logic for linux_wayland.c kept header-pure so it
 * is testable without a compositor: cursor theme names to
 * try in order, clipboard MIME preference, integer output
 * scaling, and key-repeat timing from wl_keyboard
 * repeat_info (rate = repeats/second, delay = ms before
 * the first repeat; rate 0 disables repeat). */
static inline const char *tokui_cursor_wayland_name(
    TokuiHostCursor cursor, int index) {
  static const char *const arrow[] = {
    "default", "left_ptr", "arrow", NULL};
  static const char *const text[] = {
    "text", "xterm", "ibeam", NULL};
  static const char *const pointer[] = {
    "pointer", "hand2", "hand1", NULL};
  static const char *const resize_ns[] = {
    "ns-resize", "size_ver", "n-resize", "s-resize", NULL};
  static const char *const resize_ew[] = {
    "ew-resize", "size_hor", "e-resize", "w-resize", NULL};
  static const char *const wait[] = {
    "wait", "watch", "progress", NULL};
  const char *const *names = arrow;
  switch (cursor) {
    case TOKUI_CURSOR_TEXT: names = text; break;
    case TOKUI_CURSOR_POINTER: names = pointer; break;
    case TOKUI_CURSOR_RESIZE_NS: names = resize_ns; break;
    case TOKUI_CURSOR_RESIZE_EW: names = resize_ew; break;
    case TOKUI_CURSOR_WAIT: names = wait; break;
    default: names = arrow; break;
  }
  if (index < 0) return NULL;
  for (int i = 0; i < index; i++)
    if (!names[i]) return NULL;
  return names[index];
}

/* Lower is better; -1 = not a text type this host accepts. */
static inline int tokui_clipboard_mime_rank(const char *mime) {
  if (!mime) return -1;
  /* strcmp-free exact match: header stays dependency-light. */
  const char *const want[] = {
    "text/plain;charset=utf-8", "text/plain;charset=UTF-8",
    "UTF8_STRING", "text/plain", "STRING", "TEXT", NULL};
  for (int i = 0; want[i]; i++) {
    const char *a = mime, *b = want[i];
    while (*a && *a == *b) { a++; b++; }
    if (*a == '\0' && *b == '\0') return i;
  }
  return -1;
}

/* Device px for a logical size at an integer output scale.
 * Scale is clamped to 1..4 (wl_output scale is a small
 * positive integer; anything else is a compositor bug and
 * must not size a buffer). Returns 0 for non-positive size. */
static inline int tokui_scaled_size(int logical, int scale) {
  if (logical <= 0) return 0;
  if (scale < 1) scale = 1;
  if (scale > 4) scale = 4;
  return logical * scale;
}
/* tokui_clamp_scale: clamps the scale. */
static inline int tokui_clamp_scale(int scale) {
  return scale < 1 ? 1 : (scale > 4 ? 4 : scale);
}

/* Milliseconds between repeats; 0 = repeat disabled.
 * Rate is clamped to 1..100/s so a bogus repeat_info
 * cannot spin the event loop. */
static inline int tokui_repeat_interval_ms(int rate) {
  if (rate <= 0) return 0;
  if (rate > 100) rate = 100;
  return 1000 / rate;
}
/* tokui_repeat_delay_ms: returns the repeat delay ms. */
static inline int tokui_repeat_delay_ms(int rate, int delay) {
  if (rate <= 0) return 0;
  if (delay < 0) delay = 0;
  if (delay > 5000) delay = 5000;
  return delay;
}

#ifdef __APPLE__
#include <TargetConditionals.h>
#if TARGET_OS_IOS
/* iOS/iPadOS-only extras (ios_uikit.m). UIKit owns main() and
 * the loop: the host provides main(), the app provides
 * tokui_ios_entry(), called once from the app delegate after
 * the window exists. The entry calls tokui_host_run(), which
 * registers the app, attaches the view and RETURNS -- unlike
 * the desktop/Android hosts it does not block until quit
 * (blocking inside didFinishLaunching would trip the launch
 * watchdog, and iOS apps do not quit themselves anyway).
 * Consequences apps must honour: TokuiHostApp and its user
 * pointer must outlive tokui_host_run (keep them static or
 * heap-owned), title/initial w/h are advisory (the screen
 * decides, size arrives as RESIZE), and tokui_host_quit()
 * only delivers TOKUI_EV_QUIT so the app can save state --
 * it does not terminate the process. RESIZE may repeat with
 * the same w/h when only the safe area or software-keyboard
 * height changed; re-query the two getters below then. */
int tokui_ios_entry(void);
/* tokui_host_ios_show_keyboard: returns the host ios show keyboard. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
void tokui_host_ios_show_keyboard(int show);
/* Safe-area insets (notch/home indicator) in device px. */
void tokui_host_ios_safe_area_insets(int *left, int *top,
                                     int *right, int *bottom);
/* Software-keyboard height in device px, 0 when hidden. The
 * window does not resize for the keyboard; apps inset. */
int tokui_host_ios_keyboard_height(void);
#endif
#endif

#ifdef __ANDROID__
/* Android-only extras (android_ndk.c). The app entry point is
 * tokui_android_entry(), called on the host thread from
 * ANativeActivity_onCreate; it sets up its TokuiHostApp and
 * calls tokui_host_run(), which blocks until quit/destroy.
 * Title and initial w/h are advisory: the window is the
 * activity surface, size arrives as RESIZE. */
int tokui_android_entry(void);
/* tokui_host_android_show_keyboard: shows or hides the Android soft
 * keyboard. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
void tokui_host_android_show_keyboard(int show);
#endif

#ifdef __cplusplus
}
#endif
#endif
