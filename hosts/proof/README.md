# tok-ui real-host proof prep (Round 18, 0.22.0)

Sandbox proof is not real-host proof. This directory is
the prep so each owed proof is one script + one checklist
on the real machine, with an unmissable last-line verdict
(`COMPLETED SUCCESS!!!` / `COMPLETELY FAILED!!!`) and
honest blockers stated instead of fake passes.

| Host | Script | Proves | Still blocked on |
|---|---|---|---|
| Linux / HD 4600 (Joel's box) | `proof-linux-hd4600.sh` | wgpu paints on the real HD 4600 (adapter named in log; software/no-adapter = fail), wgpu cargo tests | running it on the box + photo vs CPU `demo.png` |
| macOS | `proof-macos.sh` | Cocoa host + contract compile on a Mac; demo link/run when `tokui_lib.s` present | a Mac; first Apple Silicon Tok run |
| Windows | `proof-windows.ps1` / `.cmd` | Win32 host + contract compile (MSVC); demo link when `tokui_lib.obj` present | a Windows machine / CI runner |
| Android | `proof-android.sh` | host library builds with a real NDK | device demo: no aarch64 libtokui object (Tok has no aarch64-linux target yet); IME text stage 2 |
| iOS/iPadOS | `proof-ios.sh` | UIKit host compiles vs real SDK (device + simulator) | signed device demo: signing team + bundle id, arm64 libtokui (no arm64-ios Tok target yet) |

Rules every script follows:

- Prerequisites checked first, named plainly when
  missing; nothing is installed for you.
- Compile-only proof is labelled compile-only and only
  passes with `TOKUI_PROOF_COMPILE_ONLY=1` where a demo/
  device proof is blocked — a green verdict never
  silently means less than it says.
- GPU proof rejects software adapters by name
  (llvmpipe/SwiftShader/NO ADAPTER). Erin's rule:
  hardware GPU everywhere on Joel's box; software only
  as an honest, loudly logged fallback. In the sandbox
  (no GPU) `proof-linux-hd4600.sh` is *expected* to
  fail with the loud fallback line — that failure is
  the honest report, not a bug.
- Evidence is the whole script output plus the photo/
  log named in `CHECKLISTS.md`. Paste output back
  whole; do not trim the adapter/verdict lines.
- Scripts write build outputs under `/tmp` (or
  `$TOKUI_PROOF_OUT`), never into the repo, except
  `demo.tdl` regeneration on Linux when missing.

CI route: `hosts/ci/hosts.yml.draft` already covers
contract + host compiles on ubuntu/windows/macos
runners, Android NDK compile and iOS SDK compile. It
is still a draft because workflow files cannot be
pushed by the Muse GitHub App — Erin/Joel add it via
web UI or a proper git push. Runner proof covers
compile; HD 4600, Android device and iOS device
proofs are real-hardware only and stay manual.

Static prep tests: `python3 hosts/tests/test_proof_prep.py`
(scripts present/executable/syntax-clean, verdicts,
blockers and checklist coverage — no host claimed).
