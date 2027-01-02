#!/usr/bin/env python3
"""Publish-dock host routing end-to-end tests (rustos R1).

Proves the runtime host branch in runtime.tok
(rt_dock_publish / rt_dock_unpublish / rt_dock_click /
rt_dock_sync) against the real runtime binary with a fake
rust-services daemon (hello + ok replies only; these
components make no services calls):

  app publishes icons -> dock component shows them ->
  dock click dispatches "dock:<app>:<id>" back to the app
  (shell.onDockClick) -> focus swap swaps the dock set ->
  unpublish restores the shell fallback -> fallback click
  opens the shell component. Plus visible denials: bad /
  duplicate / unknown icon entries dropped with reasons,
  dock-click spoofed from a non-dock component denied,
  24-icon cap, unpublish-with-nothing logged.

Components run via --component: appa (focused first),
dock (runtime/shell/dock.js + dock.tui), appb, and a
terminal stub (closed) for the fallback-open proof. The
--shell layout does not include a dock component yet;
that integration is the coordinator's, so this test
drives the dock the way a shell layout would.

Run: python3 tests/test_publish_dock_routing.py
     TOKUI_SKIP_BUILD=1 python3 tests/test_publish_dock_routing.py
"""
import glob, json, os, re, shutil, socket, subprocess
import tempfile, threading

RT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TMP = tempfile.mkdtemp(prefix=".tokui-dock-test-",
                       dir=os.path.dirname(os.path.dirname(RT)))
passed = failed = 0
failures = []

def check(name, cond, detail=""):
    """Records one test check result."""
    global passed, failed
    if cond:
        passed += 1
    else:
        failed += 1
        failures.append(f"{name}: {detail}")

def fake_daemon(path):
    """Runs a fake services daemon for a test."""
    srv = socket.socket(socket.AF_UNIX)
    srv.bind(path)
    srv.listen(4)
    def serve():
        """Serves fake daemon requests until stopped."""
        while True:
            try:
                conn, _ = srv.accept()
            except OSError:
                return
            f = conn.makefile("rb")
            for line in f:
                try:
                    m = json.loads(line)
                except Exception:
                    continue
                if m.get("type") == "hello":
                    conn.sendall(b'{"v":1,"type":"hello",'
                                 b'"ok":true,"capabilities":[]}\n')
                elif m.get("type") == "request":
                    conn.sendall((json.dumps(
                        {"v": 1, "type": "reply", "id": m.get("id"),
                         "ok": True, "result": {}}) + "\n").encode())
            conn.close()
    threading.Thread(target=serve, daemon=True).start()
    return srv

def frame_files(prefix):
    """Returns the frame files a run produced."""
    def num(f):
        """Extracts the number from a frame filename."""
        m = re.search(r"\.frame(\d+)\.", f)
        return int(m.group(1)) if m else 0
    return sorted(glob.glob(prefix + ".frame*.scene.json"),
                  key=num)

def scenes(prefix):
    """Returns the scenes from a run."""
    return [json.load(open(f)) for f in frame_files(prefix)]

def comp_texts(scene, name):
    """Returns the texts of one component in a scene."""
    for c in scene.get("components", []):
        if c["name"] == name and c.get("scene"):
            return [o["text"] for o in c["scene"]["ops"]
                    if o["op"] == "text"]
    return []

def comp_ids(scene, name):
    """Returns the component ids in a scene."""
    for c in scene.get("components", []):
        if c["name"] == name and c.get("scene"):
            return [o["id"] for o in c["scene"]["ops"]
                    if o.get("id")]
    return []

def comp_of(scene, name):
    """Returns the component owning a scene element."""
    for c in scene.get("components", []):
        if c["name"] == name:
            return c
    return None

def any_frame(scs, comp, text):
    # scene text ops wrap/ellipsise at dock width, so match
    # against the joined texts of a frame as well as exact
    """Reports whether any frame matches a predicate."""
    return any(text in comp_texts(sc, comp)
               or text in " ".join(comp_texts(sc, comp))
               for sc in scs)

