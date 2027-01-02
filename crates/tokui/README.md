# tokui (Rust crate)

Safe Rust wrapper over the tok-ui library (written in Tok).
Identity colours use the project vibrant palette (see the
design tokens in ../../SPEC.md; active #3C40C6, hover
#8F00FF, focus #2EB8A8). Version 0.99.99.
Licence: GPL-3.0-or-later.

```rust
let mut ui = tokui::Tokui::new()?;
ui.compile("window \"hi\" { label \"hello\" }", "hi.tui", 320, 200)?;
ui.paint();
std::fs::write("hi.ppm", ui.ppm())?;
```

Build requirement: `build.rs` compiles the Tok
library object with `tokc.py`, so a tok-lang checkout must be
reachable via `TOK_LANG=/path/to/tok-lang` or as a sibling of
the tok-ui repository. No prebuilt object is included in the tarball.
Single-instance by design (the library is single-threaded
with one current component); a second live `Tokui` returns
`Error::Busy`. See `../../examples/README.md`.

Host contract v2 seam: `host_caps_set` / `host_caps`,
`fullscreen_request` / `fullscreen_state` /
`fullscreen_pending` / `fullscreen_report`, `outputs`
(with `output_add` / `output_flags` / `output_work` /
`output_name_set` for the host side), `window_placement`
/ `placement_report`, and `file_dialog_request` /
`file_dialog_pending` / `file_dialog_result_paths` /
`file_dialog_clear`. Status codes and states match the
C host contract (`hosts/tokui_host.h`): unsupported is
a plain code, never a fake success. See `../../SPEC.md`
(Host contract v2 additions).
