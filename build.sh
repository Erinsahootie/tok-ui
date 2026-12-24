#!/bin/sh
# tok-ui build / install / dist. Written in Tok; needs the Tok
# compiler (tokc.py) from a tok-lang checkout: $TOK_LANG, else
# ../tok-lang, else ../../tok-lang. Runtime additionally needs
# tok-js ($TOK_JS, else ../tok-js / ../../tok-js) -- see
# PACKAGING.md for the arena sed workaround note.
#
#   bash build.sh              CLI + library + demo outputs
#   bash build.sh lib          libtokui.a + libtokui.so only
#   bash build.sh install [PREFIX]    (default ~/.local)
#   bash build.sh uninstall [PREFIX]
#   bash build.sh dist         source tarball + sha256 in dist/
#   bash build.sh clean
set -eu
cd "$(dirname "$0")"
VERSION=$(cat VERSION)
find_tok_lang() {
  if [ -n "${TOK_LANG:-}" ]; then echo "$TOK_LANG"; return; fi
  for d in ../tok-lang ../../tok-lang; do
    if [ -f "$d/tokc.py" ]; then echo "$d"; return; fi
  done
  echo "build.sh: tok-lang not found; set TOK_LANG=/path/to/tok-lang" >&2
  exit 1
}
TOK_LANG=$(cd "$(find_tok_lang)" && pwd)
TOKC="python3 $TOK_LANG/tokc.py"
CC=${CC:-clang}
TMPD=$(mktemp -d)
trap 'rm -rf "$TMPD"' EXIT

