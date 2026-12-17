# Changelog

tok-ui uses semantic versioning, bumped by stage (Tok family
convention): patch for fixes, minor for a feature stage,
major for breaking changes. `VERSION` is the single source
of truth; CLI `--version`, `tu_version()` /
`tokui_version()`, the Rust crate and pkg-config are checked
against it in tests. The Tok family is at 0.2.0; tok-ui
0.3.0 is its own minor (library + shell + agentic A1/A2).

## 0.3.0 — library packaging (2026-12-16)

- Packaged as a reusable library: `bash build.sh install
  [PREFIX]` (bin/tokui, lib/libtokui.a+.so, include/tokui.h,
  share/tok-ui/{components,shell,examples,docs},
  lib/pkgconfig/tokui.pc), uninstall, source dist tarball
  + sha256. Examples per audience (Tok/C/Rust/JS/agent);
  safe Rust crate at `crates/tokui`.
- Version everywhere: VERSION, `tokui --version`,
  `tu_version()`/`tokui_version()` (packed + string).
- tok-ui visual identity tokens (RustyIDE
  docs/TOK-UI-IDENTITY.md): greyed outline non-active,
  softer blue/purple active, vibrant hover (#3E88FF /
  #B44DFF), deep #161616, dark text on purple.

### Stages in this release

- Layout/style: 30 primitives, grid/flex, Pluto palette
  tokens, 4px spacing, HTML+CSS + native JSON scene.
- Draw list v1/v2 + CPU rasterizer (SDF corners, glyph
  atlas, SWAR blend, image_blit), binary `.tdl`.
- Text wrap/shrink with visible ellipsis; real images
  (PPM/PAM decoded in Tok, fit contain/cover/fill).
- Component runtime: .tui + tok-js logic, services.call
  capability Promises, token host-side, denial visible.
- Shell v1: taskbar/launcher/terminal/files/sysinfo,
  multi-component, timers, host focus/z-order.
- Window management: drag/resize/minimize/maximize/close,
  snap + ghost, right-side Windows controls (green line,
  yellow square outline, red circle+X), Pluto + purple.
- tokui as a library: `tu_*` Tok API, C ABI `--lib`
  object with own arena, in-memory composite + component
  store, `--shellout` fallback, byte-identical parity.
- Live mode + PTY terminal: rust-shell-host protocol v1
  framed RGBA, real `/bin/sh` PTY, multi-root grants.
- AGENTIC A1 "see it / stop it": agent door, structured
  state snapshot/diffs, scoped attributed dispatch,
  badge/cursor/STOP overlay, audit with visible denials.
- AGENTIC A2 "trust it": approval cards
  (Once/15m/1h/Session, Deny/Never), time-boxed grants,
  expiry + re-request, Settings → Agents with revoke.

## 0.2.0 — Tok family baseline

Stages 1+2 (layout, draw list, rasterizer) first pushed to
Erinsahootie/tok-ui; runtime/shell followed. Pre-0.3.0
history is in git, not reconstructed here.
