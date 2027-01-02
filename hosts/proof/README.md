# tok-ui target-host validation preparation

Validation in a test environment is not a substitute for
target-host validation. This directory provides one script
and one checklist for each pending validation on the target
system, with an explicit final status line
(`COMPLETED SUCCESS!!!` / `COMPLETELY FAILED!!!`). Blockers
are documented explicitly; simulated passes are not accepted
as target-host validation.

| Host | Script | Validates | Outstanding requirement |
|---|---|---|---|
| Linux / HD 4600 (reference system) | `proof-linux-hd4600.sh` | wgpu rendering on the physical HD 4600: `gpu_validate` synthetic-scene checks, GPU paint diffed pixel-by-pixel against the CPU reference (`ppm_diff.py`), scaled paint, wgpu cargo tests (adapter named in log; software rendering or no adapter is a failure) | execution on the target system |
| Linux / Wayland (reference system) | `proof-linux-wayland.sh` | Wayland host clipboard (set/get), named cursors, integer output scale, and key repeat, via the interactive `wayland_probe.c` (no libtokui object needed); contract v2 fullscreen/outputs/dialog-unsupported via the demonstration application (F11 / Ctrl+O, checklist) | execution in a Wayland session on the target system, plus the human observations in `CHECKLISTS.md` |
| macOS | `proof-macos.sh` | Cocoa host and contract compilation on a Mac; demo linking/execution when `tokui_lib.s` is present; contract v2 fullscreen/outputs/file dialog via the demonstration application (checklist) | availability of a Mac; first Tok execution on Apple Silicon |
| Windows | `proof-windows.ps1` / `.cmd` | Win32 host and contract compilation (MSVC); demo linking when `tokui_lib.obj` is present; contract v2 fullscreen/outputs/file dialog via the demonstration application (checklist) | availability of a Windows system or CI runner |
| Android | `proof-android.sh` | host library build with the production NDK; contract v2 immersive fullscreen/output/dialog-unsupported on device (checklist) | device demonstration: no aarch64 libtokui object is available (Tok does not yet provide an aarch64-linux target); IME text is planned for phase 2 |
| iOS/iPadOS | `proof-ios.sh` | UIKit host compilation against the production SDK (device and simulator); contract v2 fullscreen/outputs/document-picker on device (checklist) | signed device demonstration: signing team, bundle identifier, and arm64 libtokui (Tok does not yet provide an arm64-ios target) |

Requirements applicable to every script:

- Prerequisites are checked first and identified explicitly
  when missing. The scripts do not install prerequisites.
- Compile-only validation is labelled as compile-only and
  passes only with `TOKUI_PROOF_COMPILE_ONLY=1` where demo or
  device validation is blocked. A successful status must not
  represent broader validation than was performed.
- GPU validation rejects software adapters by name
  (llvmpipe, SwiftShader, NO ADAPTER).
  Hardware-acceleration policy: hardware GPU rendering is
  required on the reference system; software rendering is
  permitted only as an explicitly logged fallback. In a test
  environment without a GPU, `proof-linux-hd4600.sh` is
  *expected* to fail with the explicit fallback diagnostic.
  That result is expected and is not a defect.
- Evidence consists of the complete script output plus the
  captured image or log named in `CHECKLISTS.md`. Retain the
  complete output; do not omit the adapter or status lines.
- Scripts write build outputs under `/tmp` (or
  `$TOKUI_PROOF_OUT` / `$TOKUI_PROOF_OUTDIR`), not into
  the repository. The HD 4600 script regenerates its draw
  list and CPU reference image inside its output
  directory.
- The Wayland probe reports machine-checked results as
  `PROBE PASS` lines; cursor shapes, pasting into another
  application, and scale sharpness remain human checklist
  observations. Compile-only mode
  (`TOKUI_PROOF_COMPILE_ONLY=1`) is labelled and validates
  no compositor behaviour.

CI route: `hosts/ci/hosts.yml.draft` covers contract and host
compilation on ubuntu, windows, and macos runners, Android
NDK compilation, and iOS SDK compilation. It remains a draft
pending maintainer addition through the web UI or a direct
git push. Runner validation covers compilation; HD 4600,
Android-device, and iOS-device validation require physical
hardware and remain manual procedures.

Static preparation tests:
`python3 hosts/tests/test_proof_prep.py` (script presence,
executability, syntax, status lines, blockers, and checklist
coverage; no target-host validation is claimed).
