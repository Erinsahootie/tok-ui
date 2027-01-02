/* tok-ui Windows host (Win32). Stage 1.
 *
 * Window + StretchDIBits blit of the app RGBA frame (converted
 * to BGRA top-down DIB), pointer/wheel/key/text (WM_CHAR gives
 * committed UTF-16 -> UTF-32, surrogate pairs joined),
 * clipboard CF_UNICODETEXT, named cursors, DPI scale via
 * GetDpiForWindow where available.
 *
 * Build (MSVC):  cl /O2 host_demo.c windows_win32.c tokui_lib.obj
 *                  user32.lib gdi32.lib comdlg32.lib
 * Build (clang cross from Linux, needs mingw sysroot):
 *   clang --target=x86_64-windows-gnu host_demo.c \
 *     windows_win32.c tokui_lib.s -o tokui-demo.exe \
 *     -luser32 -lgdi32
 * tokui_lib.s comes from: tokc tokui_lib.tok --lib
 *   --target x86_64-windows
 * tokui.h tokui_i64 is int64_t (not long: Windows LLP64 long
 * is 32-bit, Tok i64 and the addresses crossing the ABI are
 * 64-bit).
 */
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <commdlg.h>
#include <stdlib.h>
#include <string.h>
#include <wchar.h>
#include "tokui_host.h"
#include "host_v2_common.h"

static TokuiHostApp *g_app;
static HWND g_hwnd;
static int g_w, g_h;
static uint8_t *g_frame;      /* BGRA for DIB */
static int g_dirty = 1;
static TokuiHostCursor g_cursor = TOKUI_CURSOR_ARROW;
static unsigned g_high_surrogate;

/* mods_now: returns the current modifier-key mask. */
static int mods_now(void) {
  int m = 0;
  if (GetKeyState(VK_SHIFT) & 0x8000) m |= TOKUI_MOD_SHIFT;
  if (GetKeyState(VK_CONTROL) & 0x8000) m |= TOKUI_MOD_CTRL;
  if (GetKeyState(VK_MENU) & 0x8000) m |= TOKUI_MOD_ALT;
  if ((GetKeyState(VK_LWIN) | GetKeyState(VK_RWIN)) & 0x8000)
    m |= TOKUI_MOD_SUPER;
  return m;
}

/* send_event: sends one host event to the application. */
/* UI: host seam — window events and frame rendering. */
static void send_event(TokuiHostEvent *ev) {
  if (g_app && g_app->event(g_app->user, ev)) g_dirty = 1;
}

/* Contract v2 helpers (defined with the v2 section). */
static double window_scale(HWND hwnd);
/* current_output_id: returns the id of the output the window is on. */
static int current_output_id(void);

/* paint: paints the application frame into the window. */
static void paint(HWND hwnd) {
  PAINTSTRUCT ps;
  HDC dc = BeginPaint(hwnd, &ps);
  if (g_dirty && g_w > 0 && g_h > 0) {
    uint8_t *rgba = (uint8_t *)malloc((size_t)g_w * g_h * 4);
    if (rgba) {
      if (g_app->render(g_app->user, rgba, g_w, g_h, g_w * 4) == 0) {
        free(g_frame);
        g_frame = (uint8_t *)malloc((size_t)g_w * g_h * 4);
        if (g_frame) {
          for (long i = 0; i < (long)g_w * g_h; i++) {
            g_frame[i * 4 + 0] = rgba[i * 4 + 2];
            g_frame[i * 4 + 1] = rgba[i * 4 + 1];
            g_frame[i * 4 + 2] = rgba[i * 4 + 0];
            g_frame[i * 4 + 3] = 0xFF;
          }
        }
      }
      free(rgba);
    }
    g_dirty = 0;
  }
  if (g_frame && g_w > 0 && g_h > 0) {
    BITMAPINFO bmi;
    memset(&bmi, 0, sizeof bmi);
    bmi.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
    bmi.bmiHeader.biWidth = g_w;
    bmi.bmiHeader.biHeight = -g_h; /* top-down */
    bmi.bmiHeader.biPlanes = 1;
    bmi.bmiHeader.biBitCount = 32;
    bmi.bmiHeader.biCompression = BI_RGB;
    StretchDIBits(dc, 0, 0, g_w, g_h, 0, 0, g_w, g_h, g_frame,
                  &bmi, DIB_RGB_COLORS, SRCCOPY);
  }
  EndPaint(hwnd, &ps);
}

