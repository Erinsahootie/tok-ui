# tok-ui platform hosts (Linux, Windows, macOS, Android, iOS)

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

Key translation (Win32 VK / macOS keycode / XKB keysym /
Android AKEYCODE / iOS HID usage → `TOKUI_KEY_*`, plus
Android meta/text synthesis and UTF-8↔UTF-16 for UTF-16
clipboards) is pure
functions in the header, unit-tested in
`tests/host_contract_test.c`.

## Hosts

| Host | File | Blit | Clipboard | Cursor |
|---|---|---|---|---|
| Linux/Wayland | `linux_wayland.c` | wl_shm ARGB8888 | stage 2 (wl_data_device) | stage 2 (theme surface) |
| Windows | `windows_win32.c` | StretchDIBits BGRA DIB | CF_UNICODETEXT | native |
| macOS | `macos_cocoa.m` | CGImage in NSView | NSPasteboard | native |
| Android | `android_ndk.c` | ANativeWindow RGBA_8888 lock/blit (565 converts) | ClipboardManager via JNI | no-op (touch first) |
| iPhone/iPadOS | `ios_uikit.m` | CGImage in UIView | UIPasteboard | no-op (touch first; iPad pointer stage 2) |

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

# iPhone/iPadOS (on a Mac with Xcode; device needs a signing
# team, simulator does not). The host provides main(), the
# demo provides tokui_ios_entry(). Info.plist template in
# ios/ (no scene manifest -- classic app delegate, stage 1).
mkdir -p TokuiDemo.app
xcrun --sdk iphoneos clang -arch arm64 -O2 -fobjc-arc \
  host_demo.c ios_uikit.m ../tokui_lib.s \
  -framework UIKit -framework Foundation \
  -framework CoreGraphics -o TokuiDemo.app/TokuiDemo
