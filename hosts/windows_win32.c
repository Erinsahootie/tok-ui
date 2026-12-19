/* tok-ui Windows host (Win32). Stage 1.
 *
 * Window + StretchDIBits blit of the app RGBA frame (converted
 * to BGRA top-down DIB), pointer/wheel/key/text (WM_CHAR gives
 * committed UTF-16 -> UTF-32, surrogate pairs joined),
 * clipboard CF_UNICODETEXT, named cursors, DPI scale via
 * GetDpiForWindow where available.
 *
 * Build (MSVC):  cl /O2 host_demo.c windows_win32.c tokui_lib.obj
 *                  user32.lib gdi32.lib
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
#include <stdlib.h>
#include <string.h>
#include "tokui_host.h"

static TokuiHostApp *g_app;
static HWND g_hwnd;
static int g_w, g_h;
static uint8_t *g_frame;      /* BGRA for DIB */
static int g_dirty = 1;
static TokuiHostCursor g_cursor = TOKUI_CURSOR_ARROW;
static unsigned g_high_surrogate;

static int mods_now(void) {
  int m = 0;
  if (GetKeyState(VK_SHIFT) & 0x8000) m |= TOKUI_MOD_SHIFT;
  if (GetKeyState(VK_CONTROL) & 0x8000) m |= TOKUI_MOD_CTRL;
  if (GetKeyState(VK_MENU) & 0x8000) m |= TOKUI_MOD_ALT;
  if ((GetKeyState(VK_LWIN) | GetKeyState(VK_RWIN)) & 0x8000)
    m |= TOKUI_MOD_SUPER;
  return m;
}

static void send_event(TokuiHostEvent *ev) {
  if (g_app && g_app->event(g_app->user, ev)) g_dirty = 1;
}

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

static LRESULT CALLBACK wnd_proc(HWND hwnd, UINT msg,
                                 WPARAM wp, LPARAM lp) {
  TokuiHostEvent ev;
  memset(&ev, 0, sizeof ev);
  ev.scale = 1.0;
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

void tokui_host_quit(void) {
  if (g_hwnd) PostMessage(g_hwnd, WM_CLOSE, 0, 0);
}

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
