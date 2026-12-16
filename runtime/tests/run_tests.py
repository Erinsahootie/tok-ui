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
DAEMON_DIR = os.path.join(WORKSPACE, "infektedpc", "rustos", "rust-services")
TMP = tempfile.mkdtemp(prefix="tokui-runtime-test-")
passed = failed = 0
failures = []

def check(name, cond, detail=""):
    global passed, failed
    if cond:
        passed += 1
    else:
        failed += 1
        failures.append(f"{name}: {detail}")

def run(cmd, **kw):
    return subprocess.run(cmd, capture_output=True, text=True, **kw)

def build():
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
    files = sorted(glob.glob(prefix + ".frame*.scene.json"))
    if not files:
        return [], None
    f = files[frame] if frame is not None else files[-1]
    scene = json.load(open(f))
    return [o["text"] for o in scene["ops"] if o["op"] == "text"], f

def runtime(sock, token, root, prefix, clicks=(), js=None, tui=None):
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
    files = sorted(glob.glob(prefix + ".frame*.scene.json"),
                   key=lambda p: int(re.search(r"frame(\d+)", p).group(1)))
    if not files:
        return None, []
    return json.load(open(files[-1])), files

def comp_texts(scene, name):
    for c in scene["components"]:
        if c["name"] == name and c["scene"]:
            return [o["text"] for o in c["scene"]["ops"]
                    if o["op"] == "text"]
    return []

def comp_of(scene, name):
    for c in scene["components"]:
        if c["name"] == name:
            return c
    return None

def shell_run(sock, root, prefix, events, token="full-token",
              clock="21:59:00", env_token=False, extra=()):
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
            check("taskbar topmost z", tb["z"] == 4, str(tb["z"]))
            check("focus raises above terminal",
                  comp_of(scene, "files")["z"]
                  > comp_of(scene, "terminal")["z"],
                  str([(c["name"], c["z"]) for c in scene["components"]]))
            check("all shell components open",
                  all(c["open"] for c in scene["components"]),
                  str([(c["name"], c["open"])
                       for c in scene["components"]]))
            term = comp_texts(scene, "terminal")
            check("terminal echo command+output+exit",
                  "$ echo hello-shell" in term
                  and "hello-shell" in term and "[exit 0]" in term,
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
            return comp_of(sc, name)
        def wm_any(pred):
            return any(pred(sc) for sc in wm_scenes)
        def geo(c):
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
                     and wm_comp(sc, "taskbar")["z"] == 4))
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
        check("wm purple focus ring (RustyIDE accent)",
              any("#CF7DFF" in d for d in wm_draws),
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
