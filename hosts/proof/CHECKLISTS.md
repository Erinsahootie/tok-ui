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
- [ ] `GPU-VALIDATE` lines all `PASS` (adapter,
      identity, scale/composite, clip, glyph, image,
      timed renders); timed figure recorded
- [ ] `PPM-DIFF PASS` line: GPU paint within the AA
      budget of the CPU reference (beyond-tolerance
      percentage and worst channel recorded)
- [ ] Scaled paint reported `1930x1290` and
      `gpu-scaled.ppm` visually inspected (no clipping,
      offset margin present)
- [ ] Evidence retained: complete script output and
      captured images (`gpu.ppm`, `cpu.ppm`,
      `gpu-scaled.ppm`)
- Adapter line observed: __________________________
- PPM-DIFF line observed: _________________________
- Date / validator: _______________________________

## Linux / Wayland host (reference system)

Run inside the Wayland session, one step at a time:
`sh hosts/proof/proof-linux-wayland.sh`, then in the
probe window press the keys below in order. The probe
needs no libtokui object. An item is satisfied only by
the observed line or behaviour on that system.

- [ ] Script prerequisites all named present
      (wayland-client/cursor, xkbcommon, wayland-scanner,
      xdg-shell.xml) and probe window opens
- [ ] Clipboard set: press `C`, `PROBE PASS
      clipboard-set` logged; paste into another
      application (or `wl-paste` in a terminal) yields
      exactly `tok-ui wayland clipboard proof`
- [ ] Clipboard get (own selection): press `V`,
      `PROBE PASS clipboard-get` with matching string
- [ ] Clipboard get (other application): copy different
      text in another application, focus the probe, press
      `V`; logged bytes match the copied text
- [ ] Cursors: press `1` to `6` in order, moving the
      pointer over the window after each; arrow, text,
      pointer, resize-ns, resize-ew, and wait shapes each
      observed (record any shape the theme lacks)
- [ ] Key repeat: hold `A` for about two seconds and
      release; `PROBE PASS key-repeat` count is greater
      than 1 and text stops on release; repeat also stops
      when focus is lost mid-hold
- [ ] Scale: `PROBE INFO resize` lines report device px
      and scale; on a scaled output (scale 2) the
      checkerboard stays sharp (no blur) and pointer-down
      coordinates are device px; moving the window
      between outputs of different scale logs a new
      resize with the new scale. Fractional scaling is
      not implemented: record the integer scale reported
      for a fractional-scale output as a known limit
- [ ] Resize: dragging the window edge repaints at the
      new size with no smearing; titlebar-band drag moves
      the window
- [ ] Contract v2 fullscreen: in the demonstration
      application press F11; the window fills the
      output, stderr logs pending then confirmed
      fullscreen with the output id, and F11 again (or
      the compositor fullscreen-exit gesture) returns
      to windowed with the confirmed event
- [ ] Contract v2 outputs: stderr `demo outputs` /
      `demo output` lines match the real displays
      (bounds, logical size, scale, current output);
      moving the window to another output or
      hot-plugging a display logs a new outputs event;
      placement reports `pos=0` (Wayland exposes no
      window position)
- [ ] Contract v2 file dialog: Ctrl+O logs the plain
      unsupported result (no portal implementation);
      no dialog appears and the application keeps
      running
- [ ] Esc or `Q` quits; summary line retained
- [ ] Evidence retained: complete script + probe output
- Session / compositor / scale observed: ___________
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
- [ ] Contract v2 fullscreen: F11 enters native
      fullscreen (pending then delegate-confirmed
      event on stderr), F11 or Esc exits; with two
      displays, fullscreen lands on the window's
      display and the outputs log matches System
      Settings (bounds, scale, primary, current)
- [ ] Contract v2 file dialog: Ctrl+O opens
      NSOpenPanel with the image/text filters, multiple
      selection returns every chosen path on stderr,
      and cancelling logs the cancelled result with
      zero paths; a save request (host application)
      shows NSSavePanel with the proposed name
- [ ] Evidence: complete output and captured image of the
      demo window
- Machine / macOS version: ________________________- [ ] Evidence: complete output and captured image of the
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
- [ ] Contract v2 fullscreen: F11 goes borderless
      fullscreen on the window's monitor and F11 again
      restores the exact previous position, size and
      frame; with two monitors the outputs log matches
      Display Settings (bounds, work area, scale,
      primary, current)
- [ ] Contract v2 file dialog: Ctrl+O opens the
      common dialog with the image/text filters,
      multiple selection returns every chosen path on
      stderr, and cancelling logs the cancelled result
      with zero paths; a save request (host
      application) shows the save dialog with the
      proposed name and overwrite prompt
- [ ] Evidence: complete output and captured image of the
      demo window
- Machine / Windows version: ______________________- [ ] Evidence: complete output and captured image of the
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
- [ ] Contract v2: fullscreen request hides the
      status bar (immersive flag) and exit restores it;
      outputs log shows the single display at the
      density scale; Ctrl+O / dialog request logs the
      plain unsupported result (Storage Access
      Framework shim not yet implemented)
- [ ] Evidence: complete output, `adb devices` line, and
      captured image or video from the device- [ ] Evidence: complete output, `adb devices` line, and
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
- [ ] Contract v2: fullscreen request hides the
      status bar and home indicator and exit restores
      them; outputs log matches the device (and any
      external display) bounds and native scale;
      dialog open shows the document picker with the
      requested content types, multiple selection
      returns readable paths, cancelling logs the
      cancelled result, and a save request logs the
      plain unsupported result
- [ ] Evidence: complete output and captured image from the
      device- [ ] Evidence: complete output and captured image from the
      device
- Device / iOS version / Xcode version: ___________

## After validation passes

Update the validation status in `hosts/README.md` and
`docs/wgpu-painter.md` (HD 4600) with the date and evidence,
and update the target-device validation tracker. Validation
must be recorded in project documentation; informal
discussion records are not sufficient.
