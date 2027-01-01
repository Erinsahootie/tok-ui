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