/* wnd_proc: window procedure: routes Win32 messages to host events. */
static LRESULT CALLBACK wnd_proc(HWND hwnd, UINT msg,
                                 WPARAM wp, LPARAM lp) {
  TokuiHostEvent ev;
  memset(&ev, 0, sizeof ev);
  ev.scale = window_scale(hwnd);
  switch (msg) {
    case WM_PAINT: paint(hwnd); return 0;
    case WM_ERASEBKGND: return 1;
    case WM_SIZE: {
      g_w = LOWORD(lp); g_h = HIWORD(lp);
      ev.type = TOKUI_EV_RESIZE; ev.w = g_w; ev.h = g_h;
      send_event(&ev);
      g_dirty = 1;
      InvalidateRect(hwnd, NULL, FALSE);
      return 0;
    }
    case WM_CLOSE: {
      ev.type = TOKUI_EV_QUIT; send_event(&ev);
      DestroyWindow(hwnd);
      return 0;
    }
    case WM_DESTROY: PostQuitMessage(0); return 0;
    case WM_MOUSEMOVE:
      ev.type = TOKUI_EV_POINTER_MOVE;
      ev.x = (short)LOWORD(lp); ev.y = (short)HIWORD(lp);
      send_event(&ev); return 0;
    case WM_LBUTTONDOWN: case WM_RBUTTONDOWN: case WM_MBUTTONDOWN:
      ev.type = TOKUI_EV_POINTER_DOWN;
      ev.button = msg == WM_LBUTTONDOWN ? 0 :
                  msg == WM_RBUTTONDOWN ? 1 : 2;
      ev.x = (short)LOWORD(lp); ev.y = (short)HIWORD(lp);
      SetCapture(hwnd);
      send_event(&ev); break;
    case WM_LBUTTONUP: case WM_RBUTTONUP: case WM_MBUTTONUP:
      ev.type = TOKUI_EV_POINTER_UP;
      ev.button = msg == WM_LBUTTONUP ? 0 :
                  msg == WM_RBUTTONUP ? 1 : 2;
      ev.x = (short)LOWORD(lp); ev.y = (short)HIWORD(lp);
      ReleaseCapture();
      send_event(&ev); break;
    case WM_MOUSEWHEEL:
      ev.type = TOKUI_EV_SCROLL;
      ev.dy = -GET_WHEEL_DELTA_WPARAM(wp) / 4;
      ev.x = (short)LOWORD(lp); ev.y = (short)HIWORD(lp);
      send_event(&ev); break;
    case WM_KEYDOWN: case WM_SYSKEYDOWN:
      ev.type = TOKUI_EV_KEY_DOWN;
      ev.key = tokui_key_from_win32_vk((int)wp);
      ev.mods = mods_now();
      send_event(&ev); break;
    case WM_KEYUP: case WM_SYSKEYUP:
      ev.type = TOKUI_EV_KEY_UP;
      ev.key = tokui_key_from_win32_vk((int)wp);
      ev.mods = mods_now();
      send_event(&ev); break;
    case WM_CHAR: {
      unsigned c = (unsigned)wp;
      if (c >= 0xD800 && c <= 0xDBFF) { g_high_surrogate = c; return 0; }
      ev.type = TOKUI_EV_TEXT;
      if (c >= 0xDC00 && c <= 0xDFFF && g_high_surrogate) {
        ev.ch = 0x10000 + ((g_high_surrogate - 0xD800) << 10) +
                (c - 0xDC00);
        g_high_surrogate = 0;
      } else {
        ev.ch = c;
      }
      if (ev.ch >= 32 && ev.ch != 127) send_event(&ev);
      break;
    }
    case WM_DISPLAYCHANGE: {
      ev.type = TOKUI_EV_OUTPUTS;
      ev.output_id = current_output_id();
      send_event(&ev);
      break;
    }
    case WM_SETFOCUS:
      ev.type = TOKUI_EV_FOCUS; ev.focused = 1; send_event(&ev); break;
    case WM_KILLFOCUS:
      ev.type = TOKUI_EV_FOCUS; ev.focused = 0; send_event(&ev); break;
    case WM_SETCURSOR: {
      LPCSTR name = IDC_ARROW;
      if (g_cursor == TOKUI_CURSOR_TEXT) name = IDC_IBEAM;
      else if (g_cursor == TOKUI_CURSOR_POINTER) name = IDC_HAND;
      else if (g_cursor == TOKUI_CURSOR_RESIZE_NS) name = IDC_SIZENS;
      else if (g_cursor == TOKUI_CURSOR_RESIZE_EW) name = IDC_SIZEWE;
      else if (g_cursor == TOKUI_CURSOR_WAIT) name = IDC_WAIT;
      SetCursor(LoadCursor(NULL, name));
      return TRUE;
    }
    default: return DefWindowProc(hwnd, msg, wp, lp);
  }
  if (g_dirty) InvalidateRect(hwnd, NULL, FALSE);
  return 0;
}

