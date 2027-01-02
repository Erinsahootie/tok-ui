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
cycle + missing-file error panels (parent keeps running),
Round 10 focus/slots/unmount and Round 14 declarative
children-block syntax (named/default slots, parent ids,
nested embed in a slot, unclosed-block error panel) and
Round 15 scoped slots (per-row scope, dotted lookup,
fallback scope, scoped ids, unknown placeholder visible)
and Round 17 chrome seam (host-owned tabs/bookmarks,
intent callbacks, address draft, dock edit/hide).

Run: python3 tests/test_imports.py
     TOKUI_SKIP_BUILD=1 python3 tests/test_imports.py
"""
import glob, json, os, re, shutil, socket, subprocess, sys
import tempfile, threading

RT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TMP = tempfile.mkdtemp(prefix=".tokui-imports-test-",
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

def run_runtime(sock, prefix, js, tui, clicks=(), events=()):
    """Runs the runtime against the fake daemon."""
    args = [os.path.join(RT, "runtime"),
            "--socket", sock, "--token", "test-token",
            "--root", TMP, "--js", js, "--out", prefix,
            "--prelude", os.path.join(RT, "prelude.js")]
    if tui:
        args += ["--tui", tui]
    for c in clicks:
        args += ["--click", c]
    for e in events:
        args += ["--event", e]
    return subprocess.run(args, cwd=RT, timeout=120,
                          capture_output=True, text=True)

def frame_files(prefix):
    """Returns the frame files a run produced."""
    def num(f):
        """Extracts the number from a frame filename."""
        m = re.search(r"\.frame(\d+)\.", f)
        return int(m.group(1)) if m else 0
    return sorted(glob.glob(prefix + ".frame*.scene.json"),
                  key=num)

def final_scene(prefix):
    """Returns the final scene of a run."""
    files = frame_files(prefix)
    if not files:
        return [], []
    scene = json.load(open(files[-1]))
    texts = [o["text"] for o in scene["ops"] if o["op"] == "text"]
    ids = [o["id"] for o in scene["ops"] if o.get("id")]
    return texts, ids

def all_frame_texts(prefix):
    """Returns texts across all frames of a run."""
    out = []
    for f in frame_files(prefix):
        scene = json.load(open(f))
        out.append([o["text"] for o in scene["ops"]
                    if o["op"] == "text"])
    return out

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
        """Writes a test fixture file."""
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

    # ---- Round 10: embedded focus, slots, unmount ----
    prefix = os.path.join(TMP, "focus")
    r = run_runtime(sock, prefix,
                    os.path.join(RT, "demo", "focus-demo.js"),
                    os.path.join(RT, "demo", "focus-demo.tui"),
                    events=[
                        "click:main:main--a--focusme",
                        "type:main:hello",
                        "click:main:main--b--focusme",
                        "type:main:yo",
                        "key:main:Tab",
                        "type:main:R",
                        "key:main:Tab",
                        "type:main:!",
                        "click:main:ping-a",
                        "advance:2000",
                        "click:main:toggle-a",
                        "advance:3000",
                        "click:main:toggle-a",
                        "click:main:main--a--focusme",
                        "type:main:new",
                    ])
    check("focus demo exits 0", r.returncode == 0, r.stderr[-500:])
    check("focus demo stderr clean",
          "js error" not in r.stderr
          and "compile failed" not in r.stderr, r.stderr[-500:])
    frames = all_frame_texts(prefix)
    flat = [" | ".join(t) for t in frames]
    check("typed input routes to clicked (focused) instance",
          any("Alpha: hello" in t for t in flat)
          and any("Beta: yo" in t for t in flat), " ;; ".join(flat[-3:]))
    check("Tab cycles b -> root -> a",
          any("Alpha: hello!" in t for t in flat), " ;; ".join(flat[-3:]))
    check("unmount runs hook + removes instance",
          any("Alpha unmounted" in t for t in flat), " ;; ".join(flat[-3:]))
    texts, ids = final_scene(prefix)
    joined = " ".join(texts)
    check("slot button id stays parent's (ping routes to parent)",
          "pings 1" in joined and "main--a--ping-a" not in ids
          and "ping-a" in ids, joined + " " + str(ids))
    check("unmount hook fired, root got Tab-away input",
          "gone a" in joined and "root R" in joined, joined)
    check("remount after unmount is a fresh instance",
          "Alpha: new" in texts and "Alpha: hello!" not in texts
          and "Beta: yo" in texts, joined)

    # static .tui slots: named + default + missing
    w("card.tui", 'panel { col pad=3 gap=2 { {{slot:header}} '
                  'label "card body" {{slot}} {{slot:missing}} } }\n')
    slot_parent = w("slot-parent.js", """