build_cli() {
  $TOKC tokui_cli.tok --target x86_64 --elf -o "$TMPD/tokui.elf"
  cp "$TMPD/tokui.elf" tokui
  chmod +x tokui
}
build_lib() {
  $TOKC tokui_lib.tok --target x86_64 --lib -o "$TMPD/tokui_lib"
  $CC -c -fPIC "$TMPD/tokui_lib.s" -o "$TMPD/tokui_lib.o"
  ar rcs libtokui.a "$TMPD/tokui_lib.o"
  $CC -shared -fPIC "$TMPD/tokui_lib.s" -o libtokui.so -lm
  echo "lib: libtokui.a libtokui.so (tokui $VERSION)"
}
build_demo() {
  python3 make_demo_image.py
  ./tokui demo.tui --html demo.html --scene demo.json \
    --draw demo.draw.json --drawbin demo.tdl \
    --canvas demo-canvas.html --ppm demo.ppm \
    --w 960 --h 640 --check
  if command -v ffmpeg >/dev/null 2>&1; then
    ffmpeg -y -loglevel error -i demo.ppm demo.png
    echo "demo: demo.html demo.json demo.draw.json demo.tdl demo-canvas.html demo.png"
  else
    echo "demo: demo.html demo.json demo.draw.json demo.tdl demo-canvas.html demo.ppm (no ffmpeg for PNG)"
  fi
}
write_pc() { # $1 = prefix, $2 = outfile
  sed -e "s|@PREFIX@|$1|g" -e "s|@VERSION@|$VERSION|g" \
    tokui.pc.in > "$2"
}
install_all() {
  PREFIX=${1:-$HOME/.local}
  build_cli
  build_lib
  mkdir -p "$PREFIX/bin" "$PREFIX/lib/pkgconfig" \
    "$PREFIX/include" "$PREFIX/share/tok-ui/components" \
    "$PREFIX/share/tok-ui/shell" "$PREFIX/share/tok-ui/examples" \
    "$PREFIX/share/tok-ui/docs"
  install -m 755 tokui "$PREFIX/bin/tokui"
  install -m 644 libtokui.a "$PREFIX/lib/libtokui.a"
  install -m 755 libtokui.so "$PREFIX/lib/libtokui.so"
  install -m 644 tokui.h "$PREFIX/include/tokui.h"
  write_pc "$PREFIX" "$PREFIX/lib/pkgconfig/tokui.pc"
  # Tok module sources (use "tokui.tok" from a Tok host)
  install -m 644 tokui.tok tokui_lib.tok tokui_cli.tok font.tok sightline.tok gen_font.py gen_sightline.py \
    VERSION LICENSE "$PREFIX/share/tok-ui/"
  mkdir -p "$PREFIX/share/tok-ui/fonts"
  install -m 644 fonts/Sightline.ttf fonts/SIGHTLINE-NOTES.md \
    "$PREFIX/share/tok-ui/fonts/"
  # components + shell + runtime prelude/agent client
  cp runtime/demo/*.tui runtime/demo/*.js \
    "$PREFIX/share/tok-ui/components/"
  # shell resolves the files component as ../demo/files.js
  mkdir -p "$PREFIX/share/tok-ui/demo"
  cp runtime/demo/*.tui runtime/demo/*.js \
    "$PREFIX/share/tok-ui/demo/"
  cp runtime/shell/*.tui runtime/shell/*.js \
    "$PREFIX/share/tok-ui/shell/"
  install -m 644 runtime/prelude.js "$PREFIX/share/tok-ui/prelude.js"
  mkdir -p "$PREFIX/share/tok-ui/agent"
  cp runtime/agent/agent_demo.py "$PREFIX/share/tok-ui/agent/"
  cp -r examples/. "$PREFIX/share/tok-ui/examples/"
  cp README.md SPEC.md CHANGELOG.md PACKAGING.md PLUTO-PALETTE.md llms.txt \
    docs/wgpu-painter.md docs/chrome-seam.md \
    "$PREFIX/share/tok-ui/docs/"
  mkdir -p "$PREFIX/share/tok-ui/hosts/proof"
  cp hosts/proof/* "$PREFIX/share/tok-ui/hosts/proof/"
  cp hosts/README.md "$PREFIX/share/tok-ui/docs/hosts-README.md"
  cp runtime/README.md "$PREFIX/share/tok-ui/docs/runtime-README.md"
  # runtime binary: build if tok-js is around, else reuse/skip
  if TOK_JS=${TOK_JS:-} sh -c 'test -d "${TOK_JS:-../tok-js}" || test -d ../../tok-js'; then
    (cd runtime && TOK_LANG="$TOK_LANG" bash build.sh)
    install -m 755 runtime/runtime "$PREFIX/bin/tok-ui-runtime"
  elif [ -x runtime/runtime ]; then
    install -m 755 runtime/runtime "$PREFIX/bin/tok-ui-runtime"
  else
    echo "note: tok-js not found; skipping tok-ui-runtime binary" >&2
    echo "      (components/shell still installed; see PACKAGING.md)" >&2
  fi
  echo "installed tok-ui $VERSION -> $PREFIX"
  echo "  $PREFIX/bin/tokui --version"
  echo "  PKG_CONFIG_PATH=$PREFIX/lib/pkgconfig pkg-config --cflags --libs tokui"
}
uninstall_all() {
  PREFIX=${1:-$HOME/.local}
  rm -f "$PREFIX/bin/tokui" "$PREFIX/bin/tok-ui-runtime" \
    "$PREFIX/lib/libtokui.a" "$PREFIX/lib/libtokui.so" \
    "$PREFIX/lib/pkgconfig/tokui.pc" "$PREFIX/include/tokui.h"
  rm -rf "$PREFIX/share/tok-ui"
  echo "uninstalled tok-ui from $PREFIX"
}
dist_all() {
  mkdir -p dist
  STAGE="$TMPD/tok-ui-$VERSION"
  mkdir -p "$STAGE"
  # source only: no binaries, no generated demo outputs
  for f in VERSION LICENSE README.md SPEC.md CHANGELOG.md \
           PACKAGING.md PLUTO-PALETTE.md llms.txt build.sh tokui.tok \
           tokui_cli.tok tokui_lib.tok tokui.h font.tok sightline.tok \
           demo.tui make_demo_image.py gen_font.py gen_sightline.py tokui.pc.in .gitignore; do
    cp "$f" "$STAGE/"
  done
  mkdir -p "$STAGE/runtime/demo" "$STAGE/runtime/shell" \
    "$STAGE/runtime/agent" "$STAGE/runtime/tests" \
    "$STAGE/tests" "$STAGE/examples" "$STAGE/crates" \
    "$STAGE/docs" "$STAGE/hosts/proof" "$STAGE/hosts/tests"
  cp docs/wgpu-painter.md docs/chrome-seam.md "$STAGE/docs/"
  mkdir -p "$STAGE/fonts"
  cp fonts/Sightline.ttf fonts/SIGHTLINE-NOTES.md "$STAGE/fonts/"
  cp hosts/README.md "$STAGE/hosts/"
  cp hosts/proof/* "$STAGE/hosts/proof/"
  cp hosts/tests/test_proof_prep.py "$STAGE/hosts/tests/"
  cp runtime/build.sh runtime/runtime.tok runtime/prelude.js \
     runtime/host_shim.c runtime/README.md "$STAGE/runtime/"
  cp runtime/demo/*.tui runtime/demo/*.js "$STAGE/runtime/demo/"
  cp runtime/shell/*.tui runtime/shell/*.js runtime/shell/run_demo.py \
     "$STAGE/runtime/shell/"
  cp runtime/agent/agent_demo.py "$STAGE/runtime/agent/"
  cp runtime/tests/run_tests.py runtime/tests/test_imports.py \
    "$STAGE/runtime/tests/"
  cp tests/run_tests.py tests/lib_test.tok tests/lib_c_test.c \
     "$STAGE/tests/"
  cp -r examples/. "$STAGE/examples/"
  # crates without target/ (wgpu target is huge; copying it
  # just to delete it fills /tmp) or Cargo.lock
  (cd crates && tar cf - --exclude='*/target' \
     --exclude='Cargo.lock' .) | (cd "$STAGE/crates" && tar xf -)
  find "$STAGE" -name '__pycache__' -type d -prune -exec rm -rf {} +
  tar -czf "dist/tok-ui-$VERSION.tar.gz" -C "$TMPD" "tok-ui-$VERSION"
  (cd dist && sha256sum "tok-ui-$VERSION.tar.gz" \
     > "tok-ui-$VERSION.tar.gz.sha256")
  echo "dist: dist/tok-ui-$VERSION.tar.gz (+ .sha256)"
}
case "${1:-all}" in
  all) build_cli; build_lib; build_demo ;;
  lib) build_lib ;;
  cli) build_cli ;;
  install) install_all "${2:-}" ;;
  uninstall) uninstall_all "${2:-}" ;;
  dist) dist_all ;;
  clean) rm -f tokui libtokui.a libtokui.so demo.png demo.ppm \
           demo.tdl demo-image.ppm; rm -rf dist ;;
  *) echo "usage: bash build.sh [lib|cli|install [PREFIX]|uninstall [PREFIX]|dist|clean]" >&2; exit 2 ;;
esac