/* tokui_host_run: runs the host window and event loop for an
 * application. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_run(const char *title, int w, int h,
                   TokuiHostApp *app) {
  WNDCLASSA wc;
  MSG msg;
  RECT r;
  g_app = app; g_w = w; g_h = h; g_dirty = 1;
  memset(&wc, 0, sizeof wc);
  wc.lpfnWndProc = wnd_proc;
  wc.hInstance = GetModuleHandle(NULL);
  wc.lpszClassName = "TokuiHostWindow";
  wc.hCursor = LoadCursor(NULL, IDC_ARROW);
  if (!RegisterClassA(&wc)) return 1;
  r.left = 0; r.top = 0; r.right = w; r.bottom = h;
  AdjustWindowRect(&r, WS_OVERLAPPEDWINDOW, FALSE);
  g_hwnd = CreateWindowA(wc.lpszClassName, title,
      WS_OVERLAPPEDWINDOW, CW_USEDEFAULT, CW_USEDEFAULT,
      r.right - r.left, r.bottom - r.top,
      NULL, NULL, wc.hInstance, NULL);
  if (!g_hwnd) return 1;
  ShowWindow(g_hwnd, SW_SHOW);
  UpdateWindow(g_hwnd);
  while (GetMessage(&msg, NULL, 0, 0) > 0) {
    TranslateMessage(&msg);
    DispatchMessage(&msg);
  }
  free(g_frame); g_frame = NULL;
  return 0;
}

/* tokui_host_quit: asks the host event loop to quit. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
void tokui_host_quit(void) {
  if (g_hwnd) PostMessage(g_hwnd, WM_CLOSE, 0, 0);
}

/* tokui_host_set_cursor: sets the named host cursor. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
void tokui_host_set_cursor(TokuiHostCursor cursor) {
  g_cursor = cursor;
}

/* UTF-8 <-> UTF-16 via Win32 conversion, clipboard text. */
long tokui_host_clipboard_get(char *buf, long cap) {
  long need = -1;
  if (!OpenClipboard(g_hwnd)) return -1;
  HANDLE data = GetClipboardData(CF_UNICODETEXT);
  if (data) {
    const WCHAR *wide = (const WCHAR *)GlobalLock(data);
    if (wide) {
      int bytes = WideCharToMultiByte(CP_UTF8, 0, wide, -1,
                                      NULL, 0, NULL, NULL);
      if (bytes > 0) {
        need = bytes - 1;
        if (buf && cap > 0) {
          int put = WideCharToMultiByte(CP_UTF8, 0, wide, -1,
              buf, (int)(cap < need ? cap : need), NULL, NULL);
          (void)put;
        }
      }
      GlobalUnlock(data);
    }
  }
  CloseClipboard();
  return need;
}

