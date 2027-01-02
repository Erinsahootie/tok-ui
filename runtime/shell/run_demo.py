#!/usr/bin/env python3
"""Shell v1 demo session, scripted end-to-end.

Builds runtime + tokui + rust-services daemon, boots the shell
(taskbar/launcher/files open, terminal/sysinfo closed) against a
temp root, then drives the input seam: launcher search -> Enter
opens terminal -> type `echo hello-shell` -> Enter -> taskbar
focus files -> taskbar opens sysinfo -> advance clock 61s ->
pointer window management: drag sysinfo, resize it, minimize +
taskbar-restore it, drag terminal to the left edge (snap ghost
frame saved) and snap it. Final frame renders to
../shell-demo.png, ghost frame to ../shell-snap.png (binaries,
regenerate; not in the repo). Run: python3 shell/run_demo.py
"""
import glob, os, re, shutil, subprocess, sys, tempfile, time

SHELL = os.path.dirname(os.path.abspath(__file__))
RT = os.path.dirname(SHELL)
TOKUI_DIR = os.path.dirname(RT)
WORKSPACE = os.path.dirname(TOKUI_DIR)
DAEMON_DIR = os.path.join(WORKSPACE, "example-owner", "rustos",
                          "rust-services")

def run(cmd, **kw):
    """Runs the program under test and returns its outputs."""
    return subprocess.run(cmd, capture_output=True, text=True, **kw)

def main():
    """Program entry point."""
    for cmd in (["sh", os.path.join(RT, "build.sh")],
                ["sh", os.path.join(TOKUI_DIR, "build.sh")]):
        r = run(cmd, timeout=600)
        if r.returncode != 0:
            print(r.stdout[-1000:], r.stderr[-1000:])
            return 1
    env = dict(os.environ)
    env["PATH"] = os.path.expanduser("~/.cargo/bin") + ":" + env["PATH"]
    r = run(["cargo", "build"], cwd=DAEMON_DIR, env=env, timeout=900)
    if r.returncode != 0:
        print(r.stderr[-1000:])
        return 1
    daemon_bin = os.path.join(DAEMON_DIR, "target", "debug",
                              "rust-services")

    tmp = tempfile.mkdtemp(prefix="tokui-shell-demo-")
    root = os.path.join(tmp, "root")
    os.makedirs(os.path.join(root, "sub"))
    open(os.path.join(root, "alpha.txt"), "w").write("alpha\n")
    open(os.path.join(root, "beta.md"), "w").write("beta\n")
    sock = os.path.join(tmp, "svc.sock")
    config = os.path.join(tmp, "config.toml")
    with open(config, "w") as f:
        f.write('[tokens]\n"demo-token" = ["system:read", '
                f'"files:read:{root}", "process:run"]\n')
    daemon = subprocess.Popen(
        [daemon_bin, "--socket", sock, "--config", config],
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    try:
        for _ in range(100):
            if os.path.exists(sock):
                break
            time.sleep(0.05)
        prefix = os.path.join(tmp, "shell")
        env["TOKUI_DEMO_TOKEN"] = "demo-token"
        args = [os.path.join(RT, "runtime"), "--socket", sock,
                "--token-env", "TOKUI_DEMO_TOKEN", "--root", root,
                "--shell", SHELL, "--out", prefix,
                "--tokui", os.path.join(TOKUI_DIR, "tokui"),
                "--prelude", os.path.join(RT, "prelude.js"),
                "--clock", "21:59:00"]
        for e in ["type:launcher:term", "key:launcher:Enter",
                  "type:terminal:echo hello-shell",
                  "key:terminal:Enter",
                  f"type:terminal:ls {root}",
                  "key:terminal:Enter",
                  "click:taskbar:app-files",
                  "click:taskbar:app-sysinfo",
                  "advance:61000",
                  # window management by pointer (viewport px):
                  # drag sysinfo title, resize its left edge,
                  # drag it on-screen, minimize control
                  # (right side), taskbar restore, then drag
                  # terminal to the left edge and snap it
                  "pointer:down:400,84",
                  "pointer:move:500,160",
                  "pointer:up:500,160",
                  "pointer:down:378,300",
                  "pointer:move:478,300",
                  "pointer:up:478,300",
                  "pointer:down:600,160",
                  "pointer:move:400,160",
                  "pointer:up:400,160",
                  "pointer:down:784,160",
                  "pointer:up:784,160",
                  "click:taskbar:app-sysinfo",
                  "click:taskbar:app-terminal",
                  "pointer:down:400,84",
                  "pointer:move:2,300",
                  "pointer:up:2,300"]:
            args += ["--event", e]
        r = run(args, cwd=RT, timeout=180, env=env)
        print(r.stdout)
        if r.returncode != 0:
            print(r.stderr[-1000:])
            return 1
        ppms = sorted(glob.glob(prefix + ".frame*.ppm"),
                      key=lambda p: int(re.search(r"frame(\d+)",
                                                  p).group(1)))
        final = ppms[-1]
        print(f"frames: {len(ppms)}, final {final}")
        # snap-ghost frame: scene JSON carries ghost state
        ghost = None
        for ppm in ppms:
            scene_path = ppm.replace(".ppm", ".scene.json")
            try:
                import json
                if json.load(open(scene_path)).get("ghost"):
                    ghost = ppm
            except Exception:
                pass
        print(f"snap ghost frame: {ghost}")
        if shutil.which("ffmpeg"):
            for src_ppm, name in ((final, "shell-demo.png"),
                                  (ghost, "shell-snap.png")):
                if not src_ppm:
                    continue
                png = os.path.join(RT, name)
                rr = run(["ffmpeg", "-y", "-loglevel", "error",
                          "-i", src_ppm, png])
                if rr.returncode != 0:
                    print(rr.stderr[-500:])
                    return 1
                print(f"demo frame: {png}")
        else:
            shutil.copy(final, os.path.join(RT, "shell-demo.ppm"))
            print("no ffmpeg; wrote shell-demo.ppm")
        return 0
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
        daemon.terminate()
        try:
            daemon.wait(timeout=5)
        except subprocess.TimeoutExpired:
            daemon.kill()

if __name__ == "__main__":
    sys.exit(main())
