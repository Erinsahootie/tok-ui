# Changelog

tok-ui uses semantic versioning, bumped by stage (Tok family
convention): patch for fixes, minor for a feature stage,
major for breaking changes. `VERSION` is the single source
of truth; CLI `--version`, `tu_version()` /
`tokui_version()`, the Rust crate and pkg-config are checked
against it in tests. The Tok family is at 0.3.0
(2026-12-21; patch = small bugfixes, minor = bigger
features); tok-ui 0.3.0 is its own minor (library + shell +
agentic A1/A2), already at the family number.

## Unreleased

- **Window control colours** (Erin, 2026-12-19): minimize
  vibrant blue line, maximize/unmaximize violet square
  outline, close red ring O — native + HTML alike.

- **Close control is a red ring** (Erin, 2026-12-18):
  window/dialog close is just a hollow red O — no X,
  no fill — native ring op and HTML border alike.

- **Vibrant identity colours** (Erin, 2026-12-18): tok-ui
  identity redone to Erin's vibrant set (Bright & Cool) —
  Violet #8F00FF, Indigo #4B0082, Turquoise #40E0D0,
  Vibrant Blue #0339F8, Vibrant Indigo #3C40C6 over cool
  greys, primitives -> semantics -> components, dark +
  light. Active = Vibrant Indigo fill, hover = Violet,
  focus/tab = muted turquoise, titlebar = Indigo depth;
  white text on dark, dark text on light (danger/ok/warn
  text now dark, AA). Pluto palette kept as documented
  legacy; PLUTO-PALETTE.md is the migration note for Pluto
  (Pluto tree untouched until Erin says).

- **Tok Mono everywhere** (Erin, 2026-12-16): the native
  rasterizer/shell now paint Tok Mono, our own font from
  RustyIDE (`docs/TOK-FONT.md`, c2360ec), replacing the 5×7
  bitmap font. Stroke source ported into `gen_font.py`, which
  generates `font.tok` (10×20px at scale 2, 15×30px heading);
  advance (12/18px), line steps, wrap and ellipsis measure are
  unchanged. All 95 printable glyphs pairwise-distinct at both
  scales (tested), dotted `0` / broken `|` / hooked `l` /
  barred `I` survive. Non-ASCII bytes paint a visible
  placeholder; `●` paints the identity dot. HTML/CSS font
  stack names `"Tok Mono"` first; no webfont embedded (not a
  TTF/OTF yet — that path lives RustyIDE-side).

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