/* tokui_host_clipboard_set: sets the host clipboard text. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_clipboard_set(const char *utf8, long len) {
  int chars = MultiByteToWideChar(CP_UTF8, 0, utf8, (int)len,
                                  NULL, 0);
  if (chars <= 0) return -1;
  HGLOBAL mem = GlobalAlloc(GMEM_MOVEABLE,
                            (size_t)(chars + 1) * sizeof(WCHAR));
  if (!mem) return -1;
  WCHAR *wide = (WCHAR *)GlobalLock(mem);
  MultiByteToWideChar(CP_UTF8, 0, utf8, (int)len, wide, chars);
  wide[chars] = 0;
  GlobalUnlock(mem);
  if (!OpenClipboard(g_hwnd)) { GlobalFree(mem); return -1; }
  EmptyClipboard();
  if (!SetClipboardData(CF_UNICODETEXT, mem)) {
    GlobalFree(mem);
    CloseClipboard();
    return -1;
  }
  CloseClipboard();
  return 0;
}

/* ---- host contract v2 ----
 * Fullscreen is borderless-fullscreen on one monitor
 * (style/placement saved and restored; the platform
 * applies it synchronously, so the state confirms
 * before set returns). Outputs come from
 * EnumDisplayMonitors with per-monitor DPI where the
 * OS provides it (GetDpiForMonitor, loaded dynamically
 * so older Windows still runs at scale 1). The file
 * dialog is the common dialog (GetOpenFileNameW /
 * GetSaveFileNameW); it is modal and pumps messages
 * while open, so call it from the host loop thread,
 * not from render. Completion is delivered as
 * TOKUI_EV_FILE_DIALOG after the modal returns. */
typedef HRESULT (WINAPI *GetDpiForMonitorFn)(
    HMONITOR, int, UINT *, UINT *);
typedef UINT (WINAPI *GetDpiForWindowFn)(HWND);

/* monitor_scale: returns the DPI scale for a monitor. */
static double monitor_scale(HMONITOR mon) {
  static GetDpiForMonitorFn fn;
  static int tried;
  if (!tried) {
    tried = 1;
    HMODULE shcore = LoadLibraryA("shcore.dll");
    if (shcore)
      fn = (GetDpiForMonitorFn)GetProcAddress(
          shcore, "GetDpiForMonitor");
  }
  if (fn && mon) {
    UINT dx = 96, dy = 96;
    if (fn(mon, 0 /* MDT_EFFECTIVE_DPI */, &dx, &dy) ==
            S_OK &&
        dx > 0)
      return dx / 96.0;
  }
  return 1.0;
}
/* window_scale: returns the DPI scale for the window. */
static double window_scale(HWND hwnd) {
  static GetDpiForWindowFn fn;
  static int tried;
  if (!tried) {
    tried = 1;
    HMODULE user32 = LoadLibraryA("user32.dll");
    if (user32)
      fn = (GetDpiForWindowFn)GetProcAddress(
          user32, "GetDpiForWindow");
  }
  if (fn && hwnd) {
    UINT dpi = fn(hwnd);
    if (dpi > 0) return dpi / 96.0;
  }
  if (hwnd)
    return monitor_scale(
        MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST));
  return 1.0;
}