var show = true;
var card = ui.embed("card.tui", {
  key: "card",
  children: 'label "default slot text" id=slot-default',
  slots: { header: 'label "header slot text" id=slot-header' }
});
ui.on("kill", "click", function () {
  show = !ui.unmount("card");
  ui.update();
});
ui.template(function () {
  return 'window "Slots" { col pad=4 gap=3 {' +
    (show ? card.render() : ' label "card gone"') +
    ' button "kill" id=kill } }';
});
""")
    prefix = os.path.join(TMP, "slots")
    r = run_runtime(sock, prefix, slot_parent, None,
                    clicks=["kill"])
    check("slots run exits 0", r.returncode == 0, r.stderr[-500:])
    frames = all_frame_texts(prefix)
    flat = [" | ".join(t) for t in frames]
    check("static named + default slots splice parent source",
          any("header slot text" in t and "default slot text" in t
              and "card body" in t for t in flat),
          " ;; ".join(flat[-3:]))
    texts, ids = final_scene(prefix)
    check("ui.unmount(key) removes static instance",
          "card gone" in texts and "card body" not in texts,
          " ".join(texts))

    # ---- Round 14: declarative children-block syntax ----
    w("card2.tui", 'panel { col pad=3 gap=2 { {{slot:header}} '
                   'label "card2 body" {{slot}} '
                   '{{slot:footer}} } }\n')
    block_parent = w("block-parent.js", """
var pings = 0;
ui.on("ping", "click", function () { pings++; ui.update(); });
ui.template(function () {
  return 'window "Block" { col pad=4 gap=3 {' +
    ' label "pings ' + pings + '" bold id=status' +
    ' embed "card2.tui" key=card {' +
    '   slot header { label "block header" bold id=head }' +
    '   label "block default {braces} ok" id=body' +
    '   // a comment with a } brace' + "\\n" +
    '   embed "badge.tui" key=note text="nested badge"' +
    '   slot footer { button "ping parent" id=ping }' +
    ' }' +
    ' embed "card2.tui" key=plain {' +
    '   label "only default" id=only' +
    ' }' +
    ' } }';
});
""")
    # badge.tui lives in demo/; the block parent is in TMP,
    # so give TMP its own copy for the nested embed
    w("badge.tui", 'badge "{{text}}"\n')
    prefix = os.path.join(TMP, "block")
    r = run_runtime(sock, prefix, block_parent, None,
                    clicks=["ping", "ping"])
    check("children-block run exits 0", r.returncode == 0,
          r.stderr[-500:])
    check("children-block stderr clean",
          "js error" not in r.stderr
          and "compile failed" not in r.stderr, r.stderr[-500:])
    texts, ids = final_scene(prefix)
    joined = " ".join(texts)
    check("named + default slots splice from the block",
          "block header" in joined and "card2 body" in joined
          and "only default" in joined, joined)
    check("braces in strings/comments survive the block scan",
          "block default {braces} ok" in joined, joined)
    check("nested embed inside default slot renders",
          "nested badge" in joined, joined)
    check("slot ids stay the parent's, ping routes to parent",
          "pings 2" in joined and "ping" in ids
          and "head" in ids
          and not any(i.endswith("--ping") for i in ids),
          joined + " " + str(ids))

    # demo files: children-demo.js + card.tui as shipped
    prefix = os.path.join(TMP, "childrendemo")
    r = run_runtime(sock, prefix,
                    os.path.join(RT, "demo", "children-demo.js"),
                    os.path.join(RT, "demo", "children-demo.tui"),
                    clicks=["ping"])
    texts, ids = final_scene(prefix)
    joined = " ".join(texts)
    check("children demo renders + ping increments",
          r.returncode == 0 and "pings 1" in joined
          and "header from parent" in joined
          and "nested in slot" in joined
          and "default slot, pings 1" in joined,
          joined + " " + r.stderr[-300:])

    # unclosed children block: visible error, siblings live
    bad_parent = w("bad-block.js", """
