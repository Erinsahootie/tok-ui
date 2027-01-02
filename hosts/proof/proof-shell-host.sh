#!/bin/sh
# tok-ui shell/host proof: run on the reference system.
#   sh hosts/proof/proof-shell-host.sh
# Checks, in order: VERSION is a 0.99.x patch, the shell
# model suite passes, the fake-host harness wires
# controller/dock/notifications/tray/launcher, and a
# generated .tui compiles with the tokui CLI when one is
# built. This proves the seam runs on that machine; the
# real-host + GPU + maintainer visual proof is CHECKLISTS.md
# and stays unticked until seen there. Evidence to
# keep: this whole output + a photo of the shell.
set -u
cd "$(dirname "$0")/../.." || exit 1
fail() { echo "PROOF shell-host: $1"; echo "COMPLETELY FAILED!!!"; exit 1; }
echo "PROOF shell-host: $(uname -srm 2>/dev/null || echo unknown)"
VERSION=$(cat VERSION 2>/dev/null) || fail "VERSION unreadable"
echo "PROOF shell-host: tok-ui $VERSION"
case "$VERSION" in
  0.99.*) ;;
  *) fail "expected 0.99.x patch line, got $VERSION" ;;
esac
command -v node >/dev/null 2>&1 || fail "node not found"
node runtime/shell/shell-models.test.mjs > /tmp/tokui-shell-tests.log 2>&1 \
  || { tail -n 20 /tmp/tokui-shell-tests.log; fail "shell tests failed"; }
tail -n 1 /tmp/tokui-shell-tests.log
node examples/host-harness-demo.mjs > /tmp/tokui-host-harness.log 2>&1 \
  || { tail -n 20 /tmp/tokui-host-harness.log; fail "host harness failed"; }
grep -q "seam proven in sandbox" /tmp/tokui-host-harness.log \
  || fail "host harness verdict missing"
echo "PROOF shell-host: fake-host harness ok (real host still owed)"
node examples/runtime-host-harness-demo.mjs > /tmp/tokui-runtime-host.log 2>&1 \
  || { tail -n 20 /tmp/tokui-runtime-host.log; fail "runtime host harness failed"; }
grep -q "routing simulated in sandbox" /tmp/tokui-runtime-host.log \
  || fail "runtime host harness verdict missing"
echo "PROOF shell-host: publishDock routing simulated (runtime branch still owed)"
node examples/stress-harness-demo.mjs > /tmp/tokui-stress.log 2>&1 \
  || { tail -n 20 /tmp/tokui-stress.log; fail "stress harness failed"; }
grep -q "caps held, restore round-trip ok" /tmp/tokui-stress.log \
  || fail "stress harness verdict missing"
grep -E '"checksum"|"elapsedMs"|"eventsPerSec"' /tmp/tokui-stress.log || true
echo "PROOF shell-host: stress harness ok (keep checksum/timing as box evidence)"
node examples/fuzz-harness-demo.mjs > /tmp/tokui-fuzz.log 2>&1 \
  || { tail -n 20 /tmp/tokui-fuzz.log; fail "fuzz harness failed"; }
grep -q "COMPLETED SUCCESS" /tmp/tokui-fuzz.log \
  || fail "fuzz harness verdict missing"
echo "PROOF shell-host: fuzz harness ok (mutated snapshots/intents)"
node examples/shell-quality-demo.mjs > /tmp/tokui-quality.log 2>&1 \
  || { tail -n 20 /tmp/tokui-quality.log; fail "shell quality demo failed"; }
grep -q "COMPLETED SUCCESS" /tmp/tokui-quality.log \
  || fail "shell quality verdict missing"
echo "PROOF shell-host: a11y/i18n/theme models ok (host applying them still owed)"
node examples/shell-interaction-demo.mjs > /tmp/tokui-interaction.log 2>&1 \
  || { tail -n 20 /tmp/tokui-interaction.log; fail "shell interaction demo failed"; }
grep -q "COMPLETED SUCCESS" /tmp/tokui-interaction.log \
  || fail "shell interaction verdict missing"
echo "PROOF shell-host: keyboard/drag-drop/undo/palette models ok (host wiring them still owed)"
node examples/shell-input-demo.mjs > /tmp/tokui-input.log 2>&1 \
  || { tail -n 20 /tmp/tokui-input.log; fail "shell input demo failed"; }
grep -q "COMPLETED SUCCESS" /tmp/tokui-input.log \
  || fail "shell input verdict missing"
echo "PROOF shell-host: gesture/pen/gamepad/voice models ok (real hardware + host speech still owed)"
node examples/shell-ui-demo.mjs > /tmp/tokui-ui.log 2>&1 \
  || { tail -n 20 /tmp/tokui-ui.log; fail "shell ui demo failed"; }
grep -q "COMPLETED SUCCESS" /tmp/tokui-ui.log \
  || fail "shell ui verdict missing"
echo "PROOF shell-host: UI models ok (animation/layout/grid/form/chart/tree/rich/date/color/emoji/font/icon/menu/dialog/tooltip/tabs; host paint still owed)"
if [ -x ./tokui ]; then
  node -e 'const V=require("./runtime/shell/view-descriptors.js");const D=require("./runtime/shell/dock-model.js");require("fs").writeFileSync("/tmp/tokui-shell-desc.tui",V.toTui(V.dockDescriptor(D.createDock().view())));' \
    || fail "descriptor generation failed"
  ./tokui /tmp/tokui-shell-desc.tui --html /tmp/tokui-shell-desc.html --w 400 --h 600 \
    || fail "generated .tui did not compile"
  echo "PROOF shell-host: generated .tui compiles"
else
  echo "PROOF shell-host: note: no ./tokui CLI built, compile check skipped"
fi
echo "PROOF shell-host: next: CHECKLISTS.md shell section + photo + maintainer verdict"
echo "COMPLETED SUCCESS!!!"
