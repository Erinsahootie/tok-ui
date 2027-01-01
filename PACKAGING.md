# tok-ui packaging

Version 0.99.99 (see `VERSION` and `CHANGELOG.md`).
Licence: GPL-3.0-or-later.

## Build requirements

- Tok compiler: a tok-lang checkout (`$TOK_LANG`, else
  `../tok-lang` / `../../tok-lang`). No module-manifest
  convention exists in Tok yet — `use "file.tok"` is
  path-based, one namespace, include-once — so packaging
  follows the project convention instead: `VERSION` file +
  stage-based semantic versioning, and this document.
- `clang` (or `$CC`) + `ar` for libtokui; `python3`.
- Runtime binary additionally needs tok-js (`$TOK_JS`, else
  sibling) and rust-services at run time.
- Rust crate: cargo; `build.rs` runs tokc (same TOK_LANG
  rule) — no prebuilt object in the tarball, by design.
- wgpu painter crate (`crates/tokui-wgpu`): cargo +
  Rust 1.92+ (wgpu 28); not built by build.sh, hosts enable it
  explicitly. See docs/wgpu-painter.md.

## Commands

```sh
bash build.sh                    # CLI + lib + demo
bash build.sh lib                # libtokui.a + libtokui.so
bash build.sh install [PREFIX]   # default ~/.local
bash build.sh uninstall [PREFIX]
bash build.sh dist               # dist/tok-ui-0.99.99.tar.gz + sha256
bash build.sh clean
```

Note: if `build.sh` is not executable after extraction or
cloning, run it with `bash build.sh` rather than `./build.sh`.

## Install layout

```
PREFIX/
  bin/tokui                  CLI (tokui --version)
  bin/tok-ui-runtime         component runtime (if tok-js found)
  lib/libtokui.a  lib/libtokui.so
  lib/pkgconfig/tokui.pc
  include/tokui.h
  share/tok-ui/
    tokui.tok tokui_lib.tok tokui_cli.tok font.tok sightline.tok gen_font.py gen_sightline.py fonts/  (Tok module + bundled-font generators/TTF)
    components/  files demo component
    shell/       taskbar/launcher/terminal/files/sysinfo/settings
    prelude.js   component runtime prelude
    agent/       agent_demo.py (agent-interface client)
    examples/    hello/counter/C + README per audience
    docs/        README SPEC CHANGELOG PACKAGING llms wgpu-painter runtime README
```

C consumer: `cc app.c $(PKG_CONFIG_PATH=PREFIX/lib/pkgconfig
pkg-config --cflags --libs tokui)`. Rust consumer: path
dependency on `crates/tokui` (GPU paint:
`crates/tokui-wgpu`). Tok consumer:
`use "share/tok-ui/tokui.tok"` (path relative to importer),
call the public `tu_*` API.

## Known limitations and integration points

- **Arena sed workaround (runtime):** `runtime/build.sh`
  increases the host arena in generated assembly with `sed`
  (`__arena: .skip 67108864` → `536870912`) because tok-js
  pools exceeded tokc's fixed 64 MiB arena. tok-lang now has
  an `--arena-mib N` flag (Unreleased in tok-lang at
  packaging time). Once it is included in a coordinated
  release, replace the `sed` workaround with `--arena-mib 512`
  and remove it.
  This workaround is tracked for removal; tok-lang is
  maintained as a separate repository.
- One tokui library object per host binary; single-threaded,
  one current component (see `tokui.h`).
- x86_64 Linux is the validated library target; other Tok
  targets compile the CLI but the C ABI object is only
  exercised on x86_64.
- Approved agent grants are not persisted across restart
  (rust-services `--state-file` persists revocations and
  standing denials only).
- Design-token variance: the identity specification defines
  a softer purple for primary/active states, while the
  tok-ui shell retains Pluto blue as primary (blue for Pluto
  chrome; purple for tok-ui focus and badges).
  Hover, selected, and avatar states follow the identity
  state rule.