ui.template(function () {
  return 'window "Bad" { col pad=4 gap=3 {' +
    ' label "sibling ok" id=sib' +
    ' embed "card2.tui" key=bad { label "never closed" ';
});
""")
    prefix = os.path.join(TMP, "badblock")
    r = run_runtime(sock, prefix, bad_parent, None)
    texts, ids = final_scene(prefix)
    joined = " ".join(texts)
    check("unclosed children block is a visible error panel",
          r.returncode == 0 and "sibling ok" in joined
          and "unclosed children block" in joined,
          joined + " " + r.stderr[-300:])

    # ---- Round 15: scoped slots ----
    # shipped demo: declarative block + per-row scope,
    # scoped button ids route clicks to the parent
    prefix = os.path.join(TMP, "scopeddemo")
    r = run_runtime(sock, prefix,
                    os.path.join(RT, "demo", "scoped-demo.js"),
                    os.path.join(RT, "demo", "scoped-demo.tui"),
                    clicks=["pick-1"])
    texts, ids = final_scene(prefix)
    joined = " ".join(texts)
    check("scoped demo renders header + rows with scope",
          r.returncode == 0 and "header: 3 rows" in joined
          and "0: violet (Alpha)" in joined
          and "1: turquoise (Beta)" in joined
          and "2: vibrant blue (Alpha)" in joined,
          joined + " " + r.stderr[-300:])
    check("scoped ids stay parent's, click picks the row",
          "picked row 1" in joined and "pick-1" in ids
          and not any(i.endswith("--pick-1") for i in ids),
          joined + " " + str(ids))

    # JS embed: custom items, quote escaping in scope,
    # unknown placeholder stays visible; a second rows
    # instance with no slot uses the scoped fallback;
    # default-slot scope splices twice with two scopes
    w("echo-scope.tui", 'panel { label "echo" }\n')
    w("echo-scope.js", """
ui.template(function () {
  return 'panel { col pad=3 gap=2 { ' +
    ui.slot({word: "hi", n: 2}) +
    ui.slot(null, 'label "fb {{word}}"', {word: "fallback"}) +
    ' } }';
});
""")
    rows_path = os.path.join(RT, "demo", "rows.tui")
    scoped_parent = w("scoped-parent.js", """
