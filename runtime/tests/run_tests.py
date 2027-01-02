#!/usr/bin/env python3
"""tok-ui component runtime + shell v1 end-to-end tests.

Builds the runtime (Tok host + shim), tokui, and the rust-services
daemon; runs the demo files-panel component and the full shell
(taskbar/launcher/terminal/files/sysinfo) against a temp root
with a full token and a limited token; checks rendered scene text,
scripted click/type/key/advance events, focus/z-order, the
capability-denial paths, bad-component isolation, token via
env/fd, composite draw list, bench output, and in-process vs
--shellout byte parity (same events, identical frames).
Run: python3 tests/run_tests.py
"""
import glob, json, os, re, shutil, subprocess, sys, tempfile, time

RT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TOKUI_DIR = os.path.dirname(RT)
WORKSPACE = os.path.dirname(TOKUI_DIR)
DAEMON_DIR = os.path.join(WORKSPACE, "example-owner", "rustos", "rust-services")
# Frame PPMs are ~1.8 MB each and a full run writes well over
# 100 MB: keep TMP on the workspace disk, not tmpfs /tmp.
TMP = tempfile.mkdtemp(prefix=".tokui-runtime-test-",
                       dir=WORKSPACE)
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

def run(cmd, **kw):
    """Runs the program under test and returns its outputs."""
    return subprocess.run(cmd, capture_output=True, text=True, **kw)

def build():
    """Builds the binary under test."""
    r = run(["sh", os.path.join(RT, "build.sh")], timeout=600)
    check("runtime builds", r.returncode == 0, r.stderr[-500:])
    if not os.path.exists(os.path.join(TOKUI_DIR, "tokui")):
        r = run(["sh", os.path.join(TOKUI_DIR, "build.sh")], timeout=600)
        check("tokui builds", r.returncode == 0, r.stderr[-500:])
    env = dict(os.environ)
    env["PATH"] = os.path.expanduser("~/.cargo/bin") + ":" + env["PATH"]
    r = run(["cargo", "build"], cwd=DAEMON_DIR, env=env, timeout=900)
    check("daemon builds", r.returncode == 0, r.stderr[-500:])
    return os.path.join(DAEMON_DIR, "target", "debug", "rust-services")

def scene_texts(prefix, frame=None):
    """Returns the text strings in a scene."""
    files = sorted(glob.glob(prefix + ".frame*.scene.json"))
    if not files:
        return [], None
    f = files[frame] if frame is not None else files[-1]
    scene = json.load(open(f))
    return [o["text"] for o in scene["ops"] if o["op"] == "text"], f

def runtime(sock, token, root, prefix, clicks=(), js=None, tui=None):
    """Runs the component runtime for a test."""
    args = [os.path.join(RT, "runtime"),
            "--socket", sock, "--token", token, "--root", root,
            "--tui", tui or os.path.join(RT, "demo", "files.tui"),
            "--js", js or os.path.join(RT, "demo", "files.js"),
            "--out", prefix,
            "--tokui", os.path.join(TOKUI_DIR, "tokui"),
            "--prelude", os.path.join(RT, "prelude.js")]
    for c in clicks:
        args += ["--click", c]
    return run(args, cwd=RT, timeout=120)

def shell_scene(prefix):
    """Returns the shell scene for a test."""
    files = sorted(glob.glob(prefix + ".frame*.scene.json"),
                   key=lambda p: int(re.search(r"frame(\d+)", p).group(1)))
    if not files:
        return None, []
    return json.load(open(files[-1])), files

def comp_texts(scene, name):
    """Returns the texts of one component in a scene."""
    for c in scene["components"]:
        if c["name"] == name and c["scene"]:
            return [o["text"] for o in c["scene"]["ops"]
                    if o["op"] == "text"]
    return []

def comp_of(scene, name):
    """Returns the component owning a scene element."""
    for c in scene["components"]:
        if c["name"] == name:
            return c
    return None

def shell_run(sock, root, prefix, events, token="full-token",
              clock="21:59:00", env_token=False, extra=()):
    """Runs the shell against a fake daemon and returns its frames."""

    """Runs the shell for a test and returns its frames."""
    args = [os.path.join(RT, "runtime"),
            "--socket", sock, "--root", root,
            "--shell", os.path.join(RT, "shell"),
            "--out", prefix,
            "--tokui", os.path.join(TOKUI_DIR, "tokui"),
            "--prelude", os.path.join(RT, "prelude.js"),
            "--clock", clock]
    env = dict(os.environ)
    if env_token:
        args += ["--token-env", "TOKUI_TEST_TOKEN"]
        env["TOKUI_TEST_TOKEN"] = token
    else:
        args += ["--token", token]
    args += list(extra)
    for e in events:
        args += ["--event", e]
    return run(args, cwd=RT, timeout=180, env=env)