def main():
    """Program entry point."""
    if not os.environ.get("TOKUI_SKIP_BUILD"):
        r = subprocess.run(["sh", os.path.join(RT, "build.sh")],
                           capture_output=True, text=True,
                           timeout=600)
        check("runtime builds", r.returncode == 0, r.stderr[-500:])
        if r.returncode != 0:
            print("\n".join(failures))
            return 1
    sock = os.path.join(TMP, "svc.sock")
    srv = fake_daemon(sock)
    work = os.path.join(TMP, "work")
    os.makedirs(work)
    def w(name, text):
        """Writes a test fixture file."""
        p = os.path.join(work, name)
        open(p, "w").write(text)
        return p

    appa = w("appa.js", """
var status = "appa ready";
shell.publishDock([
  {id: "brush", title: "Brush", desc: "Paint", icon: "image",
   badge: "3"},
  {id: "bad id!", title: "Bad"},
  {id: "brush", title: "Dup"},
  {id: "off", title: "Off", disabled: true},
  {id: "mystery", title: "Mystery", icon: "nope"}
]);
shell.onDockClick(function (intent) {
  status = "dock clicked " + intent.id + " " +
    intent.dispatchId;
  ui.update();
});
ui.on("focus-b", "click", function () { shell.focus("appb"); });
ui.on("unpublish", "click", function () {
  shell.unpublishDock();
});
ui.on("spoof-click", "click", function () {
  shell.dockClick("brush");
});
ui.template(function () {
  return 'window "AppA" { col pad=4 gap=3 { label "' +
    status + '" id=status' +
    ' button "Focus B" id=focus-b' +
    ' button "Unpublish" id=unpublish' +
    ' button "Spoof" id=spoof-click } }';
});
""")
    appb = w("appb.js", """
var status = "appb ready";
shell.publishDock([
  {id: "code", title: "Code", desc: "Edit", icon: "file"}
]);
shell.onDockClick(function (intent) {
  status = "dock clicked " + intent.id + " " +
    intent.dispatchId;
  ui.update();
});
ui.on("focus-a", "click", function () { shell.focus("appa"); });
ui.template(function () {
  return 'window "AppB" { col pad=4 gap=3 { label "' +
    status + '" id=status' +
    ' button "Focus A" id=focus-a } }';
});
""")
    term = w("terminal.js", """
ui.template(function () {
  return 'window "Terminal" { col pad=4 { ' +
    'label "terminal stub open" } }';
});
""")
    dock_js = os.path.join(RT, "shell", "dock.js")
    dock_tui = os.path.join(RT, "shell", "dock.tui")
    prefix = os.path.join(TMP, "dockrun")
    args = [os.path.join(RT, "runtime"),
            "--socket", sock, "--token", "test-token",
            "--root", TMP, "--out", prefix,
            "--w", "960", "--h", "520",
            "--prelude", os.path.join(RT, "prelude.js"),
            "--component", f"appa:{appa}::96:0:400:400:1",
            "--component", f"dock:{dock_js}:{dock_tui}:0:0:96:400:1",
            "--component", f"appb:{appb}::496:0:400:400:1",
            "--component", f"terminal:{term}::96:400:400:100:0",
            "--event", "pointer:down:48,164",
            "--event", "click:dock:dock-0",
            "--event", "click:dock:dock-1",
            "--event", "click:appa:spoof-click",
            "--event", "click:appa:focus-b",
            "--event", "click:dock:dock-0",
            "--event", "click:appb:focus-a",
            "--event", "click:appa:unpublish",
            "--event", "click:dock:dock-2",
            "--event", "click:appa:unpublish"]
    r = subprocess.run(args, cwd=RT, timeout=120,
                       capture_output=True, text=True)
    check("dock run exits 0", r.returncode == 0, r.stderr[-800:])
    check("dock run no js/compile errors",
          "js error" not in r.stderr
          and "compile failed" not in r.stderr, r.stderr[-800:])
    scs = scenes(prefix)
    check("dock frames rendered", len(scs) >= 8, str(len(scs)))

    # publish: stored, validated, dock shows focused appa set
    check("publish logged with counts",
          "dock: publish appa icons=3 dropped=2" in r.stdout,
          r.stdout[-1200:])
    check("appb publish stored while unfocused",
          "dock: publish appb icons=1 dropped=0" in r.stdout,
          r.stdout[-1200:])
    check("bad icon id dropped visibly",
          "dropped icon with bad id" in r.stderr, r.stderr[-800:])
    check("duplicate icon id dropped visibly",
          "dropped duplicate icon id brush" in r.stderr,
          r.stderr[-800:])
    check("unknown icon name normalised visibly",
          "unknown icon name nope, using star" in r.stderr,
          r.stderr[-800:])
    check("dock view appa app-source logged",
          "dock: view app=appa source=app icons=3" in r.stdout,
          r.stdout[-1200:])
    check("dock shows appa label + app dock status",
          any_frame(scs, "dock", "appa")
          and any_frame(scs, "dock", "app dock"))
    # brush button label "B 3" ellipsises at dock width;
    # off/mystery initials + the 3-button count pin the set
    check("dock shows off + mystery initials",
          any_frame(scs, "dock", "O")
          and any_frame(scs, "dock", "M"))
    check("dock has exactly 3 icon buttons for appa",
          any("dock-2" in comp_ids(sc, "dock")
              and "dock-3" not in comp_ids(sc, "dock")
              for sc in scs))

    check("pointer click on dock icon dispatches, no focus steal",
          "pointer click dock:dock-0" in r.stdout
          and any(sc.get("focused") == "appa" for sc in scs[1:3]),
          r.stdout[-1200:])

    # click routing back to owning app; disabled + spoof denied
    check("dock click dispatched log",
          "dock: click dock:appa:brush -> dispatch" in r.stdout,
          r.stdout[-1200:])
    check("appa received dock click intent",
          any_frame(scs, "appa",
                    "dock clicked brush dock:appa:brush"))
    check("disabled icon click not dispatched",
          "dock clicked off" not in r.stdout
          and not any_frame(scs, "appa",
                            "dock clicked off dock:appa:off"))
    check("spoofed dock-click from app denied visibly",
          "dock-click denied for appa" in r.stderr,
          r.stderr[-800:])

    # focus swap swaps dock set; click routes to appb
    check("focus swap dock view appb logged",
          "dock: view app=appb source=app icons=1" in r.stdout,
          r.stdout[-1200:])
    check("dock shows appb label after focus swap",
          any_frame(scs, "dock", "appb")
          and any_frame(scs, "dock", "C"))
    check("appb received dock click intent",
          any_frame(scs, "appb",
                    "dock clicked code dock:appb:code"))

    # focus back, unpublish -> shell fallback, fallback click opens
    check("unpublish logged",
          "dock: unpublish appa" in r.stdout, r.stdout[-1200:])
    check("fallback view logged after unpublish",
          "dock: view app=shell source=fallback icons=4"
          in r.stdout, r.stdout[-1200:])
    # status text ellipsises at dock width ("fal..."), so
    # pin the fallback by shell label + A/F/T/S initials
    check("dock shows shell fallback after unpublish",
          any_frame(scs, "dock", "shell")
          and any_frame(scs, "dock", "A")
          and any_frame(scs, "dock", "F")
          and any_frame(scs, "dock", "T")
          and any_frame(scs, "dock", "S"))
    check("fallback click opens terminal log",
          "dock: click fallback:terminal -> open" in r.stdout,
          r.stdout[-1200:])
    final = scs[-1] if scs else {}
    check("terminal stub open + focused at end",
          comp_of(final, "terminal") is not None
          and comp_of(final, "terminal")["open"]
          and final.get("focused") == "terminal",
          str(final.get("focused")))
    check("second unpublish logged, not silent",
          "dock: unpublish appa (nothing published)" in r.stdout,
          r.stdout[-1200:])

    # cap: 30 published -> 24 kept, dropped counted
    many = w("many.js", """
var icons = [];
for (var i = 0; i < 30; i++)
  icons.push({id: "t" + i, title: "T" + i, icon: "star"});
shell.publishDock(icons);
ui.template(function () {
  return 'window "Many" { col pad=4 { label "many ready" } }';
});
""")
    prefix2 = os.path.join(TMP, "manyrun")
    args2 = [os.path.join(RT, "runtime"),
             "--socket", sock, "--token", "test-token",
             "--root", TMP, "--out", prefix2,
             "--w", "640", "--h", "400",
             "--prelude", os.path.join(RT, "prelude.js"),
             "--component", f"many:{many}::96:0:400:400:1",
             "--component",
             f"dock:{dock_js}:{dock_tui}:0:0:96:400:1"]
    r2 = subprocess.run(args2, cwd=RT, timeout=120,
                        capture_output=True, text=True)
    scs2 = scenes(prefix2)
    check("cap run exits 0", r2.returncode == 0, r2.stderr[-800:])
    # prelude slices to 24 before queueing, so the host
    # sees exactly the cap (its own cap is defence in depth)
    check("24-icon cap: host stores exactly 24",
          "dock: publish many icons=24 dropped=0" in r2.stdout,
          r2.stdout[-800:])
    check("dock renders dock-23 but not dock-24",
          any("dock-23" in comp_ids(sc, "dock") for sc in scs2)
          and not any("dock-24" in comp_ids(sc, "dock")
                      for sc in scs2))

    srv.close()
    if not os.environ.get("TOKUI_KEEP_TMP"):
        shutil.rmtree(TMP, ignore_errors=True)
    print(f"publish-dock routing tests: {passed} passed, "
          f"{failed} failed")
    for f in failures:
        print("FAIL", f)
    return 1 if failed else 0

if __name__ == "__main__":
    raise SystemExit(main())