var rows = ui.embed(%r, {
  key: "custom",
  items: [{name: 'a "quoted" row', owner: "Alpha"},
          {name: "second", owner: "Beta"}],
  slots: { row: 'label "{{index}}={{item}} by {{owner.name}} {{nope}}" id=row-{{index}}' }
});
var bare = ui.embed(%r, {key: "bare"});
var echo = ui.embed("echo-scope.tui", {
  key: "echo",
  children: 'label "{{word}}-{{n}} {{missing}}" id=echo-{{word}}'
});
ui.template(function () {
  return 'window "Scoped" { col pad=4 gap=3 {' +
    rows.render() + bare.render() + echo.render() +
    ' } }';
});
""" % (rows_path, rows_path))
    prefix = os.path.join(TMP, "scoped")
    r = run_runtime(sock, prefix, scoped_parent, None)
    texts, ids = final_scene(prefix)
    joined = " ".join(texts)
    check("scoped JS embed: items + escaping + dotted lookup",
          r.returncode == 0
          and '0=a "quoted" row by Alpha {{nope}}' in joined
          and "1=second by Beta {{nope}}" in joined
          and "row-0" in ids and "row-1" in ids,
          joined + " " + str(ids) + " " + r.stderr[-300:])
    check("scoped fallback splices per row with scope",
          "0: violet (Alpha)" in joined
          and "2: vibrant blue (Alpha)" in joined
          and "3 rows" in joined, joined)
    check("default scoped slot: two occurrences, two scopes",
          "hi-2 {{missing}}" in joined
          and "fallback-{{n}} {{missing}}" in joined
          and "echo-hi" in ids and "echo-fallback" in ids,
          joined + " " + str(ids))

    # ---- Round 17: chrome prototype seam ----
    # Shipped demo plays the host: chrome emits intents,
    # host mutates tabs/bookmarks/history and setProps.
    # (Seam/demo only -- real Pluto dock stays mockup.)
    prefix = os.path.join(TMP, "chrome")
    r = run_runtime(sock, prefix,
                    os.path.join(RT, "demo", "chrome-demo.js"),
                    os.path.join(RT, "demo", "chrome-demo.tui"),
                    events=[
                        "click:main:main--chrome--tab-1",
                        "click:main:main--chrome--bm-1",
                        "click:main:main--chrome--back",
                        "click:main:main--chrome--dock-edit",
                        "click:main:main--chrome--bm-add",
                        "click:main:main--chrome--bm-del-0",
                        "click:main:main--chrome--dock-edit",
                        "click:main:main--chrome--dock-toggle",
                        "click:main:main--chrome--dock-toggle",
                        "click:main:main--chrome--new-tab",
                        "click:main:main--chrome--close-3",
                        "click:main:main--chrome--star",
                    ])
    check("chrome demo exits 0", r.returncode == 0,
          r.stderr[-500:])
    check("chrome demo stderr clean",
          "js error" not in r.stderr
          and "compile failed" not in r.stderr,
          r.stderr[-500:])
    frames = all_frame_texts(prefix)
    flat = [" | ".join(t) for t in frames]
    check("chrome tab + bookmark intents reach host",
          any("intent: select tab 1" in t for t in flat)
          and any("intent: bookmark 1" in t for t in flat)
          and any("intent: back" in t for t in flat),
          " ;; ".join(flat[-3:]))
    check("chrome dock edit add/remove intents reach host",
          any("intent: add bookmark 2" in t for t in flat)
          and any("intent: remove bookmark 0" in t
                  for t in flat),
          " ;; ".join(flat[-3:]))
    check("chrome new/close tab + star intents reach host",
          any("intent: new tab 3" in t for t in flat)
          and any("intent: close tab 3" in t for t in flat),
          " ;; ".join(flat[-3:]))
    texts, ids = final_scene(prefix)
    joined = " ".join(texts)
    check("chrome final state is host truth (starred)",
          "intent: star on" in joined
          and "Starred" in texts
          and "main--chrome--tab-0" in ids
          and "page slot: host paints here" in joined,
          joined + " " + str(ids))

    # Address draft: click field, type, Backspace, Enter
    # navigates the draft; Escape cancels to props.
    prefix = os.path.join(TMP, "chrome-addr")
    r = run_runtime(sock, prefix,
                    os.path.join(RT, "demo", "chrome-demo.js"),
                    os.path.join(RT, "demo", "chrome-demo.tui"),
                    events=[
                        "click:main:main--chrome--address",
                        "type:main:tok",
                        "key:main:Backspace",
                        "key:main:Enter",
                        "click:main:main--chrome--address",
                        "type:main:zzz",
                        "key:main:Escape",
                        "click:main:main--chrome--go",
                    ])
    texts, ids = final_scene(prefix)
    joined = " ".join(texts)
    frames = all_frame_texts(prefix)
    flat = [" | ".join(t) for t in frames]
    check("chrome address draft Enter navigates edited URL",
          r.returncode == 0 and any(
              "intent: navigate https://example.org/to"
              in t for t in flat),
          " ;; ".join(flat[-3:]) + r.stderr[-300:])
    check("chrome address Escape cancels draft, Go uses props",
          "intent: navigate https://example.org/to"
          in joined and "zzz" not in joined, joined)

    # Loading + page slot + disabled nav from props.
    chrome_path = os.path.join(RT, "demo", "chrome.tui")
    chrome_parent = w("chrome-parent.js", """
var c = ui.embed(%r, {
  key: "c",
  tabs: [{title: "Only", url: "https://example.org/"}],
  active: 0, bookmarks: [], address: "https://example.org/",
  loading: 42, canBack: false, canForward: false,
  starred: true,
  slots: { page: 'label "host page content" id=host-slot' }
});
ui.template(function () {
  return 'window "Chrome props" { col pad=4 gap=3 {' +
    c.render() + ' } }';
});
""" % chrome_path)
    prefix = os.path.join(TMP, "chrome-props")
    r = run_runtime(sock, prefix, chrome_parent, None)
    texts, ids = final_scene(prefix)
    joined = " ".join(texts)
    check("chrome loading + starred + page slot from props",
          r.returncode == 0 and "Loading 42%" in joined
          and "Starred" in texts
          and "host page content" in joined
          and "host-slot" in ids,
          joined + " " + str(ids) + r.stderr[-300:])

    srv.close()
    if not os.environ.get("TOKUI_KEEP_TMP"):
        shutil.rmtree(TMP, ignore_errors=True)
    print(f"imports tests: {passed} passed, {failed} failed")
    for f in failures:
        print("FAIL", f)
    return 1 if failed else 0

if __name__ == "__main__":
    sys.exit(main())