def main():
    """Program entry point."""
    daemon_bin = build()
    root = os.path.join(TMP, "root")
    os.makedirs(os.path.join(root, "sub"))
    open(os.path.join(root, "alpha.txt"), "w").write("alpha\n")
    open(os.path.join(root, "beta.md"), "w").write("beta\n")
    sock = os.path.join(TMP, "svc.sock")
    config = os.path.join(TMP, "config.toml")
    with open(config, "w") as f:
        f.write('[tokens]\n')
        f.write(f'"full-token" = ["system:read", "files:read:{root}", "process:run"]\n')
        f.write(f'"limited-token" = ["system:read", "files:read:{root}"]\n')
        f.write(f'''
[[identities]]
name = "erin"
kind = "human"
token = "human-token"
grants = ["agent:approve", "audit:read:all", "system:read",
          "process:run", "files:read:{root}"]
[[identities]]
name = "hello-nurse"
kind = "agent"
token = "agent-token"
grants = ["shell:read", "shell:act:launcher",
          "shell:act:terminal", "shell:window", "audit:read"]
expires_at = 1999999999
[[identities]]
name = "reader"
kind = "agent"
token = "reader-token"
grants = ["shell:read"]
[[identities]]
name = "old"
kind = "agent"
token = "expired-token"
grants = ["shell:read"]
expires_at = 1000000000
[[identities]]
name = "requester"
kind = "agent"
token = "requester-token"
grants = ["shell:read", "shell:act:launcher", "audit:read"]
[[identities]]
name = "revokee"
kind = "agent"
token = "revokee-token"
grants = ["shell:read", "shell:act:terminal"]
''')
    daemon = subprocess.Popen(
        [daemon_bin, "--socket", sock, "--config", config],
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    try:
        for _ in range(100):
            if os.path.exists(sock):
                break
            time.sleep(0.05)
        check("daemon socket up", os.path.exists(sock))

        # ---- full token: load, list, click, streamed output ----
        prefix = os.path.join(TMP, "full")
        r = runtime(sock, "full-token", root, prefix,
                    clicks=["run-btn", "run-btn", "run-btn"])
        check("full run exits 0", r.returncode == 0, r.stderr[-500:])
        check("hello capabilities logged",
              "process:run" in r.stdout, r.stdout[:300])
        texts0, _ = scene_texts(prefix, frame=0)
        check("frame0 is initial structure",
              "(loading)" in texts0, str(texts0))
        # frame after initial settle (before any click output)
        all_frames = sorted(glob.glob(prefix + ".frame*.scene.json"))
        check("multiple frames rendered", len(all_frames) >= 4,
              str(all_frames))
        texts, last = scene_texts(prefix)
        joined = " | ".join(texts)
        check("file names rendered",
              all(n in texts for n in ("alpha.txt", "beta.md", "sub")),
              joined)
        check("system.info header rendered",
              any("kernel" in t and "cpus" in t for t in texts), joined)
        check("command output rendered",
              any("hello from rust-services" in t for t in texts), joined)
        check("exit status rendered", "exit 0" in texts, joined)
        draw = json.load(open(last.replace(".scene.json", ".draw.json")))
        check("draw list has ops", len(draw.get("ops", [])) > 50,
              str(len(draw.get("ops", []))))
        ppm = last.replace(".scene.json", ".ppm")
        with open(ppm, "rb") as f:
            head = f.read(15)
        check("ppm raster written", head.startswith(b"P6"), repr(head))
        if shutil.which("ffmpeg"):
            png = ppm.replace(".ppm", ".png")
            rr = run(["ffmpeg", "-y", "-loglevel", "error",
                      "-i", ppm, png])
            ok = rr.returncode == 0 and open(png, "rb").read(8) == \
                b"\x89PNG\r\n\x1a\n"
            check("ppm converts to png", ok, rr.stderr[-200:])
        benches = [int(m) for m in
                   re.findall(r"bench click run-btn -> repaint (\d+) ms",
                              r.stdout)]
        check("bench reported per click", len(benches) == 3, r.stdout)
        if benches:
            med = sorted(benches)[len(benches) // 2]
            print(f"bench click->repaint ms: {benches} median {med}")

        # ---- limited token: denial visible, component survives ----
        prefix = os.path.join(TMP, "limited")
        r = runtime(sock, "limited-token", root, prefix,
                    clicks=["run-btn"])
        check("limited run exits 0", r.returncode == 0, r.stderr[-500:])
        texts, _ = scene_texts(prefix)
        joined = " | ".join(texts)
        check("limited still lists files", "alpha.txt" in texts, joined)
        check("denial visible in UI",
              any("denied" in t for t in texts), joined)
        check("no command output under denial",
              not any("hello from rust-services" in t for t in texts),
              joined)

        # ---- bad JS: syntax error, throw, bridge reach, handler throw
        bad = os.path.join(TMP, "bad.js")
        with open(bad, "w") as f:
            f.write("""
ui.template(function () {
  return 'window "Bad" { col pad=4 { label "still alive" ' +
         'button "Boom" id=boom } }';
});
ui.on("boom", "click", function () { throw new Error("handler boom"); });
try { __tokHost(2000, 0, "process.run", "{}"); }
catch (e) { console.error("bridge blocked: " + e); }
throw new Error("component boom");
""")
        prefix = os.path.join(TMP, "bad")
        r = runtime(sock, "full-token", root, prefix,
                    clicks=["boom"], js=bad)
        check("bad JS host exits 0", r.returncode == 0, r.stderr[-500:])
        check("bad JS error reported",
              "js error" in r.stderr and "component boom" in r.stderr,
              r.stderr[-500:])
        check("bridge not reachable from component",
              "bridge blocked" in r.stderr, r.stderr[-500:])
        check("handler throw reported, host survives",
              "handler boom" in r.stderr and "runtime: done" in r.stdout,
              r.stderr[-300:] + r.stdout[-300:])
        texts, _ = scene_texts(prefix)
        check("bad component still rendered",
              "still alive" in texts, str(texts))

        syntax = os.path.join(TMP, "syntax.js")
        open(syntax, "w").write("var x = ;\n")
        r = runtime(sock, "full-token", root,
                    os.path.join(TMP, "syntax"), js=syntax)
        check("syntax error host exits 0", r.returncode == 0,
              r.stderr[-300:])
        check("syntax error reported", "js error" in r.stderr,
              r.stderr[-300:])

        # ---- shell v1: launcher/terminal/taskbar/sysinfo ----
        prefix = os.path.join(TMP, "shell")
        r = shell_run(sock, root, prefix, [
            "type:launcher:xyz", "key:launcher:Escape",
            "type:launcher:term", "key:launcher:Enter",
            "type:terminal:echo hello-shell", "key:terminal:Enter",
            "key:terminal:ArrowUp", "key:terminal:Escape",
            "click:taskbar:app-files", "click:taskbar:app-sysinfo",
            "advance:61000"], env_token=True)
        check("shell run exits 0 (token via env)",
              r.returncode == 0, r.stderr[-500:])
        check("shell stderr clean", "js error" not in r.stderr
              and "compile failed" not in r.stderr, r.stderr[-500:])
        scene, frame_files = shell_scene(prefix)
        check("shell frames rendered", scene is not None
              and len(frame_files) >= 10, str(frame_files))
        if scene:
            check("shell viewport 960x640",
                  scene["viewport"] == [960, 640], str(scene["viewport"]))
            check("shell focused sysinfo at end",
                  scene["focused"] == "sysinfo", scene["focused"])
            tb = comp_of(scene, "taskbar")
            check("taskbar topmost z", tb["z"] == 5, str(tb["z"]))
            check("focus raises above terminal",
                  comp_of(scene, "files")["z"]
                  > comp_of(scene, "terminal")["z"],
                  str([(c["name"], c["z"]) for c in scene["components"]]))
            check("all shell components open (settings closed)",
                  all(c["open"] for c in scene["components"]
                      if c["name"] != "settings")
                  and not comp_of(scene, "settings")["open"],
                  str([(c["name"], c["open"])
                       for c in scene["components"]]))
            term = comp_texts(scene, "terminal")
            check("terminal PTY echo + prompt + status",
                  any("echo hello-shell" in t for t in term)
                  and "hello-shell" in term
                  and any(t.startswith("pty ") for t in term),
                  " | ".join(term))
            check("files panel alive in shell",
                  "alpha.txt" in comp_texts(scene, "files"),
                  " | ".join(comp_texts(scene, "files")))
            check("taskbar clock ticked to 22:00",
                  "22:00" in comp_texts(scene, "taskbar"),
                  " | ".join(comp_texts(scene, "taskbar")))
            check("taskbar system summary",
                  any("cpus" in t
                      for t in comp_texts(scene, "taskbar")),
                  " | ".join(comp_texts(scene, "taskbar")))
            check("sysinfo fields + seat denial visible",
                  any("kernel" in t
                      for t in comp_texts(scene, "sysinfo"))
                  and any("denied" in t
                          for t in comp_texts(scene, "sysinfo")),
                  " | ".join(comp_texts(scene, "sysinfo")))
            # launcher no-match was visible in some frame
            saw_nomatch = False
            for f in frame_files:
                sc = json.load(open(f))
                if any("No apps match" in t
                       for t in comp_texts(sc, "launcher")):
                    saw_nomatch = True
            check("launcher filter no-match visible", saw_nomatch)
            last = frame_files[-1]
            ppm = last.replace(".scene.json", ".ppm")
            with open(ppm, "rb") as fh:
                head = fh.read(20)
            check("shell ppm 960x640",
                  head.startswith(b"P6\n960 640"), repr(head))
            tdl = last.replace(".scene.json", ".tdl")
            rr = run([os.path.join(TOKUI_DIR, "tokui"),
                      "--paint", tdl, "--check"])
            check("composite tdl paints/checks",
                  rr.returncode == 0 and "ok:" in rr.stdout,
                  rr.stdout + rr.stderr)
            draw = json.load(open(last.replace(".scene.json",
                                               ".draw.json")))
            kinds = [o["op"] for o in draw["ops"]]
            check("composite draw has per-layer clips",
                  kinds.count("clip_push") >= 5
                  and kinds.count("clip_pop") >= 5, str(kinds[:20]))
        benches = [int(m) for m in re.findall(
            r"bench event .* -> repaint (\d+) ms", r.stdout)]
        check("shell bench per event", len(benches) == 11,
              r.stdout[-800:])
        if benches:
            med = sorted(benches)[len(benches) // 2]
            print(f"bench shell event->repaint ms: {benches} "
                  f"median {med}")
        check("shell focus log lines",
              "focused=terminal" in r.stdout
              and "focused=sysinfo" in r.stdout, r.stdout[-800:])

        # ---- shell under limited token: terminal denial ----
        prefix = os.path.join(TMP, "shell-limited")
        r = shell_run(sock, root, prefix, [
            "click:launcher:launch-terminal",
            "type:terminal:echo nope", "key:terminal:Enter",
            "click:taskbar:app-files"], token="limited-token")
        check("limited shell exits 0", r.returncode == 0,
              r.stderr[-500:])
        scene, _ = shell_scene(prefix)
        if scene:
            term = comp_texts(scene, "terminal")
            check("terminal denial visible in shell",
                  any("denied" in t for t in term), " | ".join(term))
            check("no command output under shell denial",
                  "nope" not in term, " | ".join(term))
            check("shell survives denial, files focused",
                  scene["focused"] == "files"
                  and "alpha.txt" in comp_texts(scene, "files"),
                  scene["focused"])

        # ---- window management: pointer drag/resize/min/max/
        # snap/close via the pointer seam ----
        prefix = os.path.join(TMP, "wm")
        wm_events = [
            "click:launcher:launch-terminal",
            "pointer:down:400,84",      # terminal title, grab 124,20
            "pointer:move:500,200",     # -> 376,180
            "pointer:move:900,700",     # capture+clamp -> 776,544
            "pointer:move:500,200",
            "pointer:up:500,200",
            "pointer:down:378,300",     # left edge
            "pointer:move:478,300",     # -> 476,180,568,380
            "pointer:move:900,300",     # min width 200 -> x 844
            "pointer:move:478,300",
            "pointer:up:478,300",
            "pointer:down:600,200",     # drag left: controls
            "pointer:move:400,200",     # on-screen -> 276,180
            "pointer:up:400,200",
            "pointer:down:784,200",     # minimize (green line)
            "pointer:up:784,200",
            "pointer:down:600,300",     # minimized: hits files
            "pointer:up:600,300",
            "click:taskbar:app-terminal",  # restore
            "click:taskbar:app-terminal",  # minimize (focused)
            "click:taskbar:app-terminal",  # restore
            "pointer:down:804,200",     # maximize (square)
            "pointer:up:804,200",
            "pointer:down:958,300",     # no resize while maximized
            "pointer:up:958,300",
            "pointer:dblclick:400,20",  # restore exact geometry
            "pointer:down:600,200",     # drag to left edge
            "pointer:move:2,300",       # snap ghost
            "pointer:up:2,300",         # snap left half
            "pointer:down:240,20",      # drag snapped title
            "pointer:move:500,100",     # unsnap, size restored
            "pointer:up:500,100",
            "pointer:down:764,100",     # close (red circle+X)
            "pointer:up:764,100",
            "click:launcher:launch-terminal",  # reopen
            "pointer:move:942,100",     # files right edge hover
            "pointer:move:400,36",      # files title hover
            "pointer:move:100,610",     # taskbar hover
            "pointer:down:170,612",     # taskbar Files by coords
            "pointer:up:170,612",
        ]
        r = shell_run(sock, root, prefix, wm_events)
        check("wm run exits 0", r.returncode == 0, r.stderr[-500:])
        check("wm stderr clean", "js error" not in r.stderr
              and "compile failed" not in r.stderr, r.stderr[-500:])
        _, wm_files = shell_scene(prefix)
        wm_scenes = [json.load(open(f)) for f in wm_files]
        def wm_comp(sc, name):
            """Returns the wm composite."""
            return comp_of(sc, name)
        def wm_any(pred):
            """Returns the wm any."""
            return any(pred(sc) for sc in wm_scenes)
        def geo(c):
            """Returns the geometry."""
            return (c["x"], c["y"], c["w"], c["h"])
        check("wm drag moved terminal",
              wm_any(lambda sc: geo(wm_comp(sc, "terminal"))
                     == (376, 180, 668, 380)))
        check("wm drag capture+clamp title reachable",
              wm_any(lambda sc: geo(wm_comp(sc, "terminal"))
                     == (776, 544, 668, 380)))
        check("wm resize left edge relayouts",
              wm_any(lambda sc: geo(wm_comp(sc, "terminal"))
                     == (476, 180, 568, 380)))
        check("wm resize min width",
              wm_any(lambda sc: wm_comp(sc, "terminal")["w"] == 200
                     and wm_comp(sc, "terminal")["x"] == 844))
        check("wm minimize control + focus fallback",
              wm_any(lambda sc: wm_comp(sc, "terminal")["minimized"]
                     and sc["focused"] == "files"))
        check("wm taskbar minimized indicator",
              wm_any(lambda sc: "Terminal -"
                     in comp_texts(sc, "taskbar")))
        check("wm minimized window not hit",
              "pointer down 600,300 -> files body" in r.stdout,
              r.stdout[-1000:])
        check("wm taskbar toggle restore exact geometry",
              wm_any(lambda sc: not wm_comp(sc, "terminal")
                     ["minimized"] and sc["focused"] == "terminal"
                     and geo(wm_comp(sc, "terminal"))
                     == (276, 180, 568, 380)))
        check("wm maximize fills work area, taskbar uncovered",
              wm_any(lambda sc: wm_comp(sc, "terminal")["maximized"]
                     and geo(wm_comp(sc, "terminal"))
                     == (0, 0, 960, 584)
                     and wm_comp(sc, "taskbar")["y"] == 584
                     and wm_comp(sc, "taskbar")["z"] == 5))
        check("wm snap ghost preview",
              wm_any(lambda sc: sc.get("ghost") == "left"))
        check("wm snap left half",
              wm_any(lambda sc: wm_comp(sc, "terminal")["snapped"]
                     == "left" and geo(wm_comp(sc, "terminal"))
                     == (0, 0, 480, 584)))
        check("wm unsnap drag restores size",
              wm_any(lambda sc: wm_comp(sc, "terminal")["snapped"]
                     == "" and geo(wm_comp(sc, "terminal"))
                     == (216, 80, 568, 380)))
        check("wm close clears open + taskbar indicator",
              wm_any(lambda sc: not wm_comp(sc, "terminal")["open"]
                     and "Terminal" in comp_texts(sc, "taskbar")))
        scene, _ = shell_scene(prefix)
        if scene:
            check("wm reopen from launcher at last geometry",
                  wm_comp(scene, "terminal")["open"]
                  and geo(wm_comp(scene, "terminal"))
                  == (216, 80, 568, 380),
                  str(wm_comp(scene, "terminal")))
            check("wm pointer taskbar click focuses files",
                  scene["focused"] == "files", scene["focused"])
        wm_draws = [open(f).read() for f in
                    glob.glob(prefix + ".frame*.draw.json")]
        check("wm turquoise focus ring (active-secondary)",
              any("#2EB8A8" in d for d in wm_draws),
              f"{len(wm_draws)} draw files")
        check("wm hover cursors named",
              "cursor=ew-resize" in r.stdout
              and "cursor=move" in r.stdout
              and "-> taskbar taskbar cursor=pointer" in r.stdout,
              r.stdout[-1000:])
        check("wm pointer click dispatch by coords",
              "pointer click taskbar:app-files" in r.stdout,
              r.stdout[-1000:])
        # pure drag moves recompile nothing; resize moves do
        parts = re.split(r"bench event .*?\n", r.stdout)
        check("wm drag move no recompile",
              len(parts) > 5 and all(
                  "compile terminal" not in parts[i]
                  for i in (2, 3, 4)),
              str([p[-200:] for p in parts[2:5]]))
        check("wm resize move recompiles at new size",
              len(parts) > 8 and "compile terminal" in parts[7],
              parts[7][-300:] if len(parts) > 7 else r.stdout[-500:])
        move_benches = [int(m) for m in re.findall(
            r"bench event pointer:move:[\d,]+ -> repaint (\d+) ms",
            r.stdout)]
        if move_benches:
            med = sorted(move_benches)[len(move_benches) // 2]
            print(f"bench pointer move->repaint ms: "
                  f"{move_benches} median {med}")
        check("wm pointer bench reported", len(move_benches) >= 6,
              r.stdout[-800:])

        # ---- multi-component isolation + timers ----
        good = os.path.join(TMP, "good.js")
        open(good, "w").write("""
var msg = "good alive";
ui.template(function () {
  return 'window "Good" { col pad=4 { label "' + msg + '" } }';
});
setTimeout(function () { msg = "timer fired"; ui.update(); }, 10);
""")
        badc = os.path.join(TMP, "badcomp.js")
        open(badc, "w").write("""
ui.template(function () { return 'window "Bad" { nosuchprim }'; });
throw new Error("badcomp boom");
""")
        prefix = os.path.join(TMP, "multi")
        args = [os.path.join(RT, "runtime"), "--socket", sock,
                "--token", "full-token", "--root", root,
                "--out", prefix, "--w", "640", "--h", "320",
                "--tokui", os.path.join(TOKUI_DIR, "tokui"),
                "--prelude", os.path.join(RT, "prelude.js"),
                "--component", f"good:{good}::0:0:320:320:1",
                "--component", f"badcomp:{badc}::320:0:320:320:1",
                "--event", "advance:1000"]
        r = run(args, cwd=RT, timeout=120)
        check("multi-component run exits 0", r.returncode == 0,
              r.stderr[-500:])
        check("bad component error reported",
              "badcomp boom" in r.stderr, r.stderr[-500:])
        scene, _ = shell_scene(prefix)
        if scene:
            check("good component timer fired",
                  "timer fired" in comp_texts(scene, "good"),
                  " | ".join(comp_texts(scene, "good")))
            check("bad component shows error panel",
                  any("component error" in t
                      for t in comp_texts(scene, "badcomp")),
                  " | ".join(comp_texts(scene, "badcomp")))

        # ---- component imports: ui.embed + embed node ----
        # (fast fake-daemon companion: tests/test_imports.py)
        prefix = os.path.join(TMP, "embed-demo")
        r = runtime(sock, "full-token", root, prefix,
                    clicks=["main--apples--inc",
                            "main--apples--inc",
                            "main--pears--dec"],
                    js=os.path.join(RT, "demo", "embed-demo.js"),
                    tui=os.path.join(RT, "demo", "embed-demo.tui"))
        check("embed demo exits 0", r.returncode == 0,
              r.stderr[-500:])
        texts, last = scene_texts(prefix)
        scene = json.load(open(last)) if last else {"ops": []}
        ids = [o["id"] for o in scene["ops"] if o.get("id")]
        check("embed two instances independent + routed clicks",
              "Apples: 4" in texts and "Pears: 4" in texts,
              " | ".join(texts))
        check("embed ids namespaced, static badge rendered",
              "main--apples--inc" in ids
              and "main--pears--inc" in ids and "inc" not in ids
              and "static .tui embed" in texts, str(ids))
        # cycle + missing: visible error panels, parent survives
        imp = os.path.join(TMP, "imports")
        os.makedirs(imp)
        for name, body in (
            ("cycle-a.tui", 'panel { label "A" }\n'),
            ("cycle-a.js",
             'var b = ui.embed("cycle-b.tui", {key: "b"});\n'
             'ui.template(function () { return '
             '\'panel { col pad=3 { label "Cycle A" \' + '
             'b.render() + \' } }\'; });\n'),
            ("cycle-b.tui", 'panel { label "B" }\n'),
            ("cycle-b.js",
             'var a = ui.embed("cycle-a.tui", {key: "a"});\n'
             'ui.template(function () { return '
             '\'panel { col pad=3 { label "Cycle B" \' + '
             'a.render() + \' } }\'; });\n'),
            ("parent.js",
             'var cyc = ui.embed("cycle-a.tui", {key: "cyc"});\n'
             'var miss = ui.embed("nope.tui", {key: "miss"});\n'
             'ui.template(function () { return '
             '\'window "Imports" { col pad=4 gap=3 {\' + '
             'cyc.render() + miss.render() + '
             '\' embed "'
             + os.path.join(RT, "demo", "counter.tui")
             + '" key=decl label="Decl" start=1 } }\'; });\n')):
            open(os.path.join(imp, name), "w").write(body)
        prefix = os.path.join(TMP, "imports-run")
        r = runtime(sock, "full-token", root, prefix,
                    clicks=["main--decl--inc", "main--decl--inc"],
                    js=os.path.join(imp, "parent.js"),
                    tui=os.path.join(RT, "demo", "embed-demo.tui"))
        check("imports cycle/missing run exits 0",
              r.returncode == 0, r.stderr[-500:])
        texts, _ = scene_texts(prefix)
        joined = " ".join(texts)
        check("embed cycle + missing errors visible, parent alive",
              "component cycle" in joined
              and "component not found" in joined
              and "Cycle A" in texts and "Decl: 3" in texts,
              joined)
        check("embed cycle + missing logged",
              "component cycle" in r.stderr
              and "component not found" in r.stderr,
              r.stderr[-500:])

        # ---- token via fd ----
        rd, wr = os.pipe()
        os.write(wr, b"full-token\n")
        os.close(wr)
        prefix = os.path.join(TMP, "tokenfd")
        args = [os.path.join(RT, "runtime"), "--socket", sock,
                "--token-fd", str(rd), "--root", root,
                "--tui", os.path.join(RT, "demo", "files.tui"),
                "--js", os.path.join(RT, "demo", "files.js"),
                "--out", prefix,
                "--tokui", os.path.join(TOKUI_DIR, "tokui"),
                "--prelude", os.path.join(RT, "prelude.js")]
        r = subprocess.run(args, cwd=RT, timeout=120,
                           capture_output=True, text=True,
                           pass_fds=(rd,))
        os.close(rd)
        check("token via fd exits 0", r.returncode == 0,
              r.stderr[-500:])

        # ---- in-process vs --shellout parity ----
        # Same shell events both ways; every frame file must
        # be byte-identical (scene/draw/tdl/ppm + comp files).
        # deterministic components only (sysinfo values drift
        # between runs; settle frame counts vary with load,
        # so compare comp files + first/final frames)
        parity_events = [
            "click:launcher:launch-terminal",
            "type:terminal:echo parity-ok", "key:terminal:Enter",
            "advance:61000",
            "pointer:down:400,84", "pointer:move:500,200",
            "pointer:up:500,200"]
        pa = os.path.join(TMP, "parity-inproc")
        pb = os.path.join(TMP, "parity-shellout")
        ra = shell_run(sock, root, pa, parity_events)
        rb = shell_run(sock, root, pb, parity_events,
                       extra=["--shellout"])
        check("parity runs exit 0",
              ra.returncode == 0 and rb.returncode == 0,
              ra.stderr[-300:] + rb.stderr[-300:])
        def frame_files(prefix):
            """Returns the frame files a run produced."""
            return sorted(glob.glob(prefix + ".frame*.ppm"),
                          key=lambda p: int(re.search(
                              r"frame(\d+)", p).group(1)))
        fa, fb = frame_files(pa), frame_files(pb)
        check("parity frames rendered", len(fa) >= 4 and len(fb) >= 4,
              f"{len(fa)} vs {len(fb)}")
        same = True
        compared = 0
        # component outputs + first and final frame, all kinds
        sufs = [f[len(pa):] for f in glob.glob(pa + ".comp-*")]
        if fa and fb:
            for tag in (fa[0][len(pa):-4], fa[-1][len(pa):-4]):
                for ext in (".scene.json", ".draw.json",
                            ".tdl", ".ppm"):
                    sufs.append(tag + ext)
            # final frame number may differ; map by position
            sufs = [x for x in sufs]
        for suf in sufs:
            other = suf
            if fa and fb and suf.startswith(
                    fa[-1][len(pa):-4] + "."):
                other = fb[-1][len(pb):-4] + suf[len(fa[-1][len(pa):-4]):]
            if not os.path.exists(pb + other) or \
               open(pa + suf, "rb").read() != \
               open(pb + other, "rb").read():
                same = False
                print("parity diff:", suf, "vs", other)
            compared += 1
        check("parity frames byte-identical",
              same and compared >= 16, f"{compared} files")
        for tag, rr in (("inproc", ra), ("shellout", rb)):
            bb = [int(m) for m in re.findall(
                r"bench event .* -> repaint (\d+) ms", rr.stdout)]
            if bb:
                print(f"bench parity {tag} ms: {bb} median "
                      f"{sorted(bb)[len(bb) // 2]}")

        # ---- PTY terminal: real shell, Ctrl-C, ANSI/CR,
        # resize -> process.resize, exit + restart ----
        prefix = os.path.join(TMP, "pty")
        r = shell_run(sock, root, prefix, [
            "click:launcher:launch-terminal",
            "type:terminal:echo pty-ok", "key:terminal:Enter",
            "type:terminal:stty size", "key:terminal:Enter",
            "type:terminal:sleep 30", "key:terminal:Enter",
            "key:terminal:ctrl+c",
            "type:terminal:echo after-ctrlc",
            "key:terminal:Enter",
            "type:terminal:printf 'red\\033[31mX\\033[0m\\rOVER\\n'",
            "key:terminal:Enter",
            # resize right edge 944 -> 844 (w 668 -> 568)
            "pointer:down:942,200", "pointer:move:842,200",
            "pointer:up:842,200",
            "type:terminal:stty size", "key:terminal:Enter",
            "type:terminal:exit", "key:terminal:Enter",
            "click:terminal:restart-btn",
            "type:terminal:echo back-again", "key:terminal:Enter"])
        check("pty run exits 0", r.returncode == 0, r.stderr[-500:])
        check("pty stderr clean", "js error" not in r.stderr,
              r.stderr[-500:])
        scene, pty_frames = shell_scene(prefix)
        if scene:
            # restart clears scrollback: assert across frames
            term = []
            for f in pty_frames:
                term += comp_texts(json.load(open(f)), "terminal")
            joined = " | ".join(term)
            check("pty echo output", "pty-ok" in term, joined)
            check("pty ctrl-c interrupts sleep",
                  "after-ctrlc" in term, joined)
            check("pty ANSI stripped + CR overwrite",
                  any(t.startswith("OVER") for t in term)
                  and not any("\x1b" in t for t in term), joined)
            check("pty resize cols follow geometry",
                  "12 43" in term, joined)
            check("pty exit visible + restart works",
                  any("shell exited" in t for t in term)
                  and "back-again" in term, joined)

        # ---- multi-root grants (repeated --root) ----
        roots_js = os.path.join(TMP, "roots.js")
        open(roots_js, "w").write("""
ui.template(function () {
  return 'window "Roots" { col pad=4 { label "' +
    ui.roots().join(" + ") + '" label "first ' + ui.root() +
    '" } }';
});
""")
        prefix = os.path.join(TMP, "roots")
        args = [os.path.join(RT, "runtime"), "--socket", sock,
                "--token", "full-token", "--root", root,
                "--root", "/tmp", "--out", prefix,
                "--tokui", os.path.join(TOKUI_DIR, "tokui"),
                "--prelude", os.path.join(RT, "prelude.js"),
                "--js", roots_js]
        r = run(args, cwd=RT, timeout=120)
        check("multi-root run exits 0", r.returncode == 0,
              r.stderr[-300:])
        texts, _ = scene_texts(prefix)
        check("multi-root config roots + first root",
              any(root in t for t in texts) and "/tmp" in texts
              and any("first " + root in t for t in texts),
              " | ".join(texts))

        # ---- live mode vs simulated rust-shell-host ----
        import socket as _socket, struct as _struct
        def live_host(name, extra_args=(), clock="21:59:30",
                      token="full-token"):
            """Returns the live region host."""
            hsock = os.path.join(TMP, name + ".sock")
            srv = _socket.socket(_socket.AF_UNIX)
            srv.bind(hsock)
            srv.listen(1)
            args = [os.path.join(RT, "runtime"), "--socket", sock,
                    "--token", token, "--root", root,
                    "--root", "/tmp",
                    "--shell", os.path.join(RT, "shell"),
                    "--out", os.path.join(TMP, name),
                    "--tokui", os.path.join(TOKUI_DIR, "tokui"),
                    "--prelude", os.path.join(RT, "prelude.js"),
                    "--clock", clock, "--live-socket", hsock]
            args += list(extra_args)
            proc = subprocess.Popen(args, cwd=RT,
                stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                text=True)
            conn, _ = srv.accept()
            conn.settimeout(30)
            return srv, conn, proc
        class Live:
            # Reader thread: frames are 2.46 MB each, so a
            # send-then-read client deadlocks on socket buffers
            # in long sessions. Collect continuously instead.
            def __init__(self, conn):
                """Initialises the object."""
                self.conn = conn; self.buf = b""
                self.frames = []; self.states = []
                self.hello = None; self.dead = False
                import threading as _threading
                self._t = _threading.Thread(target=self._reader,
                                             daemon=True)
                self._t.start()
            def _reader(self):
                """Returns the reader."""
                try:
                    while True:
                        hdr, payload = self.read_msg()
                        if hdr["type"] == "frame":
                            self.frames.append((hdr, payload))
                        elif hdr["type"] == "state":
                            self.states.append(hdr)
                        elif hdr["type"] == "hello":
                            self.hello = hdr
                except Exception:
                    self.dead = True
            def _fill(self, n):
                """Fills."""
                while len(self.buf) < n:
                    d = self.conn.recv(262144)
                    if not d:
                        raise EOFError("runtime closed live socket")
                    self.buf += d
            def read_msg(self):
                """Reads the message."""
                self._fill(4)
                hlen = _struct.unpack(">I", self.buf[:4])[0]
                self._fill(4 + hlen)
                hdr = json.loads(self.buf[4:4 + hlen])
                self.buf = self.buf[4 + hlen:]
                plen = hdr.get("payload_len", 0)
                self._fill(plen)
                payload = self.buf[:plen]
                self.buf = self.buf[plen:]
                return hdr, payload
            def send(self, obj):
                """Sends."""
                h = json.dumps({**obj, "payload_len": 0}).encode()
                self.conn.sendall(_struct.pack(">I", len(h)) + h)
            def until(self, pred, timeout=30):
                """Returns the until."""
                end = time.time() + timeout
                while time.time() < end:
                    if pred():
                        return True
                    if self.dead:
                        return pred()
                    time.sleep(0.02)
                return pred()
        srv, conn, proc = live_host("live")
        lv = Live(conn)
        lv.until(lambda: lv.hello is not None)
        hello = lv.hello or {}
        check("live hello shape",
              hello["type"] == "hello" and hello["width"] == 960
              and hello["height"] == 640
              and hello["focused"] == "files", str(hello))
        check("live initial frames RGBA",
              lv.until(lambda: len(lv.frames) >= 2)
              and all(len(p) == 960 * 640 * 4
                      for _, p in lv.frames),
              str([len(p) for _, p in lv.frames]))
        first_frame = lv.frames[0][1]
        lv.send({"v": 1, "type": "inspect"})
        check("live inspect state + actions",
              lv.until(lambda: len(lv.states) >= 1)
              and any("launch-terminal" in c.get("actions", [])
                      for c in lv.states[-1]["components"])
              and lv.states[-1]["focused"] == "files",
              str(lv.states[-1:])[:400])
        # agent door = click door: dispatch opens terminal,
        # type + Enter runs in the PTY, tick advances clock
        lv.send({"v": 1, "type": "input", "event": "dispatch",
                 "component": "launcher", "id": "launch-terminal",
                 "dispatch_event": "click", "payload": {}})
        check("live dispatch opens terminal",
              lv.until(lambda: any(
                  h["focused"] == "terminal"
                  for h, _ in lv.frames)), "no terminal focus frame")
        lv.send({"v": 1, "type": "input", "event": "dispatch",
                 "component": "terminal", "id": "",
                 "dispatch_event": "input",
                 "payload": {"text": "echo live-pty-ok"}})
        lv.send({"v": 1, "type": "input", "event": "dispatch",
                 "component": "terminal", "id": "",
                 "dispatch_event": "key",
                 "payload": {"key": "Enter"}})
        n0 = len(lv.frames)
        check("live PTY typing paints frames",
              lv.until(lambda: len(lv.frames) >= n0 + 1),
              f"{len(lv.frames)} frames")
        # pointer drag terminal title 400,84 -> 460,124
        for kind, x, y in (("down", 400, 84), ("move", 460, 124),
                           ("up", 460, 124)):
            lv.send({"v": 1, "type": "input", "event": "pointer",
                     "kind": kind, "x": x, "y": y})
        def term_moved():
            """Returns the term moved."""
            for h, _ in lv.frames:
                for c in h.get("components", []):
                    if c["name"] == "terminal" and c["x"] == 336 \
                            and c["y"] == 104:
                        return True
            return False
        check("live pointer drag + cursor in header",
              lv.until(term_moved)
              and lv.frames[-1][0]["cursor_x"] == 460
              and lv.frames[-1][0]["cursor_y"] == 124,
              str(lv.frames[-1][0])[:300])
        lv.send({"v": 1, "type": "tick", "advance_ms": 61000})
        n0 = len(lv.frames)
        check("live tick repaints (clock)",
              lv.until(lambda: len(lv.frames) > n0),
              f"{len(lv.frames)} frames")
        last = lv.frames[-1][1]
        pixdiff = sum(1 for i in range(0, len(last), 4)
                      if last[i:i + 4] != first_frame[i:i + 4])
        check("live frames differ + opaque alpha",
              pixdiff > 1000
              and any(last[i] == 255
                      for i in range(3, len(last), 4)),
              f"pixdiff={pixdiff}")
        check("live writes no frame files",
              not glob.glob(os.path.join(TMP, "live.frame*")),
              str(glob.glob(os.path.join(TMP, "live*"))))
        # long session: 100 dispatch cycles, no trap, frames flow
        n0 = len(lv.frames)
        for i in range(100):
            before = len(lv.frames)
            lv.send({"v": 1, "type": "input", "event": "dispatch",
                     "component": "taskbar",
                     "id": "app-files" if i % 2 else "app-terminal",
                     "dispatch_event": "click", "payload": {}})
            lv.send({"v": 1, "type": "tick", "advance_ms": 1000})
            if not lv.until(lambda: len(lv.frames) > before,
                            timeout=10):
                break
        check("live long session 100 cycles",
              len(lv.frames) >= n0 + 90
              and proc.poll() is None,
              f"frames {n0}->{len(lv.frames)} poll={proc.poll()}")
        lv.send({"v": 1, "type": "shutdown"})
        try:
            rc = proc.wait(timeout=20)
        except subprocess.TimeoutExpired:
            proc.kill(); rc = None
        out = proc.stdout.read() if proc.stdout else ""
        check("live shutdown clean exit 0", rc == 0,
              f"rc={rc} {out[-400:]}")
        conn.close(); srv.close()

        # live disconnect: visible failure, bounded reconnect
        srv, conn, proc = live_host(
            "live-drop", extra_args=["--live-reconnect", "2"])
        lv = Live(conn)
        lv.until(lambda: lv.hello is not None)
        lv.until(lambda: len(lv.frames) >= 1)
        conn.close(); srv.close()
        try:
            rc = proc.wait(timeout=30)
        except subprocess.TimeoutExpired:
            proc.kill(); rc = None
        out = proc.stdout.read() if proc.stdout else ""
        check("live disconnect exits 3 visibly",
              rc == 3 and "reconnect failed" in out,
              f"rc={rc} {out[-400:]}")

        # ---- agent door (AGENTIC A1: see it / stop it) ----
        class Agent:
            def __init__(self, path):
                """Initialises the object."""
                self.sock = _socket.socket(_socket.AF_UNIX)
                for _ in range(100):
                    try:
                        self.sock.connect(path); break
                    except OSError:
                        time.sleep(0.05)
                self.buf = b""; self.id = 0; self.events = []
            def _line(self, timeout=15):
                """Reads one protocol line."""
                self.sock.settimeout(timeout)
                while b"\n" not in self.buf:
                    d = self.sock.recv(65536)
                    if not d:
                        raise EOFError("agent door closed")
                    self.buf += d
                line, self.buf = self.buf.split(b"\n", 1)
                return json.loads(line)
            def call(self, mtype, **kw):
                """Calls a service method and returns the reply."""
                self.id += 1
                self.sock.sendall((json.dumps(
                    {"v": 1, "id": self.id, "type": mtype,
                     **kw}) + "\n").encode())
                while True:
                    m = self._line()
                    if m.get("type") == "event":
                        self.events.append(m); continue
                    return m
            def drain(self, seconds=0.8):
                """Drains pending protocol messages."""
                end = time.time() + seconds
                while time.time() < end:
                    try:
                        m = self._line(
                            timeout=max(0.05, end - time.time()))
                    except Exception:
                        break
                    if m.get("type") == "event":
                        self.events.append(m)
            def close(self):
                """Closes."""
                try: self.sock.close()
                except Exception: pass
        def agent_live(name, extra=()):
            """Returns the agent live region."""
            asock = os.path.join(TMP, name + "-agent.sock")
            audit = os.path.join(TMP, name + "-agent-audit.ndjson")
            srv2, conn2, proc2 = live_host(name, extra_args=[
                "--agent-socket", asock, "--agent-audit", audit,
                "--agent-preempt-ms", "600", *extra])
            lv2 = Live(conn2)
            lv2.until(lambda: len(lv2.frames) >= 2)
            return srv2, conn2, proc2, lv2, asock, audit
        def stop_live(srv2, conn2, proc2, lv2):
            """Stops the live region."""
            lv2.send({"v": 1, "type": "shutdown"})
            try: rc = proc2.wait(timeout=20)
            except subprocess.TimeoutExpired:
                proc2.kill(); rc = None
            out = proc2.stdout.read() if proc2.stdout else ""
            conn2.close(); srv2.close()
            return rc, out
        def px(frame, x, y):
            """Returns a pixel from a PPM image."""
            i = (y * 960 + x) * 4
            return tuple(frame[i:i + 3])

        srv, conn, proc, lv, asock, audit = agent_live("agent")
        ag = Agent(asock)
        r = ag.call("state.snapshot")
        check("agent hello-first enforced",
              not r["ok"] and r["error"]["code"] == "invalid",
              str(r)[:200])
        r = ag.call("hello", token="agent-token")
        res = r.get("result", {})
        check("agent hello identity+grants+expiry",
              r["ok"] and res["principal"] == "agent:hello-nurse"
              and "shell:act:terminal" in res["capabilities"]
              and res["expires_at"] == 1999999999
              and "process:run" in res["warning"], str(r)[:300])
        snap = ag.call("state.snapshot")
        wins = {w["name"]: w
                for w in snap["result"]["windows"]}
        acts = {a["id"]: a for w in wins.values()
                for a in w.get("actions", [])}
        check("agent snapshot windows+geometry",
              snap["ok"] and wins["terminal"]["open"] is False
              and wins["taskbar"]["pinned"] is True
              and wins["files"]["w"] > 100, str(snap)[:300])
        check("agent snapshot declared+derived actions",
              acts["launch-terminal"]["derived"] is False
              and acts["launch-terminal"]["label"]
                  == "Open Terminal"
              and any(a["derived"] for a in acts.values()),
              str(list(acts)[:12]))
        check("agent snapshot receipt, no token leak",
              snap["receipt"]["bytes"] > 500
              and snap["receipt"]["approx_tokens"] > 100
              and "agent-token" not in json.dumps(snap),
              str(snap.get("receipt")))
        small = ag.call("state.snapshot", max_bytes=1600)
        check("agent snapshot budget truncation visible",
              small["ok"] and small["receipt"]["truncated"]
              and "actions" not in
                  small["result"]["windows"][0],
              str(small)[:240])
        sub = ag.call("state.subscribe", since_seq=snap["seq"])
        check("agent subscribe ok", sub["ok"], str(sub)[:160])
        r = ag.call("act", component="launcher", action_id="launch-terminal", event="click",
                    payload={})
        check("agent act opens terminal receipt",
              r["ok"] and r["id"] == ag.id
              and r["result"]["changed"] == ["launcher"],
              str(r)[:200])
        check("agent frame terminal focused",
              lv.until(lambda: any(
                  h["focused"] == "terminal"
                  for h, _ in lv.frames)), "no focus frame")
        ag.drain(1.0)
        check("agent diff event after act",
              any(e.get("event") == "state.diff"
                  and "terminal" in e.get("changed", [])
                  for e in ag.events), str(ag.events)[:300])
        r = ag.call("act", component="terminal", action_id="",
                    event="input",
                    payload={"text": "echo hello-agent"})
        r2 = ag.call("act", component="terminal", action_id="",
                     event="key", payload={"key": "Enter"})
        check("agent PTY type+enter ok", r["ok"] and r2["ok"],
              str(r2)[:160])
        time.sleep(1.0)
        frame = lv.frames[-1][1]
        check("agent overlay STOP red + panel pixels",
              px(frame, 900, 40)[0] > 180
              and px(frame, 900, 40)[1] < 110
              and px(frame, 530, 20) != px(frame, 400, 620),
              str(px(frame, 900, 40)))
        r = ag.call("window", component="terminal",
                    action="move", x=300, y=90,
                    w=620, h=380)
        check("agent window move ok", r["ok"], str(r)[:160])
        check("agent window geometry in frame header",
              lv.until(lambda: any(
                  c["name"] == "terminal" and c["x"] == 300
                  for h, _ in lv.frames
                  for c in h.get("components", []))),
              "terminal not moved")
        r = ag.call("act", component="sysinfo", action_id="refresh-btn", event="click", payload={})
        check("agent out-of-scope denial structured",
              not r["ok"]
              and r["error"]["code"] == "denied",
              str(r)[:200])
        time.sleep(0.8)
        audit_r = ag.call("audit.list", limit=30)
        entries = audit_r.get("result", {}).get("entries", [])
        check("agent audit own entries incl denial",
              audit_r["ok"] and any(
                  e["act"] == "act"
                  and e["component"] == "sysinfo"
                  and e["result"] == "denied"
                  for e in entries)
              and all(e["principal"] == "agent:hello-nurse"
                      for e in entries),
              str(entries)[:300])
        check("agent audit file hash-chained",
              os.path.exists(audit) and all(
                  json.loads(l)["prev_hash"] ==
                  (json.loads(open(audit).readlines()[i - 1])
                   ["hash"] if i else "0" * 16)
                  for i, l in enumerate(open(audit))),
              audit)
        # human preemption: seat pointer down pauses agent
        lv.send({"v": 1, "type": "input", "event": "pointer",
                 "kind": "down", "x": 400, "y": 500})
        ag.drain(0.25)
        r = ag.call("act", component="terminal", action_id="",
                    event="input", payload={"text": "x"})
        check("human preempts agent visibly",
              not r["ok"]
              and r["error"]["code"] == "preempted"
              and any(e.get("event") == "preempted"
                      for e in ag.events), str(r)[:200])
        time.sleep(0.8)
        r = ag.call("ping")
        check("agent ping after preempt window", r["ok"],
              str(r)[:120])
        # malformed + unknown stay structured, conn survives
        ag.sock.sendall(b"not json\n")
        m = ag._line()
        check("agent malformed invalid, survives",
              not m["ok"]
              and m["error"]["code"] == "invalid", str(m)[:160])
        r = ag.call("bogus.type")
        check("agent unknown type invalid",
              not r["ok"]
              and r["error"]["code"] == "invalid", str(r)[:160])
        # human STOP button (overlay top-right) kills session
        lv.send({"v": 1, "type": "input", "event": "pointer",
                 "kind": "down", "x": 900, "y": 40})
        ag.drain(1.0)
        stopped = any(e.get("event") == "stopped"
                      for e in ag.events)
        try:
            ag.call("ping"); alive = True
        except Exception:
            alive = False
        check("human STOP stops agent session",
              stopped and not alive,
              f"stopped={stopped} alive={alive}")
        ag.close()
        # bad token + expired + read-only agent
        ag = Agent(asock)
        r = ag.call("hello", token="nope-token")
        check("agent bad token denied",
              not r["ok"]
              and r["error"]["code"] == "denied", str(r)[:160])
        ag.close(); time.sleep(0.3)
        ag = Agent(asock)
        r = ag.call("hello", token="expired-token")
        check("agent expired hello refused",
              not r["ok"]
              and r["error"]["code"] == "expired", str(r)[:160])
        ag.close(); time.sleep(0.3)
        ag = Agent(asock)
        r = ag.call("hello", token="reader-token")
        snap = ag.call("state.snapshot")
        r2 = ag.call("act", component="launcher", action_id="launch-terminal", event="click",
                     payload={})
        check("reader agent state ok, act denied",
              r["ok"] and snap["ok"] and not r2["ok"]
              and r2["error"]["code"] == "denied",
              str(r2)[:160])
        ag.close(); time.sleep(0.3)
        # revoke mid-session via human identity.revoke
        ag = Agent(asock)
        r = ag.call("hello", token="revokee-token")
        check("revokee hello ok", r["ok"], str(r)[:160])
        hs = _socket.socket(_socket.AF_UNIX); hs.connect(sock)
        hf = hs.makefile("rwb", buffering=0)
        hf.write(b'{"v":1,"type":"hello",'
                 b'"token":"human-token"}\n')
        hf.readline()
        hf.write(b'{"v":1,"id":1,"type":"request",'
                 b'"method":"identity.revoke","params":'
                 b'{"principal":"agent:revokee"}}\n')
        rev = json.loads(hf.readline())
        ag.drain(1.2)
        try:
            ag.call("ping"); alive = True
        except Exception:
            alive = False
        check("revoke mid-session stops agent",
              rev.get("ok") and not alive
              and any(e.get("event") == "stopped"
                      for e in ag.events),
              f"rev={str(rev)[:160]} alive={alive} "
              f"events={ag.events}")
        ag.close(); hs.close()
        rc, out = stop_live(srv, conn, proc, lv)
        check("agent live shutdown clean + audit logged",
              rc == 0 and "agent audit" in out
              and "human stop button" in out, out[-400:])

        # budget cap: 3 acts then budget_exceeded
        srv, conn, proc, lv, asock, audit = agent_live(
            "agent-budget",
            extra=["--agent-max-acts", "3",
                   "--agent-rate", "100"])
        ag = Agent(asock)
        ag.call("hello", token="agent-token")
        oks = [ag.call("act", component="terminal", action_id="",
                       event="input",
                       payload={"text": "x"})["ok"]
               for _ in range(3)]
        r = ag.call("act", component="terminal", action_id="",
                    event="input", payload={"text": "x"})
        check("agent budget cap enforced",
              all(oks) and not r["ok"]
              and r["error"]["code"] == "budget_exceeded",
              f"{oks} {str(r)[:160]}")
        ag.close()
        rc, out = stop_live(srv, conn, proc, lv)
        check("agent budget instance shutdown", rc == 0,
              out[-300:])
        # rate cap: 2/s, third quick act rate_limited
        srv, conn, proc, lv, asock, audit = agent_live(
            "agent-rate", extra=["--agent-rate", "1"])
        ag = Agent(asock)
        ag.call("hello", token="agent-token")
        rs = [ag.call("act", component="terminal", action_id="",
                      event="input", payload={"text": "x"})
              for _ in range(2)]
        check("agent rate cap enforced",
              rs[0]["ok"] and not rs[1]["ok"]
              and rs[1]["error"]["code"] == "rate_limited",
              str(rs)[:300])
        ag.close()
        rc, out = stop_live(srv, conn, proc, lv)
        check("agent rate instance shutdown", rc == 0,
              out[-300:])

        # ---- A2 trust it: approval cards + Settings ----
        def seat_click(lv_, x, y):
            """Handles a click on the seat."""
            lv_.send({"v": 1, "type": "input",
                      "event": "pointer", "kind": "down",
                      "x": x, "y": y})
            lv_.send({"v": 1, "type": "input",
                      "event": "pointer", "kind": "up",
                      "x": x, "y": y})
        asock = os.path.join(TMP, "a2-agent.sock")
        audit = os.path.join(TMP, "a2-agent-audit.ndjson")
        srv, conn, proc = live_host(
            "a2", token="human-token", extra_args=[
                "--agent-socket", asock, "--agent-audit", audit,
                "--agent-preempt-ms", "600",
                "--human-token", "human-token",
                "--agent-rerequest-ms", "0"])
        lv = Live(conn)
        lv.until(lambda: len(lv.frames) >= 2)
        ag = Agent(asock)
        r = ag.call("hello", token="requester-token")
        check("A2 requester hello no terminal grant",
              r["ok"] and "shell:act:terminal" not in
              r["result"]["capabilities"], str(r)[:200])
        r = ag.call("act", component="terminal", action_id="",
                    event="input", payload={"text": "echo no"})
        check("A2 act before approval denied",
              not r["ok"] and r["error"]["code"] == "denied",
              str(r)[:160])
        # request 6s of terminal (short expiry for the test;
        # card default duration is 15m, human picks here via
        # requested ttl because decide narrows to requested)
        r = ag.call("request_scope",
                    grants=["shell:act:terminal"],
                    reason="run one echo to prove approval",
                    ttl_secs=6)
        check("A2 request_scope pending reply",
              r["ok"] and r["result"]["status"] == "pending"
              and r["result"]["request_id"], str(r)[:200])
        ag.drain(0.6)
        check("A2 approval requested event to agent",
              any(e.get("event") == "approval.requested"
                  for e in ag.events), str(ag.events)[:300])
        # agent cannot click its own Approve button
        r = ag.call("act", component="terminal",
                    action_id="", event="pointer",
                    payload={"kind": "down", "x": 634, "y": 422})
        check("A2 agent pointer into card denied",
              not r["ok"] and r["error"]["code"] == "denied",
              str(r)[:160])
        snap = ag.call("state.snapshot")
        pa = snap["result"]["agent"].get("pending_approval")
        check("A2 snapshot pending approval visible",
              bool(pa) and pa["grants"] ==
              ["shell:act:terminal"], str(pa))
        time.sleep(0.5)
        frame = lv.frames[-1][1]
        purple = any(
            px(frame, x, y)[0] > 120
            and px(frame, x, y)[1] < 80
            and px(frame, x, y)[2] > 200
            for x in range(198, 762, 4)
            for y in (98, 100, 102, 458, 460, 462))
        check("A2 card painted (violet ring pixels)",
              purple, str(px(frame, 200, 100)))
        # human approves (Approve button centre)
        seat_click(lv, 634, 422)
        ag.drain(1.2)
        dec = [e for e in ag.events
               if e.get("event") == "grant.decided"]
        check("A2 approve decided event + expiry",
              dec and dec[-1]["decision"] == "approve"
              and dec[-1]["expires_at"] > 0, str(dec)[:300])
        time.sleep(0.8)  # preempt window after human click
        r = ag.call("act", component="launcher",
                    action_id="launch-terminal", event="click",
                    payload={})
        r2 = ag.call("act", component="terminal", action_id="",
                     event="input",
                     payload={"text": "echo approved-ok"})
        r3 = ag.call("act", component="terminal", action_id="",
                     event="key", payload={"key": "Enter"})
        check("A2 approved grant drives terminal",
              r["ok"] and r2["ok"] and r3["ok"],
              f"{str(r2)[:120]} {str(r3)[:120]}")
        gl = ag.call("grant.list")
        check("A2 grant.list shows approved live",
              gl["ok"] and any(
                  g["grant"] == "shell:act:terminal"
                  and g["source"] == "approved"
                  for g in gl["result"]["grants"]),
              str(gl)[:300])
        # expiry: 6s ttl, wait past it
        ag.drain(6.5)
        check("A2 expiry event visible, conn stays",
              any(e.get("event") == "grant.expired"
                  for e in ag.events)
              and ag.call("ping")["ok"], str(ag.events)[:300])
        r = ag.call("act", component="terminal", action_id="",
                    event="input", payload={"text": "echo late"})
        check("A2 act after expiry denied again",
              not r["ok"] and r["error"]["code"] == "denied",
              str(r)[:160])
        # re-request, human denies
        ag.events.clear()
        r = ag.call("request_scope",
                    grants=["shell:act:terminal"],
                    reason="ask again after expiry",
                    ttl_secs=900)
        check("A2 re-request after expiry pending",
              r["ok"] and r["result"]["status"] == "pending",
              str(r)[:160])
        ag.drain(0.6)
        seat_click(lv, 291, 422)  # Deny
        ag.drain(1.2)
        dec = [e for e in ag.events
               if e.get("event") == "grant.decided"]
        check("A2 deny decided structured",
              dec and dec[-1]["decision"] == "deny",
              str(dec)[:300])
        # Never: standing denial auto-denies re-request
        ag.events.clear()
        r = ag.call("request_scope",
                    grants=["shell:act:sysinfo"],
                    reason="peek at system", ttl_secs=900)
        ag.drain(0.6)
        seat_click(lv, 449, 422)  # Never
        ag.drain(1.2)
        dec = [e for e in ag.events
               if e.get("event") == "grant.decided"]
        check("A2 never decided structured",
              dec and dec[-1]["decision"] == "never",
              str(dec)[:300])
        r = ag.call("request_scope",
                    grants=["shell:act:sysinfo"],
                    reason="peek again", ttl_secs=900)
        check("A2 never auto-denies identical re-request",
              not r["ok"] and r["error"]["code"] == "denied"
              and "standing" in r["error"]["message"],
              str(r)[:240])
        # Once: approve once-only, second act denied
        ag.events.clear()
        r = ag.call("request_scope",
                    grants=["shell:act:files"],
                    reason="one files action", ttl_secs="once")
        ag.drain(0.6)
        seat_click(lv, 634, 422)  # Approve (Once preselected)
        ag.drain(1.2)
        dec = [e for e in ag.events
               if e.get("event") == "grant.decided"]
        time.sleep(0.8)
        r1 = ag.call("act", component="files",
                     action_id="refresh-btn", event="click",
                     payload={})
        r2 = ag.call("act", component="files",
                     action_id="refresh-btn", event="click",
                     payload={})
        check("A2 once grant single use",
              dec and dec[-1]["uses_left"] == 1
              and r1["ok"] and not r2["ok"]
              and r2["error"]["code"] == "denied",
              f"{str(dec)[:160]} {str(r1)[:120]} "
              f"{str(r2)[:120]}")
        # agent cannot dispatch Settings revoke actions
        r = ag.call("act", component="settings",
                    action_id="revoke-0", event="click",
                    payload={})
        check("A2 agent settings revoke human-only",
              not r["ok"] and r["error"]["code"] == "denied",
              str(r)[:160])
        # audit shows request/approve/expire/deny/never
        audit_r = ag.call("audit.list", limit=50)
        acts_seen = [e.get("act") for e in
                     audit_r.get("result", {}).get("entries", [])]
        check("A2 audit trail complete",
              audit_r["ok"] and "grant.request" in acts_seen
              and "grant.approve" in acts_seen
              and "grant.expired" in acts_seen
              and "grant.deny" in acts_seen
              and "grant.never" in acts_seen, str(acts_seen))
        ag.close(); time.sleep(0.3)
        rc, out = stop_live(srv, conn, proc, lv)
        check("A2 instance shutdown + approver logged",
              rc == 0 and "approver connected" in out
              and "agent approval card" in out, out[-500:])

        # timeout = deny visible (short local card timeout;
        # daemon pending timeout is 300s, runtime sends deny)
        asock = os.path.join(TMP, "a2t-agent.sock")
        srv, conn, proc = live_host(
            "a2t", token="human-token", extra_args=[
                "--agent-socket", asock,
                "--agent-audit",
                os.path.join(TMP, "a2t-audit.ndjson"),
                "--human-token", "human-token",
                "--agent-approval-timeout-ms", "900",
                "--agent-rerequest-ms", "0"])
        lv = Live(conn)
        lv.until(lambda: len(lv.frames) >= 2)
        ag = Agent(asock)
        ag.call("hello", token="requester-token")
        r = ag.call("request_scope",
                    grants=["shell:window"],
                    reason="move a window", ttl_secs=900)
        ag.drain(2.5)
        dec = [e for e in ag.events
               if e.get("event") == "grant.decided"]
        check("A2 card timeout denies visibly",
              r["ok"] and dec
              and dec[-1]["decision"] in ("deny", "timeout"),
              str(dec)[:300])
        ag.close()
        rc, out = stop_live(srv, conn, proc, lv)
        check("A2 timeout instance shutdown", rc == 0,
              out[-300:])

        # Settings -> Agents scripted scene (session=erin):
        # principals, live grants, audit all render
        prefix = os.path.join(TMP, "settings")
        r = shell_run(sock, root, prefix, token="human-token",
                  events=["click:taskbar:app-settings",
                          "advance:1500"])
        scene, _ = shell_scene(prefix)
        texts = comp_texts(scene, "settings") if scene else []
        joined = " | ".join(texts)
        check("Settings Agents lists principals+grants+audit",
              "agent:requester" in joined
              and "erin@seat0" in joined
              and "shell:read" in joined
              and "Audit" in joined, joined[:600])
        # Settings with limited session: denial visible
        prefix = os.path.join(TMP, "settings-limited")
        r = shell_run(sock, root, prefix, token="limited-token",
                  events=["click:taskbar:app-settings",
                          "advance:1500"])
        scene, _ = shell_scene(prefix)
        texts = comp_texts(scene, "settings") if scene else []
        joined = " | ".join(texts)
        check("Settings denial visible without approve",
              "identity.list" in joined
              and "denied" in joined, joined[:600])


        # Settings revoke (human dispatch) kills agent session
        asock = os.path.join(TMP, "a2r-agent.sock")
        srv, conn, proc = live_host(
            "a2r", token="human-token", extra_args=[
                "--agent-socket", asock,
                "--agent-audit",
                os.path.join(TMP, "a2r-audit.ndjson"),
                "--human-token", "human-token"])
        lv = Live(conn)
        lv.until(lambda: len(lv.frames) >= 2)
        ag = Agent(asock)
        r = ag.call("hello", token="reader-token")
        check("A2 revoke-test reader hello", r["ok"],
              str(r)[:160])
        lv.send({"v": 1, "type": "input", "event": "dispatch",
                 "component": "taskbar", "id": "app-settings",
                 "dispatch_event": "click", "payload": {}})
        for _ in range(6):
            lv.send({"v": 1, "type": "tick",
                     "advance_ms": 500})
            time.sleep(0.25)
        # principals order: erin, hello-nurse, reader, ...
        lv.send({"v": 1, "type": "input", "event": "dispatch",
                 "component": "settings", "id": "revoke-2",
                 "dispatch_event": "click", "payload": {}})
        ag.drain(2.0)
        try:
            ag.call("ping"); alive = True
        except Exception:
            alive = False
        check("Settings revoke kills agent session",
              not alive and any(
                  e.get("event") == "stopped"
                  for e in ag.events),
              f"alive={alive} events={ag.events}")
        ag.close()
        rc, out = stop_live(srv, conn, proc, lv)
        check("A2 revoke instance shutdown", rc == 0,
              out[-300:])

        # ---- real rust-shell-host e2e (mock scanout) ----
        host_dir = os.path.join(WORKSPACE, "example-owner", "rustos",
                                "rust-shell-host")
        env = dict(os.environ)
        env["PATH"] = os.path.expanduser("~/.cargo/bin") + \
            ":" + env["PATH"]
        r = run(["cargo", "build"], cwd=host_dir, env=env,
                timeout=900)
        check("shell-host builds", r.returncode == 0,
              r.stderr[-400:])
        host_bin = os.path.join(host_dir, "target", "debug",
                                "rust-shell-host")
        if os.path.exists(host_bin):
            rt_sock = os.path.join(TMP, "host-runtime.sock")
            in_sock = os.path.join(TMP, "host-input.sock")
            ppm_out = os.path.join(TMP, "host-presented.ppm")
            host_cfg = os.path.join(TMP, "host.toml")
            with open(host_cfg, "w") as f:
                f.write(f'width = 960\nheight = 640\n'
                        f'runtime_socket = "{rt_sock}"\n'
                        f'input_socket = "{in_sock}"\n'
                        f'tick_ms = 250\nscanout = "mock"\n'
                        f'ppm_out = "{ppm_out}"\n'
                        f'roots = ["{root}", "/tmp"]\n')
            host = subprocess.Popen(
                [host_bin, "--config", host_cfg, "serve"],
                stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                text=True)
            try:
                for _ in range(100):
                    if os.path.exists(rt_sock) and \
                            os.path.exists(in_sock):
                        break
                    time.sleep(0.05)
                args = [os.path.join(RT, "runtime"),
                        "--socket", sock, "--token", "full-token",
                        "--root", root, "--root", "/tmp",
                        "--shell", os.path.join(RT, "shell"),
                        "--out", os.path.join(TMP, "host-live"),
                        "--tokui", os.path.join(TOKUI_DIR, "tokui"),
                        "--prelude", os.path.join(RT, "prelude.js"),
                        "--clock", "21:59:30",
                        "--live-socket", rt_sock,
                        "--agent-socket",
                        os.path.join(TMP, "host-agent.sock"),
                        "--agent-audit",
                        os.path.join(TMP, "host-agent.ndjson"),
                        "--live-max-frames", "8"]
                proc = subprocess.Popen(args, cwd=RT,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.STDOUT, text=True)
                # seat input: open terminal, type echo, Enter
                seat = None
                for _ in range(100):
                    try:
                        seat = _socket.socket(_socket.AF_UNIX)
                        seat.connect(in_sock)
                        break
                    except OSError:
                        time.sleep(0.05)
                def seat_send(obj):
                    """Sends the seat."""
                    seat.sendall((json.dumps(obj) + "\n").encode())
                time.sleep(1.0)
                seat_send({"type": "click",
                           "component": "launcher",
                           "id": "launch-terminal"})
                time.sleep(0.5)
                seat_send({"type": "type",
                           "component": "terminal",
                           "text": "echo host-e2e-ok"})
                seat_send({"type": "key",
                           "component": "terminal",
                           "key": "Enter"})
                # agent door against the real host scanout
                try:
                    hag = Agent(os.path.join(
                        TMP, "host-agent.sock"))
                    hr = hag.call("hello", token="agent-token")
                    hsnap = hag.call("state.snapshot")
                    hdeny = hag.call("act", component="sysinfo", action_id="refresh-btn", event="click",
                        payload={})
                    check("host e2e agent hello+snapshot+denial",
                          hr["ok"] and hsnap["ok"]
                          and not hdeny["ok"]
                          and hdeny["error"]["code"]
                              == "denied",
                          str(hdeny)[:200])
                    hag.close()
                except Exception as e:
                    check("host e2e agent hello+snapshot+denial",
                          False, repr(e))
                try:
                    rc = proc.wait(timeout=60)
                except subprocess.TimeoutExpired:
                    proc.kill(); rc = None
                out = proc.stdout.read() if proc.stdout else ""
                check("host e2e runtime max-frames exit 0",
                      rc == 0 and "live max frames" in out,
                      f"rc={rc} {out[-400:]}")
                check("host e2e presented PPM 960x640",
                      os.path.exists(ppm_out)
                      and open(ppm_out, "rb").read(15)
                          .startswith(b"P6\n960 640"),
                      ppm_out)
                # STOP overlay red in presented scanout
                try:
                    raw = open(ppm_out, "rb").read()
                    hdr_end = raw.index(b"255\n") + 4
                    pix = raw[hdr_end:]
                    i = (40 * 960 + 900) * 3
                    check("host e2e agent STOP in scanout",
                          pix[i] > 180 and pix[i + 1] < 110,
                          str(tuple(pix[i:i + 3])))
                except Exception as e:
                    check("host e2e agent STOP in scanout",
                          False, repr(e))
                if seat:
                    seat.close()
            finally:
                host.terminate()
                try:
                    host_out, _ = host.communicate(timeout=5)
                except subprocess.TimeoutExpired:
                    host.kill()
                    host_out, _ = host.communicate()
                check("host e2e hello + frames presented",
                      "runtime hello 960x640" in host_out
                      and "presented" in host_out,
                      host_out[-600:])

        # ---- bad token: hello refused, host exits 1 ----
        r = runtime(sock, "wrong-token", root,
                    os.path.join(TMP, "wrong"))
        check("bad token exits 1", r.returncode == 1, str(r.returncode))
        check("bad token reported", "hello refused" in r.stderr,
              r.stderr[-300:])
    finally:
        daemon.terminate()
        try:
            daemon.wait(timeout=5)
        except subprocess.TimeoutExpired:
            daemon.kill()

    shutil.rmtree(TMP, ignore_errors=True)
    print(f"{passed} passed, {failed} failed")
    for f in failures:
        print("FAIL", f)
    return 1 if failed else 0

if __name__ == "__main__":
    sys.exit(main())
