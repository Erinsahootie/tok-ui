#!/usr/bin/env python3
"""tok-ui component runtime v1 end-to-end tests.

Builds the runtime (Tok host + shim), tokui, and the rust-services
daemon; runs the demo files-panel component against a temp root
with a full token and a limited token; checks rendered scene text
before/after a scripted click, the capability-denial path, bad-JS
survival, and bench output. Run: python3 tests/run_tests.py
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

    print(f"{passed} passed, {failed} failed")
    for f in failures:
        print("FAIL", f)
    return 1 if failed else 0

if __name__ == "__main__":
    sys.exit(main())
