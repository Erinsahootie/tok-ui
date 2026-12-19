# tok-ui platform hosts (stage 1: Linux, Windows, macOS)

One `.tui` app, native window on every desktop. The tok-ui
core already paints RGBA anywhere and ships as a C-ABI library
(`libtokui`, `tokui.h`); a **host** is the thin per-OS layer
that owns the window and event loop and blits the frame.

## Contract (`tokui_host.h`)

- Host owns window + loop, app owns pixels:
  `app->render(user, rgba, w, h, stride)` paints RGBA8
  top-left origin whenever the host needs a frame.
- Input is `TokuiHostEvent`: resize (device px + scale),
  pointer move/down/up, scroll, key down/up (platform-neutral
  `TOKUI_KEY_*` + mods), committed text as UTF-32 (IME is the
  host's job), touch down/move/up with ids, focus, quit.
  Event handler returns nonzero = repaint.
- Clipboard UTF-8 get/set, named cursors, `tokui_host_quit`.
- Single thread, errors are codes. Exactly one host linked
  per binary.

Key translation (Win32 VK / macOS keycode / XKB keysym →
`TOKUI_KEY_*`) is pure functions in the header, unit-tested in
`tests/host_contract_test.c`.

## Hosts

| Host | File | Blit | Clipboard | Cursor |
|---|---|---|---|---|
| Linux/Wayland | `linux_wayland.c` | wl_shm ARGB8888 | stage 2 (wl_data_device) | stage 2 (theme surface) |
| Windows | `windows_win32.c` | StretchDIBits BGRA DIB | CF_UNICODETEXT | native |
| macOS | `macos_cocoa.m` | CGImage in NSView | NSPasteboard | native |

Linux host is generalised from gist-browser's proven
`wayland_shm_shim.c`. It keeps the app-painted-titlebar drag
band (top 40px); apps painting their own window controls in
that band need the band configurable (stage 2).

## Demo

`host_demo.c` is the same app on every host: compiles an
embedded component at window size, counts clicks/typed chars,
Esc quits, Ctrl+C copies. Build per platform:

```sh
# library object per target (from repo root)
tokc tokui_lib.tok --lib --target x86_64          # Linux
tokc tokui_lib.tok --lib --target x86_64-windows  # Windows
tokc tokui_lib.tok --lib --target x86_64-macos    # macOS Intel
tokc tokui_lib.tok --lib --target arm64-macos     # macOS Apple Silicon

# Linux (needs wayland-protocols for xdg-shell.xml)
cd hosts
wayland-scanner client-header \
  /usr/share/wayland-protocols/stable/xdg-shell/xdg-shell.xml \
  xdg-shell-client-protocol.h
wayland-scanner private-code \
  /usr/share/wayland-protocols/stable/xdg-shell/xdg-shell.xml \
  xdg-shell-protocol.c
cc -O2 host_demo.c linux_wayland.c xdg-shell-protocol.c \
  ../tokui_lib.s -o tokui-demo \
  $(pkg-config --cflags --libs wayland-client xkbcommon) -lm

# Windows (MSVC; or clang --target=x86_64-windows-gnu + mingw)
cl /O2 host_demo.c windows_win32.c ..\tokui_lib.obj user32.lib gdi32.lib

# macOS (on a Mac)
clang -O2 host_demo.c macos_cocoa.m ../tokui_lib.s \
  -framework Cocoa -o tokui-demo
```

`tokui.h` `tokui_i64` is `int64_t`, not `long` — Windows LLP64
`long` is 32-bit and addresses cross this ABI.

## Proof status (stage 1)

- Contract tests + Linux host compile/link: proven in the
  sandbox (see commit report). Linux run proof is Joel's box
  (Wayland session) or any KDE/GNOME Wayland desktop.
- Windows/macOS hosts: written against Win32/AppKit APIs,
  **not yet compiled** — no Windows/Mac machine or SDK headers
  in the sandbox. `ci/hosts.yml.draft` is the GitHub Actions
  workflow (windows-latest + macos-latest + ubuntu) that
  proves them; it is a draft because workflow files cannot be
  pushed by the Muse GitHub App — Erin/Joel add it via web UI
  or a proper git push, then CI is the proof route.
- arm64-macos Tok codegen is cross-built, never executed;
  first Apple Silicon run is a proof owed. x86_64 Windows and
  x86_64 macOS Tok targets are runner-proven (tok-lang).

## Next stages

- **Android**: NDK host — ANativeWindow surface blit, touch
  (already in the event contract), IME via InputConnection,
  clipboard. Ties into the Pluto Android shell. Tok needs an
  aarch64-linux-android target or a C-ABI lib cross-build.
- **iPhone/iPadOS**: UIKit host — UIView/CAMetalLayer blit,
  touch, software keyboard, pasteboard; arm64 Tok codegen
  execution proof + Apple signing/notarisation are the gates.
- Stage 2 desktop: Wayland clipboard/cursor/scale/key-repeat,
  configurable titlebar band, HiDPI on Windows
  (GetDpiForWindow), macOS Metal blit if profiling asks.