cp ios/Info.plist TokuiDemo.app/Info.plist
```

`tokui.h` `tokui_i64` is `int64_t`, not `long` — Windows LLP64
`long` is 32-bit and addresses cross this ABI.

## Android

Pure-C NativeActivity host, no Java/Kotlin: `ANativeActivity_onCreate`
spawns the host thread, which calls the app's
`tokui_android_entry()`; the entry calls `tokui_host_run()`
(title/size advisory — the surface decides, size arrives as
RESIZE with density scale). Lifecycle callbacks handshake
with the host thread (glue-style) so a window/input queue is
never touched after its destroyed callback. Multi-touch
keeps finger ids, mouse is pointer+wheel, stylus is touch,
hardware keys map `AKEYCODE_*` (BACK = Escape, so the demo
quits on Back). Manifest + CMake in `android/`.

Honest partials: soft-keyboard committed text does **not**
arrive yet (NDK has no unicode-char for key events and
NativeActivity has no InputConnection; `tokui_host_android_show_keyboard`
shows the IME, text needs a Java InputConnection shim —
stage 2). Hardware keyboards type. Cursor is a no-op
(PointerIcon via JNI is stage 2). The demo `.so` also needs
a libtokui object for aarch64 Android, which Tok cannot emit
yet (no aarch64-linux target); the host library itself is
plain C and links into any app implementing render/event.

## iPhone/iPadOS

UIKit host, entry seam mirrors Android: the host provides
`main()` (`UIApplicationMain`) and calls the app's
`tokui_ios_entry()` from the app delegate; the entry calls
`tokui_host_run()` (title/size advisory — the screen decides,
size arrives as RESIZE with the display scale).
`tokui_host_run` registers the app, attaches the view and
**returns** — UIKit owns the loop, blocking in
`didFinishLaunching` would trip the launch watchdog — so
`TokuiHostApp`/`user` must outlive the call (the demo's are
static). `tokui_host_quit()` only delivers `TOKUI_EV_QUIT`
for state-saving; iOS apps do not terminate themselves, so
the demo's Esc does not exit (swipe up / Home does).

Touch (incl. Pencil) is `TOUCH_*` with stable per-finger
ids (16 max), iPad indirect pointer (trackpad/mouse) is
`POINTER_*`. Hardware keyboards arrive as `UIPress`/`UIKey`
(HID usages → `TOKUI_KEY_*`); committed text — software
keyboard, dictation, hardware typing — arrives via
`UIKeyInput insertText:` as UTF-32 `TEXT`. The view stays
first responder behind a suppressed empty input view so
hardware keys always land; the software keyboard appears
only via `tokui_host_ios_show_keyboard(1)`. Rotation,
iPad split-view and display-scale changes are RESIZE
(device px + scale); safe-area insets and software-keyboard
height are queryable extras
(`tokui_host_ios_safe_area_insets`,
`tokui_host_ios_keyboard_height`) — RESIZE may repeat the
same size when only those changed, re-query then. The
window does not shrink for the keyboard; apps inset.
Clipboard is `UIPasteboard` (iOS may show a paste banner
reading another app's content). Focus follows
active/resign-active.

Honest partials: cursor is a no-op (iPad
`UIPointerInteraction` styling is stage 2), no
`TOKUI_EV_SCROLL` (touch drags are `TOUCH_MOVE`; indirect
wheel deltas are not exposed through touches), classic
app-delegate lifecycle with no `UIScene` (the template
`ios/Info.plist` must not declare a scene manifest yet;
multi-window/external displays are stage 2), and
Enter/Tab/Backspace dedupe between `UIPress` and
`UIKeyInput` is a 50 ms same-key guard whose event ordering
is not device-proven. The demo `.app` also needs a libtokui
object for arm64 iOS, which Tok cannot emit yet (no
arm64-ios target); the host itself links into any C app
implementing render/event. Signing/notarisation and arm64
Tok codegen execution remain gates.

## Proof status

Round 18 prep: `proof/` holds one script + checklist
per owed real-host proof below (HD 4600 GPU, macOS,
Windows, Android NDK/device, iOS SDK/device) with
verdict last lines and honest blockers — start at
`proof/README.md`, tick `proof/CHECKLISTS.md` on the
real machine. Static prep tests:
`python3 hosts/tests/test_proof_prep.py`.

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
- Android host: logic **runs in the sandbox against a
  fake-NDK harness** (`tests/run_android_fake.sh`: lifecycle,
  resize+scale, padded-stride blit, 565 convert, multi-touch,
  key+text, scroll, BACK-quit, destroy-quit,
  lifecycle-after-quit; 84 checks). The stubs in
  `tests/android_fake/` are **not** the NDK — this file has
  not yet been compiled with a real NDK or run on a device.
  `ci/hosts.yml.draft` gains an NDK compile job for the host
  library; device proof (install, touch, rotation, clipboard,
  IME) is owed on real hardware.
- iOS host: syntax/type-checked in the sandbox against
  stub UIKit headers (`tests/run_ios_fake.sh`: `ios_uikit.m`
  under ARC plus the `host_demo.c` iOS seam, `-Wall -Wextra`
  clean). The stubs in `tests/ios_fake/` are **not** the iOS
  SDK — this file has not yet been compiled with Xcode,
  signed, or run on a device/simulator.
  `ci/hosts.yml.draft` gains an SDK compile job (iphoneos +
  simulator, compile only); device proof (install, touch,
  rotation, safe area, both keyboards, clipboard) is owed
  on real hardware with a signing team.
- arm64-macos Tok codegen is cross-built, never executed;
  first Apple Silicon run is a proof owed. x86_64 Windows and
  x86_64 macOS Tok targets are runner-proven (tok-lang).

## Next stages

- **Android stage 2**: IME committed text via a Java
  InputConnection shim (activity subclass, `hasCode=true`),
  PointerIcon cursor, real-NDK compile + device proof, demo
  `.so` once Tok grows an aarch64-linux(-android) target.
  Ties into the Pluto Android shell.
- **iOS stage 2**: `UIScene` delegate + multi-window,
  `UIPointerInteraction` cursor, CAMetalLayer blit if
  profiling asks, real-SDK compile + signed device proof,
  demo `.app` once Tok grows an arm64-ios target.
- Stage 2 desktop: Wayland clipboard/cursor/scale/key-repeat,
  configurable titlebar band, HiDPI on Windows
  (GetDpiForWindow), macOS Metal blit if profiling asks.
