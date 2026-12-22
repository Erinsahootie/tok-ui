# Real-host proof checklists (Round 18)

Tick on the real machine, keep the evidence named.
A box stays unticked until seen on that hardware —
sandbox/fake-harness results never tick these.

## Linux / Intel HD 4600 (Joel's box)

- [ ] `sh hosts/proof/proof-linux-hd4600.sh` ends
      `COMPLETED SUCCESS!!!`
- [ ] Adapter line names the HD 4600 + backend
      (expected shape: `[tok-ui] GPU painter:
      Intel(R) HD Graphics 4600 (Gl, IntegratedGpu)`;
      Vulkan is also fine if that is what wgpu picks —
      record which, do not force it)
- [ ] No `NO ADAPTER` / llvmpipe / SwiftShader line
      (any of those = CPU fallback, proof failed)
- [ ] `out.ppm` eyeballed vs CPU `demo.png`: same
      layout/colours/glyphs (edge AA may differ ±1)
- [ ] Scaled form also paints:
      `cargo run --offline --example paint_tdl --
      ../../demo.tdl out2.ppm 2 10 10` (in
      `crates/tokui-wgpu`)
- [ ] Evidence kept: full script output + photo
- Adapter line seen: ______________________________
- Date / who: _____________________________________

## macOS

- [ ] `sh hosts/proof/proof-macos.sh` ends
      `COMPLETED SUCCESS!!!` (note Intel vs Apple
      Silicon; Apple Silicon run is the first arm64
      Tok execution proof)
- [ ] Demo window opens, click counts, typing counts,
      Esc quits, Ctrl+C copies (paste elsewhere)
- [ ] Resize repaints at the new size, no smearing
- [ ] Evidence: full output + photo of demo window
- Machine / macOS version: ________________________

## Windows

- [ ] `hosts\proof\proof-windows.cmd` from a Developer
      Command Prompt ends `COMPLETED SUCCESS!!!`
- [ ] Demo window opens, click/type count, Esc quits,
      Ctrl+C copies (CF_UNICODETEXT paste elsewhere)
- [ ] Resize repaints; check HiDPI scaling honestly
      (stage 1 has no GetDpiForWindow — record blur/
      size behaviour, do not claim HiDPI)
- [ ] Evidence: full output + photo of demo window
- Machine / Windows version: ______________________

## Android

- [ ] `ANDROID_NDK_HOME=... sh
      hosts/proof/proof-android.sh` builds the host
      library with the real NDK (compile proof)
- [ ] BLOCKED until aarch64 libtokui exists: demo
      `.so` + APK install (`adb install`), launch
- [ ] On device: touch down/move/up, multi-touch ids,
      rotation resize + density scale, Back quits,
      clipboard via ClipboardManager, hardware
      keyboard typing
- [ ] Soft-keyboard committed text: known stage-2
      gap (Java InputConnection shim) — record as
      missing, do not tick as working
- [ ] Evidence: full output, `adb devices` line,
      photo/video on device
- Device / Android version / NDK version: _________

## iOS / iPadOS

- [ ] `sh hosts/proof/proof-ios.sh` compiles vs the
      real SDK, device + simulator (compile proof)
- [ ] BLOCKED until signing team + bundle id +
      arm64 libtokui: signed install on device
      (simulator needs no team, still needs the
      arm64/simulator libtokui object)
- [ ] On device: touch + Pencil, iPad pointer,
      rotation / split-view resize + scale, safe-area
      insets, software keyboard show/hide + committed
      text, hardware keyboard, clipboard paste banner
- [ ] Enter/Tab/Backspace single-fire (50 ms dedupe
      guard is not device-proven — type and count)
- [ ] Evidence: full output + photo on device
- Device / iOS version / Xcode version: ___________

## After any proof passes

Update `hosts/README.md` proof status and
`docs/wgpu-painter.md` (HD 4600) with date + evidence,
and the on-box proofs tracker. A proof that only
exists in chat scrollback does not count.
