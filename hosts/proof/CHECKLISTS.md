# Target-host validation checklists

Complete each checklist on the target system and retain the
named evidence. An item remains unchecked until the result
has been observed on that hardware. Results from a test
environment or test-double harness do not satisfy these
items.

## Linux / Intel HD 4600 (reference system)

- [ ] `sh hosts/proof/proof-linux-hd4600.sh` reports
      `COMPLETED SUCCESS!!!`
- [ ] Adapter line names the HD 4600 and backend
      (expected format: `[tok-ui] GPU painter:
      Intel(R) HD Graphics 4600 (Gl, IntegratedGpu)`;
      Vulkan is also acceptable if selected by wgpu;
      record the backend and do not force the selection)
- [ ] No `NO ADAPTER` / llvmpipe / SwiftShader line
      (any of those indicates CPU fallback; validation failed)
- [ ] `out.ppm` visually compared with CPU `demo.png`: same
      layout/colours/glyphs (edge AA may differ ±1)
- [ ] Scaled form also renders:
      `cargo run --offline --example paint_tdl --
      ../../demo.tdl out2.ppm 2 10 10` (in
      `crates/tokui-wgpu`)
- [ ] Evidence retained: complete script output and
      captured image
- Adapter line observed: __________________________
- Date / validator: _______________________________

## Shell host integration (0.99.1-0.99.99, reference system)

- [ ] `sh hosts/proof/proof-shell-host.sh` reports
      `COMPLETED SUCCESS!!!` on the target system (a
      test-environment run does not satisfy this item)
- [ ] Production host (rustos shell / wgpu example) drives
      `host-adapter.js`: dock selection produces a visible
      action, DND/pin keys produce visible actions, and
      unrouted intents are reported explicitly
- [ ] Descriptors render at production size: dock,
      notifications, tray/clock, launcher, windows,
      workspaces, and clipboard visually compared with the
      alternate theme specification and approved by the
      project maintainer
- [ ] Stress-harness target-system measurements retained:
      `node examples/stress-harness-demo.mjs`
      (10k events, limits held, checksum matches the
      reference value cea5a494 for seed 1)
- [ ] Fuzz and shell-quality demonstrations pass on the
      target system (the script runs them; the accessibility
      audit, i18n, and theme editor are models, and host
      integration remains pending)
- [ ] Shell-interaction demonstration passes on the target
      system, followed by verification of the keyboard focus
      ring, drag ghost, and palette in a production host
      (model-only results do not satisfy this item)
- [ ] Shell-input demonstration passes on the target system,
      followed by verification of physical touch gestures, pen
      input, gamepad focus, and host speech in a production
      host (microphone and recogniser are host-provided;
      voice control records no audio; model-only results do
      not satisfy this item)
- [ ] Persistence survives a restart on the target system
      (save, restart host, restore report contains no errors)
- [ ] Evidence retained: complete script output and
      captured image
- Date / validator: _______________________________

## macOS

- [ ] `sh hosts/proof/proof-macos.sh` reports
      `COMPLETED SUCCESS!!!` (record Intel versus Apple
      Silicon; an Apple Silicon run is the first arm64 Tok
      execution validation)
- [ ] Demo window opens, clicks are counted, typing is counted,
      Esc quits, Ctrl+C copies (paste into another application)
- [ ] Resize repaints at the new size, no smearing
- [ ] Evidence: complete output and captured image of the
      demo window
- Machine / macOS version: ________________________

## Windows

- [ ] `hosts\proof\proof-windows.cmd` from a Developer
      Command Prompt reports `COMPLETED SUCCESS!!!`
- [ ] Demo window opens, click/type count, Esc quits,
      Ctrl+C copies (CF_UNICODETEXT paste into another
      application)
- [ ] Resize repaints; assess HiDPI scaling behaviour
      (phase 1 has no GetDpiForWindow; record blur and size
      behaviour and do not claim HiDPI support)
- [ ] Evidence: complete output and captured image of the
      demo window
- Machine / Windows version: ______________________

## Android

- [ ] `ANDROID_NDK_HOME=... sh
      hosts/proof/proof-android.sh` builds the host
      library with the production NDK (compile validation)
- [ ] **Blocked** until an aarch64 libtokui exists: demo
      `.so` + APK install (`adb install`), launch
- [ ] On the device: touch down/move/up, multi-touch identifiers,
      rotation resize + density scale, Back quits,
      clipboard via ClipboardManager, hardware
      keyboard typing
- [ ] Soft-keyboard committed text: known phase-2 gap (Java
      InputConnection shim); record it as missing and do not
      mark it as operational
- [ ] Evidence: complete output, `adb devices` line, and
      captured image or video from the device
- Device / Android version / NDK version: _________

## iOS / iPadOS

- [ ] `sh hosts/proof/proof-ios.sh` compiles against the
      production SDK for device and simulator (compile
      validation)
- [ ] **Blocked** until a signing team, bundle identifier, and
      arm64 libtokui: signed install on device
      (the simulator does not require a signing team but still
      requires the arm64/simulator libtokui object)
- [ ] On the device: touch and Pencil, iPad pointer,
      rotation / split-view resize + scale, safe-area
      insets, software keyboard show/hide + committed
      text, hardware keyboard, clipboard paste banner
- [ ] Enter/Tab/Backspace single-fire behaviour (the 50 ms
      deduplication guard is pending target-device
      validation; enter text and verify the event count)
- [ ] Evidence: complete output and captured image from the
      device
- Device / iOS version / Xcode version: ___________

## After validation passes

Update the validation status in `hosts/README.md` and
`docs/wgpu-painter.md` (HD 4600) with the date and evidence,
and update the target-device validation tracker. Validation
must be recorded in project documentation; informal
discussion records are not sufficient.
