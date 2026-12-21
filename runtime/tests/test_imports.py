#!/usr/bin/env python3
"""Component imports (ui.embed / embed node) end-to-end tests.

Fast companion to run_tests.py: a fake rust-services daemon
(hello + ok replies only -- embedded components here make no
services calls) instead of building the real daemon. Covers:
embed renders with props, two instances with independent
state, click routing to the right instance, namespaced ids,
declarative embed node with state surviving re-renders,
nested embeds, setProps preserving child state, static
.tui-only component with {{prop}} substitution, and visible
cycle + missing-file error panels (parent keeps running).

Run: python3 tests/test_imports.py
     TOKUI_SKIP_BUILD=1 python3 tests/test_imports.py
"""
import glob, json, os, shutil, socket, subprocess, sys
import tempfile, threading

RT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TMP = tempfile.mkdtemp(prefix=".tokui-imports-test-",
                       dir=os.path.dirname(os.path.dirname(RT)))
passed = failed = 0
failures = []

def check(name, cond, detail=""):
    global passed, failed
    if cond:
        passed += 1
    else:
        failed += 1
        failures.append(f"{name}: {detail}")

def fake_daemon(path):
    srv = socket.socket(socket.AF_UNIX)
    srv.bind(path)
    srv.listen(4)
    def serve():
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

def run_runtime(sock, prefix, js, tui, clicks=()):
    args = [os.path.join(RT, "runtime"),
            "--socket", sock, "--token", "test-token",
            "--root", TMP, "--js", js, "--out", prefix,
            "--prelude", os.path.join(RT, "prelude.js")]
    if tui:
        args += ["--tui", tui]
    for c in clicks:
        args += ["--click", c]
    return subprocess.run(args, cwd=RT, timeout=120,
                          capture_output=True, text=True)

def final_scene(prefix):
    files = sorted(glob.glob(prefix + ".frame*.scene.json"))
    if not files:
        return [], []
    scene = json.load(open(files[-1]))
    texts = [o["text"] for o in scene["ops"] if o["op"] == "text"]
    ids = [o["id"] for o in scene["ops"] if o.get("id")]
    return texts, ids

def main():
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
    counter = os.path.join(RT, "demo", "counter.tui")

    # ---- demo: two counter instances + static badge ----
    prefix = os.path.join(TMP, "demo")
    r = run_runtime(sock, prefix,
                    os.path.join(RT, "demo", "embed-demo.js"),
                    os.path.join(RT, "demo", "embed-demo.tui"),
                    clicks=["main--apples--inc",
                            "main--apples--inc",
                            "main--pears--dec"])
    check("demo exits 0", r.returncode == 0, r.stderr[-500:])
    check("demo stderr clean", "js error" not in r.stderr
          and "compile failed" not in r.stderr, r.stderr[-500:])
    texts, ids = final_scene(prefix)
    check("embed renders with props (label+start)",
          "Apples: 4" in texts and "Pears: 4" in texts,
          " | ".join(texts))
    check("two instances independent state + click routing",
          "Apples: 4" in texts and "Pears: 5" not in texts
          and "Apples: 2" not in texts, " | ".join(texts))
    check("static .tui embed + {{prop}} substitution",
          "static .tui embed" in texts, " | ".join(texts))
    check("ids namespaced per instance, no bare ids",
          "main--apples--inc" in ids and "main--pears--inc" in ids
          and "inc" not in ids and "count" not in ids, str(ids))

    # ---- nested, declarative, setProps, cycle, missing ----
    work = os.path.join(TMP, "work")
    os.makedirs(work)
    def w(name, text):
        p = os.path.join(work, name)
        open(p, "w").write(text)
        return p
    w("outer.tui", 'panel { label "Outer" }\n')
    w("outer.js", """
var inner = ui.embed(%r, {key: "inner", label: "Nested", start: 10});
ui.template(function () {
  return 'panel { col pad=3 gap=2 { label "Outer" bold ' +
         inner.render() + ' } }';
});
""" % counter)
    w("cycle-a.tui", 'panel { label "A" }\n')
    w("cycle-a.js", """
var b = ui.embed("cycle-b.tui", {key: "b"});
ui.template(function () {
  return 'panel { col pad=3 { label "Cycle A" ' + b.render() +
         ' } }';
});
""")
    w("cycle-b.tui", 'panel { label "B" }\n')
    w("cycle-b.js", """
var a = ui.embed("cycle-a.tui", {key: "a"});
ui.template(function () {
  return 'panel { col pad=3 { label "Cycle B" ' + a.render() +
         ' } }';
});
""")
    parent = w("parent.js", """
var outer = ui.embed("outer.tui", {key: "outer"});
var cyc = ui.embed("cycle-a.tui", {key: "cyc"});
var miss = ui.embed("nope.tui", {key: "miss"});
var ren = ui.embed(%r, {key: "ren", label: "Before", start: 7});
ui.on("rename", "click", function () {
  ren.setProps({label: "After"});
});
ui.template(function () {
  return 'window "Imports" { col pad=4 gap=3 {' +
    outer.render() + cyc.render() + miss.render() +
    ren.render() +
    ' embed "%s" key=decl label="Decl" start=1' +
    ' button "Rename" id=rename } }';
});
""" % (counter, counter))
    prefix = os.path.join(TMP, "imports")
    r = run_runtime(sock, prefix, parent, None,
                    clicks=["main--outer--inner--inc",
                            "main--decl--inc", "main--decl--inc",
                            "main--ren--inc", "rename"])
    check("imports run exits 0 (errors are panels, not crashes)",
          r.returncode == 0, r.stderr[-500:])
    texts, ids = final_scene(prefix)
    joined = " ".join(texts)
    check("nested embed renders + nested click routing",
          "Nested: 11" in texts
          and "main--outer--inner--inc" in ids, joined)
    check("declarative embed state survives re-renders",
          "Decl: 3" in texts, joined)
    check("setProps updates props, preserves child state",
          "After: 8" in texts and "Before: 8" not in texts,
          joined)
    check("cycle error visible in UI",
          "component error" in texts
          and "component cycle" in joined
          and "cycle-a" in joined and "cycle-b" in joined,
          joined)
    check("missing file error visible in UI",
          "component not found" in joined and "nope" in joined,
          joined)
    check("cycle + missing also logged",
          "component cycle" in r.stderr
          and "component not found" in r.stderr, r.stderr[-500:])
    check("parent survives embed errors (siblings render)",
          "Outer" in texts and "Cycle A" in texts
          and "Cycle B" in texts, joined)

    srv.close()
    if not os.environ.get("TOKUI_KEEP_TMP"):
        shutil.rmtree(TMP, ignore_errors=True)
    print(f"imports tests: {passed} passed, {failed} failed")
    for f in failures:
        print("FAIL", f)
    return 1 if failed else 0

if __name__ == "__main__":
    sys.exit(main())