struct MonitorList {
  TokuiHostOutput outs[TOKUI_HOST_MAX_OUTPUTS];
  HMONITOR mons[TOKUI_HOST_MAX_OUTPUTS];
  int n;
};
/* collect_monitor: monitor enumeration callback: records one monitor. */
static BOOL CALLBACK collect_monitor(HMONITOR mon, HDC dc,
                                     LPRECT rect,
                                     LPARAM param) {
  (void)dc; (void)rect;
  struct MonitorList *list = (struct MonitorList *)param;
  if (list->n >= TOKUI_HOST_MAX_OUTPUTS) return FALSE;
  MONITORINFOEXW info;
  memset(&info, 0, sizeof info);
  info.cbSize = sizeof info;
  if (!GetMonitorInfoW(mon, (MONITORINFO *)&info))
    return TRUE;
  TokuiHostOutput *out = &list->outs[list->n];
  memset(out, 0, sizeof *out);
  out->id = list->n;
  out->x = info.rcMonitor.left;
  out->y = info.rcMonitor.top;
  out->w = info.rcMonitor.right - info.rcMonitor.left;
  out->h = info.rcMonitor.bottom - info.rcMonitor.top;
  out->work_x = info.rcWork.left;
  out->work_y = info.rcWork.top;
  out->work_w = info.rcWork.right - info.rcWork.left;
  out->work_h = info.rcWork.bottom - info.rcWork.top;
  out->scale = monitor_scale(mon);
  out->primary =
      (info.dwFlags & MONITORINFOF_PRIMARY) ? 1 : 0;
  out->current = g_hwnd &&
      MonitorFromWindow(g_hwnd,
                        MONITOR_DEFAULTTONEAREST) == mon;
  WideCharToMultiByte(CP_UTF8, 0, info.szDevice, -1,
                      out->name, (int)sizeof out->name,
                      NULL, NULL);
  list->mons[list->n] = mon;
  list->n++;
  return TRUE;
}
/* collect_monitors: collects the monitor list. */
static int collect_monitors(struct MonitorList *list) {
  memset(list, 0, sizeof *list);
  EnumDisplayMonitors(NULL, NULL, collect_monitor,
                      (LPARAM)list);
  return list->n;
}
/* current_output_id: returns the id of the output the window is on. */
static int current_output_id(void) {
  struct MonitorList list;
  collect_monitors(&list);
  for (int i = 0; i < list.n; i++)
    if (list.outs[i].current) return list.outs[i].id;
  return list.n > 0 ? list.outs[0].id : -1;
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

static LONG_PTR g_saved_style, g_saved_exstyle;
static RECT g_saved_rect;
static int g_saved_valid;

/* tokui_host_fullscreen_set: requests host full-screen on an output. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_fullscreen_set(int on, int output_id) {
  if (!g_hwnd) return TOKUI_HOST_NOT_READY;
  int state = tokui_host_fullscreen_state();
  if (on && state == TOKUI_FS_FULLSCREEN &&
      (output_id < 0 ||
       output_id == tokui_host_fullscreen_output()))
    return TOKUI_HOST_OK;
  if (!on && state == TOKUI_FS_WINDOWED)
    return TOKUI_HOST_OK;
  struct MonitorList list;
  collect_monitors(&list);
  if (on) {
    int idx = output_id >= 0 ? output_id
                             : current_output_id();
    if (idx < 0 || idx >= list.n)
      return TOKUI_HOST_INVALID;
    if (!g_saved_valid) {
      g_saved_style = GetWindowLongPtr(g_hwnd, GWL_STYLE);
      g_saved_exstyle =
          GetWindowLongPtr(g_hwnd, GWL_EXSTYLE);
      GetWindowRect(g_hwnd, &g_saved_rect);
      g_saved_valid = 1;
    }
    TokuiHostOutput *o = &list.outs[idx];
    SetWindowLongPtr(g_hwnd, GWL_STYLE,
                     WS_POPUP | WS_VISIBLE);
    SetWindowLongPtr(g_hwnd, GWL_EXSTYLE, 0);
    SetWindowPos(g_hwnd, HWND_TOP, o->x, o->y, o->w,
                 o->h, SWP_FRAMECHANGED | SWP_SHOWWINDOW);
    if (tokui_v2_fs_set(TOKUI_FS_FULLSCREEN, o->id)) {
      TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
      ev.type = TOKUI_EV_FULLSCREEN;
      ev.fullscreen_state = TOKUI_FS_FULLSCREEN;
      ev.output_id = o->id;
      ev.scale = window_scale(g_hwnd);
      send_event(&ev);
    }
    return TOKUI_HOST_OK;
  }
  if (g_saved_valid) {
    SetWindowLongPtr(g_hwnd, GWL_STYLE, g_saved_style);
    SetWindowLongPtr(g_hwnd, GWL_EXSTYLE, g_saved_exstyle);
    SetWindowPos(g_hwnd, NULL, g_saved_rect.left,
                 g_saved_rect.top,
                 g_saved_rect.right - g_saved_rect.left,
                 g_saved_rect.bottom - g_saved_rect.top,
                 SWP_NOZORDER | SWP_FRAMECHANGED |
                     SWP_SHOWWINDOW);
    g_saved_valid = 0;
  }
  if (tokui_v2_fs_set(TOKUI_FS_WINDOWED, -1)) {
    TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
    ev.type = TOKUI_EV_FULLSCREEN;
    ev.fullscreen_state = TOKUI_FS_WINDOWED;
    ev.output_id = -1;
    ev.scale = window_scale(g_hwnd);
    send_event(&ev);
  }
  return TOKUI_HOST_OK;
}

/* tokui_host_output_count: returns how many host outputs there are. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_output_count(void) {
  struct MonitorList list;
  return collect_monitors(&list);
}
/* tokui_host_output_get: reads one host output description. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_output_get(int index,
                          TokuiHostOutput *out) {
  if (!out || index < 0) return TOKUI_HOST_INVALID;
  struct MonitorList list;
  collect_monitors(&list);
  if (index >= list.n) return TOKUI_HOST_INVALID;
  *out = list.outs[index];
  return TOKUI_HOST_OK;
}
/* tokui_host_window_placement: reads the host window placement. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_window_placement(TokuiHostPlacement *out) {
  if (!out) return TOKUI_HOST_INVALID;
  if (!g_hwnd) return TOKUI_HOST_NOT_READY;
  RECT r;
  if (!GetWindowRect(g_hwnd, &r)) return TOKUI_HOST_FAILED;
  memset(out, 0, sizeof *out);
  out->x = r.left;
  out->y = r.top;
  out->w = r.right - r.left;
  out->h = r.bottom - r.top;
  out->has_position = 1;
  out->output_id = current_output_id();
  out->scale = window_scale(g_hwnd);
  out->fullscreen =
      tokui_host_fullscreen_state() ==
              TOKUI_FS_FULLSCREEN
          ? 1 : 0;
  return TOKUI_HOST_OK;
}

/* UTF-8 -> malloc'd wide string (NULL input = NULL). */
static WCHAR *wide_dup(const char *utf8) {
  if (!utf8) return NULL;
  int n = MultiByteToWideChar(CP_UTF8, 0, utf8, -1,
                              NULL, 0);
  if (n <= 0) return NULL;
  WCHAR *wide = (WCHAR *)malloc((size_t)n * sizeof(WCHAR));
  if (wide)
    MultiByteToWideChar(CP_UTF8, 0, utf8, -1, wide, n);
  return wide;
}
/* Portable filters -> common-dialog filter block:
 * "Label\0*.png;*.jpg\0Text\0*.txt\0\0". */
static WCHAR *wide_filters(const char *filters) {
  if (!filters || !filters[0])
    return wide_dup("All files|*.*");
  /* '|' becomes NUL; one extra NUL terminates. */
  size_t len = strlen(filters);
  char *tmp = (char *)malloc(len + 2);
  if (!tmp) return NULL;
  memcpy(tmp, filters, len + 1);
  for (size_t i = 0; i < len; i++)
    if (tmp[i] == '|') tmp[i] = '\0';
  int n = MultiByteToWideChar(CP_UTF8, 0, tmp, (int)len,
                              NULL, 0);
  WCHAR *wide = NULL;
  if (n > 0) {
    wide = (WCHAR *)calloc((size_t)n + 2, sizeof(WCHAR));
    if (wide)
      MultiByteToWideChar(CP_UTF8, 0, tmp, (int)len,
                          wide, n);
  }
  free(tmp);
  return wide;
}
/* add_wide_path: adds a wide-character path to the dialog result. */
static int add_wide_path(const WCHAR *wide) {
  int bytes = WideCharToMultiByte(CP_UTF8, 0, wide, -1,
                                  NULL, 0, NULL, NULL);
  if (bytes <= 0) return TOKUI_HOST_FAILED;
  char *utf8 = (char *)malloc((size_t)bytes);
  if (!utf8) return TOKUI_HOST_FAILED;
  WideCharToMultiByte(CP_UTF8, 0, wide, -1, utf8, bytes,
                      NULL, NULL);
  int rc = tokui_v2_dialog_add_path(utf8);
  free(utf8);
  return rc;
}

/* tokui_host_file_dialog: requests a native host file dialog. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_file_dialog(
    const TokuiHostFileDialogRequest *req,
    int *request_id_out) {
  int rc = tokui_v2_dialog_begin(req, request_id_out);
  if (rc != TOKUI_HOST_OK) return rc;
  int id = tokui_v2_dialog_id();
  WCHAR *filter = wide_filters(req->filters);
  WCHAR *title = wide_dup(req->title);
  WCHAR *dir = wide_dup(req->initial_dir);
  WCHAR *name = wide_dup(req->initial_name);
  const DWORD cap = 65536;
  WCHAR *file = (WCHAR *)calloc(cap, sizeof(WCHAR));
  int result = TOKUI_HOST_FAILED;
  if (file) {
    if (name) {
      size_t n = wcslen(name);
      if (n >= cap) n = cap - 1;
      memcpy(file, name, n * sizeof(WCHAR));
    }
    OPENFILENAMEW ofn;
    memset(&ofn, 0, sizeof ofn);
    ofn.lStructSize = sizeof ofn;
    ofn.hwndOwner = g_hwnd;
    ofn.lpstrFilter = filter;
    ofn.lpstrFile = file;
    ofn.nMaxFile = cap;
    ofn.lpstrInitialDir = dir;
    ofn.lpstrTitle = title;
    ofn.Flags = OFN_EXPLORER | OFN_HIDEREADONLY |
                OFN_PATHMUSTEXIST;
    BOOL ok;
    if (req->kind == TOKUI_DIALOG_OPEN) {
      ofn.Flags |= OFN_FILEMUSTEXIST;
      if (req->multiple) ofn.Flags |= OFN_ALLOWMULTISELECT;
      ok = GetOpenFileNameW(&ofn);
    } else {
      ofn.Flags |= OFN_OVERWRITEPROMPT;
      ok = GetSaveFileNameW(&ofn);
    }
    if (ok) {
      result = TOKUI_HOST_OK;
      /* Multi-select: dir NUL name NUL name NUL NUL.
       * Single: one full path. */
      const WCHAR *second = file + wcslen(file) + 1;
      if (req->multiple && *second) {
        const WCHAR *p = second;
        while (*p) {
          size_t need = wcslen(file) + 1 + wcslen(p) + 1;
          WCHAR *joined =
              (WCHAR *)malloc(need * sizeof(WCHAR));
          if (!joined) { result = TOKUI_HOST_FAILED; break; }
          wsprintfW(joined, L"%s\\%s", file, p);
          if (add_wide_path(joined) != TOKUI_HOST_OK)
            result = TOKUI_HOST_FAILED;
          free(joined);
          p += wcslen(p) + 1;
        }
      } else if (add_wide_path(file) != TOKUI_HOST_OK) {
        result = TOKUI_HOST_FAILED;
      }
    } else {
      result = CommDlgExtendedError() == 0
                   ? TOKUI_HOST_CANCELLED
                   : TOKUI_HOST_FAILED;
    }
  }
  free(filter);
  free(title);
  free(dir);
  free(name);
  free(file);
  result = tokui_v2_dialog_finish(result);
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_FILE_DIALOG;
  ev.dialog_request_id = id;
  ev.dialog_result = result;
  ev.scale = window_scale(g_hwnd);
  send_event(&ev);
  return TOKUI_HOST_OK;
}

/* Window controls: not wired on this host yet. */
int tokui_host_minimize(void) { return -1; }
/* tokui_host_maximize_toggle: toggles the host window between
 * maximised and restored. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_maximize_toggle(void) { return -1; }
/* tokui_host_window_op: performs a host window operation. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_window_op(int op) { (void)op; return -1; }
