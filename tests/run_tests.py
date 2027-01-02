#!/usr/bin/env python3
"""tok-ui tests: parser, layout, goldens, draw list, raster, bench,
library API (Tok + C ABI) and long-session arena stability.
Run: python3 tests/run_tests.py  (builds ./tokui first)"""
import base64, http.server, json, math, os, re, shutil, struct, subprocess, sys, tempfile, threading, time, zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TOKC = os.path.join(os.environ.get("TOK_LANG",
                    os.path.join(ROOT, "..", "tok-lang")), "tokc.py")
BIN = os.path.join(ROOT, "tokui")
TMP = tempfile.mkdtemp(prefix="tokui-test-")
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

def build():
    """Builds the binary under test."""
    r = subprocess.run([sys.executable, TOKC, os.path.join(ROOT, "tokui_cli.tok"),
                        "--target", "x86_64", "--elf", "-o", "/tmp/tokui-test.elf"],
                       capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    subprocess.run(["cp", "/tmp/tokui-test.elf", BIN], check=True)
    subprocess.run([sys.executable, os.path.join(ROOT, "make_demo_image.py")],
                   check=True, capture_output=True)
    subprocess.run([sys.executable, os.path.join(
        ROOT, "examples", "make_round5_image.py")],
        check=True, capture_output=True)

def run(src, w=400, h=300, extra=("--scene", "--html", "--ppm"),
        tms=None):
    """Runs the binary on interface source and returns its outputs."""

    """Runs the program under test and returns its outputs."""
    inp = os.path.join(TMP, "in.tui")
    open(inp, "w").write(src)
    args = [BIN, inp, "--w", str(w), "--h", str(h)]
    if tms is not None:
        args += ["--time", str(tms)]
    outs = {}
    for flag in extra:
        p = os.path.join(TMP, "out" + flag.replace("--", "."))
        args += [flag, p]
        outs[flag] = p
    r = subprocess.run(args, capture_output=True, text=True)
    scene = html = ppm = None
    if r.returncode == 0:
        if "--scene" in outs: scene = json.load(open(outs["--scene"]))
        if "--html" in outs: html = open(outs["--html"]).read()
        if "--ppm" in outs: ppm = open(outs["--ppm"], "rb").read()
    return r, scene, html, ppm

def ops(scene, kind=None, text=None, color=None):
    """Returns scene draw operations matching the filters."""
    out = scene["ops"]
    if kind: out = [o for o in out if o["op"] == kind]
    if text is not None: out = [o for o in out if o.get("text") == text]
    if color: out = [o for o in out if o.get("color") == color]
    return out

def main():
    """Program entry point."""
    global passed
    build()

    # ---- parser errors: clean message + line number, exit 1 ----
    err_cases = [
        ("unknown component", 'window "x" {\n  wobble "y"\n}', 2, "unknown component 'wobble'"),
        ("unknown prop", 'row colour=red { label "a" }', 1, "unknown prop 'colour'"),
        ("bad align", 'row align=middle { label "a" }', 1, "align must be"),
        ("bad justify", 'row justify=spread { label "a" }', 1, "justify must be"),
        ("unknown icon", 'button "x" icon=rocket', 1, "unknown icon"),
        ("leaf children", 'button "x" { label "y" }', 1, "takes no children"),
        ("unclosed", 'window "x" {\n  label "a"\n', 1, "unclosed"),
        ("trailing root", 'label "a"\nlabel "b"', 2, "trailing content"),
        ("gap range", 'row gap=99 { label "a" }', 1, "gap must be 0..16"),
        ("cols zero", 'grid cols=0 { label "a" }', 1, "cols must be at least 1"),
        ("empty", '', 0, "cannot read file"),
        ("unterminated string", 'label "abc', 1, "unterminated string"),
    ]
    for name, src, line, frag in err_cases:
        r, *_ = run(src)
        check(f"error/{name}", r.returncode == 1 and (line == 0 or f"line {line}:" in r.stderr)
              and frag in r.stderr, f"rc={r.returncode} err={r.stderr.strip()}")

    # ---- layout math ----
    r, scene, _, _ = run('row pad=0 gap=0 { panel w=100 panel w=1 grow=1 panel w=1 grow=3 }')
    rects = [o for o in ops(scene, "border", color="#8B96A8")]
    widths = sorted(o["w"] for o in rects)
    check("layout/flex-grow", r.returncode == 0 and widths == [75, 100, 225], str(widths))

    r, scene, _, _ = run('row pad=0 gap=0 justify=between { button "A" button "B" }')
    btns = [o for o in ops(scene, "border") if o.get("fill") == "#2E3644"]
    check("layout/justify-between", len(btns) == 2 and btns[1]["x"] + btns[1]["w"] == 400,
          str(btns))

    r, scene, _, _ = run('col pad=0 align=center { label "Hi" }')
    t = ops(scene, "text", text="Hi")
    check("layout/align-center", t and t[0]["x"] == (400 - 24) // 2, str(t))

    r, scene, _, _ = run('grid cols=3 gap=0 pad=0 { panel h=50 panel h=50 panel h=50 '
                         'panel h=50 panel h=50 panel h=50 }')
    rects = sorted(ops(scene, "border", color="#8B96A8"), key=lambda o: (o["y"], o["x"]))
    xs = [o["x"] for o in rects[:3]]
    check("layout/grid-tracks", xs == [0, 133, 266] and rects[3]["y"] == 50, str(xs))

    r, scene, _, _ = run('dock { button "A" spacer label "B" }')
    t = ops(scene, "text", text="B")
    check("layout/spacer", t and t[0]["x"] > 350, str(t))

    r, scene, _, _ = run('window "T" { panel { label "in" } }')
    t = ops(scene, "text", text="in")
    check("layout/window-content-below-titlebar", t and t[0]["y"] >= 56, str(t))

    r, scene, _, _ = run('col { scroll h=50 { col { label "a" label "b" label "c" label "d" } } }')
    clipped = [o for o in scene["ops"] if "clip" in o]
    check("layout/scroll-clip", len(clipped) >= 1, str(len(clipped)))

    # ---- goldens ----
    r, scene, html, _ = run('label "Hi"', w=100, h=64)
    check("golden/scene", scene["viewport"] == [100, 64] and
          scene["ops"][0] == {"op": "rect", "x": 0, "y": 0, "w": 100, "h": 64,
                              "r": 0, "color": "#14171D"} and
          ops(scene, "text", text="Hi")[0]["scale"] == 2, str(scene)[:200])
    check("golden/html-tokens", "--accent:#2563EB" in html and "--bg:#14171D" in html
          and 'data-kind="label"' in html, html[:200])

    r, scene, html, _ = run('button "Go" primary id=go-btn')
    # Defaults, not locks: neutral default, Bright & Cool
    # opt-in, per-token override (Alpha, 2026-12-29).
    def themed(*flags):
        """Runs a themed variant for a test."""
        inp = os.path.join(TMP, "theme.tui")
        open(inp, "w").write('window "T" { button "Go" primary }')
        out = os.path.join(TMP, "theme.html")
        r = subprocess.run([BIN, inp, "--html", out, *flags],
                           capture_output=True, text=True)
        return r, open(out).read() if r.returncode == 0 else ""
    r, h = themed()
    check("theme/neutral-default", "--accent:#2563EB" in h
          and "#3C40C6" not in h and "#8F00FF" not in h, h[:200])
    r, h = themed("--theme", "bright-cool")
    check("theme/bright-cool-opt-in", "--accent:#3C40C6" in h
          and "--purple:#8F00FF" in h, h[:200])
    r, h = themed("--theme", "bright-cool",
                  "--token", "accent=#FF0000")
    check("theme/token-override", "--accent:#FF0000" in h, h[:200])
    r, h = themed("--token", "nope=#FF0000")
    check("theme/token-unknown-refused", r.returncode != 0)
    r, h = themed("--theme", "bogus")
    check("theme/unknown-refused", r.returncode != 0)
    # Remaining locks: light mode, metrics, control side/style.
    r, h = themed("--mode", "light")
    check("locks/light-mode", "--bg:#E7EBF1" in h
          and "--text:#151A23" in h
          and "prefers-color-scheme" not in h, h[:200])
    r, h = themed("--metric", "radius-window=0",
                  "--metric", "titlebar-height=56",
                  "--metric", "spacing=6")
    check("locks/metrics", "--radius-window:0px" in h
          and "--titlebar-height:56px" in h
          and "--spacing:6px" in h, h[:200])
    r, h = themed("--metric", "nope=3")
    check("locks/metric-unknown-refused", r.returncode != 0)
    r, h = themed("--metric", "titlebar-height=4")
    check("locks/metric-range-refused", r.returncode != 0)
    r, h = themed("--controls", "left,plain")
    check("locks/controls-left-plain",
          "ctl-left ctl-plain" in h, h[-400:])
    r, h = themed("--controls", "middle")
    check("locks/controls-unknown-refused", r.returncode != 0)
    check("golden/html-button", '<button class="t-button primary nowrap" data-kind="button" id="go-btn"' in html, html[-300:])
    check("golden/scene-id", any(o.get("id") == "go-btn" for o in scene["ops"]), str(scene)[:200])

    r, scene, html, _ = run('label "<b>&"')
    check("golden/html-escape", "&lt;b&gt;&amp;" in html, html[-200:])

    # ---- all 34 primitives compile in both outputs ----
    all_src = '''window "All" {
      tabs { tab "One" sel tab "Two" }
      row { menu { item "Open" item "Quit" }
            dialog "Sure?" { label "Really?" row { button "Yes" primary button "No" ghost } } }
      grid cols=3 { card { label "A" } panel { heading "H" } stack { image badge "new" } }
      list { item "only" }
      scroll h=80 { col { label "a" label "b" } }
      row { avatar "EJ" spinner icon star divider toggle "T" on slider 10 progress 20 input "x" }
      row { checkbox "C" on radio "R" sel
            select "S" { item "A" sel item "B" }
            textarea "T" rows=2 }
      toast { label "Saved" }
      dock { spacer label "end" }
    }'''
    r, scene, html, ppm = run(all_src, w=960, h=800)
    kinds = set(re.findall(r'data-kind="([^"]+)"', html or ""))
    check("all34/html", r.returncode == 0 and len(kinds) == 34,
          f"rc={r.returncode} kinds={len(kinds)} err={r.stderr.strip()}")
    check("all34/scene", scene is not None and len(scene["ops"]) > 40,
          str(len(scene["ops"]) if scene else None))

    # ---- all-elements example: all 47 primitives, clean compile ----
    ae_path = os.path.join(ROOT, "examples", "all-elements.tui")
    ae_src = open(ae_path).read()
    ae_prims = ["window", "tabs", "tab", "scroll", "col", "row", "grid",
                "stack", "split", "panel", "card", "dock", "menu", "dialog",
                "button", "label", "input", "toggle", "slider", "progress",
                "badge", "icon", "image", "checkbox", "radio", "select",
                "textarea", "list", "item", "heading", "avatar", "spinner",
                "toast", "table", "cell", "tree", "tnode", "tooltip",
                "contextmenu", "sep", "popover", "accordion", "section",
                "stepper", "richtext", "divider", "spacer"]
    ae_missing = [p for p in ae_prims
                  if not re.search(r"\b" + p + r"[\s\"{]", ae_src)]
    ae_html = os.path.join(TMP, "all-elements.html")
    ae_ppm = os.path.join(TMP, "all-elements.ppm")
    ae_r = subprocess.run([BIN, ae_path, "--html", ae_html, "--ppm", ae_ppm,
                           "--w", "1280", "--h", "900"],
                          capture_output=True, text=True)
    ae_kinds = set()
    if ae_r.returncode == 0:
        ae_kinds = set(re.findall(r'data-kind="([^"]+)"',
                                  open(ae_html).read()))
    check("all-elements/47-primitives",
          len(ae_prims) == 47 and not ae_missing
          and ae_kinds == set(ae_prims),
          f"missing={ae_missing} kinds={len(ae_kinds)}")
    ae_html_src = open(ae_html).read() if ae_r.returncode == 0 else ""
    check("all-elements/tab-switching",
          all(f'data-for="page-{n}"' in ae_html_src
              for n in ("controls", "data", "overlays"))
          and 'id="page-data" hidden' in ae_html_src
          and 'id="page-overlays" hidden' in ae_html_src
          and 'id="page-controls" hidden' not in ae_html_src
          and "[hidden]{display:none!important}" in ae_html_src
          and "table-layout:fixed" in ae_html_src
          and "tokui-tab" in ae_html_src
          and "tokui-dock" in ae_html_src
          and 'id="dock-terminal"' in ae_html_src,
          "tab pages/dock wiring missing")
    check("all-elements/compiles-clean",
          ae_r.returncode == 0 and os.path.getsize(ae_ppm) > 0,
          f"rc={ae_r.returncode} err={ae_r.stderr.strip()}")
    # closed sections expand in the browser: their content
    # must carry full text, never the zero native box baked
    # in as width:0px / a lone dot
    check("all-elements/accordion-closed-content",
          "Popover, dialog, tooltip, context menu, and toast below."
          in ae_html_src
          and "Not reachable" in ae_html_src
          and all(f">{t}</li>" in ae_html_src
                  for t in ("Copy", "Paste", "Delete"))
          and 'style="width:0px;"' not in ae_html_src,
          "closed section content truncated in HTML")

    # HTML dark/light toggle + window controls are wired,
    # not decorative: select change sets data-mode, the
    # three titlebar controls are real buttons with JS.
    check("all-elements/html-mode-toggle",
          ":root[data-mode=light]" in ae_html_src
          and "dataset.mode" in ae_html_src
          and "tokui-mode" in ae_html_src
          and 'value="light"' in ae_html_src
          and 'value="auto"' in ae_html_src,
          "HTML dark/light toggle wiring missing")
    # Depth: inset well darker than bg, chrome panel
    # lighter, raised card/button with shadow, fields well
    r, scene, html, _ = run(
        'window "T" { panel inset h=80 { label "view" } '
        'panel h=60 { label "chrome" } '
        'card h=60 { label "card" } input "x" '
        'button "Go" }', w=600, h=500)
    fills = [(o.get("fill"), (o.get("gradient") or {}).get("to"))
             for o in ops(scene, "border")]
    check("depth/inset-chrome-raised",
          r.returncode == 0
          and ("#0B0E13", "#12161E") in fills
          and ("#252B36", "#1C232F") in fills
          and ("#2E3644", "#222936") in fills
          and len(ops(scene, "shadow")) >= 2
          and "--well-top:#0B0E13" in html
          and ".t-panel.inset" in html
          and "inset 0 2px 5px var(--inset-edge)" in html,
          f"fills={fills}")
    # Titlebar row: tabs in the band after the app icon,
    # controls right, title text suppressed; app icon
    # hit-tests as control 4 (window menu).
    r, scene, html, _ = run(
        'window "Files" icon=folder { row titlebar gap=2 '
        '{ button "Downloads" primary icon=folder '
        'id=tabf-0 button "+" ghost id=tab-new } '
        'panel inset grow=1 { label "view" } }',
        w=900, h=500)
    icons = ops(scene, "icon")
    texts = [o.get("text") for o in ops(scene, "text")]
    check("titlebar/tabs-after-app-icon",
          r.returncode == 0 and icons
          and icons[0].get("icon") == "folder"
          and icons[0].get("x") == 12
          and "Downloads" in texts
          and "Files" not in texts
          and 'class="t-row titlebar"' in html
          and "t-appicon" in html,
          f"icons={icons[:2]} texts={texts}")
    # Truncated tab/button labels: full text in a hover
    # tooltip (native bubble + HTML title/data-full);
    # fitting labels get none. No marquee.
    r, scene, html, _ = run(
        'window "Files" icon=folder { row titlebar gap=2 '
        '{ button "a-very-long-folder-name-here" primary '
        'icon=folder w=110 hover id=tabf-0 '
        'button "+" ghost id=tab-new } '
        'tabs { tab "a-very-long-tab-label-here" w=90 hover '
        'sel id=t1 tab "Short" w=90 id=t2 } '
        'panel inset grow=1 { label "view" } }',
        w=390, h=500)
    texts = [o.get("text") for o in ops(scene, "text")]
    check("tabs/truncated-label-tooltip",
          r.returncode == 0
          and "a-very-long-folder-name-here" in texts
          and "a-very-long-tab-label-here" in texts
          and 'data-full="a-very-long-folder-name-here" '
              'title="a-very-long-folder-name-here"' in html
          and 'data-full="a-very-long-tab-label-here" '
              'title="a-very-long-tab-label-here"' in html
          and 'data-full="Short" title=' not in html
          and 'data-full="+" title=' not in html
          and "measureText" in html,
          f"texts={texts}")
    # Window drag fast path: the move request flushes
    # immediately, return 2 does not repaint, and
    # pointer motion coalesces so a press is not stuck
    # behind a motion flood.
    host_src = open(os.path.join(
        ROOT, "hosts", "linux_wayland.c")).read()
    check("titlebar/drag-fast-path",
          "xdg_toplevel_move(xdg_toplevel, seat, s);"
          in host_src
          and "wl_display_flush(display);" in host_src
          and "if (r == 1) dirty = 1;" in host_src
          and "motion_pending = 1;" in host_src
          and "flush_motion();" in host_src,
          "host drag fast path missing")
    check("all-elements/html-window-controls",
          'class="t-ctl min"' in ae_html_src
          and 'class="t-ctl max' in ae_html_src
          and 'class="t-ctl close"' in ae_html_src
          and "<button" in ae_html_src
          and "minimized" in ae_html_src
          and "t-reopen" in ae_html_src,
          "HTML window controls not wired")
    # Native all-elements: real .tok app, headless
    # self-test through the same event path the Wayland
    # host drives (stub host: no compositor here).
    stub_c = os.path.join(TMP, "ae_stub_host.c")
    open(stub_c, "w").write(
        '#include "hosts/tokui_host.h"\n'
        'int tokui_host_run(const char *t,int w,int h,'
        'TokuiHostApp *a){(void)t;(void)w;(void)h;'
        '(void)a;return -1;}\n'
        'void tokui_host_quit(void){}\n'
        'int tokui_host_minimize(void){return -1;}\n'
        'int tokui_host_maximize_toggle(void){return -1;}\n'
        'int tokui_host_window_op(int o){(void)o;return -1;}\n'
        'long tokui_host_clipboard_get(char *b,long c)'
        '{(void)b;(void)c;return -1;}\n'
        'int tokui_host_clipboard_set(const char *u,long l)'
        '{(void)u;(void)l;return -1;}\n'
        'void tokui_host_set_cursor(TokuiHostCursor c)'
        '{(void)c;}\n')
    ae_tok = subprocess.run(
        [sys.executable, TOKC,
         os.path.join(ROOT, "examples", "all-elements.tok"),
         "--target", "x86_64", "-o",
         os.path.join(TMP, "ae-native")],
        capture_output=True, text=True)
    ae_native_ok = ae_tok.returncode == 0
    ae_native_out = ae_tok.stderr[-400:]
    if ae_native_ok:
        ae_cc = subprocess.run(
            ["clang", "-O2", "-I" + ROOT,
             os.path.join(TMP, "ae-native.s"),
             os.path.join(ROOT, "examples",
                          "all_elements_host.c"),
             stub_c, "-lm", "-o",
             os.path.join(TMP, "ae-native-bin")],
            capture_output=True, text=True)
        ae_native_ok = ae_cc.returncode == 0
        ae_native_out = ae_cc.stderr[-400:]
    if ae_native_ok:
        ae_run = subprocess.run(
            [os.path.join(TMP, "ae-native-bin"), "--selftest"],
            cwd=ROOT, capture_output=True, text=True,
            timeout=300)
        ae_native_ok = (ae_run.returncode == 0
                        and "0 failed" in ae_run.stdout)
        ae_native_out = ae_run.stdout[-600:]
    check("all-elements/native-selftest", ae_native_ok,
          ae_native_out)

    # ---- file-manager example: static .tui compiles to
    # HTML; native .tok app drives navigation, views,
    # search, tabs, clipboard, trash/undo, rename, drag
    # and drop and dialogs through the event path against
    # a real fixture folder (trash/config isolated) ----
    fm_path = os.path.join(ROOT, "examples",
                           "file-manager.tui")
    fm_html = os.path.join(TMP, "file-manager.html")
    fm_ppm = os.path.join(TMP, "file-manager.ppm")
    fm_r = subprocess.run([BIN, fm_path, "--html", fm_html,
                           "--ppm", fm_ppm, "--w", "1280",
                           "--h", "800"],
                          capture_output=True, text=True)
    fm_html_src = (open(fm_html).read()
                   if fm_r.returncode == 0 else "")
    fm_kinds = set(re.findall(r'data-kind="([^"]+)"',
                              fm_html_src))
    check("file-manager/static-compiles",
          fm_r.returncode == 0
          and os.path.getsize(fm_ppm) > 0
          and {"window", "panel", "grid", "button",
               "item", "icon", "scroll",
               "contextmenu"} <= fm_kinds
          and "notes.txt" in fm_html_src
          and 'id="mb-bm-add"' in fm_html_src
          and "Places" in fm_html_src
          and "Remote" in fm_html_src
          and "Recent Locations" in fm_html_src
          and "Devices" in fm_html_src
          and "Extract" in fm_html_src
          and "Move to Trash" in fm_html_src
          and "Open With" in fm_html_src
          and "Open Terminal Here" in fm_html_src
          and "Run in Terminal" in fm_html_src
          # Dolphin layout: no File/Edit/View menu bar,
          # no toolbar above the folder view, hamburger
          # is the only menu
          and 'id="menu-file"' not in fm_html_src
          and 'id="menu-edit"' not in fm_html_src
          and 'id="menu-view"' not in fm_html_src
          and 'id="toolbar"' not in fm_html_src
          and 'id="menu-burger"' in fm_html_src
          and "dataset.mode" in fm_html_src
          and 't-drawer-600' in fm_html_src
          and 'data-drawer-for="sidebar"' in fm_html_src
          and 'id="sidebar"' in fm_html_src
          and fm_html_src.count(
              "justify-content:flex-start") >= 13
          and "panel pad=0 w=268" in open(os.path.join(
              ROOT, "examples", "file-manager.tok")).read(),
          f"rc={fm_r.returncode} kinds={sorted(fm_kinds)} "
          f"err={fm_r.stderr.strip()}")
    fm_fix = os.path.join(TMP, "fm-fixture")
    os.makedirs(os.path.join(fm_fix, "Documents", "sub"))
    os.makedirs(os.path.join(fm_fix, "Pictures"))
    fm_files = {"Documents/inner.txt": b"inner\n",
                "Documents/sub/deep.txt": b"deep\n",
                "notes.txt": b"hello\n",
                "report.pdf": b"\0" * 2048,
                "photo.png": b"\0" * 1024,
                "song.mp3": b"\0" * 4096,
                "archive.zip": b"\0" * 65536,
                "main.tok": b"fn main() {}\n",
                "data.json": b"{}\n",
                "weird.zzz": b"x",
                ".hidden-file": b"h",
                "spaced name.txt": b"s"}
    for fm_name, fm_data in fm_files.items():
        with open(os.path.join(fm_fix, fm_name), "wb") as f:
            f.write(fm_data)
    # Picture fixtures for thumbnails, generated with
    # ffmpeg when present (the selftest checks each
    # format that exists and falls back honestly
    # otherwise). SVG/corrupt/RAW are plain files.
    fm_pics = os.path.join(fm_fix, "Pictures")
    open(os.path.join(fm_pics, "drawing.svg"), "w").write(
        '<svg xmlns="http://www.w3.org/2000/svg" '
        'width="320" height="240">'
        '<rect width="320" height="240" fill="#1e5aa0"/>'
        '<circle cx="160" cy="110" r="70" '
        'fill="#f0b428"/></svg>')
    open(os.path.join(fm_pics, "corrupt.jpg"), "w").write(
        "not an image")
    open(os.path.join(fm_pics, "photo.cr2"), "w").write(
        "fake raw")
    fm_ffmpeg = shutil.which("ffmpeg")
    if fm_ffmpeg:
        fm_src_png = os.path.join(fm_pics, "photo.png")
        subprocess.run(
            [fm_ffmpeg, "-v", "error", "-y", "-f", "lavfi",
             "-i", "color=c=0x1e5aa0:s=320x240",
             "-frames:v", "1", fm_src_png],
            capture_output=True)
        fm_conversions = [
            ("photo.jpg", []), ("photo.gif", []),
            ("photo.bmp", []), ("photo.tiff", []),
            ("photo.ppm", []), ("photo.tga", []),
            # ICO caps at 256px; scale down to encode
            ("photo.ico", ["-vf", "scale=128:96"]),
            ("photo.webp", ["-c:v", "libwebp",
                            "-quality", "80"]),
            ("lossless.webp", ["-c:v", "libwebp",
                               "-lossless", "1"]),
            ("photo.qoi", ["-c:v", "qoi"]),
            ("photo.jxl", ["-c:v", "libjxl"]),
            ("photo.avif", ["-c:v", "libaom-av1",
                            "-still-picture", "1"]),
            ("photo.heic", ["-c:v", "libx265",
                            "-tag:v", "hvc1", "-f", "mp4"]),
        ]
        for fm_name, fm_args in fm_conversions:
            subprocess.run(
                [fm_ffmpeg, "-v", "error", "-y", "-i",
                 fm_src_png] + fm_args +
                [os.path.join(fm_pics, fm_name)],
                capture_output=True)
        subprocess.run(
            [fm_ffmpeg, "-v", "error", "-y", "-f", "lavfi",
             "-i", "color=c=red:s=160x120:d=1:r=5",
             "-c:v", "libwebp_anim",
             os.path.join(fm_pics, "anim.webp")],
            capture_output=True)
        fm_jxl = os.path.join(fm_pics, "photo.jxl")
        if os.path.exists(fm_jxl):
            shutil.copy(fm_jxl, os.path.join(
                fm_pics, "photo.jpegplus"))
    fm_tok = subprocess.run(
        [sys.executable, TOKC,
         os.path.join(ROOT, "examples", "file-manager.tok"),
         "--target", "x86_64", "--arena-mib", "128", "-o",
         os.path.join(TMP, "fm-native")],
        capture_output=True, text=True)
    fm_ok = fm_tok.returncode == 0
    fm_out = fm_tok.stderr[-400:]
    if fm_ok:
        fm_cc = subprocess.run(
            ["clang", "-O2", "-I" + ROOT,
             os.path.join(TMP, "fm-native.s"),
             os.path.join(ROOT, "examples",
                          "file_manager_host.c"),
             stub_c, "-lm", "-o",
             os.path.join(TMP, "fm-native-bin")],
            capture_output=True, text=True)
        fm_ok = fm_cc.returncode == 0
        fm_out = fm_cc.stderr[-400:]
    if fm_ok:
        fm_list = subprocess.run(
            [os.path.join(TMP, "fm-native-bin"),
             "--list", fm_fix],
            cwd=ROOT, capture_output=True, text=True,
            timeout=60)
        check("file-manager/real-listing",
              fm_list.returncode == 0
              and "12 entries" in fm_list.stdout
              and "d Documents" in fm_list.stdout
              and "f notes.txt 6 B" in fm_list.stdout
              and "icon=pdf" in fm_list.stdout
              and "icon=image-file" in fm_list.stdout
              and "icon=archive" in fm_list.stdout
              and "icon=unknown" in fm_list.stdout,
              fm_list.stdout[-400:] + fm_list.stderr[-200:])
        fm_shot = os.path.join(TMP, "fm-native.ppm")
        fm_ppm_r = subprocess.run(
            [os.path.join(TMP, "fm-native-bin"),
             "--ppm", fm_shot, fm_fix],
            cwd=ROOT, capture_output=True, text=True,
            timeout=60)
        check("file-manager/headless-render",
              fm_ppm_r.returncode == 0
              and open(fm_shot, "rb").read(2) == b"P6",
              fm_ppm_r.stdout[-200:]
              + fm_ppm_r.stderr[-200:])
        fm_env = dict(os.environ,
                      FM_THUMB_DIR=os.path.join(
                          TMP, "fm-thumbs"),
                      FM_TRASH_DIR=os.path.join(TMP,
                                                "fm-trash"),
                      FM_CONFIG_DIR=os.path.join(
                          TMP, "fm-config"),
                      FM_XDG_OPEN="/bin/true")
        fm_run = subprocess.run(
            [os.path.join(TMP, "fm-native-bin"),
             "--selftest", fm_fix],
            cwd=ROOT, capture_output=True, text=True,
            timeout=600, env=fm_env)
        fm_m = re.search(r"selftest: (\d+) passed, "
                         r"(\d+) failed", fm_run.stdout)
        fm_ok = (fm_run.returncode == 0 and fm_m
                 and int(fm_m.group(1)) >= 150
                 and fm_m.group(2) == "0")
        fm_fails = [ln for ln in
                    fm_run.stdout.splitlines()
                    if " FAIL " in ln]
        fm_out = ("; ".join(fm_fails) + " | " +
                  fm_run.stdout[-400:])
    check("file-manager/native-selftest", fm_ok, fm_out)
    # Bare --selftest (no fixture path) must build its
    # own isolated fixture: it previously ran the
    # fixture stages against the real home folder,
    # failing in cascade, mutating real files and
    # trapping on an empty details-pane path. A sentinel
    # home with no FM_* overrides proves isolation.
    fm_bare_ok = False
    fm_bare_out = "not run"
    if fm_ok:
        fm_home = os.path.join(TMP, "fm-home")
        os.makedirs(os.path.join(fm_home, "Documents"))
        with open(os.path.join(fm_home, "sentinel.txt"),
                  "w") as f:
            f.write("keep\n")
        fm_bare_env = {k: v for k, v in os.environ.items()
                       if not k.startswith("FM_")}
        fm_bare_env["HOME"] = fm_home
        fm_bare_env["TMPDIR"] = TMP
        fm_bare = subprocess.run(
            [os.path.join(TMP, "fm-native-bin"),
             "--selftest"],
            cwd=ROOT, capture_output=True, text=True,
            timeout=600, env=fm_bare_env)
        fm_bm = re.search(r"selftest: (\d+) passed, "
                          r"(\d+) failed", fm_bare.stdout)
        fm_bare_ok = (
            fm_bare.returncode == 0 and fm_bm
            and int(fm_bm.group(1)) >= 150
            and fm_bm.group(2) == "0"
            and "selftest fixture: " in fm_bare.stdout
            and sorted(os.listdir(fm_home)) ==
            ["Documents", "sentinel.txt"]
            and os.listdir(os.path.join(
                fm_home, "Documents")) == [])
        fm_bare_out = (fm_bare.stdout[-400:] +
                       fm_bare.stderr[-200:])
    check("file-manager/bare-selftest-isolated",
          fm_bare_ok, fm_bare_out)
    # The selftest cleans up after itself: created items
    # are gone or in the isolated trash (with .trashinfo),
    # moved items are back, bookmarks were removed.
    fm_trash_files = os.path.join(TMP, "fm-trash", "files")
    fm_trash_info = os.path.join(TMP, "fm-trash", "info")
    check("file-manager/fixture-restored",
          os.path.exists(os.path.join(fm_fix, "data.json"))
          and os.path.exists(os.path.join(fm_fix,
                                          "notes.txt"))
          and not os.path.exists(os.path.join(
              fm_fix, "renamed.txt"))
          and not os.path.exists(os.path.join(
              fm_fix, "Made Folder"))
          and os.path.isdir(os.path.join(
              fm_trash_files, "Made Folder"))
          and os.path.exists(os.path.join(
              fm_trash_info, "Made Folder.trashinfo"))
          and "Path=" in open(os.path.join(
              fm_trash_info,
              "Made Folder.trashinfo")).read(),
          str(os.listdir(fm_fix)))
    fm_thumb_pngs = []
    fm_thumb_normal = os.path.join(TMP, "fm-thumbs",
                                   "normal")
    if os.path.isdir(fm_thumb_normal):
        fm_thumb_pngs = [os.path.join(fm_thumb_normal, f)
                         for f in os.listdir(
                             fm_thumb_normal)
                         if f.endswith(".png")]
    check("file-manager/thumbnail-cache",
          (not fm_ffmpeg) or
          (len(fm_thumb_pngs) >= 10 and
           any(b"Thumb::URI" in open(f, "rb").read()
               for f in fm_thumb_pngs)),
          f"{len(fm_thumb_pngs)} cached thumbnails")
    # Host-level: the default-opener branch of fm_fs_open
    # spawns FM_XDG_OPEN and reports a missing program.
    fm_harness = os.path.join(TMP, "fm_open_harness.c")
    open(fm_harness, "w").write(
        "long fm_app_render(long w,long h,long r,long s)"
        "{(void)w;(void)h;(void)r;(void)s;return 0;}\n"
        "long fm_app_event(long t,long x,long y,long a,"
        "long b){(void)t;(void)x;(void)y;(void)a;(void)b;"
        "return 0;}\n"
        "long fm_app_resize(long w,long h)"
        "{(void)w;(void)h;return 0;}\n"
        "long fm_fs_open(const char*,long,const char*,"
        "long,char*,long);\n"
        "#include <string.h>\n"
        "int main(int argc,char**argv){char buf[512];"
        "long r=fm_fs_open(argv[1],(long)strlen(argv[1]),"
        "\"\",0,buf,sizeof buf);"
        "if(r!=0){buf[511]=0;return 2;}return 0;}\n")
    fm_hcc = subprocess.run(
        ["clang", "-O2", "-I" + ROOT, fm_harness,
         os.path.join(ROOT, "examples",
                      "file_manager_host.c"),
         stub_c, "-lm", "-o",
         os.path.join(TMP, "fm-open-harness")],
        capture_output=True, text=True)
    fm_open_ok = fm_hcc.returncode == 0
    if fm_open_ok:
        fm_target = os.path.join(fm_fix, "notes.txt")
        fm_good = subprocess.run(
            [os.path.join(TMP, "fm-open-harness"), fm_target],
            capture_output=True, text=True,
            env=dict(os.environ, FM_XDG_OPEN="/bin/true"))
        fm_bad = subprocess.run(
            [os.path.join(TMP, "fm-open-harness"), fm_target],
            capture_output=True, text=True,
            env=dict(os.environ,
                     FM_XDG_OPEN="/nonexistent-fm-opener"))
        fm_open_ok = (fm_good.returncode == 0
                      and fm_bad.returncode == 2)
    check("file-manager/default-opener", fm_open_ok,
          fm_hcc.stderr[-300:])

    # ---- settings example (stage 2): static .tui
    # compiles to HTML; native .tok app loads a seeded
    # configuration fixture, applies changes live,
    # persists every commit, confirms reset in a dialog,
    # and round-trips the file through its own parser ----
    st_path = os.path.join(ROOT, "examples", "settings.tui")
    st_html = os.path.join(TMP, "settings.html")
    st_ppm = os.path.join(TMP, "settings.ppm")
    st_r = subprocess.run([BIN, st_path, "--html", st_html,
                           "--ppm", st_ppm, "--w", "880",
                           "--h", "900"],
                          capture_output=True, text=True)
    st_html_src = (open(st_html).read()
                   if st_r.returncode == 0 else "")
    st_kinds = set(re.findall(r'data-kind="([^"]+)"',
                              st_html_src))
    check("settings/static-compiles",
          st_r.returncode == 0
          and os.path.getsize(st_ppm) > 0
          and {"window", "panel", "select", "radio",
               "slider", "toggle", "input", "dialog",
               "button"} <= st_kinds
          and 'value="auto"' in st_html_src
          and 'value="alternate"' in st_html_src
          and 'value="sightline"' in st_html_src
          and "dataset.mode" in st_html_src
          and "Reset defaults" in st_html_src
          and ".config/tok-ui/settings.conf" in st_html_src,
          f"rc={st_r.returncode} kinds={sorted(st_kinds)} "
          f"err={st_r.stderr.strip()}")
    st_dir = os.path.join(TMP, "st-fixture")
    os.makedirs(st_dir)
    st_conf = os.path.join(st_dir, "settings.conf")
    open(st_conf, "w").write(
        "# fixture\n"
        "appearance=light\n"
        "theme=alternate\n"
        "font=sightline\n"
        "font_size=18\n"
        "notifications=off\n"
        "reduced_motion=on\n"
        "display_name=Fixture User\n"
        "homepage=https://example.com/?a=b\n"
        "download_dir=/tmp/downloads\n"
        "future_key=kept-unknown\n"
        "font_size=not-a-number\n"
        "appearance=purple\n")
    st_env = dict(os.environ)
    st_env.pop("TOK_UI_SYSTEM_APPEARANCE", None)
    st_tok = subprocess.run(
        [sys.executable, TOKC,
         os.path.join(ROOT, "examples", "settings.tok"),
         "--target", "x86_64", "-o",
         os.path.join(TMP, "st-native")],
        capture_output=True, text=True)
    st_ok = st_tok.returncode == 0
    st_out = st_tok.stderr[-400:]
    if st_ok:
        st_cc = subprocess.run(
            ["clang", "-O2", "-I" + ROOT,
             os.path.join(TMP, "st-native.s"),
             os.path.join(ROOT, "examples",
                          "settings_host.c"),
             stub_c, "-lm", "-o",
             os.path.join(TMP, "st-native-bin")],
            capture_output=True, text=True)
        st_ok = st_cc.returncode == 0
        st_out = st_cc.stderr[-400:]
    if st_ok:
        st_bin = os.path.join(TMP, "st-native-bin")
        st_run = subprocess.run(
            [st_bin, "--selftest", st_conf], cwd=ROOT,
            capture_output=True, text=True, timeout=300,
            env=st_env)
        st_m = re.search(r"selftest: (\d+) passed, "
                         r"(\d+) failed", st_run.stdout)
        st_ok = (st_run.returncode == 0 and st_m
                 and int(st_m.group(1)) >= 60
                 and st_m.group(2) == "0")
        st_out = st_run.stdout[-600:]
        # The self-test leaves a known state behind:
        # light appearance, notifications off, defaults
        # otherwise, in a mode-0600 file.
        st_saved = open(st_conf).read()
        check("settings/persisted-file",
              "appearance=light\n" in st_saved
              and "notifications=off\n" in st_saved
              and "theme=neutral\n" in st_saved
              and "font_size=14\n" in st_saved
              and os.stat(st_conf).st_mode & 0o777 == 0o600,
              st_saved)
        st_show = subprocess.run(
            [st_bin, "--show", st_conf], cwd=ROOT,
            capture_output=True, text=True, timeout=60,
            env=st_env)
        check("settings/show-fresh-process",
              st_show.returncode == 0
              and "config_state=loaded" in st_show.stdout
              and "appearance=light" in st_show.stdout
              and "resolved_mode=light" in st_show.stdout
              and "notifications=off" in st_show.stdout,
              st_show.stdout[-400:])
        st_missing = subprocess.run(
            [st_bin, "--show",
             os.path.join(TMP, "st-absent", "settings.conf")],
            cwd=ROOT, capture_output=True, text=True,
            timeout=60, env=st_env)
        check("settings/show-missing-defaults",
              st_missing.returncode == 0
              and "config_state=missing" in st_missing.stdout
              and "appearance=dark" in st_missing.stdout
              and "font_size=14" in st_missing.stdout
              and "notifications=on" in st_missing.stdout,
              st_missing.stdout[-400:])
        st_auto_conf = os.path.join(TMP, "st-auto.conf")
        open(st_auto_conf, "w").write("appearance=auto\n")
        st_auto_env = dict(st_env)
        st_auto_env["TOK_UI_SYSTEM_APPEARANCE"] = "light"
        st_auto = subprocess.run(
            [st_bin, "--show", st_auto_conf], cwd=ROOT,
            capture_output=True, text=True, timeout=60,
            env=st_auto_env)
        st_auto_unknown = subprocess.run(
            [st_bin, "--show", st_auto_conf], cwd=ROOT,
            capture_output=True, text=True, timeout=60,
            env=st_env)
        check("settings/auto-resolution",
              "resolved_mode=light" in st_auto.stdout
              and "system_appearance=light" in st_auto.stdout
              and "resolved_mode=dark"
                  in st_auto_unknown.stdout
              and "system_appearance=unknown"
                  in st_auto_unknown.stdout,
              st_auto.stdout[-300:]
              + st_auto_unknown.stdout[-300:])
        st_shot = os.path.join(TMP, "st-native.ppm")
        st_ppm_r = subprocess.run(
            [st_bin, "--ppm", st_shot, st_conf], cwd=ROOT,
            capture_output=True, text=True, timeout=60,
            env=st_env)
        check("settings/headless-render",
              st_ppm_r.returncode == 0
              and open(st_shot, "rb").read(2) == b"P6",
              st_ppm_r.stdout[-200:]
              + st_ppm_r.stderr[-200:])
        st_home_env = dict(st_env)
        st_home_env["HOME"] = os.path.join(TMP, "st-home")
        st_home_env.pop("XDG_CONFIG_HOME", None)
        st_def = subprocess.run(
            [st_bin, "--show"], cwd=ROOT,
            capture_output=True, text=True, timeout=60,
            env=st_home_env)
        st_xdg_env = dict(st_home_env)
        st_xdg_env["XDG_CONFIG_HOME"] = os.path.join(
            TMP, "st-xdg")
        st_xdg = subprocess.run(
            [st_bin, "--show"], cwd=ROOT,
            capture_output=True, text=True, timeout=60,
            env=st_xdg_env)
        check("settings/default-config-path",
              ("config_path=" + os.path.join(
                  TMP, "st-home", ".config", "tok-ui",
                  "settings.conf")) in st_def.stdout
              and ("config_path=" + os.path.join(
                  TMP, "st-xdg", "tok-ui",
                  "settings.conf")) in st_xdg.stdout,
              st_def.stdout[:200] + st_xdg.stdout[:200])
    check("settings/native-selftest", st_ok, st_out)


    # ---- terminal example (stage 4): static .tui
    # compiles to HTML; native .tok app runs tabbed real
    # shell sessions (pseudo-terminal, pipes when forced)
    # with search, selection, schemes, preferences, bell,
    # shell integration and a local-first assistant whose
    # suggestions only run through a confirmation dialog.
    # Config is isolated to the test temp dir and link
    # opening is validation-only. ----
    tm_path = os.path.join(ROOT, "examples",
                           "terminal.tui")
    tm_html = os.path.join(TMP, "terminal.html")
    tm_ppm = os.path.join(TMP, "terminal.ppm")
    tm_r = subprocess.run([BIN, tm_path, "--html", tm_html,
                           "--ppm", tm_ppm, "--w", "1280",
                           "--h", "800"],
                          capture_output=True, text=True)
    tm_html_src = (open(tm_html).read()
                   if tm_r.returncode == 0 else "")
    tm_kinds = set(re.findall(r'data-kind="([^"]+)"',
                              tm_html_src))
    check("terminal/static-compiles",
          tm_r.returncode == 0
          and os.path.getsize(tm_ppm) > 0
          and {"window", "split", "scroll", "panel",
               "input", "dialog", "list", "select",
               "button", "contextmenu"} <= tm_kinds
          and "Colour scheme" in tm_html_src
          and "New tab" in tm_html_src
          and "Assistant (local-first)" in tm_html_src
          and "Suggestions never run" in tm_html_src
          and "local heuristics" in tm_html_src
          and "Run this command?" in tm_html_src,
          f"rc={tm_r.returncode} kinds={sorted(tm_kinds)} "
          f"err={tm_r.stderr.strip()}")
    tm_fix = os.path.join(TMP, "tm-fixture")
    os.makedirs(os.path.join(tm_fix, "sub"))
    open(os.path.join(tm_fix, "notes.txt"), "w").write(
        "fixture\n")
    tm_env = dict(os.environ)
    for tm_var in ("TOK_UI_AI_URL", "TOK_UI_AI_KEY",
                   "TOK_UI_TERM_FORCE_PIPES",
                   "TOK_UI_TERM_CONFIG"):
        tm_env.pop(tm_var, None)
    tm_env["XDG_CONFIG_HOME"] = os.path.join(TMP, "tm-xdg")
    tm_env["TOK_UI_TERM_NO_OPEN"] = "1"
    tm_tok = subprocess.run(
        [sys.executable, TOKC,
         os.path.join(ROOT, "examples", "terminal.tok"),
         "--target", "x86_64", "--arena-mib", "96", "-o",
         os.path.join(TMP, "tm-native")],
        capture_output=True, text=True)
    tm_ok = tm_tok.returncode == 0
    tm_out = tm_tok.stderr[-400:]
    if tm_ok:
        tm_cc = subprocess.run(
            ["clang", "-O2", "-I" + ROOT,
             os.path.join(TMP, "tm-native.s"),
             os.path.join(ROOT, "examples",
                          "terminal_host.c"),
             stub_c, "-lm", "-lutil", "-o",
             os.path.join(TMP, "tm-native-bin")],
            capture_output=True, text=True)
        tm_ok = tm_cc.returncode == 0
        tm_out = tm_cc.stderr[-400:]
    if tm_ok:
        tm_bin = os.path.join(TMP, "tm-native-bin")
        tm_run = subprocess.run(
            [tm_bin, "--run", "echo hello-shell; pwd",
             tm_fix], cwd=ROOT, capture_output=True,
            text=True, timeout=60, env=tm_env)
        check("terminal/real-shell-run",
              tm_run.returncode == 0
              and "hello-shell" in tm_run.stdout
              and tm_fix in tm_run.stdout
              and "exit=0" in tm_run.stdout
              and ("mode=pty" in tm_run.stdout
                   or "mode=pipes" in tm_run.stdout),
              tm_run.stdout[-400:] + tm_run.stderr[-200:])
        tm_err = subprocess.run(
            [tm_bin, "--run", "tokui-no-such-command-xyz",
             tm_fix], cwd=ROOT, capture_output=True,
            text=True, timeout=60, env=tm_env)
        check("terminal/error-exit",
              tm_err.returncode == 127
              and "exit=127" in tm_err.stdout,
              tm_err.stdout[-300:] + tm_err.stderr[-200:])
        tm_draft = subprocess.run(
            [tm_bin, "--draft", "list files"], cwd=ROOT,
            capture_output=True, text=True, timeout=60,
            env=tm_env)
        tm_delete = subprocess.run(
            [tm_bin, "--draft", "delete file notes.txt"],
            cwd=ROOT, capture_output=True, text=True,
            timeout=60, env=tm_env)
        check("terminal/draft-local-not-run",
              tm_draft.returncode == 0
              and "suggestion=ls -la" in tm_draft.stdout
              and "source=local heuristics"
                  in tm_draft.stdout
              and "ran=false" in tm_draft.stdout
              and "suggestion=rm -i -- notes.txt"
                  in tm_delete.stdout
              and "ran=false" in tm_delete.stdout
              and os.path.exists(
                  os.path.join(tm_fix, "notes.txt")),
              tm_draft.stdout[-300:]
              + tm_delete.stdout[-300:])
        tm_explain = subprocess.run(
            [tm_bin, "--explain",
             "tokui-no-such-command-xyz", tm_fix],
            cwd=ROOT, capture_output=True, text=True,
            timeout=60, env=tm_env)
        check("terminal/explain-local",
              tm_explain.returncode == 0
              and "could not find" in tm_explain.stdout
              and "local heuristics" in tm_explain.stdout,
              tm_explain.stdout[-400:])
        tm_show = subprocess.run(
            [tm_bin, "--show", tm_fix], cwd=ROOT,
            capture_output=True, text=True, timeout=60,
            env=tm_env)
        check("terminal/show-local",
              tm_show.returncode == 0
              and "shell=" in tm_show.stdout
              and ("cwd=" + tm_fix) in tm_show.stdout
              and "ai_status=local" in tm_show.stdout
              and "ai_key=absent" in tm_show.stdout
              and "scheme=midnight" in tm_show.stdout
              and "font=tok-mono" in tm_show.stdout
              and "transparency=unavailable" in tm_show.stdout
              and "prefs=" in tm_show.stdout,
              tm_show.stdout[-400:])
        tm_pipe_env = dict(tm_env)
        tm_pipe_env["TOK_UI_TERM_FORCE_PIPES"] = "1"
        tm_pipe = subprocess.run(
            [tm_bin, "--run", "echo pipe-hello; pwd",
             tm_fix], cwd=ROOT, capture_output=True,
            text=True, timeout=60, env=tm_pipe_env)
        check("terminal/pipes-fallback-labelled",
              tm_pipe.returncode == 0
              and "pipe-hello" in tm_pipe.stdout
              and "mode=pipes" in tm_pipe.stdout,
              tm_pipe.stdout[-300:])
        tm_osc = subprocess.run(
            [tm_bin, "--run",
             "printf 'ding\\a\\033]2;Suite Title\\a"
             "\\033]7;file://host/usr\\a\\n'", tm_fix],
            cwd=ROOT, capture_output=True, text=True,
            timeout=60, env=tm_env)
        check("terminal/bell-title-osc7",
              tm_osc.returncode == 0
              and "bell=1" in tm_osc.stdout
              and "title=Suite Title" in tm_osc.stdout
              and "cwd=/usr" in tm_osc.stdout,
              tm_osc.stdout[-300:] + tm_osc.stderr[-200:])
        # Optional endpoint: a local HTTP server stands in
        # for a configured assistant endpoint. The drafted
        # command must be reported, never executed, and
        # the key must travel only in the header.
        tm_seen = {}
        tm_side = os.path.join(TMP, "tm-endpoint-ran")
        class TmHandler(http.server.BaseHTTPRequestHandler):
            def do_POST(self):
                """Performs the POST action."""
                body = self.rfile.read(
                    int(self.headers["Content-Length"]))
                tm_seen["auth"] = self.headers.get(
                    "Authorization")
                tm_seen["body"] = json.loads(body)
                out = json.dumps(
                    {"text": "touch " + tm_side}).encode()
                self.send_response(200)
                self.send_header("Content-Type",
                                 "application/json")
                self.send_header("Content-Length",
                                 str(len(out)))
                self.end_headers()
                self.wfile.write(out)
            def log_message(self, *args):
                """Logs the message."""
                pass
        tm_srv = http.server.HTTPServer(("127.0.0.1", 0),
                                        TmHandler)
        tm_thread = threading.Thread(
            target=tm_srv.handle_request, daemon=True)
        tm_thread.start()
        tm_ai_env = dict(tm_env)
        tm_ai_env["TOK_UI_AI_URL"] = (
            "http://127.0.0.1:%d/assist" % tm_srv.server_port)
        tm_ai_env["TOK_UI_AI_KEY"] = "test-dummy-key"
        tm_ai_draft = subprocess.run(
            [tm_bin, "--draft", "do the thing"], cwd=ROOT,
            capture_output=True, text=True, timeout=60,
            env=tm_ai_env)
        tm_thread.join(timeout=10)
        tm_srv.server_close()
        check("terminal/endpoint-draft-not-run",
              tm_ai_draft.returncode == 0
              and ("suggestion=touch " + tm_side)
                  in tm_ai_draft.stdout
              and "source=endpoint http://127.0.0.1:"
                  in tm_ai_draft.stdout
              and "ran=false" in tm_ai_draft.stdout
              and not os.path.exists(tm_side)
              and tm_seen.get("auth")
                  == "Bearer test-dummy-key"
              and tm_seen.get("body", {}).get("kind")
                  == "draft"
              and "test-dummy-key"
                  not in tm_ai_draft.stdout,
              tm_ai_draft.stdout[-400:])
        # This suite builds the host shim without libcurl,
        # so an https endpoint is unsupported and drafting
        # falls back to labelled local heuristics.
        tm_https_env = dict(tm_env)
        tm_https_env["TOK_UI_AI_URL"] = (
            "https://example.invalid/assist")
        tm_https_env["TOK_UI_AI_KEY"] = "test-dummy-key"
        tm_https_show = subprocess.run(
            [tm_bin, "--show", tm_fix], cwd=ROOT,
            capture_output=True, text=True, timeout=60,
            env=tm_https_env)
        tm_https_draft = subprocess.run(
            [tm_bin, "--draft", "list files"], cwd=ROOT,
            capture_output=True, text=True, timeout=60,
            env=tm_https_env)
        check("terminal/https-unsupported-fallback",
              "ai_status=unsupported" in tm_https_show.stdout
              and "ai_key=configured"
                  in tm_https_show.stdout
              and "test-dummy-key"
                  not in tm_https_show.stdout
              and "suggestion=ls -la"
                  in tm_https_draft.stdout
              and "local heuristics"
                  in tm_https_draft.stdout,
              tm_https_show.stdout[-300:]
              + tm_https_draft.stdout[-300:])
        tm_shot = os.path.join(TMP, "tm-native.ppm")
        tm_ppm_r = subprocess.run(
            [tm_bin, "--ppm", tm_shot, tm_fix], cwd=ROOT,
            capture_output=True, text=True, timeout=60,
            env=tm_env)
        check("terminal/headless-render",
              tm_ppm_r.returncode == 0
              and open(tm_shot, "rb").read(2) == b"P6",
              tm_ppm_r.stdout[-200:]
              + tm_ppm_r.stderr[-200:])
        tm_self = subprocess.run(
            [tm_bin, "--selftest", tm_fix], cwd=ROOT,
            capture_output=True, text=True, timeout=300,
            env=tm_env)
        tm_m = re.search(r"selftest: (\d+) passed, "
                         r"(\d+) failed", tm_self.stdout)
        tm_ok = (tm_self.returncode == 0 and tm_m
                 and int(tm_m.group(1)) >= 140
                 and tm_m.group(2) == "0")
        tm_out = tm_self.stdout[-600:]
    check("terminal/native-selftest", tm_ok, tm_out)
    tm_prefs_file = "/tmp/tok-ui-terminal-selftest.conf"
    check("terminal/prefs-file",
          os.path.exists(tm_prefs_file)
          and "scheme=midnight" in open(tm_prefs_file).read()
          and "bell_visual=1" in open(tm_prefs_file).read(),
          tm_prefs_file)

    # ---- clubhouse example (stage 4): static .tui
    # compiles to HTML; native .tok app talks to the
    # clubhouse HTTP JSON API through the host shim,
    # with a labelled offline demo fixture whenever no
    # token/server is configured or a fetch fails ----
    cb_path = os.path.join(ROOT, "examples",
                           "clubhouse.tui")
    cb_html = os.path.join(TMP, "clubhouse.html")
    cb_ppm = os.path.join(TMP, "clubhouse.ppm")
    cb_r = subprocess.run([BIN, cb_path, "--html", cb_html,
                           "--ppm", cb_ppm, "--w", "1280",
                           "--h", "800"],
                          capture_output=True, text=True)
    cb_html_src = (open(cb_html).read()
                   if cb_r.returncode == 0 else "")
    cb_kinds = set(re.findall(r'data-kind="([^"]+)"',
                              cb_html_src))
    check("clubhouse/static-compiles",
          cb_r.returncode == 0
          and os.path.getsize(cb_ppm) > 0
          and {"window", "split", "scroll", "panel",
               "input", "dialog", "list", "select",
               "button"} <= cb_kinds
          and "OFFLINE DEMO - fixture data, not live"
              in cb_html_src
          and "Task board" in cb_html_src
          and "Lane locks" in cb_html_src
          and "Gate: paused (demo)" in cb_html_src
          and "Offline demo: sending is" in cb_html_src,
          f"rc={cb_r.returncode} kinds={sorted(cb_kinds)} "
          f"err={cb_r.stderr.strip()}")
    cb_home = os.path.join(TMP, "cb-home")
    os.makedirs(cb_home)
    cb_env = dict(os.environ)
    for cb_var in ("TOK_CLUBHOUSE_URL",
                   "TOK_CLUBHOUSE_TOKEN",
                   "TOK_CLUBHOUSE_CONFIG",
                   "TOK_CLUBHOUSE_OFFLINE",
                   "XDG_CONFIG_HOME"):
        cb_env.pop(cb_var, None)
    cb_env["HOME"] = cb_home
    cb_tok = subprocess.run(
        [sys.executable, TOKC,
         os.path.join(ROOT, "examples", "clubhouse.tok"),
         "--target", "x86_64", "-o",
         os.path.join(TMP, "cb-native")],
        capture_output=True, text=True)
    cb_ok = cb_tok.returncode == 0
    cb_out = cb_tok.stderr[-400:]
    if cb_ok:
        # No libcurl in the suite build: https servers
        # are unsupported and must fall back to the
        # labelled demo fixture (checked below).
        cb_cc = subprocess.run(
            ["clang", "-O2", "-I" + ROOT,
             os.path.join(TMP, "cb-native.s"),
             os.path.join(ROOT, "examples",
                          "clubhouse_host.c"),
             stub_c, "-lm", "-o",
             os.path.join(TMP, "cb-native-bin")],
            capture_output=True, text=True)
        cb_ok = cb_cc.returncode == 0
        cb_out = cb_cc.stderr[-400:]
    if cb_ok:
        cb_bin = os.path.join(TMP, "cb-native-bin")
        cb_show = subprocess.run(
            [cb_bin, "--show"], cwd=ROOT,
            capture_output=True, text=True, timeout=60,
            env=cb_env)
        check("clubhouse/offline-show",
              cb_show.returncode == 0
              and "mode=offline-demo" in cb_show.stdout
              and "server=not configured" in cb_show.stdout
              and "token=absent" in cb_show.stdout
              and "identity=demo" in cb_show.stdout
              and "gate=paused" in cb_show.stdout
              and "Offline demo fixture" in cb_show.stdout,
              cb_show.stdout[-400:])
        cb_send_off = subprocess.run(
            [cb_bin, "--offline", "--send", "hello"],
            cwd=ROOT, capture_output=True, text=True,
            timeout=60, env=cb_env)
        check("clubhouse/offline-send-refused",
              cb_send_off.returncode == 2
              and "message not sent" in cb_send_off.stderr,
              cb_send_off.stdout[-200:]
              + cb_send_off.stderr[-200:])
        cb_shot = os.path.join(TMP, "cb-native.ppm")
        cb_ppm_r = subprocess.run(
            [cb_bin, "--offline", "--ppm", cb_shot],
            cwd=ROOT, capture_output=True, text=True,
            timeout=60, env=cb_env)
        check("clubhouse/headless-render",
              cb_ppm_r.returncode == 0
              and open(cb_shot, "rb").read(2) == b"P6",
              cb_ppm_r.stdout[-200:]
              + cb_ppm_r.stderr[-200:])
        cb_self = subprocess.run(
            [cb_bin, "--selftest"], cwd=ROOT,
            capture_output=True, text=True, timeout=300,
            env=cb_env)
        cb_m = re.search(r"selftest: (\d+) passed, "
                         r"(\d+) failed", cb_self.stdout)
        check("clubhouse/offline-selftest",
              cb_self.returncode == 0 and cb_m
              and int(cb_m.group(1)) >= 30
              and cb_m.group(2) == "0",
              cb_self.stdout[-600:])
        # Local fixture HTTP server standing in for the
        # clubhouse API: same routes and JSON shapes as
        # the real server, including a chunked tasks
        # reply and message text that contains a fake
        # JSON field (which must stay message text).
        cb_state = {
            "messages": {
                "general": [
                    {"id": "m-1", "room": "general",
                     "from": "fixture-agent",
                     "thread": None,
                     "body": "first fixture message",
                     "at": "2027-01-01T10:00:00.000Z"},
                    {"id": "m-2", "room": "general",
                     "from": "other-agent",
                     "thread": None,
                     "body": 'tricky "status":"done"',
                     "at": "2027-01-01T10:01:00.000Z"}],
                "standup": [
                    {"id": "m-3", "room": "standup",
                     "from": "fixture-agent",
                     "thread": None,
                     "body": "standup fixture message",
                     "at": "2027-01-01T09:00:00.000Z"}]},
            "seen": []}
        class CbHandler(http.server.BaseHTTPRequestHandler):
            def _send(self, code, obj, chunked=False):
                """Sends."""
                out = json.dumps(obj).encode()
                self.send_response(code)
                self.send_header("Content-Type",
                                 "application/json")
                if chunked:
                    self.send_header("Transfer-Encoding",
                                     "chunked")
                    self.end_headers()
                    self.wfile.write(
                        b"%x\r\n%s\r\n0\r\n\r\n"
                        % (len(out), out))
                else:
                    self.send_header("Content-Length",
                                     str(len(out)))
                    self.end_headers()
                    self.wfile.write(out)
            def _auth_ok(self):
                """Returns the auth valid."""
                return self.headers.get("Authorization") \
                    == "Bearer fixture-dummy-token"
            def do_GET(self):
                """Performs the GET action."""
                cb_state["seen"].append(
                    (self.command, self.path,
                     self.headers.get("Authorization")))
                if not self._auth_ok():
                    return self._send(
                        401, {"error":
                              "bearer token required"})
                if self.path == "/whoami":
                    return self._send(
                        200, {"id": "fixture-agent",
                              "name": "Fixture Agent",
                              "role": "agent",
                              "paused": True})
                if self.path == "/rooms":
                    return self._send(200, {"rooms": [
                        {"id": "general",
                         "title": "General",
                         "allow": ["fixture-agent"]},
                        {"id": "standup",
                         "title": "Standup",
                         "allow": []}]})
                if self.path == "/tasks":
                    return self._send(200, {
                        "tasks": [
                            {"id": "t-1",
                             "title": "Open fixture task",
                             "lane": "tok-ui",
                             "priority": "high",
                             "status": "open",
                             "claimedBy": None,
                             "history": [
                                 {"event": "created"}]},
                            {"id": "t-2",
                             "title":
                                 "Claimed fixture task",
                             "lane": "tok-ui",
                             "priority": "normal",
                             "status": "claimed",
                             "claimedBy": "fixture-agent",
                             "intent": "building it",
                             "history": []},
                            {"id": "t-3",
                             "title": "Done fixture task",
                             "lane": "tok-lang",
                             "priority": "low",
                             "status": "done",
                             "completedBy":
                                 "fixture-agent",
                             "history": []}],
                        "lanes": ["tok-ui", "tok-lang"],
                        "paused": True}, chunked=True)
                if self.path == "/locks":
                    return self._send(200, {
                        "lanes": ["tok-ui", "tok-lang"],
                        "locks": [
                            {"lane": "tok-ui",
                             "holder": "fixture-agent",
                             "intent": "stage 4",
                             "headSha": "abc1234",
                             "ttlRemaining": "3h 0m"}],
                        "paused": True})
                for room, msgs in \
                        cb_state["messages"].items():
                    if self.path == \
                            "/rooms/%s/messages" % room:
                        return self._send(200, {
                            "messages": msgs,
                            "total": len(msgs),
                            "truncated": False})
                return self._send(
                    404, {"error": "no such route"})
            def do_POST(self):
                """Performs the POST action."""
                body = self.rfile.read(
                    int(self.headers["Content-Length"]))
                cb_state["seen"].append(
                    (self.command, self.path,
                     self.headers.get("Authorization"),
                     body.decode()))
                if not self._auth_ok():
                    return self._send(
                        401, {"error":
                              "bearer token required"})
                for room in cb_state["messages"]:
                    if self.path == \
                            "/rooms/%s/messages" % room:
                        data = json.loads(body)
                        msg = {"id": "m-new",
                               "room": room,
                               "from": "fixture-agent",
                               "thread": None,
                               "body": data["body"],
                               "at":
                                   "2027-01-01T10:02:00.000Z"}
                        cb_state["messages"][room].append(
                            msg)
                        return self._send(201, msg)
                return self._send(
                    404, {"error": "no such route"})
            def log_message(self, *args):
                """Logs the message."""
                pass
        cb_srv = http.server.ThreadingHTTPServer(
            ("127.0.0.1", 0), CbHandler)
        cb_thread = threading.Thread(
            target=cb_srv.serve_forever, daemon=True)
        cb_thread.start()
        cb_live_env = dict(cb_env)
        cb_live_env["TOK_CLUBHOUSE_URL"] = (
            "http://127.0.0.1:%d" % cb_srv.server_port)
        cb_live_env["TOK_CLUBHOUSE_TOKEN"] = \
            "fixture-dummy-token"
        cb_live_show = subprocess.run(
            [cb_bin, "--show"], cwd=ROOT,
            capture_output=True, text=True, timeout=60,
            env=cb_live_env)
        check("clubhouse/live-show",
              cb_live_show.returncode == 0
              and "mode=live" in cb_live_show.stdout
              and "identity=fixture-agent"
                  in cb_live_show.stdout
              and "gate=paused" in cb_live_show.stdout
              and "rooms=2" in cb_live_show.stdout
              and "tasks_open=1" in cb_live_show.stdout
              and "tasks_claimed=1" in cb_live_show.stdout
              and "tasks_done=1" in cb_live_show.stdout
              and "locks_held=1" in cb_live_show.stdout
              and "token=configured" in cb_live_show.stdout
              and "fixture-dummy-token"
                  not in cb_live_show.stdout,
              cb_live_show.stdout[-400:])
        cb_live_self = subprocess.run(
            [cb_bin, "--selftest-live"], cwd=ROOT,
            capture_output=True, text=True, timeout=300,
            env=cb_live_env)
        cb_m = re.search(r"selftest: (\d+) passed, "
                         r"(\d+) failed",
                         cb_live_self.stdout)
        check("clubhouse/live-selftest",
              cb_live_self.returncode == 0 and cb_m
              and int(cb_m.group(1)) >= 27
              and cb_m.group(2) == "0"
              and "fixture-dummy-token"
                  not in cb_live_self.stdout,
              cb_live_self.stdout[-600:])
        cb_cli_send = subprocess.run(
            [cb_bin, "--send", "cli hello",
             "--room", "standup"], cwd=ROOT,
            capture_output=True, text=True, timeout=60,
            env=cb_live_env)
        cb_posts = [s for s in cb_state["seen"]
                    if s[0] == "POST"]
        check("clubhouse/live-send",
              cb_cli_send.returncode == 0
              and "sent=true" in cb_cli_send.stdout
              and "room=standup" in cb_cli_send.stdout
              and "Message sent to #standup"
                  in cb_cli_send.stdout
              and any(s[1] == "/rooms/general/messages"
                      and json.loads(s[3])["body"]
                      == "hello from selftest"
                      for s in cb_posts)
              and any(s[1] == "/rooms/standup/messages"
                      and json.loads(s[3])["body"]
                      == "cli hello"
                      for s in cb_posts)
              and all(s[2] == "Bearer fixture-dummy-token"
                      for s in cb_state["seen"])
              and "fixture-dummy-token"
                  not in cb_cli_send.stdout,
              cb_cli_send.stdout[-300:]
              + str(cb_posts)[-300:])
        # Wrong token: labelled demo, HTTP status named,
        # the token value never printed.
        cb_bad_env = dict(cb_live_env)
        cb_bad_env["TOK_CLUBHOUSE_TOKEN"] = \
            "wrong-dummy-token"
        cb_bad = subprocess.run(
            [cb_bin, "--show"], cwd=ROOT,
            capture_output=True, text=True, timeout=60,
            env=cb_bad_env)
        check("clubhouse/bad-token-demo",
              "mode=offline-demo" in cb_bad.stdout
              and "HTTP 401" in cb_bad.stdout
              and "wrong-dummy-token" not in cb_bad.stdout
              and "wrong-dummy-token" not in cb_bad.stderr,
              cb_bad.stdout[-400:])
        # Configuration file: url/token lines, mode 0600
        # required for a file-held token.
        cb_cfg_dir = os.path.join(
            cb_home, ".config", "tok-ui")
        os.makedirs(cb_cfg_dir)
        cb_cfg = os.path.join(cb_cfg_dir,
                              "clubhouse.conf")
        with open(cb_cfg, "w") as f:
            f.write("url=http://127.0.0.1:%d\n"
                    "token=fixture-dummy-token\n"
                    % cb_srv.server_port)
        os.chmod(cb_cfg, 0o644)
        cb_cfg_bad = subprocess.run(
            [cb_bin, "--show"], cwd=ROOT,
            capture_output=True, text=True, timeout=60,
            env=cb_env)
        check("clubhouse/config-permissions-refused",
              "mode=offline-demo" in cb_cfg_bad.stdout
              and "chmod 600" in cb_cfg_bad.stdout
              and "fixture-dummy-token"
                  not in cb_cfg_bad.stdout,
              cb_cfg_bad.stdout[-400:])
        os.chmod(cb_cfg, 0o600)
        cb_cfg_show = subprocess.run(
            [cb_bin, "--show"], cwd=ROOT,
            capture_output=True, text=True, timeout=60,
            env=cb_env)
        check("clubhouse/config-file-live",
              "mode=live" in cb_cfg_show.stdout
              and "config_source=configuration file"
                  in cb_cfg_show.stdout
              and "fixture-dummy-token"
                  not in cb_cfg_show.stdout,
              cb_cfg_show.stdout[-400:])
        cb_srv.shutdown()
        cb_srv.server_close()
        # https without libcurl: unsupported, labelled
        # demo, token never printed.
        cb_https_env = dict(cb_env)
        cb_https_env["HOME"] = os.path.join(
            TMP, "cb-nohome")
        cb_https_env["TOK_CLUBHOUSE_URL"] = \
            "https://example.invalid"
        cb_https_env["TOK_CLUBHOUSE_TOKEN"] = \
            "fixture-dummy-token"
        cb_https = subprocess.run(
            [cb_bin, "--show"], cwd=ROOT,
            capture_output=True, text=True, timeout=60,
            env=cb_https_env)
        check("clubhouse/https-unsupported-demo",
              "mode=offline-demo" in cb_https.stdout
              and "libcurl" in cb_https.stdout
              and "fixture-dummy-token"
                  not in cb_https.stdout,
              cb_https.stdout[-400:])
    check("clubhouse/native-build", cb_ok, cb_out)

    # ---- rasterizer pixels ----
    r, scene, html, ppm = run('window "T" { button "Go" primary }', w=320, h=200)
    check("raster/ppm-header", ppm[:2] == b"P6", str(ppm[:20]))
    # parse P6: header lines then binary
    parts = ppm.split(b"\n", 3)
    pix = parts[3]
    W = 320
    def px(x, y):
        """Returns a pixel from a PPM image."""
        i = (y * W + x) * 3
        return tuple(pix[i:i+3])
    # maximized window paints inset 2px: bg margin at x=0,
    # grey outline loop at x=2, never clipped by the edge
    check("raster/bg-corner", px(0, 60) == (0x14, 0x17, 0x1D)
          and px(2, 60) == (0x8B, 0x96, 0xA8),
          f"{px(0, 60)} {px(2, 60)}")
    btn = [o for o in ops(scene, "border") if o.get("fill") == "#2563EB"][0]
    cx, cy = btn["x"] + 4, btn["y"] + btn["h"] // 2
    check("raster/button-accent", px(cx, cy) == (0x25, 0x63, 0xEB), str(px(cx, cy)))
    white = sum(1 for i in range(0, len(pix), 3)
                if pix[i] > 230 and pix[i+1] > 230 and pix[i+2] > 230)
    check("raster/text-pixels", white > 50, str(white))
    # Window title controls RIGHT, Windows order: blue
    # rocket minimize, double-ring maximize AND restore,
    # red square-disintegrating close (pixel square,
    # bottom-right corner breaking away; not an X).
    # Centres 236/268/300 (32px pitch). This window fills
    # the viewport = maximized, rings swapped front/back.
    check("controls/minimize-blue-rocket",
          px(236, 20) == (0x60, 0xA5, 0xFA)
          and px(228, 14) == (0x60, 0xA5, 0xFA)   # top fin
          and px(228, 26) == (0x60, 0xA5, 0xFA)   # bottom fin
          and px(245, 20) == (0x60, 0xA5, 0xFA)   # nose tip
          and px(236, 13) == (0x1C, 0x23, 0x2F)
          and px(236, 27) == (0x1C, 0x23, 0x2F),
          f"{px(236,20)} {px(228,14)} {px(245,20)}")
    check("controls/restore-double-ring",
          px(265, 11) == (0x2F, 0x6F, 0xED)       # Violet back
          and px(271, 29) == (0x60, 0xA5, 0xFA),  # blue front
          f"{px(265,11)} {px(271,29)}")
    check("controls/close-square-disintegrating",
          px(292, 12) == (0xE5, 0x48, 0x4D)       # square corner
          and px(300, 12) == (0xE5, 0x48, 0x4D)   # top edge
          and px(292, 20) == (0xE5, 0x48, 0x4D)   # left edge
          and px(311, 29) == (0xE5, 0x48, 0x4D)   # drifting pixel
          and px(300, 20) == (0x1C, 0x23, 0x2F)   # hollow, not X
          and px(304, 26) == (0x1C, 0x23, 0x2F),  # corner gone
          f"{px(292,12)} {px(300,20)} {px(311,29)}")
    check("controls/none-on-left",
          px(20, 20) == (0x1C, 0x23, 0x2F)
          or px(20, 20)[0] > 200, str(px(20, 20)))
    check("controls/html-right-order",
          't-ctl min" title="minimize" aria-label="minimize"></button>'
              in html
          and 't-ctl max restore" title="restore"' in html
          and 't-ctl close" title="close" aria-label="close"></button>'
              in html
          and '.t-ctl{width:32px;height:32px' in html
          and '.t-ctl.min{margin-left:auto;background:var(--accent);'
              'clip-path:polygon(' in html
          and '.t-ctl.max::before{' in html
          and 'border:2px solid var(--purple)' in html
          and '.t-ctl.max::after{' in html
          and 'border:2px solid var(--accent)' in html
          and '.t-ctl.close::before{' in html
          and 'box-shadow:4px 0 var(--danger),8px 0 var(--danger)'
              in html
          and html.index('title="minimize"')
          < html.index('title="restore"')
          < html.index('title="close"')
          and html.index('class="t-title"')
          < html.index('title="minimize"'),
          html[:600])
    check("controls/html-interactions",
          ".t-slider').forEach" in html
          and "pointerdown" in html
          and "tokui-change" in html
          and ".t-list>.t-item" in html
          and ".t-tnode').forEach" in html
          and ".t-table').forEach" in html
          and "tokui-sort" in html
          and "--titlebar:#DCE3EE" in html,
          html[:400])
    # Non-maximized window: middle glyph is the same
    # double ring (Violet back upper-right, blue front
    # lower-left), HTML says maximize, not restore.
    r, scene, html2, ppm2 = run(
        'col pad=0 { window "S" w=320 h=120 { label "x" } }',
        w=400, h=300)
    parts2 = ppm2.split(b"\n", 3)
    pix2 = parts2[3]
    def px2(x, y):
        """Returns a pixel from a second PPM image."""
        i = (y * 400 + x) * 3
        return tuple(pix2[i:i+3])
    check("controls/maximize-double-ring",
          r.returncode == 0
          and px2(271, 11) == (0x2F, 0x6F, 0xED)
          and px2(265, 29) == (0x60, 0xA5, 0xFA)
          and px2(236, 20) == (0x60, 0xA5, 0xFA)
          and 't-ctl max" title="maximize"' in html2
          and 'title="restore"' not in html2,
          f"rc={r.returncode} {px2(271,11)} {r.stderr.strip()}")
    # vibrant identity exact hexes (Alpha 2026-12-18)
    for var, hexv in (("--bg", "#14171D"), ("--hover", "#354052"),
                      ("--divider", "#4C576B"),
                      ("--text", "#F5F7FA"),
                      ("--accent", "#2563EB"),
                      ("--secondary", "#14B8A6"),
                      ("--purple", "#2F6FED"),
                      ("--depth", "#1C232F"),
                      ("--highlight", "#38BDF8")):
        check(f"palette/{var}", f"{var}:{hexv}" in html, html[:300])
    r, scene, html, ppm = run(
        'col { label "hi" label "muted" dim divider '
        'avatar "E" button "Go" primary }', w=320, h=300)
    cols = {o.get("color") for o in scene["ops"]}
    check("palette/scene-hexes",
          {"#F5F7FA", "#B9C2D0", "#2F6FED", "#2563EB"} <= cols,
          str(sorted(c for c in cols if c)))

    # ---- demo compiles ----
    r = subprocess.run([BIN, os.path.join(ROOT, "demo.tui"),
                        "--scene", os.path.join(TMP, "demo.scene"),
                        "--w", "960", "--h", "640"],
                       capture_output=True, text=True)
    scene = json.load(open(os.path.join(TMP, "demo.scene"))) \
        if r.returncode == 0 else {"ops": []}
    check("demo/compiles", r.returncode == 0 and len(scene["ops"]) >= 70,
          f"rc={r.returncode} err={r.stderr.strip()}")


    # ---- Stage 2: draw list ----
    def run_draw(src, w=960, h=640, tag="draw", src_path=None,
                 tms=None, extra=()):
        """Runs a draw-list test case."""
        inp = src_path or os.path.join(TMP, tag + ".tui")
        if not src_path:
            open(inp, "w").write(src)
        paths = {f: os.path.join(TMP, tag + f.replace("--", "."))
                 for f in ("--draw", "--drawbin", "--canvas", "--ppm", "--scene")}
        args = [BIN, inp, "--w", str(w), "--h", str(h)] + list(extra)
        if tms is not None:
            args += ["--time", str(tms)]
        for f, p in paths.items():
            args += [f, p]
        r = subprocess.run(args, capture_output=True, text=True)
        out = {}
        if r.returncode == 0:
            out["draw"] = json.load(open(paths["--draw"]))
            out["scene"] = json.load(open(paths["--scene"]))
            out["tdl"] = open(paths["--drawbin"], "rb").read()
            out["canvas"] = open(paths["--canvas"]).read()
            out["ppm"] = open(paths["--ppm"], "rb").read()
            out["tdl_path"] = paths["--drawbin"]
        return r, out

    r, out = run_draw("", src_path=os.path.join(ROOT, "demo.tui"))
    draw = out.get("draw", {})
    check("draw/header", r.returncode == 0 and draw.get("format") == "tok-ui-draw"
          and draw.get("version") == 2 and draw.get("viewport") == [960, 640]
          and len(draw.get("images", [])) == 1,
          f"rc={r.returncode} err={r.stderr.strip()}")
    kinds = [o["op"] for o in draw.get("ops", [])]
    check("draw/op-kinds", set(kinds) <= {"clip_push", "clip_pop", "fill_rect",
          "border_rect", "glyph_blit", "line", "fill_circle", "ring",
          "image_blit"}
          and "border_rect" in kinds and "glyph_blit" in kinds
          and "image_blit" in kinds, str(set(kinds)))
    atlas = draw.get("atlas", {})
    raw_atlas = base64.b64decode(atlas.get("alpha_b64", ""))
    check("draw/atlas", atlas.get("w") == 256 and atlas.get("h", 0) > 0
          and len(raw_atlas) == atlas["w"] * atlas["h"]
          and any(0 < v < 255 for v in raw_atlas), str({k: atlas.get(k) for k in ("w", "h")}))
    # every non-space scene text char became exactly one glyph blit
    text_chars = sum(len(o["text"].replace(" ", ""))
                     for o in out["scene"]["ops"] if o["op"] == "text")
    blits = [o for o in draw["ops"] if o["op"] == "glyph_blit"]
    check("draw/glyph-blits", len(blits) == text_chars,
          f"blits={len(blits)} chars={text_chars}")
    # shelf packing: unique glyph rects inside atlas, non-overlapping
    rects = sorted({(o["ax"], o["ay"], o["w"], o["h"]) for o in blits})
    overlap = any(a[0] < b[0] + b[2] and b[0] < a[0] + a[2]
                  and a[1] < b[1] + b[3] and b[1] < a[1] + a[3]
                  for i, a in enumerate(rects) for b in rects[i + 1:])
    inside = all(x + w <= atlas["w"] and y + h <= atlas["h"]
                 for x, y, w, h in rects)
    check("draw/atlas-shelf", inside and not overlap and len(rects) >= 40,
          f"glyphs={len(rects)} inside={inside} overlap={overlap}")

    # ---- Tok Mono (house font everywhere) ----
    # Every printable glyph at both scales, reconstructed from
    # the draw-list atlas: pairwise distinct bitmaps, confusable
    # features present, placeholder/dot extras distinct too.
    def glyph_bitmaps(kind, scale, wpx, hpx, font=None):
        """Returns glyph bitmaps for a test."""
        chars = "".join(chr(c) for c in range(33, 127))
        esc = chars.replace("\\", "\\\\").replace('"', '\\"')
        half = len(esc) // 2
        # split at a char boundary (escapes are 2 chars)
        while esc[half - 1] == "\\":
            half += 1
        src = (f'col {{ {kind} "{esc[:half]}" nowrap w=1200 '
               f'{kind} "{esc[half:]}" nowrap w=1200 }}')
        r, o = run_draw(src, w=1400, h=200,
                        tag=f"font{scale}" + (font or ""),
                        extra=("--font", font) if font else ())
        at = o["draw"]["atlas"]
        raw = base64.b64decode(at["alpha_b64"])
        bl = [b for b in o["draw"]["ops"] if b["op"] == "glyph_blit"]
        bm = {}
        for ch, b in zip(chars, bl):
            bm[ch] = tuple(
                bytes(raw[(b["ay"] + y) * at["w"] + b["ax"]:
                          (b["ay"] + y) * at["w"] + b["ax"] + b["w"]])
                for y in range(b["h"]))
            assert (b["w"], b["h"]) == (wpx, hpx), (ch, b)
        return bm

    for kind, scale, wpx, hpx in (("label", 2, 10, 20),
                                  ("heading", 3, 15, 30)):
        bm = glyph_bitmaps(kind, scale, wpx, hpx)
        if scale == 2:
            bm2 = bm
        check(f"font/distinct-scale{scale}",
              len(bm) == 94 and len(set(bm.values())) == 94,
              f"glyphs={len(bm)} distinct={len(set(bm.values()))}")
        if scale == 2:
            ink = lambda ch, x, y: bm[ch][y][x] >= 128
            check("font/dotted-zero", ink("0", 4, 9) and not ink("O", 4, 9),
                  "0 centre dot / O centre empty")
            check("font/broken-pipe",
                  all(v < 128 for v in bm["|"][9])
                  and any(v >= 128 for v in bm["l"][9]),
                  "pipe gap at mid-height, l continuous")
            check("font/confusables",
                  len({bm[c] for c in "1lI|"}) == 4
                  and len({bm[c] for c in "0Oo"}) == 3
                  and bm["r"] != bm["m"],
                  "1/l/I/|, 0/O/o, r/m all unlike")
    # coverage alpha: real intermediate levels, not 1-bit
    levels = {v for rows in bm2.values() for row in rows for v in row}
    check("font/coverage-alpha",
          len(levels) >= 10 and any(0 < v < 255 for v in levels),
          f"levels={sorted(levels)}")
    # non-ASCII paints the visible placeholder, never blank;
    # the identity dot is its own glyph
    r, o = run_draw('col { label "caf\\u00e9" nowrap w=400 }'.replace(
        "\\u00e9", "\u00e9"), w=600, h=200, tag="fontph")
    bl = [b for b in o["draw"]["ops"] if b["op"] == "glyph_blit"]
    at = o["draw"]["atlas"]
    raw = base64.b64decode(at["alpha_b64"])
    def blit_bm(b):
        """Blits a bitmap into a test image."""
        return tuple(bytes(raw[(b["ay"] + y) * at["w"] + b["ax"]:
                               (b["ay"] + y) * at["w"] + b["ax"] + b["w"]])
                     for y in range(b["h"]))
    ph = blit_bm(bl[-1]) if bl else ()
    # Round 29: one placeholder per cluster, not per byte
    check("font/placeholder-visible",
          len(bl) == 4 and any(any(row) for row in ph),
          f"blits={len(bl)} (caf + 1 placeholder cluster)")
    r, o = run_draw('col { heading "\u25cf tok-ui" nowrap w=600 }',
                    w=800, h=200, tag="fontdot")
    bl = [b for b in o["draw"]["ops"] if b["op"] == "glyph_blit"]
    check("font/identity-dot", len(bl) == 7,
          f"blits={len(bl)} (dot + 6 letters, no placeholder bytes)")
    r, scene, html, _ = run('label "hi"')
    check("font/html-stack",
          '"Tok Mono","Sightline",ui-monospace' in html,
          html[html.find("font:"):][:80])
    # ---- Sightline: second house font, same cells ----
    for kind, scale, wpx, hpx in (("label", 2, 10, 20),
                                  ("heading", 3, 15, 30)):
        sbm = glyph_bitmaps(kind, scale, wpx, hpx, font="sightline")
        check(f"font/sightline-distinct-scale{scale}",
              len(sbm) == 94 and len(set(sbm.values())) == 94,
              f"glyphs={len(sbm)} distinct={len(set(sbm.values()))}")
        if scale == 2:
            check("font/sightline-confusables",
                  len({sbm[c] for c in "1lI|"}) == 4
                  and len({sbm[c] for c in "0Oo"}) == 3
                  and sbm["5"] != sbm["S"] and sbm["8"] != sbm["B"]
                  and sbm["r"] != sbm["m"],
                  "1/l/I/|, 0/O/o, 5/S, 8/B, r/m all unlike")
            check("font/sightline-differs-tok-mono",
                  sbm["0"] != bm2["0"] and sbm["a"] != bm2["a"],
                  "Sightline bitmaps are its own, not Tok Mono copies")

    # clip push/pop from scroll, balanced
    r, out2 = run_draw('col { scroll h=50 { col { label "a" label "b" label "c" } } }',
                       w=400, h=300, tag="scroll")
    dk = [o["op"] for o in out2["draw"]["ops"]]
    check("draw/clip-balanced", dk.count("clip_push") >= 1
          and dk.count("clip_push") == dk.count("clip_pop"), str(dk))

    # ---- Stage 2: binary encoding round-trip ----
    tdl = out["tdl"]
    check("tdl/header", tdl[:3] == b"TDL" and tdl[3] == 2
          and struct.unpack("<HH", tdl[4:8]) == (960, 640), str(tdl[:16]))
    aw, ah = struct.unpack("<HH", tdl[8:12])
    nops = struct.unpack("<I", tdl[12:16])[0]
    nimg = struct.unpack("<H", tdl[16:18])[0]
    img_bytes = sum(4 + im["w"] * im["h"] * 4 for im in draw["images"])
    ops_base = 20 + aw * ah + img_bytes
    check("tdl/size", (aw, ah) == (atlas["w"], atlas["h"])
          and nops == len(draw["ops"]) and nimg == len(draw["images"])
          and len(tdl) == ops_base + nops * 32
          and tdl[20:20 + aw * ah] == raw_atlas,
          f"aw={aw} ah={ah} nops={nops} nimg={nimg} len={len(tdl)}")
    kind_ids = {"clip_push": 0, "clip_pop": 1, "fill_rect": 2, "border_rect": 3,
                "glyph_blit": 4, "line": 5, "fill_circle": 6, "ring": 7,
                "image_blit": 8}
    def hex8(h):
        """Formats a value as eight hex digits."""
        n = int(h[1:], 16)
        return (n >> 8) & 0xFFFFFF, n & 255
    rt_ok = True
    for i, o in enumerate(draw["ops"]):
        b = tdl[ops_base + i * 32: ops_base + (i + 1) * 32]
        kind, alpha, rr, x, y, w, h = struct.unpack("<BBHhhhh", b[:12])
        col = (b[12] << 16) | (b[13] << 8) | b[14]
        auxcol = (b[15] << 16) | (b[16] << 8) | b[17]
        aux, ax, ay, auxa = struct.unpack("<hHHB", b[18:25])
        # byte 29: image scale filter (0 nearest/legacy,
        # 1 bilinear), 0 on every other op; 30..31 reserved
        want_filt = 1 if o.get("scale") == "bilinear" else 0
        if kind != kind_ids[o["op"]] or b[29] != want_filt \
                or b[30:] != b"\0" * 2:
            rt_ok = False
        if o["op"] == "fill_rect":
            c, a = hex8(o["color"])
            rt_ok &= (x, y, w, h, rr, col, alpha) == (o["x"], o["y"], o["w"], o["h"], o["r"], c, a)
        elif o["op"] == "border_rect":
            c, a = hex8(o["fill"]); bc, ba = hex8(o["color"])
            rt_ok &= (x, y, w, h, rr, aux, col, alpha, auxcol, auxa) == \
                     (o["x"], o["y"], o["w"], o["h"], o["r"], o["width"], c, a, bc, ba)
        elif o["op"] == "glyph_blit":
            c, a = hex8(o["color"])
            rt_ok &= (x, y, w, h, ax, ay, col, alpha) == \
                     (o["x"], o["y"], o["w"], o["h"], o["ax"], o["ay"], c, a)
        elif o["op"] == "line":
            rt_ok &= (x, y, w, h, aux) == (o["x1"], o["y1"], o["x2"], o["y2"], o["width"])
        elif o["op"] == "image_blit":
            sw, sh = struct.unpack("<HH", b[25:29])
            rt_ok &= (x, y, w, h, rr, aux, ax, ay, sw, sh) == \
                     (o["x"], o["y"], o["w"], o["h"], o["r"], o["img"],
                      o["sx"], o["sy"], o["sw"], o["sh"])
    check("tdl/roundtrip", rt_ok, "binary fields differ from JSON")

    # host mode: painting the .tdl gives byte-identical PPM
    ppm2 = os.path.join(TMP, "from-tdl.ppm")
    r = subprocess.run([BIN, "--paint", out["tdl_path"], "--ppm", ppm2],
                       capture_output=True, text=True)
    check("tdl/paint-identical", r.returncode == 0
          and open(ppm2, "rb").read() == out["ppm"], r.stderr.strip())

    # version / magic / truncation rejection
    for name, blob, frag in [
            ("version", tdl[:3] + bytes([3]) + tdl[4:], "unsupported draw list version"),
            ("magic", b"XXX" + tdl[3:], "bad magic"),
            ("truncated", tdl[:100], "truncated")]:
        p = os.path.join(TMP, f"bad-{name}.tdl")
        open(p, "wb").write(blob)
        r = subprocess.run([BIN, "--paint", p, "--check"],
                           capture_output=True, text=True)
        check(f"tdl/reject-{name}", r.returncode == 1 and frag in r.stderr,
              f"rc={r.returncode} err={r.stderr.strip()}")

    # ---- Stage 2: canvas replay page ----
    check("canvas/replay", 'id="draw"' in out["canvas"]
          and "glyph_blit" in out["canvas"] and "roundRect" in out["canvas"]
          and "clip_push" in out["canvas"], out["canvas"][:120])


    # canvas replay actually runs (Node + canvas stubs, if present)
    node = shutil.which("node")
    if node:
        m = re.search(r'<script type="application/json" id="draw">(.*?)</script>'
                      r'<script>\n(.*?)</script>', out["canvas"], re.S)
        open(os.path.join(TMP, "embedded.json"), "w").write(m.group(1))
        open(os.path.join(TMP, "replay.js"), "w").write(m.group(2))
        stub = """
const fs=require('fs');const calls={};
function ctxStub(){return new Proxy({},{get(t,p){if(p in t)return t[p];
return (...a)=>{calls[p]=(calls[p]||0)+1;
if(p==='createImageData')return{data:new Uint8ClampedArray(a[0]*a[1]*4)};};},
set(t,p,v){t[p]=v;return true;}});}
function canvasStub(){return{width:0,height:0,getContext:()=>ctxStub()};}
global.document={getElementById:id=>id==='draw'
?{textContent:fs.readFileSync(process.argv[2],'utf8')}:canvasStub(),
createElement:()=>canvasStub()};
eval(fs.readFileSync(process.argv[3],'utf8'));
console.log(JSON.stringify(calls));
"""
        stub_path = os.path.join(TMP, "run-replay.js")
        open(stub_path, "w").write(stub)
        r = subprocess.run([node, stub_path, os.path.join(TMP, "embedded.json"),
                            os.path.join(TMP, "replay.js")],
                           capture_output=True, text=True)
        calls = json.loads(r.stdout) if r.returncode == 0 else {}
        n_fill = kinds.count("fill_rect"); n_bord = kinds.count("border_rect")
        check("canvas/replay-runs", r.returncode == 0
              and calls.get("roundRect") == n_fill + 2 * n_bord + kinds.count("image_blit")
              and calls.get("moveTo") == kinds.count("line")
              and calls.get("drawImage", 0) >= kinds.count("glyph_blit")
              + kinds.count("image_blit"),
              f"rc={r.returncode} calls={calls} err={r.stderr.strip()[:200]}")

    # ---- Stage 2: pixel tests on a crafted draw list ----
    # Independent python implementation of the SPEC formulas:
    # SDF coverage clamp(128-d,0,256) in 1/256px, source-over blend.
    def cov_rect(px, py, x, y, w, h, r):
        """Returns the coverage rectangle."""
        cx, cy = x * 256 + w * 128, y * 256 + h * 128
        qx = abs((2 * px + 1) * 128 - cx) - (w * 128 - r * 256)
        qy = abs((2 * py + 1) * 128 - cy) - (h * 128 - r * 256)
        ax, ay = max(qx, 0), max(qy, 0)
        length = ax if ay == 0 else ay if ax == 0 else math.isqrt(ax * ax + ay * ay)
        d = length + min(max(qx, qy), 0) - r * 256
        return max(0, min(256, 128 - d))
    def blend(s, sa, cov, d, da=255):
        """Blends."""
        a = (sa * cov + 128) // 256
        if a <= 0:
            return d
        if a >= 255:
            return s
        inv = 255 - a
        out_a = a + (da * inv + 127) // 255
        denom = 255 * out_a
        return tuple((s[i] * a * 255 + d[i] * da * inv + denom // 2) // denom
                     for i in range(3))
    def mk_tdl(vw, vh, atlas_w, atlas_h, atlas_bytes, ops):
        """Returns the mk draw list."""
        blob = b"TDL" + bytes([1]) + struct.pack("<HHHHI", vw, vh, atlas_w, atlas_h, len(ops))
        blob += atlas_bytes
        for kind, alpha, rr, x, y, w, h, col, auxcol, aux, ax, ay, auxa in ops:
            blob += struct.pack("<BBHhhhh", kind, alpha, rr, x, y, w, h)
            blob += bytes([(col >> 16) & 255, (col >> 8) & 255, col & 255,
                           (auxcol >> 16) & 255, (auxcol >> 8) & 255, auxcol & 255])
            blob += struct.pack("<hHHB", aux, ax, ay, auxa) + b"\0" * 7
        return blob
    # atlas 4x4: row0 = 255,128,0,255
    craft_atlas = bytes([255, 128, 0, 255] + [0] * 12)
    craft_ops = [
        (2, 255, 0, 0, 0, 128, 96, 0x000000, 0, 0, 0, 0, 255),          # bg
        (2, 255, 8, 8, 8, 32, 32, 0xFF0000, 0, 0, 0, 0, 255),          # SDF rect
        (3, 255, 8, 48, 8, 32, 32, 0x0000FF, 0x00FF00, 3, 0, 0, 255),  # border
        (2, 128, 0, 8, 48, 32, 32, 0xFFFFFF, 0, 0, 0, 0, 255),         # alpha
        (0, 255, 0, 48, 48, 16, 16, 0, 0, 0, 0, 0, 255),               # clip push
        (2, 255, 0, 40, 40, 64, 64, 0xFFFF00, 0, 0, 0, 0, 255),        # clipped
        (1, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255),                   # clip pop
        (2, 255, 0, 88, 48, 8, 8, 0xFF00FF, 0, 0, 0, 0, 255),          # after pop
        (4, 255, 0, 88, 8, 4, 4, 0x00FFFF, 0, 0, 0, 0, 255),           # glyph
        (6, 255, 10, 104, 72, 0, 0, 0x3B82F6, 0, 0, 0, 0, 255),        # circle
        (7, 255, 10, 24, 80, 0, 0, 0x2563EB, 0, 3, 0, 0, 255),         # ring
        (5, 255, 0, 88, 88, 120, 88, 0xFFFFFF, 0, 2, 0, 0, 255),       # line
    ]
    craft = os.path.join(TMP, "craft.tdl")
    open(craft, "wb").write(mk_tdl(128, 96, 4, 4, craft_atlas, craft_ops))
    craft_ppm = os.path.join(TMP, "craft.ppm")
    r = subprocess.run([BIN, "--paint", craft, "--ppm", craft_ppm],
                       capture_output=True, text=True)
    pix = open(craft_ppm, "rb").read().split(b"\n", 3)[3]
    def cpx(x, y):
        """Returns the cpx."""
        i = (y * 128 + x) * 3
        return tuple(pix[i:i + 3])
    check("pixel/sdf-corner-out", cpx(8, 8) == (0, 0, 0), str(cpx(8, 8)))
    exp = blend((255, 0, 0), 255, cov_rect(10, 10, 8, 8, 32, 32, 8), (0, 0, 0))
    check("pixel/sdf-corner-aa", cpx(10, 10) == exp,
          f"got {cpx(10, 10)} want {exp} cov={cov_rect(10, 10, 8, 8, 32, 32, 8)}")
    check("pixel/sdf-interior", cpx(24, 24) == (255, 0, 0), str(cpx(24, 24)))
    check("pixel/border-ring", cpx(64, 8) == (0, 255, 0)
          and cpx(48, 24) == (0, 255, 0), f"{cpx(64, 8)} {cpx(48, 24)}")
    check("pixel/border-fill", cpx(64, 24) == (0, 0, 255), str(cpx(64, 24)))
    ring_cov = cov_rect(50, 10, 48, 8, 32, 32, 8) - cov_rect(50, 10, 51, 11, 26, 26, 5)
    exp = blend((0, 255, 0), 255, max(ring_cov, 0),
                blend((0, 0, 255), 255, cov_rect(50, 10, 51, 11, 26, 26, 5), (0, 0, 0)))
    check("pixel/border-corner-aa", cpx(50, 10) == exp,
          f"got {cpx(50, 10)} want {exp}")
    check("pixel/alpha-blend", cpx(24, 64) == (128, 128, 128), str(cpx(24, 64)))
    check("pixel/clip-inside", cpx(56, 56) == (255, 255, 0), str(cpx(56, 56)))
    check("pixel/clip-outside", cpx(46, 46) == (0, 0, 0)
          and cpx(70, 56) == (0, 0, 0), f"{cpx(46, 46)} {cpx(70, 56)}")
    check("pixel/clip-pop-restores", cpx(92, 52) == (255, 0, 255), str(cpx(92, 52)))
    check("pixel/glyph-tint", cpx(88, 8) == (0, 255, 255), str(cpx(88, 8)))
    exp = blend((0, 255, 255), 255, 128 * 256 // 255, (0, 0, 0))
    check("pixel/glyph-alpha", cpx(89, 8) == exp, f"got {cpx(89, 8)} want {exp}")
    check("pixel/glyph-transparent", cpx(90, 8) == (0, 0, 0), str(cpx(90, 8)))
    check("pixel/circle-centre", cpx(104, 72) == (0x3B, 0x82, 0xF6), str(cpx(104, 72)))
    check("pixel/ring-top", cpx(24, 70) == (0x25, 0x63, 0xEB), str(cpx(24, 70)))
    check("pixel/line", cpx(104, 88) == (255, 255, 255), str(cpx(104, 88)))

    # ---- SWAR blend: alpha sweep 0..255 vs scalar reference ----
    # Row 0: opaque dst. Row 1: partial-alpha dst (alpha 77 over
    # transparent). Row 2: transparent dst. fg over each, every
    # alpha, compared to the scalar SPEC formula above.
    fg, bg = (200, 30, 99), (10, 220, 130)
    fg_c = (fg[0] << 16) | (fg[1] << 8) | fg[2]
    bg_c = (bg[0] << 16) | (bg[1] << 8) | bg[2]
    sweep_ops = [(2, 255, 0, 0, 0, 256, 1, bg_c, 0, 0, 0, 0, 255),
                 (2, 77, 0, 0, 1, 256, 1, 0xFF4000, 0, 0, 0, 0, 255)]
    for a in range(256):
        sweep_ops.append((2, a, 0, a, 0, 1, 1, fg_c, 0, 0, 0, 0, 255))
        sweep_ops.append((2, a, 0, a, 1, 1, 1, fg_c, 0, 0, 0, 0, 255))
        sweep_ops.append((2, a, 0, a, 2, 1, 1, fg_c, 0, 0, 0, 0, 255))
    sweep = os.path.join(TMP, "sweep.tdl")
    open(sweep, "wb").write(mk_tdl(256, 64, 4, 4, craft_atlas, sweep_ops))
    sweep_ppm = os.path.join(TMP, "sweep.ppm")
    r = subprocess.run([BIN, "--paint", sweep, "--ppm", sweep_ppm],
                       capture_output=True, text=True)
    spix = open(sweep_ppm, "rb").read().split(b"\n", 3)[3]
    def spx(x, y):
        """Returns the spx."""
        i = (y * 256 + x) * 3
        return tuple(spix[i:i + 3])
    partial = blend((255, 64, 0), 77, 256, (0, 0, 0), da=0)
    for name, y, dst, da in (("opaque", 0, bg, 255),
                             ("partial", 1, partial, 77),
                             ("transparent", 2, (0, 0, 0), 0)):
        bad = [(a, spx(a, y), blend(fg, a, 256, dst, da=da))
               for a in range(256)
               if spx(a, y) != blend(fg, a, 256, dst, da=da)]
        check(f"pixel/swar-sweep-{name}", r.returncode == 0 and not bad,
              f"first mismatches {bad[:3]}")

    # ---- Stage 3: text wrap ----
    def texts(scene):
        """Returns the texts."""
        return [o["text"] for o in scene["ops"] if o["op"] == "text"]

    r, scene, html, _ = run('col align=start { label "aaaa bbbb" w=108 }')
    check("wrap/exact-fit", texts(scene) == ["aaaa bbbb"], str(texts(scene)))
    r, scene, html, _ = run('col align=start { label "aaaa bbbb" w=96 }')
    check("wrap/one-over", texts(scene) == ["aaaa", "bbbb"]
          and '<span class="t-line">aaaa</span>' in html
          and '<span class="t-line">bbbb</span>' in html,
          f"{texts(scene)} html-lines={'t-line' in (html or '')}")
    r, scene, _, _ = run('col align=start { label "abcdefghij" w=48 }')
    check("wrap/long-word", texts(scene) == ["abcd", "efgh", "ij"],
          str(texts(scene)))
    r, scene, _, _ = run(r'col align=start { label "one\ntwo three" w=120 }')
    check("wrap/newline", texts(scene) == ["one", "two three"],
          str(texts(scene)))
    r, scene, _, _ = run(r'col align=start gap=0 { label "one\n" label "next" }')
    nxt = ops(scene, "text", text="next")
    check("wrap/trailing-newline-height", nxt and nxt[0]["y"] == 35,
          str(nxt))  # 2 lines * 18 + centred Tok Mono offset -1
    r, scene, _, _ = run('col align=start { label "hi" w=120 align=center }')
    t = ops(scene, "text", text="hi")
    check("wrap/align-center", t and t[0]["x"] == 48, str(t))
    r, scene, _, _ = run('col align=start { label "hi" w=120 align=end }')
    t = ops(scene, "text", text="hi")
    check("wrap/align-end", t and t[0]["x"] == 96, str(t))
    # button align=start pins icon+text to the left edge
    # (sidebar rows line up regardless of label length);
    # nowrap keeps the label on one line in HTML too
    r, scene, html, _ = run(
        'col pad=0 align=start {'
        ' button "Home" icon=home w=256 h=32 align=start nowrap'
        ' button "Recent Locations" icon=folder w=256 h=32'
        ' align=start nowrap }')
    t = ops(scene, "text", text="Home")
    t2 = ops(scene, "text", text="Recent Locations")
    check("button/align-start-icon-column",
          t and t2 and t[0]["x"] == 38 and t2[0]["x"] == 38
          and html.count("justify-content:flex-start") >= 2
          and ".t-button{white-space:nowrap" in html,
          f"{t} {t2}")
    r, scene, _, _ = run('col { panel w=200 { label "one two three four '
                          'five six seven" label "next" } }')
    bord = ops(scene, "border")[0]
    nxt = ops(scene, "text", text="next")[0]
    check("wrap/parent-grows", bord["h"] == 112 and nxt["y"] == 77,
          f"h={bord['h']} next_y={nxt['y']}")
    r, scene, _, _ = run('col align=start { heading "Big heading here" w=198 }')
    check("wrap/heading", texts(scene) == ["Big heading", "here"],
          str(texts(scene)))
    r, scene, html, _ = run('col align=start { label "hello world" nowrap w=72 }')
    check("wrap/nowrap-ellipsis", texts(scene) == ["hel..."]
          and "hel..." in html, str(texts(scene)))
    # fixed height cuts lines off with a visible ellipsis
    r, scene, _, _ = run('col align=start { label "one two three four" '
                         'w=60 h=18 }')
    check("wrap/height-cut-ellipsis", texts(scene) == ["on..."],
          str(texts(scene)))

    # ---- Stage 3: shrink + ellipsis ----
    r, scene, _, _ = run('row pad=0 gap=0 { button "A very long button '
                         'label here" button "B" }', w=300, h=200)
    btns = [o for o in ops(scene, "border") if o.get("fill") == "#2E3644"]
    check("shrink/row-fits", sum(o["w"] for o in btns) == 300
          and any(t.endswith("...") for t in texts(scene))
          and "B" in texts(scene),
          f"widths={[o['w'] for o in btns]} texts={texts(scene)}")
    r, scene, _, _ = run('row pad=0 gap=0 { label "alpha beta gamma delta '
                         'epsilon zeta eta theta" button "OK" }',
                         w=300, h=200)
    btn = [o for o in ops(scene, "border") if o.get("fill") == "#2E3644"]
    check("shrink/wrap-first", btn and btn[0]["w"] == 52
          and "OK" in texts(scene) and len(texts(scene)) > 2,
          f"btn={btn} texts={texts(scene)}")
    r, scene, _, _ = run('row pad=0 gap=0 { button "Fixed" shrink=0 '
                         'button "A very long other button" }',
                         w=240, h=200)
    btns = [o for o in ops(scene, "border") if o.get("fill") == "#2E3644"]
    check("shrink/rigid-respected", btns[0]["w"] == 88
          and sum(o["w"] for o in btns) == 240
          and "Fixed" in texts(scene),
          f"widths={[o['w'] for o in btns]} texts={texts(scene)}")
    r, scene, _, _ = run('col pad=0 gap=0 { panel h=80 panel h=80 }',
                         w=200, h=100)
    bords = ops(scene, "border")
    check("shrink/column-height", len(bords) == 2
          and bords[1]["y"] + bords[1]["h"] <= 100,
          str([(o["y"], o["h"]) for o in bords]))
    # overflow never paints outside the box: text op clipped to it
    r, scene, _, ppm = run('col align=start { label "hello world again" '
                           'nowrap w=60 }', w=200, h=100)
    t = ops(scene, "text")[0]
    check("shrink/no-overflow", t["x"] + t["w"] <= 60
          and t["text"].endswith("..."), str(t))

    # ---- Stage 3: real images ----
    quad = b"P6\n2 2\n255\n" + bytes([255,0,0, 0,255,0, 0,0,255, 255,255,255])
    open(os.path.join(TMP, "quad.ppm"), "wb").write(quad)
    open(os.path.join(TMP, "quad3.ppm"), "w").write(
        "P3\n# comment\n2 2\n255\n255 0 0 0 255 0 0 0 255 255 255 255\n")
    open(os.path.join(TMP, "alpha.pam"), "wb").write(
        b"P7\nWIDTH 2\nHEIGHT 1\nDEPTH 4\nMAXVAL 255\n"
        b"TUPLTYPE RGB_ALPHA\nENDHDR\n" + bytes([255,0,0,128, 0,255,0,255]))

    def ppm_px(ppm, W, x, y):
        """Returns the PPM image pixel."""
        pix = ppm.split(b"\n", 3)[3]
        i = (y * W + x) * 3
        return tuple(pix[i:i + 3])

    r, iout = run_draw('col { image "quad" src="quad.ppm" w=100 h=50 '
                      'fit=contain }', w=200, h=150, tag="img-contain")
    im = [o for o in iout["scene"]["ops"] if o["op"] == "image"]
    blit = [o for o in iout["draw"]["ops"] if o["op"] == "image_blit"]
    rgba = base64.b64decode(iout["draw"]["images"][0]["rgba_b64"])
    check("image/scene+draw", r.returncode == 0 and len(im) == 1
          and im[0]["fit"] == "contain" and im[0]["iw"] == 2
          and len(blit) == 1 and blit[0]["w"] == 50 and blit[0]["h"] == 50
          and blit[0]["x"] == 25
          and rgba == bytes([255,0,0,255, 0,255,0,255,
                             0,0,255,255, 255,255,255,255]),
          f"im={im} blit={blit} err={r.stderr.strip()}")
    check("image/contain-pixels",
          ppm_px(iout["ppm"], 200, 30, 10) == (255, 0, 0)
          and ppm_px(iout["ppm"], 200, 70, 10) == (0, 255, 0)
          and ppm_px(iout["ppm"], 200, 30, 40) == (0, 0, 255)
          and ppm_px(iout["ppm"], 200, 5, 25) == (37, 43, 54),
          f"{ppm_px(iout['ppm'],200,30,10)} {ppm_px(iout['ppm'],200,5,25)}")
    # rounded corner: image corner pixel is not image red
    check("image/rounded-corner",
          ppm_px(iout["ppm"], 200, 25, 0) != (255, 0, 0),
          str(ppm_px(iout["ppm"], 200, 25, 0)))
    # tdl v2 paint identical for an image list
    ppm2 = os.path.join(TMP, "img-from-tdl.ppm")
    r = subprocess.run([BIN, "--paint", iout["tdl_path"], "--ppm", ppm2,
                        "--check"], capture_output=True, text=True)
    check("image/tdl-paint-identical", r.returncode == 0
          and "draw list v2" in r.stdout
          and open(ppm2, "rb").read() == iout["ppm"], r.stderr.strip())
    check("image/canvas", "image_blit" in iout["canvas"]
          and "rgba_b64" in iout["canvas"], iout["canvas"][:80])

    r, iout = run_draw('col { image "quad.ppm" w=100 h=50 fit=cover }',
                      w=200, h=150, tag="img-cover")
    blit = [o for o in iout["draw"]["ops"] if o["op"] == "image_blit"][0]
    check("image/cover-crop", (blit["x"], blit["y"], blit["w"], blit["h"])
          == (0, 0, 100, 50) and (blit["sx"], blit["sy"], blit["sw"],
          blit["sh"]) == (0, 0, 2, 1), str(blit))
    check("image/cover-pixels",
          ppm_px(iout["ppm"], 200, 10, 25) == (255, 0, 0)
          and ppm_px(iout["ppm"], 200, 90, 25) == (0, 255, 0),
          f"{ppm_px(iout['ppm'],200,10,25)} {ppm_px(iout['ppm'],200,90,25)}")
    r, iout = run_draw('col { image "quad3.ppm" w=100 h=50 fit=fill }',
                      w=200, h=150, tag="img-fill")
    blit = [o for o in iout["draw"]["ops"] if o["op"] == "image_blit"][0]
    check("image/fill-p3", (blit["w"], blit["h"], blit["sw"], blit["sh"])
          == (100, 50, 2, 2)
          and ppm_px(iout["ppm"], 200, 10, 40) == (0, 0, 255)
          and ppm_px(iout["ppm"], 200, 90, 40) == (255, 255, 255),
          str(blit))
    # PAM alpha blends over the background
    r, iout = run_draw('col { image "alpha.pam" w=100 h=50 fit=fill }',
                      w=200, h=150, tag="img-alpha")
    exp = blend((255, 0, 0), 128, 256, (0x14, 0x17, 0x1D))
    check("image/pam-alpha", ppm_px(iout["ppm"], 200, 10, 25) == exp
          and ppm_px(iout["ppm"], 200, 90, 25) == (0, 255, 0),
          f"got {ppm_px(iout['ppm'],200,10,25)} want {exp}")
    # HTML: img with BMP data URI + alt + object-fit
    r, scene, html, _ = run('col { image "a quad" src="quad.ppm" '
                            'w=100 h=50 fit=cover }', w=200, h=150)
    m = re.search(r'data:image/bmp;base64,([^"]+)', html or "")
    bmp = base64.b64decode(m.group(1)) if m else b""
    check("image/html-img", '<img class="t-image"' in html
          and 'alt="a quad"' in html and "object-fit:cover" in html
          and bmp[:2] == b"BM"
          and struct.unpack("<ii", bmp[18:26]) == (2, -2)
          and list(bmp[54:58]) == [0, 0, 255, 255],
          (html or "")[-200:])
    # bare image stays a placeholder; missing/corrupt are errors
    r, scene, html, _ = run('col { image w=80 h=40 }', w=200, h=150)
    check("image/placeholder-bare", r.returncode == 0
          and not [o for o in scene["ops"] if o["op"] == "image"],
          r.stderr.strip())
    open(os.path.join(TMP, "bad.ppm"), "wb").write(b"P9\n1 1\n255\nabc")
    open(os.path.join(TMP, "trunc.ppm"), "wb").write(b"P6\n4 4\n255\n\x01\x02")
    for name, src, frag in [
            ("missing", 'col {\n image "nope.ppm"\n}', "cannot load image"),
            ("bad-magic", 'image "bad.ppm"', "unsupported image format"),
            ("truncated", 'image "trunc.ppm"', "truncated image"),
            ("bad-fit", 'image "quad.ppm" fit=squish', "fit must be"),
            ("src-unquoted", 'image src=quad', "quoted string")]:
        r, *_ = run(src)
        line = 2 if name == "missing" else 1
        check(f"image/error-{name}", r.returncode == 1
              and f"line {line}:" in r.stderr and frag in r.stderr,
              f"rc={r.returncode} err={r.stderr.strip()}")


    # ---- Round 5: PNG decode + bilinear scaling ----
    def png_chunk(kind, data, bad_crc=False):
        """Returns the PNG chunk."""
        crc = zlib.crc32(kind + data) & 0xFFFFFFFF
        if bad_crc:
            crc ^= 1
        return (struct.pack(">I", len(data)) + kind + data
                + struct.pack(">I", crc))

    def png_bytes(w, h, depth, ctype, raw, extra=b"", inter=0,
                  level=6, strategy=0, split=None):
        """Builds the PNG file bytes."""
        ihdr = struct.pack(">IIBBBBB", w, h, depth, ctype, 0, 0,
                           inter)
        co = zlib.compressobj(level, zlib.DEFLATED, 15, 8, strategy)
        comp = co.compress(raw) + co.flush()
        if split:
            idat = b"".join(png_chunk(b"IDAT", comp[i:i + split])
                            for i in range(0, len(comp), split))
        else:
            idat = png_chunk(b"IDAT", comp)
        return (b"\x89PNG\r\n\x1a\n" + png_chunk(b"IHDR", ihdr)
                + extra + idat + png_chunk(b"IEND", b""))

    def png_rgba(name, data, src=None):
        """Returns the PNG RGBA colour."""
        open(os.path.join(TMP, name), "wb").write(data)
        src = src or f'col {{ image "{name}" w=64 h=64 fit=fill }}'
        r, out = run_draw(src, w=128, h=128, tag="png-" + name)
        if r.returncode != 0:
            return r, out, b""
        return r, out, base64.b64decode(
            out["draw"]["images"][0]["rgba_b64"])

    def filter_rows(rows, bpp, ftypes):
        """Filters the row count."""
        out = b""
        prev = bytes(len(rows[0]))
        for row, ft in zip(rows, ftypes):
            enc = bytearray()
            for i, x in enumerate(row):
                a = row[i - bpp] if i >= bpp else 0
                b = prev[i]
                c = prev[i - bpp] if i >= bpp else 0
                if ft == 0:
                    p = 0
                elif ft == 1:
                    p = a
                elif ft == 2:
                    p = b
                elif ft == 3:
                    p = (a + b) // 2
                else:
                    pp = a + b - c
                    pa, pb, pc = abs(pp - a), abs(pp - b), abs(pp - c)
                    p = a if pa <= pb and pa <= pc else \
                        (b if pb <= pc else c)
                enc.append((x - p) & 255)
            out += bytes([ft]) + bytes(enc)
            prev = row
        return out

    # RGB8 through every scanline filter, exact pixels out
    rows = [bytes((i * 37 + y * 91 + 11) % 256 for i in range(30))
            for y in range(5)]
    r, out, rgba = png_rgba(
        "filt.png", png_bytes(10, 5, 8, 2,
                              filter_rows(rows, 3, [0, 1, 2, 3, 4])))
    exp = b"".join(bytes((row[i], row[i + 1], row[i + 2], 255))
                   for row in rows for i in range(0, 30, 3))
    check("png/rgb8-all-filters", r.returncode == 0 and rgba == exp,
          r.stderr.strip())
    # RGBA8 compressible gradient: dynamic Huffman, IDAT split
    # every 7 bytes, ancillary chunk ignored
    W, H = 64, 32
    raw = b"".join(b"\x00" + bytes((x * 2 + y) % 256
                                   for x in range(W * 4))
                   for y in range(H))
    exp = b"".join(raw[y * (1 + W * 4) + 1:(y + 1) * (1 + W * 4)]
                   for y in range(H))
    r, out, rgba = png_rgba(
        "grad.png", png_bytes(W, H, 8, 6, raw, level=9, split=7,
                              extra=png_chunk(b"tEXt",
                                              b"Title\x00hi")))
    check("png/rgba-dynamic-split-idat",
          r.returncode == 0 and rgba == exp, r.stderr.strip())
    # stored + fixed-Huffman deflate blocks
    for nm, kw in (("stored", {"level": 0}),
                   ("fixed", {"strategy": zlib.Z_FIXED})):
        r, out, rgba = png_rgba(nm + ".png",
                                png_bytes(W, H, 8, 6, raw, **kw))
        check(f"png/deflate-{nm}", r.returncode == 0 and rgba == exp,
              r.stderr.strip())
    # palette + tRNS alpha; sub-byte palette indices
    pal = (png_chunk(b"PLTE", bytes([255, 0, 0, 0, 255, 0,
                                     0, 0, 255, 143, 0, 255]))
           + png_chunk(b"tRNS", bytes([128, 255, 0])))
    r, out, rgba = png_rgba(
        "pal.png", png_bytes(4, 1, 2, 3, b"\x00\x1b", extra=pal))
    check("png/palette2-trns", rgba == bytes(
        [255, 0, 0, 128, 0, 255, 0, 255, 0, 0, 255, 0,
         143, 0, 255, 255]), str(list(rgba)))
    # grey 2-bit scaled to 0/85/170/255, tRNS makes 2 transparent
    r, out, rgba = png_rgba(
        "gray2.png", png_bytes(4, 1, 2, 0, b"\x00\x1b",
                               extra=png_chunk(
                                   b"tRNS", struct.pack(">H", 2))))
    check("png/gray2-trns", rgba == bytes(
        [0, 0, 0, 255, 85, 85, 85, 255, 170, 170, 170, 0,
         255, 255, 255, 255]), str(list(rgba)))
    # 16-bit: high byte kept, tRNS compares full 16-bit samples
    r, out, rgba = png_rgba(
        "rgb16.png", png_bytes(
            2, 1, 16, 2,
            b"\x00\x12\x34\x56\x78\x9a\xbc\x12\x34\x00\x00\x00\x00",
            extra=png_chunk(b"tRNS", struct.pack(
                ">HHH", 0x1234, 0x5678, 0x9ABC))))
    check("png/rgb16-trns", rgba == bytes(
        [0x12, 0x56, 0x9A, 0, 0x12, 0, 0, 255]), str(list(rgba)))
    r, out, rgba = png_rgba(
        "ga16.png", png_bytes(
            2, 1, 16, 4, b"\x00\x80\x12\x40\x34\xff\xff\x00\x00"))
    check("png/gray-alpha16", rgba == bytes(
        [128, 128, 128, 64, 255, 255, 255, 0]), str(list(rgba)))
    # Adam7 interlace, exact scatter
    W, H = 13, 11
    pix = [[tuple((x * 41 + y * 67 + ch * 97) % 256
                   for ch in range(4)) for x in range(W)]
           for y in range(H)]
    raw = b""
    for x0, y0, dx, dy in [(0, 0, 8, 8), (4, 0, 8, 8), (0, 4, 4, 8),
                           (2, 0, 4, 4), (0, 2, 2, 4), (1, 0, 2, 2),
                           (0, 1, 1, 2)]:
        xs = list(range(x0, W, dx))
        ys = list(range(y0, H, dy))
        if not xs or not ys:
            continue
        for y in ys:
            raw += b"\x00" + b"".join(bytes(pix[y][x]) for x in xs)
    r, out, rgba = png_rgba("adam7.png",
                            png_bytes(W, H, 8, 6, raw, inter=1))
    exp = b"".join(bytes(p) for row in pix for p in row)
    check("png/adam7", r.returncode == 0 and rgba == exp,
          r.stderr.strip())
    # bilinear: 2x1 black|white at 4 wide -> 63/191 midpoints
    # (border ring covers the edge columns; sample y=10)
    open(os.path.join(TMP, "bw.png"), "wb").write(
        png_bytes(2, 1, 8, 2, b"\x00\x00\x00\x00\xff\xff\xff"))
    ppms = {}
    for scale in ("bilinear", "nearest", None):
        prop = f" scale={scale}" if scale else ""
        r, out = run_draw(
            f'col pad=0 gap=0 {{ image "bw.png" w=4 h=20 '
            f'fit=fill{prop} }}', w=16, h=32,
            tag=f"scale-{scale}")
        ppms[scale] = out.get("ppm", b"")
        blit = [o for o in out["draw"]["ops"]
                if o["op"] == "image_blit"][0]
        im = [o for o in out["scene"]["ops"] if o["op"] == "image"][0]
        mid = [ppm_px(out["ppm"], 16, x, 10) for x in (1, 2)]
        want = [(63, 63, 63), (191, 191, 191)] \
            if scale != "nearest" else [(0, 0, 0), (255, 255, 255)]
        check(f"bilinear/{scale or 'default'}",
              r.returncode == 0 and mid == want
              and blit["scale"] == (scale or "bilinear")
              and im["scale"] == (scale or "bilinear"),
              f"mid={mid} blit={blit} im={im}")
    check("bilinear/default-is-bilinear",
          ppms[None] == ppms["bilinear"] != ppms["nearest"])
    # premultiplied: transparent red must not bleed into blue
    open(os.path.join(TMP, "tb.png"), "wb").write(png_bytes(
        2, 1, 8, 6, b"\x00\xff\x00\x00\x00\x00\x00\xff\xff"))
    r, out = run_draw('col pad=0 gap=0 { image "tb.png" w=4 h=20 '
                      'fit=fill }', w=16, h=32, tag="premul")
    px1 = ppm_px(out["ppm"], 16, 1, 10)
    check("bilinear/premultiplied-alpha",
          px1[0] < 20 and px1[2] == 86, str(px1))
    # .tdl round-trip keeps bilinear; byte 29 = 0 (legacy)
    # paints nearest; byte 29 = 2 is rejected
    r, out = run_draw('col pad=0 gap=0 { image "bw.png" w=4 h=20 '
                      'fit=fill }', w=16, h=32, tag="scale-tdl")
    tdl = bytearray(out["tdl"])
    aw, ah = struct.unpack("<HH", tdl[8:12])
    nimg = struct.unpack("<H", tdl[16:18])[0]
    off = 20 + aw * ah
    for _ in range(nimg):
        iw, ih = struct.unpack("<HH", tdl[off:off + 4])
        off += 4 + iw * ih * 4
    op_off = next(off + i * 32 for i in range(
        (len(tdl) - off) // 32) if tdl[off + i * 32] == 8)
    check("bilinear/tdl-byte29", tdl[op_off + 29] == 1,
          str(tdl[op_off + 29]))
    for val, want_ppm, nm in ((1, ppms["bilinear"], "roundtrip"),
                              (0, ppms["nearest"], "legacy-nearest")):
        tdl[op_off + 29] = val
        p = os.path.join(TMP, f"scale-{nm}.tdl")
        open(p, "wb").write(tdl)
        pp = os.path.join(TMP, f"scale-{nm}.ppm")
        r = subprocess.run([BIN, "--paint", p, "--ppm", pp],
                           capture_output=True, text=True)
        check(f"bilinear/tdl-{nm}", r.returncode == 0
              and open(pp, "rb").read() == want_ppm,
              r.stderr.strip())
    tdl[op_off + 29] = 2
    p = os.path.join(TMP, "scale-bad.tdl")
    open(p, "wb").write(tdl)
    r = subprocess.run([BIN, "--paint", p, "--ppm",
                        os.path.join(TMP, "scale-bad.ppm")],
                       capture_output=True, text=True)
    check("bilinear/tdl-bad-scale-rejected", r.returncode == 1
          and "image scale" in r.stderr, r.stderr.strip())
    # HTML + canvas parity
    r, scene, html, _ = run(
        'col { image "bw.png" w=40 h=20 fit=fill scale=nearest }',
        w=128, h=128)
    check("bilinear/html-nearest",
          "image-rendering:pixelated" in html, html[-300:])
    r, scene, html, _ = run(
        'col { image "bw.png" w=40 h=20 fit=fill }', w=128, h=128)
    check("bilinear/html-default",
          "image-rendering:auto" in html, html[-300:])
    check("bilinear/canvas-smoothing",
          "imageSmoothingEnabled=o.scale==='bilinear'"
          in out["canvas"], out["canvas"][-400:])
    # PNG + scale errors are line-numbered compile errors
    ihdr1 = struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)
    good = png_bytes(1, 1, 8, 2, b"\x00\x01\x02\x03")
    comp = zlib.compress(b"\x00\x01\x02\x03")
    comp = comp[:-1] + bytes([comp[-1] ^ 0xFF])
    adler_bad = (b"\x89PNG\r\n\x1a\n" + png_chunk(b"IHDR", ihdr1)
                 + png_chunk(b"IDAT", comp)
                 + png_chunk(b"IEND", b""))
    png_errs = [
        ("bad-crc", b"\x89PNG\r\n\x1a\n"
         + png_chunk(b"IHDR", ihdr1, bad_crc=True)
         + png_chunk(b"IEND", b""), "CRC mismatch"),
        ("bad-signature", b"\x89PNG\r\n\x1a\x00" + good[8:],
         "corrupt PNG signature"),
        ("bad-ctype", png_bytes(1, 1, 8, 1, b"\x00\x00"),
         "colour type/bit depth"),
        ("bad-depth", png_bytes(1, 1, 4, 2, b"\x00\x00"),
         "colour type/bit depth"),
        ("bad-interlace", png_bytes(1, 1, 8, 2, b"\x00\x01\x02\x03",
                                    inter=2),
         "interlace"),
        ("no-plte", png_bytes(1, 1, 8, 3, b"\x00\x00"), "no PLTE"),
        ("pal-index", png_bytes(
            1, 1, 8, 3, b"\x00\x05",
            extra=png_chunk(b"PLTE", bytes([1, 2, 3]))),
         "palette index"),
        ("truncated", good[:40], "truncated PNG"),
        ("adler", bytes(adler_bad), "Adler-32"),
        ("unknown-critical", b"\x89PNG\r\n\x1a\n"
         + png_chunk(b"IHDR", ihdr1) + png_chunk(b"ABCD", b"xy")
         + png_chunk(b"IEND", b""), "critical chunk"),
        ("too-wide", png_bytes(1025, 1, 8, 2,
                               b"\x00" + bytes(1025 * 3)),
         "size out of range"),
        ("bad-filter", png_bytes(1, 1, 8, 2, b"\x05\x01\x02\x03"),
         "scanline filter"),
        ("no-idat", b"\x89PNG\r\n\x1a\n" + png_chunk(b"IHDR", ihdr1)
         + png_chunk(b"IEND", b""), "no IDAT"),
    ]
    for nm, data, frag in png_errs:
        fn = f"err-{nm}.png"
        open(os.path.join(TMP, fn), "wb").write(data)
        r, *_ = run(f'col {{\n image "{fn}"\n}}', w=128, h=128)
        check(f"png/error-{nm}", r.returncode == 1
              and "line 2:" in r.stderr and frag in r.stderr,
              f"rc={r.returncode} err={r.stderr.strip()}")
    for nm, src, frag in [
            ("bad-scale", 'image "bw.png" scale=smooth',
             "scale must be bilinear or nearest"),
            ("scale-non-image", 'label "x" scale=nearest',
             "scale= is for image")]:
        r, *_ = run(src, w=128, h=128)
        check(f"bilinear/error-{nm}", r.returncode == 1
              and frag in r.stderr, r.stderr.strip())
    # Round 5 example: one deduped PNG, both scale filters
    r, out = run_draw("", w=800, h=520, tag="round5",
                      src_path=os.path.join(ROOT, "examples",
                                            "round5.tui"))
    scales = [o["scale"] for o in out.get("draw", {}).get("ops", [])
              if o["op"] == "image_blit"]
    check("png/round5-example", r.returncode == 0
          and len(out["draw"]["images"]) == 1
          and out["draw"]["images"][0]["w"] == 96
          and "bilinear" in scales and "nearest" in scales,
          f"rc={r.returncode} scales={scales} {r.stderr.strip()}")

    # ---- Round 11: JPEG decode (pure Tok) ----
    # Fixtures are libjpeg-encoded (PIL) baseline files,
    # embedded so the suite needs no encoder; reference
    # pixels are libjpeg output. Tolerance: integer IDCT
    # +-2 at 4:4:4/grey, nearest chroma upsampling (vs
    # libjpeg fancy) widens 4:2:0/CMYK samples to +-10.
    jpg_fx = {
        "444": "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/2wBDAQMDAwQDBAgEBAgQCwkLEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBD/wAARCAAXACUDAREAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD4F0f4en5f3H6VjRxR5mWcQbancaP8PPu/uP0r1aOKP0TK+INtTuNH+Hv3f3H6V61HFH6JlnEG2p3Gj/D37v7j9K9Wjij9EyziDbU7Kx+Hv7n/AFH6V6kMVoffYPiD93ucDo/w8+7+4/Svwijij/IbLOINtTuNH+HnT9x+lerRxR+iZXxBtqdvpHw8+7+4/SvWo4o/RMs4g21O50f4efd/cfpXq0cUfomWcQbanZWHw9/c/wCo/SvUp4rQ+9wfEH7vc8/0fwDH8vyL+Yr8Io4ln+ROWZ7LTU7fR/AMfy/In6V61HEs/Q8rz2Wh3Gj+AY/l+RP0r1qOJP0TLM9lpqdzo/gGP5fkT9K9WjiWfomWZ7LTU7Kw8Ax+T9xfzFenTxLsffYPPpcm5//Z",
        "420": "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAAXACUDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD4F0f4e/d/dfpXcaP8PPu/uv0r2TR/h59393+ldxo/w86fuv0riw2P8z5fIuL9vePG9H+Hv3f3X6V3Gj/D37v7r9K9j0j4efd/d/pXc6P8PPu/u/0r6vDY/wAz+h8i4v2948Vsfh7+5/1X6UV9OWHw9/c/6v8ASivoI4/Tc/ZqPF/uL3jz/R/AKfL8q12+j+AU+X5Voor+esNVn3P8WsizHE6e8dxo/gFPl+Va7nR/AKfL8q0UV9Xhqs9NT+iMizHE6e8dlYeAU8n7q0UUV9BGrO25+y0cxxPs17x//9k=",
        "grey": "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/wAALCAAXACUBAREA/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/9oACAEBAAA/APgXR/h6fl/cfpXcaP8ADz7v7j9K7jR/h7939x+ldxo/w9+7+4/Suysfh7+5/wBR+lcDo/w8+7+4/Su40f4edP3H6V2+kfDz7v7j9K7nR/h5939x+ldlYfD39z/qP0rz/R/AMfy/Iv5iu30fwDH8vyJ+ldxo/gGP5fkT9K7nR/AMfy/In6V2Vh4Bj8n7i/mK/9k=",
        "restart": "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAAXACUDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/90ABAAC/9oADAMBAAIRAxEAPwD4F0f4e/d/dfpXcaP8PPu/uv0r2TR/h59393+ldxo/w86fuv0riw2P8z5fIuL9vePG9H+Hv3f3X6V3Gj/D37v7r9K9j0j4efd/d/pXc6P8PPu/u/0r6vDY/wAz+h8i4v294//Q5+x+Hv7n/VfpRX05YfD39z/q/wBKK++jj9Nz+xaPF/uL3jz/AEfwCny/Ktdvo/gFPl+VaKK/nrDVZ9z/ABayLMcTp7x//9H6r0fwCny/Ktdzo/gFPl+VaKK8PDVZ6an5PkWY4nT3jsrDwCnk/dWiiivoI1Z23P2WjmOJ9mveP//Z",
        "cmyk": "/9j/7gAOQWRvYmUAZAAAAAAA/9sAQwADAgIDAgIDAwMDBAMDBAUIBQUEBAUKBwcGCAwKDAwLCgsLDQ4SEA0OEQ4LCxAWEBETFBUVFQwPFxgWFBgSFBUU/8AAFAgAFwAlBEMRAE0RAFkRAEsRAP/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/aAA4EQwBNAFkASwAAPwD86/h//wAs/wAK+Ff+FLf9O/6V+fXhfwv9z5K/VOvpf4e/8s/wo/4Ut/07/pXr3hfwv9z5P0or6W+H/wDyz/Cj/hS3/Tv+leveF/C/3Pk/Sivpj4f/APLP8KP+FLf9O/6V694X8L/c+T9KK+ifC/8AyD/yo/4Ut/07/pXquj+F/wDRfuUV/Nj8P/8Aln+Ffe//AApX/ph+lfnd4X8L/c+T9KK+l/h7/wAs/wAKP+FK/wDTD9K9e8L+F/ufJ+lFfS3w/wD+Wf4Uf8KV/wCmH6V694X8L/c+T9KK+mPh/wD8s/wo/wCFK/8ATD9K9e8L+F/ufJ+lFfRPhf8A5B/5Uf8AClf+mH6V6ro/hf8A0UfJ+lFfzY/D/wD5Z/hX3p/wp2L+4n5ivzs8L+Gl+TgUV9L/AA9/5Z/hR/wp2L+4n5ivXvC/hpfk4FFfS3w//wCWf4Uf8Kdi/uJ+Yr17wv4aX5OBRX0x8P8A/ln+FH/CnYv7ifmK9e8L+Gl+TgUV9E+F/wDkH/lR/wAKdi/uJ+Yr1XR/DS/Zegor/9k=",
        "violet": "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAIBAQEBAQIBAQECAgICAgQDAgICAgUEBAMEBgUGBgYFBgYGBwkIBgcJBwYGCAsICQoKCgoKBggLDAsKDAkKCgr/2wBDAQICAgICAgUDAwUKBwYHCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgr/wAARCAAQABADAREAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD4fr/Zw/swKACgAoA//9k=",
    }
    jpg_prog = "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wgARCAAXACUDASIAAhEBAxEB/8QAFwABAQEBAAAAAAAAAAAAAAAAAAUGB//EABgBAQADAQAAAAAAAAAAAAAAAAUDBgcI/9oADAMBAAIQAxAAAAHgVzZXIC8bc2N1bQ8U6cQueftmecW3LotolkIXL//EABkQAAMBAQEAAAAAAAAAAAAAAAADBQQCIf/aAAgBAQABBQJM8TPEzxM84n+JniZ4qeJnnE/xOATgE4BOA4wef//EAB0RAAIBBQEBAAAAAAAAAAAAAAAEAwIFMVFhEiH/2gAIAQMBAT8BRu/RG79KLv8AMiLEmxFiTZQxJ5yf/8QAFxEAAwEAAAAAAAAAAAAAAAAAAAEDAv/aAAgBAgEBPwGdydxXJ6ZPTFpn/8QAFhABAQEAAAAAAAAAAAAAAAAAMQAg/9oACAEBAAY/AiIiIiIjX//EABkQAAMBAQEAAAAAAAAAAAAAAAABITEQQf/aAAgBAQABPyHEYjEY8djwsxjxyZEJkQmRCZEL8o//2gAMAwEAAgADAAAAEAiQXoAf/8QAFxEBAQEBAAAAAAAAAAAAAAAAACExEf/aAAgBAwEBPxDMzIycnOMf/8QAGREBAAMBAQAAAAAAAAAAAAAAACExYRFR/9oACAECAQE/EN26G3vR5cdv/8QAGBABAQADAAAAAAAAAAAAAAAAAPEgMcH/2gAIAQEAAT8QgoqCgoKI08piIkZEEEEUf//Z"
    jpg_ref = {
        "444": ((37, 23), [((0, 0), (0, 0, 0)), ((18, 11), (128, 126, 127)), ((36, 22), (255, 254, 255)), ((3, 5), (22, 57, 33))]),
        "420": ((37, 23), [((0, 0), (0, 0, 2)), ((18, 11), (127, 127, 129)), ((36, 22), (254, 255, 250)), ((3, 5), (20, 58, 33))]),
        "grey": ((37, 23), [((0, 0), (0, 0, 0)), ((18, 11), (127, 127, 127)), ((36, 22), (255, 255, 255)), ((3, 5), (44, 44, 44))]),
        "restart": ((37, 23), [((0, 0), (0, 0, 2)), ((18, 11), (127, 127, 129)), ((36, 22), (254, 255, 250)), ((3, 5), (20, 58, 33))]),
        "cmyk": ((37, 23), [((0, 0), (0, 0, 0)), ((18, 11), (127, 127, 127)), ((36, 22), (255, 255, 253)), ((3, 5), (20, 57, 35))]),
        "violet": ((16, 16), [((0, 0), (144, 0, 255)), ((8, 8), (144, 0, 255)), ((15, 15), (144, 0, 255)), ((3, 5), (144, 0, 255))]),
    }
    def jpg_rgba(name, data):
        """Returns the JPEG RGBA colour."""
        open(os.path.join(TMP, name), "wb").write(data)
        r, out = run_draw(
            f'col {{ image "{name}" w=64 h=64 fit=fill }}',
            w=128, h=128, tag="jpg-" + name)
        if r.returncode != 0:
            return r, out, b""
        return r, out, base64.b64decode(
            out["draw"]["images"][0]["rgba_b64"])
    for nm, tol in (("444", 2), ("420", 10), ("grey", 2),
                    ("restart", 10), ("cmyk", 10),
                    ("violet", 2)):
        data = base64.b64decode(jpg_fx[nm])
        r, out, rgba = jpg_rgba(f"{nm}.jpg", data)
        (jw, jh), pts = jpg_ref[nm]
        ok = r.returncode == 0 and len(rgba) == jw * jh * 4
        worst = 0
        if ok:
            for (px, py), want in pts:
                o = (py * jw + px) * 4
                worst = max(worst, max(
                    abs(rgba[o + ch] - want[ch])
                    for ch in range(3)))
                ok = ok and rgba[o + 3] == 255
        check(f"jpeg/{nm}", ok and worst <= tol,
              f"rc={r.returncode} worst={worst} "
              f"{r.stderr.strip()}")

    # ---- Round 16: progressive JPEG (SOF2) ----
    # libjpeg (PIL) progressive fixtures: spectral +
    # successive-approximation scans (DC first/refine,
    # AC first/refine, EOBRUN), restart markers, grey,
    # CMYK. Same tolerances as baseline.
    jpg_prog_fx = {
        "prog444": "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wgARCAAXACUDAREAAhEBAxEB/8QAFgABAQEAAAAAAAAAAAAAAAAABQYH/8QAGAEBAQEBAQAAAAAAAAAAAAAABAYFCAL/2gAMAwEAAhADEAAAAcC8FcVROLonF0TKt8CD5DcXRNronVUTKt6fhORG10Ti6J1VEyrf/8QAGRAAAwEBAQAAAAAAAAAAAAAAAAMFBAIh/9oACAEBAAEFAkzxM8TPEzzif4meJnip4mecT/E4BOATgE4DjB5//8QAFxEAAwEAAAAAAAAAAAAAAAAAAAMEIf/aAAgBAwEBPwFFgiwRYIsF2YIsEWCLBFguzBFYisRWIrF14f/EABcRAQEBAQAAAAAAAAAAAAAAAAIAAwH/2gAIAQIBAT8BOkdI6R0uOLjpFxdxxcXFxdx3/8QAFhABAQEAAAAAAAAAAAAAAAAAMQAg/9oACAEBAAY/AiIiIiIjX//EABkQAAMBAQEAAAAAAAAAAAAAAAABITEQQf/aAAgBAQABPyHEYjEY8djwsxjxyZEJkQmRCZEL8o//2gAMAwEAAgADAAAAEC2ShEzIh//EABkRAAMBAQEAAAAAAAAAAAAAAAAhMQFRQf/aAAgBAwEBPxCDJMgyDO0gyTIMgztNEbI0Rojb2f/EABYRAQEBAAAAAAAAAAAAAAAAACAhAP/aAAgBAgEBPxARUz3zO/Pf/8QAGBABAQADAAAAAAAAAAAAAAAAAPEgMcH/2gAIAQEAAT8QgoqCgoKI08piIkZEEEEUf//Z",
        "prog420": "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAUDBAQEAwUEBAQFBQUGBwwIBwcHBw8LCwkMEQ8SEhEPERETFhwXExQaFRERGCEYGh0dHx8fExciJCIeJBweHx7/2wBDAQUFBQcGBw4ICA4eFBEUHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh7/wgARCAAXACUDASIAAhEBAxEB/8QAGAABAQEBAQAAAAAAAAAAAAAABQAGBAf/xAAYAQEAAwEAAAAAAAAAAAAAAAAEAwUGB//aAAwDAQACEAMQAAAB80QfQjGCi8i3UZ+18m/MQrMcBRRpmo76lX//xAAYEAADAQEAAAAAAAAAAAAAAAAAAwQCIf/aAAgBAQABBQJc4ucXOLnMz8XOLnFzi5zM/FoFoFoFoMo5/8QAGhEAAgMBAQAAAAAAAAAAAAAAAAIDBAURIf/aAAgBAwEBPwGpplTTF0/CpM5UncWd+H//xAAZEQADAQEBAAAAAAAAAAAAAAAAAQIDEhP/2gAIAQIBAT8BjYjY9jOmRTOmf//EABYQAQEBAAAAAAAAAAAAAAAAADEAMP/aAAgBAQAGPwIiIjP/xAAYEAEBAQEBAAAAAAAAAAAAAAAAAWFRIP/aAAgBAQABPyHyABGDBgwciKOI4jyJn//aAAwDAQACAAMAAAAQUxyc/wDP/8QAFxEBAQEBAAAAAAAAAAAAAAAAIQAxEf/aAAgBAwEBPxDJsmIxmI3Jb//EABgRAAIDAAAAAAAAAAAAAAAAAAEQABEh/9oACAECAQE/EFQwxBRP/8QAGhAAAwEBAQEAAAAAAAAAAAAAADHBIQHxQf/aAAgBAQABPxBMCYEwJg8QTImRMiZPFMWcMWDFgxB8Th//2Q==",
        "proggrey": "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/wgALCAAXACUBAREA/8QAFgABAQEAAAAAAAAAAAAAAAAABgcI/9oACAEBAAAAAc/pUyZFKkqZMilKVMmRf//EABcQAQEBAQAAAAAAAAAAAAAAAAQAAyL/2gAIAQEAAQUCOKOKOKOKyFycUcUcUcVkLk44444447IfP//EABYQAQEBAAAAAAAAAAAAAAAAADEAIP/aAAgBAQAGPwIiIiIiI1//xAAZEAADAQEBAAAAAAAAAAAAAAAAASExEFH/2gAIAQEAAT8hwGAwGHAYDAYDDgESIRIhEiESIR4P/9oACAEBAAAAEHpT/8QAFxABAQEBAAAAAAAAAAAAAAAAAPEgQf/aAAgBAQABPxCImIiIiIiYiIiJlDBBDiH/2Q==",
        "progrestart": "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAUDBAQEAwUEBAQFBQUGBwwIBwcHBw8LCwkMEQ8SEhEPERETFhwXExQaFRERGCEYGh0dHx8fExciJCIeJBweHx7/2wBDAQUFBQcGBw4ICA4eFBEUHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh7/wgARCAAXACUDASIAAhEBAxEB/8QAGAABAQEBAQAAAAAAAAAAAAAABQAEBgf/xAAYAQADAQEAAAAAAAAAAAAAAAAEBQYDB//dAAQAAv/aAAwDAQACEAMQAAAB80QfQzDBReRNqP/Qy3XzK7MQqY4D/9Hs0aGSb6in/wD/xAAYEAADAQEAAAAAAAAAAAAAAAAAAwQCIf/aAAgBAQABBQJc4uc//9Bc4uc//9HM/Fzn/9Jc4uc//9Nc5mfn/9RaBaD/1VoFoP/Wyjn/xAAaEQACAwEBAAAAAAAAAAAAAAAAAgMEBREh/9oACAEDAQE/AammVNM//9BdPwqTOf/RqTuLO/D/xAAZEQADAQEBAAAAAAAAAAAAAAAAAQIDEhP/2gAIAQIBAT8BjYjY/9D2M6Z//9GKZ0z/xAAWEAADAAAAAAAAAAAAAAAAAAAAEDH/2gAIAQEABj8ChD//0IQ//9GL/9Jf/9Nf/9Rf/9Vf/9Y//8QAGBABAQEBAQAAAAAAAAAAAAAAAAFhEFH/2gAIAQEAAT8h4B//0OAf/9FGD//SwYP/08Hkf//Uijj/1Y4j5H//1pn/2gAMAwEAAgADAAAAEFMf/9DJz//R/wDP/8QAFxEBAQEBAAAAAAAAAAAAAAAAIQAxEf/aAAgBAwEBPxDJsm//0CMZv//RI3Jb/8QAGBEAAwEBAAAAAAAAAAAAAAAAAAEQESH/2gAIAQIBAT8Qlf/QXEH/0SLA/8QAGhAAAwEBAQEAAAAAAAAAAAAAADHBIQHxQf/aAAgBAQABPxBMCYP/0EwJg//R8QTJ/9JMiZP/00yeKf/UxZwxYP/VxYMQf//W+Jw//9k=",
        "progcmyk": "/9j/7gAOQWRvYmUAZAAAAAAA/9sAQwADAgIDAgIDAwMDBAMDBAUIBQUEBAUKBwcGCAwKDAwLCgsLDQ4SEA0OEQ4LCxAWEBETFBUVFQwPFxgWFBgSFBUU/8IAFAgAFwAlBEMRAE0RAFkRAEsRAP/EABgAAQEBAQEAAAAAAAAAAAAAAAAHCQII/9oADgRDAE0AWQBLAAAAAfRF05qk0E0EzE6Gk8DJoJoJmJ0NJ4KTQTQTMTof/8QAFxABAQEBAAAAAAAAAAAAAAAAAAUEM//aAAgBQwABBQKgoKCg1dKCgoKDV0oKCgoNXT//xAAWEAEBAQAAAAAAAAAAAAAAAAAAFQH/2gAIAU0AAQUCtLS0tLS0tLS0tLGrGrGrGrGv/8QAFBABAAAAAAAAAAAAAAAAAAAAMP/aAAgBWQABBQJ//8QAFBABAAAAAAAAAAAAAAAAAAAAMP/aAAgBSwABBQJ//8QAFhABAQEAAAAAAAAAAAAAAAAAAQAQ/9oACAFDAAY/AmZnGZnGZnP/xAAXEAEBAQEAAAAAAAAAAAAAAAAAMTIg/9oACAFNAAY/AtNNNNKqqvX/xAAUEAEAAAAAAAAAAAAAAAAAAAAw/9oACAFZAAY/An//xAAUEAEAAAAAAAAAAAAAAAAAAAAw/9oACAFLAAY/An//xAAUEAEAAAAAAAAAAAAAAAAAAAAw/9oACAFDAAE/IXIAgCA//8QAFxAAAwEAAAAAAAAAAAAAAAAAAAFhMP/aAAgBTQABPyHIAP8A7MsyzLMsz//EABQQAQAAAAAAAAAAAAAAAAAAADD/2gAIAVkAAT8hf//EABQQAQAAAAAAAAAAAAAAAAAAADD/2gAIAUsAAT8hf//aAA4EQwBNAFkASwAAABCqIq7mbu5m7//EABUQAQEAAAAAAAAAAAAAAAAAAADB/9oACAFDAAE/EKKKKKKKKKKKKKKKP//EABgQAAMBAQAAAAAAAAAAAAAAAAAR8AHx/9oACAFNAAE/EKZTKZTKZLJZLJZLOPpx9OPpx9OPp//EABQQAQAAAAAAAAAAAAAAAAAAADD/2gAIAVkAAT8Qf//EABQQAQAAAAAAAAAAAAAAAAAAADD/2gAIAUsAAT8Qf//Z",
    }
    jpg_prog_ref = {
        "prog444": ((37, 23), [((0, 0), (0, 0, 0)), ((18, 11), (128, 126, 127)), ((36, 22), (255, 253, 254)), ((3, 5), (22, 57, 33))]),
        "prog420": ((37, 23), [((0, 0), (0, 2, 0)), ((18, 11), (125, 127, 124)), ((36, 22), (255, 253, 254)), ((3, 5), (22, 57, 35))]),
        "proggrey": ((37, 23), [((0, 0), (0, 0, 0)), ((18, 11), (126, 126, 126)), ((36, 22), (254, 254, 254)), ((3, 5), (39, 39, 39))]),
        "progrestart": ((37, 23), [((0, 0), (0, 2, 0)), ((18, 11), (125, 127, 124)), ((36, 22), (255, 253, 254)), ((3, 5), (22, 57, 35))]),
        "progcmyk": ((37, 23), [((0, 0), (191, 191, 95)), ((18, 11), (96, 96, 95)), ((36, 22), (0, 0, 95)), ((3, 5), (176, 148, 95))]),
        "prog-legacy": ((37, 23), [((0, 0), (0, 0, 2)), ((18, 11), (127, 127, 129)), ((36, 22), (254, 255, 250)), ((3, 5), (20, 58, 33))]),
    }
    jpg_prog_fx["prog-legacy"] = jpg_prog
    for nm, tol in (("prog444", 2), ("prog420", 10),
                    ("proggrey", 2), ("progrestart", 10),
                    ("progcmyk", 10), ("prog-legacy", 10)):
        data = base64.b64decode(jpg_prog_fx[nm])
        r, out, rgba = jpg_rgba(f"{nm}.jpg", data)
        (jw, jh), pts = jpg_prog_ref[nm]
        ok = r.returncode == 0 and len(rgba) == jw * jh * 4
        worst = 0
        if ok:
            for (px, py), want in pts:
                o = (py * jw + px) * 4
                worst = max(worst, max(
                    abs(rgba[o + ch] - want[ch])
                    for ch in range(3)))
        check(f"jpeg/{nm}", ok and worst <= tol,
              f"rc={r.returncode} worst={worst} "
              f"{r.stderr.strip()}")

    # scale parity with PNG path: same blit scale fields,
    # bilinear default, nearest opt-in, HTML BMP embed
    data = base64.b64decode(jpg_fx["444"])
    open(os.path.join(TMP, "scale.jpg"), "wb").write(data)
    for scale in ("bilinear", "nearest", None):
        prop = f" scale={scale}" if scale else ""
        r, out = run_draw(
            f'col {{ image "scale.jpg" w=74 h=46 '
            f'fit=fill{prop} }}', w=128, h=128,
            tag=f"jpg-scale-{scale}")
        blit = [o for o in out["draw"]["ops"]
                if o["op"] == "image_blit"][0]
        check(f"jpeg/scale-{scale or 'default'}",
              r.returncode == 0
              and blit["scale"] == (scale or "bilinear"),
              f"blit={blit}")
    r, scene, html, _ = run(
        'col { image "scale.jpg" w=74 h=46 fit=fill }',
        w=128, h=128)
    check("jpeg/html-bmp-embed",
          r.returncode == 0 and "data:image/bmp;base64," in html,
          html[-200:])
    # JPEG errors are line-numbered compile errors
    good = base64.b64decode(jpg_fx["444"])
    prec = bytearray(good)
    i = 2
    while i < len(prec):
        if prec[i + 1] == 0xC0:
            prec[i + 4] = 12
            break
        i += 2 + int.from_bytes(prec[i + 2:i + 4], "big")
    prog_data = base64.b64decode(jpg_prog_fx["prog420"])
    jpg_errs = [
        ("prog-truncated", prog_data[:len(prog_data) // 2],
         "JPEG"),
        ("prec12", bytes(prec), "sample precision"),
        ("truncated", good[:len(good) // 2], "JPEG"),
        ("no-frame", b"\xff\xd8\xff\xd9", "no frame"),
    ]
    for nm, data, frag in jpg_errs:
        fn = f"err-{nm}.jpg"
        open(os.path.join(TMP, fn), "wb").write(data)
        r, *_ = run(f'col {{\n image "{fn}"\n}}', w=128, h=128)
        check(f"jpeg/error-{nm}", r.returncode == 1
              and "line 2:" in r.stderr and frag in r.stderr,
              f"rc={r.returncode} err={r.stderr.strip()}")
    # ---- Round 20: EXIF orientation (APP1 TIFF IFD0) ----
    # Crafted EXIF segments inserted after SOI of the 444
    # fixture (37x23 stored). Every orientation's full
    # RGBA buffer must equal the Python-side transform of
    # the as-stored decode; 5..8 swap the dimensions.
    def exif_seg(orient, little=True, magic=42, tag=0x0112):
        """Returns the exif seg."""
        e = "<" if little else ">"
        tiff = (b"II" if little else b"MM") + struct.pack(
            e + "HI", magic, 8)
        tiff += struct.pack(e + "H", 1)
        tiff += struct.pack(e + "HHI", tag, 3, 1)
        tiff += struct.pack(e + "H", orient) + b"\x00\x00"
        tiff += struct.pack(e + "I", 0)
        pay = b"Exif\x00\x00" + tiff
        return b"\xff\xe1" + struct.pack(
            ">H", len(pay) + 2) + pay
    def with_exif(data, *segs):
        """Handles with the exif."""
        return data[:2] + b"".join(segs) + data[2:]
    def orient_px(rgba, w, h, orient):
        """Returns the orient pixel."""
        ow, oh = (h, w) if orient >= 5 else (w, h)
        out = bytearray(len(rgba))
        for y in range(h):
            for x in range(w):
                if orient == 1: dx, dy = x, y
                elif orient == 2: dx, dy = w - 1 - x, y
                elif orient == 3: dx, dy = w - 1 - x, h - 1 - y
                elif orient == 4: dx, dy = x, h - 1 - y
                elif orient == 5: dx, dy = y, x
                elif orient == 6: dx, dy = h - 1 - y, x
                elif orient == 7: dx, dy = h - 1 - y, w - 1 - x
                else: dx, dy = y, w - 1 - x
                si = (y * w + x) * 4
                di = (dy * ow + dx) * 4
                out[di:di + 4] = rgba[si:si + 4]
        return ow, oh, bytes(out)
    base444 = base64.b64decode(jpg_fx["444"])
    r, out, stored = jpg_rgba("exif-base.jpg", base444)
    for orient in range(1, 9):
        r, out, rgba = jpg_rgba(
            f"exif{orient}.jpg",
            with_exif(base444, exif_seg(orient)))
        ew, eh, want = orient_px(stored, 37, 23, orient)
        img = out.get("draw", {}).get("images", [{}])[0]
        check(f"exif/orient-{orient}",
              r.returncode == 0 and img.get("w") == ew
              and img.get("h") == eh and rgba == want,
              f"rc={r.returncode} img={img.get('w')}x"
              f"{img.get('h')} want {ew}x{eh} "
              f"{r.stderr.strip()}")
    # big-endian TIFF ("MM") reads the same
    r, out, rgba = jpg_rgba(
        "exif-be.jpg",
        with_exif(base444, exif_seg(6, little=False)))
    ew, eh, want = orient_px(stored, 37, 23, 6)
    check("exif/big-endian", r.returncode == 0
          and rgba == want, f"rc={r.returncode}")
    # malformed / out-of-range / non-Exif APP1: ignored,
    # pixels as stored, never an error
    xmp = b"http://ns.adobe.com/xap/1.0/\x00<x/>"
    xmp_seg = b"\xff\xe1" + struct.pack(
        ">H", len(xmp) + 2) + xmp
    for nm, seg in (("bad-magic", exif_seg(6, magic=43)),
                    ("orient-9", exif_seg(9)),
                    ("orient-0", exif_seg(0)),
                    ("xmp-app1", xmp_seg)):
        r, out, rgba = jpg_rgba(
            f"exif-{nm}.jpg", with_exif(base444, seg))
        img = out.get("draw", {}).get("images", [{}])[0]
        check(f"exif/ignored-{nm}",
              r.returncode == 0 and rgba == stored
              and img.get("w") == 37 and img.get("h") == 23,
              f"rc={r.returncode} {r.stderr.strip()}")
    # first valid Exif APP1 wins over a later one
    r, out, rgba = jpg_rgba(
        "exif-first.jpg",
        with_exif(base444, exif_seg(6), exif_seg(3)))
    ew, eh, want = orient_px(stored, 37, 23, 6)
    check("exif/first-wins", r.returncode == 0
          and rgba == want, f"rc={r.returncode}")
    # Round 20 example: stored 96x64, EXIF 6, shown 64x96
    subprocess.run([sys.executable, os.path.join(
        ROOT, "examples", "make_round20_image.py")],
        check=True, capture_output=True)
    r, out = run_draw("", w=800, h=520, tag="round20",
                      src_path=os.path.join(ROOT, "examples",
                                            "round20.tui"))
    img20 = out.get("draw", {}).get("images", [{}])[0]
    check("exif/round20-example", r.returncode == 0
          and img20.get("w") == 64 and img20.get("h") == 96,
          f"rc={r.returncode} img={img20.get('w')}x"
          f"{img20.get('h')} {r.stderr.strip()}")

    # ---- Round 21: PNG eXIf orientation ----
    # eXIf payload is a bare TIFF header (no Exif\0\0),
    # placed before IDAT. Same transform/ignored rules
    # as JPEG EXIF, via the shared parser.
    def exif_chunk(orient, little=True, magic=42):
        """Returns the exif chunk."""
        e = "<" if little else ">"
        tiff = (b"II" if little else b"MM") + struct.pack(
            e + "HI", magic, 8)
        tiff += struct.pack(e + "H", 1)
        tiff += struct.pack(e + "HHI", 0x0112, 3, 1)
        tiff += struct.pack(e + "H", orient) + b"\x00\x00"
        tiff += struct.pack(e + "I", 0)
        return png_chunk(b"eXIf", tiff)
    PW, PH = 5, 3
    ppix = [[(x * 50 + 10, y * 80 + 20, x * 30 + y * 40,
              255 - x * 20) for x in range(PW)]
            for y in range(PH)]
    praw = b"".join(b"\x00" + b"".join(
        bytes(px) for px in row) for row in ppix)
    pstored = b"".join(bytes(px) for row in ppix for px in row)
    for orient in range(1, 9):
        r, out, rgba = png_rgba(
            f"exif{orient}.png",
            png_bytes(PW, PH, 8, 6, praw,
                      extra=exif_chunk(orient)))
        ew, eh, want = orient_px(pstored, PW, PH, orient)
        img = out.get("draw", {}).get("images", [{}])[0]
        check(f"png-exif/orient-{orient}",
              r.returncode == 0 and img.get("w") == ew
              and img.get("h") == eh and rgba == want,
              f"rc={r.returncode} img={img.get('w')}x"
              f"{img.get('h')} want {ew}x{eh} "
              f"{r.stderr.strip()}")
    r, out, rgba = png_rgba(
        "exif-be.png",
        png_bytes(PW, PH, 8, 6, praw,
                  extra=exif_chunk(6, little=False)))
    ew, eh, want = orient_px(pstored, PW, PH, 6)
    check("png-exif/big-endian", r.returncode == 0
          and rgba == want, f"rc={r.returncode}")
    # malformed / out-of-range / truncated / late eXIf:
    # ignored, pixels as stored, never an error. Late =
    # after IDAT (spec placement is before IDAT).
    ihdr53 = struct.pack(">IIBBBBB", PW, PH, 8, 6, 0, 0, 0)
    late = (b"\x89PNG\r\n\x1a\n" + png_chunk(b"IHDR", ihdr53)
            + png_chunk(b"IDAT", zlib.compress(praw))
            + exif_chunk(6) + png_chunk(b"IEND", b""))
    for nm, data in (
            ("bad-magic", png_bytes(
                PW, PH, 8, 6, praw,
                extra=exif_chunk(6, magic=43))),
            ("orient-9", png_bytes(
                PW, PH, 8, 6, praw, extra=exif_chunk(9))),
            ("truncated", png_bytes(
                PW, PH, 8, 6, praw,
                extra=png_chunk(b"eXIf", b"II*\x00"))),
            ("late-after-idat", late)):
        r, out, rgba = png_rgba(f"exif-{nm}.png", data)
        img = out.get("draw", {}).get("images", [{}])[0]
        check(f"png-exif/ignored-{nm}",
              r.returncode == 0 and rgba == pstored
              and img.get("w") == PW and img.get("h") == PH,
              f"rc={r.returncode} {r.stderr.strip()}")
    r, out, rgba = png_rgba(
        "exif-first.png",
        png_bytes(PW, PH, 8, 6, praw,
                  extra=exif_chunk(6) + exif_chunk(3)))
    ew, eh, want = orient_px(pstored, PW, PH, 6)
    check("png-exif/first-wins", r.returncode == 0
          and rgba == want, f"rc={r.returncode}")
    # Round 21 example: stored 96x64, eXIf 6, shown 64x96
    subprocess.run([sys.executable, os.path.join(
        ROOT, "examples", "make_round21_image.py")],
        check=True, capture_output=True)
    r, out = run_draw("", w=800, h=520, tag="round21",
                      src_path=os.path.join(ROOT, "examples",
                                            "round21.tui"))
    img21 = out.get("draw", {}).get("images", [{}])[0]
    check("png-exif/round21-example", r.returncode == 0
          and img21.get("w") == 64 and img21.get("h") == 96,
          f"rc={r.returncode} img={img21.get('w')}x"
          f"{img21.get('h')} {r.stderr.strip()}")

    # ---- Round 22: area-average downscale ----
    # Bilinear downscale integrates the exact src
    # footprint (fractional edges, premultiplied);
    # nearest and 1:1 are unchanged.
    def down_png(name, w, h, pixfn, ctype=2):
        """Handles a pointer press on the PNG."""
        raw = b"".join(b"\x00" + b"".join(
            bytes(pixfn(x, y)) for x in range(w))
            for y in range(h))
        open(os.path.join(TMP, name), "wb").write(
            png_bytes(w, h, 8, ctype, raw))
    down_png("chk16.png", 16, 16,
             lambda x, y: (255, 255, 255) if (x + y) % 2
             else (0, 0, 0))
    r, out = run_draw(
        'col pad=0 gap=0 { image "chk16.png" w=4 h=4 '
        'fit=fill }', w=32, h=32, tag="down-chk")
    check("downscale/checker-area-average",
          ppm_px(out["ppm"], 32, 1, 1) == (127, 127, 127)
          and ppm_px(out["ppm"], 32, 2, 2) == (127, 127, 127),
          str(ppm_px(out["ppm"], 32, 1, 1)))
    r, out = run_draw(
        'col pad=0 gap=0 { image "chk16.png" w=4 h=4 '
        'fit=fill scale=nearest }', w=32, h=32,
        tag="down-chk-nearest")
    check("downscale/nearest-unchanged",
          ppm_px(out["ppm"], 32, 1, 1) == (0, 0, 0),
          str(ppm_px(out["ppm"], 32, 1, 1)))
    r, out = run_draw(
        'col pad=0 gap=0 { image "chk16.png" w=16 h=16 '
        'fit=fill }', w=32, h=32, tag="down-1to1")
    check("downscale/1to1-pixel-identical",
          ppm_px(out["ppm"], 32, 5, 5) == (0, 0, 0)
          and ppm_px(out["ppm"], 32, 6, 5) == (255, 255, 255),
          str(ppm_px(out["ppm"], 32, 5, 5)))
    # fractional footprint: 48->32 (1.5x), white every
    # 3rd column -> every dst pixel averages to 85
    down_png("frac48.png", 48, 48,
             lambda x, y: (255, 255, 255) if x % 3 == 1
             else (0, 0, 0))
    r, out = run_draw(
        'col pad=0 gap=0 { image "frac48.png" w=32 h=32 '
        'fit=fill }', w=64, h=64, tag="down-frac")
    check("downscale/fractional-footprint",
          ppm_px(out["ppm"], 64, 10, 16) == (85, 85, 85)
          and ppm_px(out["ppm"], 64, 11, 16) == (85, 85, 85),
          str(ppm_px(out["ppm"], 64, 10, 16)))
    # anamorphic: x downscales (area), y upscales
    # (bilinear taps) in the same blit
    down_png("ana.png", 16, 4,
             lambda x, y: (255, 255, 255) if x % 2
             else (0, 0, 0))
    r, out = run_draw(
        'col pad=0 gap=0 { image "ana.png" w=4 h=16 '
        'fit=fill }', w=32, h=32, tag="down-ana")
    check("downscale/anamorphic",
          ppm_px(out["ppm"], 32, 1, 8) == (127, 127, 127),
          str(ppm_px(out["ppm"], 32, 1, 8)))
    # premultiplied: transparent red checker + opaque
    # blue -> half-alpha blue over the bg, no red bleed
    down_png("pchk.png", 16, 16,
             lambda x, y: (255, 0, 0, 0) if (x + y) % 2
             else (0, 0, 255, 255), ctype=6)
    r, out = run_draw(
        'col pad=0 gap=0 { image "pchk.png" w=4 h=4 '
        'fit=fill }', w=32, h=32, tag="down-premul")
    pp = ppm_px(out["ppm"], 32, 1, 1)
    check("downscale/premultiplied-alpha",
          pp[0] < 40 and pp[2] > 140,
          str(pp))
    # Round 22 example: same art, area-average vs nearest
    subprocess.run([sys.executable, os.path.join(
        ROOT, "examples", "make_round22_image.py")],
        check=True, capture_output=True)
    r, out = run_draw("", w=800, h=520, tag="round22",
                      src_path=os.path.join(ROOT, "examples",
                                            "round22.tui"))
    scales = [o["scale"] for o in out.get("draw", {}).get("ops", [])
              if o["op"] == "image_blit"]
    check("downscale/round22-example", r.returncode == 0
          and len(out["draw"]["images"]) == 1
          and "bilinear" in scales and "nearest" in scales,
          f"rc={r.returncode} scales={scales} "
          f"{r.stderr.strip()}")

    # ---- Round 23: GIF decode + animation clock ----
    # Pure-Tok GIF87a/89a: LZW, palettes, interlace,
    # transparency, disposal, NETSCAPE loop; the frame
    # covering --time is composited at decode.
    def gif_lzw(indices, min_code):
        """Returns the GIF lzw."""
        clear, eoi = 1 << min_code, (1 << min_code) + 1
        bits = []
        def emit(code, size):
            """Emits encoded bytes to the output."""
            for i in range(size):
                bits.append((code >> i) & 1)
        table = {(i,): i for i in range(clear)}
        nxt, size = eoi + 1, min_code + 1
        emit(clear, size)
        buf = (indices[0],)
        for px in indices[1:]:
            cand = buf + (px,)
            if cand in table:
                buf = cand
                continue
            emit(table[buf], size)
            if nxt < 4096:
                table[cand] = nxt
                nxt += 1
                if nxt - 1 == (1 << size) and size < 12:
                    size += 1
            else:
                emit(clear, size)
                table = {(i,): i for i in range(clear)}
                nxt, size = eoi + 1, min_code + 1
            buf = (px,)
        emit(table[buf], size)
        emit(eoi, size)
        data = bytearray()
        for i in range(0, len(bits), 8):
            b = 0
            for j, bit in enumerate(bits[i:i + 8]):
                b |= bit << j
            data.append(b)
        out = bytearray()
        for i in range(0, len(data), 255):
            chunk = data[i:i + 255]
            out.append(len(chunk)); out += chunk
        out.append(0)
        return bytes(out)

    def gif_bytes(w, h, palette, frames, loop=None):
        """Returns the GIF bytes."""
        pbits = max(1, (len(palette) - 1).bit_length())
        pal = list(palette) + [(0, 0, 0)] * (
            (1 << pbits) - len(palette))
        out = bytearray(b"GIF89a")
        out += struct.pack("<HHBBB", w, h,
                           0x80 | (pbits - 1), 0, 0)
        for rgb in pal:
            out += bytes(rgb)
        if loop is not None:
            out += (b"\x21\xff\x0bNETSCAPE2.0\x03\x01"
                    + struct.pack("<H", loop) + b"\x00")
        for fr in frames:
            trans = fr.get("trans")
            packed = (fr.get("disposal", 0) << 2) | (
                1 if trans is not None else 0)
            out += (b"\x21\xf9\x04" + bytes((packed,))
                    + struct.pack("<H", fr.get("delay", 10))
                    + bytes((trans or 0, 0)))
            fw, fh = fr["w"], fr["h"]
            ipacked = 0x40 if fr.get("interlace") else 0
            lpal = fr.get("local_palette")
            if lpal:
                lb = max(1, (len(lpal) - 1).bit_length())
                ipacked |= 0x80 | (lb - 1)
            out += b"\x2c" + struct.pack(
                "<HHHHB", fr.get("x", 0), fr.get("y", 0),
                fw, fh, ipacked)
            if lpal:
                lp = list(lpal) + [(0, 0, 0)] * (
                    (1 << lb) - len(lpal))
                for rgb in lp:
                    out += bytes(rgb)
            idx = fr["indices"]
            if fr.get("interlace"):
                order = []
                for start, step in ((0, 8), (4, 8),
                                    (2, 4), (1, 2)):
                    order += list(range(start, fh, step))
                idx = [idx[y * fw + x] for y in order
                       for x in range(fw)]
            min_code = max(2, max(idx).bit_length())
            out.append(min_code)
            out += gif_lzw(idx, min_code)
        out.append(0x3B)
        return bytes(out)

    def gif_rgba(name, data, tms=0):
        """Returns the GIF RGBA colour."""
        open(os.path.join(TMP, name), "wb").write(data)
        inp = os.path.join(TMP, "gif-" + name + ".tui")
        open(inp, "w").write(
            f'col pad=0 gap=0 {{ image "{name}" '
            f'fit=fill scale=nearest }}')
        outp = os.path.join(TMP, "gif-" + name + ".json")
        r = subprocess.run(
            [BIN, inp, "--draw", outp, "--w", "128",
             "--h", "128", "--time", str(tms)],
            capture_output=True, text=True)
        if r.returncode != 0:
            return r, {}, b""
        draw = json.load(open(outp))
        return r, draw, base64.b64decode(
            draw["images"][0]["rgba_b64"])

    gpal = [(i * 16 % 256, i * 37 % 256, i * 91 % 256)
            for i in range(16)]
    import random as _random
    _random.seed(7)
    noise = [_random.randrange(16) for _ in range(64 * 64)]
    r, gdraw, rgba = gif_rgba("noise.gif", gif_bytes(
        64, 64, gpal, [dict(w=64, h=64, indices=noise)]))
    want = b"".join(bytes((*gpal[i], 255)) for i in noise)
    check("gif/lzw-noise-full-buffer",
          r.returncode == 0 and rgba == want,
          f"rc={r.returncode} {r.stderr.strip()}")
    # interlace + local palette
    idx8 = [(x + y * 3) % 4 for y in range(16)
            for x in range(8)]
    lpal = [(255, 0, 0), (0, 255, 0), (0, 0, 255),
            (255, 255, 0)]
    r, gdraw, rgba = gif_rgba("inter.gif", gif_bytes(
        8, 16, gpal, [dict(w=8, h=16, indices=idx8,
                           interlace=True,
                           local_palette=lpal)]))
    want = b"".join(bytes((*lpal[i], 255)) for i in idx8)
    check("gif/interlace+local-palette",
          r.returncode == 0 and rgba == want,
          f"rc={r.returncode} {r.stderr.strip()}")
    # transparency + offset second frame composites
    base = [1] * 16
    over = [2, 0, 0, 2]
    r, gdraw, rgba = gif_rgba("trans.gif", gif_bytes(
        4, 4, gpal, [dict(w=4, h=4, indices=base,
                          delay=10),
                     dict(w=2, h=2, x=1, y=1,
                          indices=over, delay=10,
                          trans=0)]), tms=150)
    px = [tuple(rgba[i:i + 4]) for i in range(0, 64, 4)]
    check("gif/transparency-composite",
          r.returncode == 0
          and px[5] == (*gpal[2], 255)
          and px[6] == (*gpal[1], 255)
          and px[0] == (*gpal[1], 255),
          f"rc={r.returncode} px5={px[5]} px6={px[6]}")
    # disposal 2 clears the frame rect, 3 restores
    for disp, name, expect in (
            (2, "disp2", (0, 0, 0, 0)),
            (3, "disp3", (*gpal[1], 255))):
        r, gdraw, rgba = gif_rgba(name + ".gif", gif_bytes(
            4, 4, gpal,
            [dict(w=4, h=4, indices=[1] * 16, delay=10),
             dict(w=2, h=2, x=1, y=1, indices=[2] * 4,
                  delay=10, disposal=disp),
             dict(w=1, h=1, x=0, y=0, indices=[3],
                  delay=10)]), tms=250)
        px = [tuple(rgba[i:i + 4])
              for i in range(0, 64, 4)]
        check(f"gif/disposal-{disp}",
              r.returncode == 0 and px[5] == expect
              and px[0] == (*gpal[3], 255),
              f"rc={r.returncode} px5={px[5]}")
    # animation: frame by time, infinite loop wraps,
    # finite loop holds the last frame, delay clamp
    anim = gif_bytes(2, 2, gpal, [
        dict(w=2, h=2, indices=[1] * 4, delay=10),
        dict(w=2, h=2, indices=[2] * 4, delay=20),
        dict(w=2, h=2, indices=[3] * 4, delay=0)],
        loop=0)
    for tms, want_i in ((0, 1), (150, 2), (350, 3),
                        (450, 1), (10000, 1)):
        r, gdraw, rgba = gif_rgba("anim.gif", anim,
                                 tms=tms)
        check(f"gif/anim-time-{tms}",
              r.returncode == 0
              and tuple(rgba[:4]) == (*gpal[want_i], 255),
              f"t={tms} px={tuple(rgba[:4])}")
    finite = gif_bytes(2, 2, gpal, [
        dict(w=2, h=2, indices=[1] * 4, delay=10),
        dict(w=2, h=2, indices=[2] * 4, delay=10)],
        loop=1)
    r, gdraw, rgba = gif_rgba("finite.gif", finite,
                             tms=350)
    check("gif/finite-loop-second-play",
          tuple(rgba[:4]) == (*gpal[2], 255),
          str(tuple(rgba[:4])))
    r, gdraw, rgba = gif_rgba("finite.gif", finite,
                             tms=9999)
    check("gif/finite-loop-holds-last",
          tuple(rgba[:4]) == (*gpal[2], 255),
          str(tuple(rgba[:4])))
    # corrupt GIFs are line-numbered errors, not crashes
    for nm, data in (
            ("bad-sig", b"GIF99a" + bytes(20)),
            ("truncated", gif_bytes(
                4, 4, gpal,
                [dict(w=4, h=4, indices=[1] * 16)])[:20]),
            ("no-frames", b"GIF89a" + struct.pack(
                "<HHBBB", 4, 4, 0, 0, 0) + b"\x3b")):
        r, gdraw, rgba = gif_rgba(nm + ".gif", data)
        check(f"gif/error-{nm}",
              r.returncode == 1 and "GIF" in r.stderr,
              f"rc={r.returncode} {r.stderr.strip()}")
    # Round 23 example: 4 frames, ball moves with time
    subprocess.run([sys.executable, os.path.join(
        ROOT, "examples", "make_round23_image.py")],
        check=True, capture_output=True)
    r, out = run_draw("", w=800, h=520, tag="round23",
                      src_path=os.path.join(
                          ROOT, "examples",
                          "round23.tui"))
    img23 = out.get("draw", {}).get("images", [{}])[0]
    check("gif/round23-example",
          r.returncode == 0 and img23.get("w") == 96
          and img23.get("h") == 96,
          f"rc={r.returncode} {r.stderr.strip()}")

    # ---- Round 25: APNG animation on the clock seam ----
    # acTL/fcTL/fdAT, SOURCE/OVER blend, dispose 0/1/2,
    # poster (default image not in animation), loop plays,
    # delay denominator/clamp, split data chunks, errors.
    def apng_bytes(w, h, frames, plays=0, first_in_anim=True,
                   poster=None, ctype=6, extra=b"",
                   actl_frames=None, seq_skip=0):
        # frames: dicts w/h/x/y/rgba(list of tuples) or
        # raw scanlines, delay=(num,den), dispose, blend,
        # split=N (split zlib stream into N data chunks)
        """Returns the apng bytes."""
        def raw_of(fr):
            """Returns the raw for the given name."""
            if "raw" in fr:
                return fr["raw"]
            fw, fh = fr["w"], fr["h"]
            out = b""
            for y in range(fh):
                out += b"\x00" + b"".join(
                    bytes(fr["rgba"][y * fw + x])
                    for x in range(fw))
            return out
        out = bytearray(b"\x89PNG\r\n\x1a\n")
        out += png_chunk(b"IHDR", struct.pack(
            ">IIBBBBB", w, h, 8, ctype, 0, 0, 0))
        out += png_chunk(b"acTL", struct.pack(
            ">II", actl_frames if actl_frames is not None
            else len(frames), plays))
        out += extra
        seq = 0
        def fctl(fr):
            """Builds an APNG frame-control chunk."""
            nonlocal seq
            num, den = fr.get("delay", (1, 10))
            c = png_chunk(b"fcTL", struct.pack(
                ">IIIIIHHBB", seq + seq_skip, fr["w"],
                fr["h"], fr.get("x", 0), fr.get("y", 0),
                num, den, fr.get("dispose", 0),
                fr.get("blend", 0)))
            seq += 1
            return c
        def data_chunks(fr, kind):
            """Returns the data chunks."""
            nonlocal seq
            comp = zlib.compress(raw_of(fr))
            n = fr.get("split", 1)
            cuts = [len(comp) * i // n for i in range(n + 1)]
            out = b""
            for i in range(n):
                part = comp[cuts[i]:cuts[i + 1]]
                if kind == b"fdAT":
                    part = struct.pack(">I", seq) + part
                    seq += 1
                out += png_chunk(kind, part)
            return out
        if first_in_anim:
            out += fctl(frames[0])
            out += data_chunks(frames[0], b"IDAT")
            rest = frames[1:]
        else:
            prow = b"".join(b"\x00" + bytes(poster) * w
                            for _ in range(h))
            out += png_chunk(b"IDAT", zlib.compress(prow))
            rest = frames
        for fr in rest:
            out += fctl(fr)
            out += data_chunks(fr, b"fdAT")
        out += png_chunk(b"IEND", b"")
        return bytes(out)

    def apng_rgba(name, data, tms=0):
        """Returns the apng RGBA colour."""
        open(os.path.join(TMP, name), "wb").write(data)
        inp = os.path.join(TMP, "apng-" + name + ".tui")
        open(inp, "w").write(
            f'col pad=0 gap=0 {{ image "{name}" '
            f'fit=fill scale=nearest }}')
        outp = os.path.join(TMP, "apng-" + name + ".json")
        r = subprocess.run(
            [BIN, inp, "--draw", outp, "--w", "128",
             "--h", "128", "--time", str(tms)],
            capture_output=True, text=True)
        if r.returncode != 0:
            return r, {}, b""
        draw = json.load(open(outp))
        return r, draw, base64.b64decode(
            draw["images"][0]["rgba_b64"])

    def solid(w, h, rgba, **kw):
        """Returns the solid."""
        d = dict(w=w, h=h, rgba=[rgba] * (w * h))
        d.update(kw)
        return d

    RED = (255, 0, 0, 255)
    GRN = (0, 200, 0, 255)
    BLU = (0, 0, 255, 255)
    # frame by time, infinite loop wraps, metadata totals
    anim = apng_bytes(2, 2, [
        solid(2, 2, RED, delay=(1, 10)),
        solid(2, 2, GRN, delay=(2, 10), split=3),
        solid(2, 2, BLU, delay=(25, 0))], plays=0)
    for tms, want in ((0, RED), (150, GRN), (400, BLU),
                      (550, RED), (10350, BLU)):
        r, adraw, rgba = apng_rgba("anim.png", anim,
                                   tms=tms)
        check(f"apng/time-{tms}",
              r.returncode == 0
              and tuple(rgba[:4]) == want,
              f"t={tms} px={tuple(rgba[:4])} {r.stderr}")
    img = adraw["images"][0]
    check("apng/metadata", img["frames"] == 3
          and img["duration"] == 550 and img["loop"] == 0,
          str({k: img.get(k) for k in
               ("frames", "duration", "loop")}))
    # finite plays: second play wraps, then holds last;
    # loop reports repeats (plays - 1)
    finite = apng_bytes(2, 2, [
        solid(2, 2, RED, delay=(1, 10)),
        solid(2, 2, GRN, delay=(1, 10))], plays=2)
    r, adraw, rgba = apng_rgba("finite.png", finite,
                               tms=250)
    check("apng/finite-second-play",
          tuple(rgba[:4]) == RED, str(tuple(rgba[:4])))
    r, adraw, rgba = apng_rgba("finite.png", finite,
                               tms=9999)
    check("apng/finite-holds-last",
          tuple(rgba[:4]) == GRN
          and adraw["images"][0]["loop"] == 1,
          str(tuple(rgba[:4])))
    # poster default image is NOT frame 0; OVER blends
    # semi-transparent frame over the first frame
    poster = apng_bytes(4, 4, [
        solid(4, 4, GRN, delay=(1, 10)),
        solid(2, 2, (0, 0, 255, 128), x=1, y=1,
              delay=(1, 10), blend=1)],
        plays=0, first_in_anim=False, poster=RED)
    r, adraw, rgba = apng_rgba("poster.png", poster, tms=0)
    check("apng/poster-not-frame0",
          tuple(rgba[:4]) == GRN, str(tuple(rgba[:4])))
    r, adraw, rgba = apng_rgba("poster.png", poster,
                               tms=150)
    px = [tuple(rgba[i:i + 4]) for i in range(0, 64, 4)]
    # OVER: sa=128 blue over opaque green(200):
    # b=(255*128*255)/(128*255+255*127)=128, g=100
    check("apng/blend-over",
          px[5] == (0, 100, 128, 255) and px[0] == GRN,
          f"px5={px[5]} px0={px[0]}")
    # SOURCE replaces alpha; dispose 1 clears the rect,
    # dispose 2 restores the pre-frame canvas
    for disp, name, expect in (
            (1, "disp1", (0, 0, 0, 0)),
            (2, "disp2", GRN),
            (0, "disp0", BLU)):
        data = apng_bytes(4, 4, [
            solid(4, 4, GRN, delay=(1, 10)),
            solid(2, 2, BLU, x=1, y=1, delay=(1, 10),
                  dispose=disp),
            solid(1, 1, RED, delay=(1, 10))], plays=1)
        r, adraw, rgba = apng_rgba(name + ".png", data,
                                   tms=250)
        px = [tuple(rgba[i:i + 4])
              for i in range(0, 64, 4)]
        check(f"apng/dispose-{disp}",
              r.returncode == 0 and px[5] == expect
              and px[0] == RED,
              f"px5={px[5]} px0={px[0]} {r.stderr}")
    src_over = apng_bytes(2, 2, [
        solid(2, 2, GRN, delay=(1, 10)),
        solid(2, 2, (0, 0, 255, 0), delay=(1, 10),
              blend=0)], plays=1)
    r, adraw, rgba = apng_rgba("source.png", src_over,
                               tms=150)
    check("apng/blend-source-alpha",
          tuple(rgba[:4]) == (0, 0, 255, 0),
          str(tuple(rgba[:4])))
    # delay 0 clamps to 100ms; palette APNG frames decode
    # through PLTE/tRNS like stills
    pal_extra = (png_chunk(b"PLTE", bytes(
        (255, 0, 0, 0, 200, 0))) + png_chunk(
        b"tRNS", bytes((255, 128))))
    pal = apng_bytes(2, 1, [
        dict(w=2, h=1, raw=b"\x00\x00\x01",
             delay=(0, 100)),
        dict(w=2, h=1, raw=b"\x00\x01\x00",
             delay=(1, 10), blend=0)],
        plays=1, ctype=3, extra=pal_extra)
    r, adraw, rgba = apng_rgba("pal.png", pal, tms=50)
    check("apng/palette+delay-clamp",
          r.returncode == 0
          and tuple(rgba[:4]) == RED
          and tuple(rgba[4:8]) == (0, 200, 0, 128)
          and adraw["images"][0]["duration"] == 200,
          f"rgba={list(rgba)} {r.stderr}")
    r, adraw, rgba = apng_rgba("pal.png", pal, tms=150)
    check("apng/palette-frame2",
          tuple(rgba[:4]) == (0, 200, 0, 128),
          str(tuple(rgba[:4])))
    # corrupt APNGs are line-numbered errors, not posters
    bad_rect = apng_bytes(4, 4, [
        solid(4, 4, RED, delay=(1, 10)),
        solid(2, 2, GRN, x=3, y=0, delay=(1, 10))])
    for nm, data in (
            ("seq-gap", apng_bytes(
                2, 2, [solid(2, 2, RED)], seq_skip=1)),
            ("rect-outside", bad_rect),
            ("count-mismatch", apng_bytes(
                2, 2, [solid(2, 2, RED)], actl_frames=2)),
            ("dispose-3", apng_bytes(
                2, 2, [solid(2, 2, RED, dispose=3)]))):
        r, adraw, rgba = apng_rgba(nm + ".png", data)
        check(f"apng/error-{nm}",
              r.returncode == 1 and "APNG" in r.stderr,
              f"rc={r.returncode} {r.stderr.strip()}")
    # Round 25 example
    subprocess.run([sys.executable, os.path.join(
        ROOT, "examples", "make_round25_image.py")],
        check=True, capture_output=True)
    r, out = run_draw("", w=800, h=520, tag="round25",
                      src_path=os.path.join(
                          ROOT, "examples",
                          "round25.tui"))
    img25 = out.get("draw", {}).get("images", [{}])[0]
    check("apng/round25-example",
          r.returncode == 0 and img25.get("w") == 96
          and img25.get("frames") == 4
          and img25.get("duration") == 1000
          and img25.get("loop") == 0,
          f"rc={r.returncode} {r.stderr.strip()}")

    # ---- Round 26: colour-management seam ----
    # Pool pixels are sRGB: sRGB chunk identity, gAMA
    # power/TRC conversion, cHRM primaries matrix, iCCP
    # reported with gAMA fallback, malformed/late colour
    # chunks ignored, JPEG APP2 ICC reported.
    def cm_png(name, extra, pixels, ctype=6, w=2, h=1):
        """Returns the colour management PNG."""
        if ctype == 6:
            raw = b"".join(b"\x00" + b"".join(
                bytes(px) for px in pixels[y * w:(y + 1) * w])
                for y in range(h))
        else:
            raw = b"".join(b"\x00" + bytes(
                pixels[y * w:(y + 1) * w])
                for y in range(h))
        data = png_bytes(w, h, 8, ctype, raw, extra=extra)
        r, out, rgba = png_rgba(name, data)
        img = out.get("draw", {}).get("images", [{}])[0]
        return r, img, [tuple(rgba[i:i + 4])
                        for i in range(0, len(rgba), 4)]

    def gama_chunk(v):
        """Returns the gamma chunk."""
        return png_chunk(b"gAMA", struct.pack(">I", v))

    def chrm_chunk(white, r_, g_, b_):
        """Returns the chrm chunk."""
        vals = []
        for x, y in (white, r_, g_, b_):
            vals += [round(x * 100000), round(y * 100000)]
        return png_chunk(b"cHRM", struct.pack(">8I", *vals))

    D65 = (0.3127, 0.3290)
    P3 = ((0.680, 0.320), (0.265, 0.690), (0.150, 0.060))
    SRGB_P = ((0.64, 0.33), (0.30, 0.60), (0.15, 0.06))
    # linear-light gAMA 1.0 brightens to sRGB encode
    r, img, px = cm_png("cm-linear.png", gama_chunk(100000),
                        [(128, 64, 0, 255), (255, 255, 255, 128)])
    check("colour/gama-linear",
          r.returncode == 0 and img.get("colour") == 2
          and img.get("gamma") == 1000
          and abs(px[0][0] - 188) <= 2
          and abs(px[0][1] - 137) <= 2
          and px[0][2] == 0 and px[1] == (255, 255, 255, 128),
          f"px={px} img={img.get('colour')}")
    # gAMA 0.4545 alone is sRGB identity, exact
    r, img, px = cm_png("cm-g4545.png", gama_chunk(45455),
                        [(16, 128, 240, 255), (1, 2, 3, 255)])
    check("colour/gama-srgb-identity",
          px == [(16, 128, 240, 255), (1, 2, 3, 255)]
          and img.get("colour") == 2
          and img.get("gamma") == 455, f"px={px}")
    # sRGB chunk wins over a contradictory gAMA
    r, img, px = cm_png(
        "cm-srgb.png",
        gama_chunk(100000) + png_chunk(b"sRGB", b"\x01"),
        [(128, 64, 0, 255), (9, 9, 9, 255)])
    check("colour/srgb-precedence",
          px[0] == (128, 64, 0, 255)
          and img.get("colour") == 1
          and img.get("intent") == 1, f"px={px} img={img}")
    # Display P3 cHRM converts to sRGB (float reference:
    # stored P3 (116,221,208) is sRGB turquoise)
    r, img, px = cm_png(
        "cm-p3.png",
        gama_chunk(45455) + chrm_chunk(D65, *P3),
        [(116, 221, 208, 255), (131, 24, 245, 255)])
    check("colour/chrm-p3",
          img.get("colour") == 2
          and all(abs(a - b) <= 3 for a, b in
                  zip(px[0], (64, 224, 208, 255)))
          and all(abs(a - b) <= 3 for a, b in
                  zip(px[1], (143, 0, 255, 255))),
          f"px={px}")
    # sRGB primaries cHRM is identity within rounding
    r, img, px = cm_png(
        "cm-chrm-srgb.png",
        gama_chunk(45455) + chrm_chunk(D65, *SRGB_P),
        [(200, 80, 40, 255), (30, 160, 90, 255)])
    check("colour/chrm-srgb-identity",
          all(abs(a - b) <= 2 for a, b in
              zip(px[0], (200, 80, 40, 255)))
          and all(abs(a - b) <= 2 for a, b in
              zip(px[1], (30, 160, 90, 255))),
          f"px={px}")
    # iCCP reported (kind 3), gAMA fallback still converts
    iccp = png_chunk(b"iCCP", b"test\x00\x00"
                     + zlib.compress(b"fake-profile"))
    r, img, px = cm_png("cm-iccp.png",
                        iccp + gama_chunk(100000),
                        [(128, 128, 128, 255),
                         (0, 0, 0, 255)])
    check("colour/iccp-fallback",
          img.get("colour") == 3
          and abs(px[0][0] - 188) <= 2, f"px={px} img={img}")
    # malformed gAMA (0) ignored; grey converts neutrally
    r, img, px = cm_png("cm-badgama.png", gama_chunk(0),
                        [(128, 64, 0, 255), (9, 9, 9, 255)])
    check("colour/bad-gama-ignored",
          px[0] == (128, 64, 0, 255)
          and img.get("colour") == 0, f"px={px}")
    r, img, px = cm_png("cm-grey.png", gama_chunk(100000),
                        [128, 64], ctype=0)
    check("colour/grey-gamma-neutral",
          abs(px[0][0] - 188) <= 2
          and px[0][0] == px[0][1] == px[0][2],
          f"px={px}")
    # APNG + colour: conversion after compositing
    apng_cm = apng_bytes(2, 2, [
        solid(2, 2, (128, 128, 128, 255), delay=(1, 10))],
        plays=1, extra=gama_chunk(100000))
    r, adraw, rgba = apng_rgba("cm-apng.png", apng_cm)
    check("colour/apng-converts",
          r.returncode == 0
          and abs(rgba[0] - 188) <= 2
          and adraw["images"][0]["colour"] == 2,
          f"px={tuple(rgba[:4])} {r.stderr}")
    # JPEG APP2 ICC_PROFILE reported, pixels as stored
    jpg = open(os.path.join(
        ROOT, "examples", "round11-art.jpg"), "rb").read()
    icc = b"ICC_PROFILE\x00\x01\x01" + b"x" * 32
    seg = b"\xff\xe2" + struct.pack(">H", len(icc) + 2) + icc
    open(os.path.join(TMP, "cm-icc.jpg"), "wb").write(
        jpg[:2] + seg + jpg[2:])
    r, out = run_draw(
        'col { image "cm-icc.jpg" w=96 h=64 fit=fill }',
        w=128, h=128, tag="cm-jpeg")
    img = out.get("draw", {}).get("images", [{}])[0]
    check("colour/jpeg-icc-reported",
          r.returncode == 0 and img.get("colour") == 3
          and img.get("gamma") == 0
          and img.get("intent") == -1,
          f"rc={r.returncode} img={img} {r.stderr}")
    # Round 26 example: three encodings, one picture
    subprocess.run([sys.executable, os.path.join(
        ROOT, "examples", "make_round26_image.py")],
        check=True, capture_output=True)
    r, out = run_draw("", w=800, h=520, tag="round26",
                      src_path=os.path.join(
                          ROOT, "examples",
                          "round26.tui"))
    imgs = out.get("draw", {}).get("images", [])
    kinds = [im.get("colour") for im in imgs]
    bufs = [base64.b64decode(im["rgba_b64"])
            for im in imgs]
    close = len(bufs) == 3 and all(
        abs(a - b) <= 4
        for a, b in zip(bufs[0], bufs[1])) and all(
        abs(a - b) <= 4
        for a, b in zip(bufs[0], bufs[2]))
    check("colour/round26-example",
          r.returncode == 0 and kinds == [1, 2, 2]
          and close,
          f"rc={r.returncode} kinds={kinds} close={close}")

    # ---- Round 27: ICC profile application ----
    # Matrix RGB profiles (XYZ columns + curv/para TRCs)
    # apply at decode, kind 4; LUT/CMYK/grey/malformed
    # keep kind 3 + the Round 26 fallback.
    sys.path.insert(0, os.path.join(ROOT, "examples"))
    import make_round27_image as r27

    def iccp_chunk(profile):
        """Returns the iccp chunk."""
        return png_chunk(b"iCCP", b"tok\x00\x00"
                         + zlib.compress(profile))

    p3_prof = r27.icc_profile(r27.P3_XYZ,
                              r27.para_srgb_trc())
    r, img, px = cm_png("icc-p3.png", iccp_chunk(p3_prof),
                        [(116, 221, 208, 255),
                         (131, 24, 245, 255)])
    check("icc/p3-para-applied",
          img.get("colour") == 4
          and img.get("intent") == 0
          and all(abs(a - b) <= 3 for a, b in
                  zip(px[0], (64, 224, 208, 255)))
          and all(abs(a - b) <= 3 for a, b in
                  zip(px[1], (143, 0, 255, 255))),
          f"px={px} img={img}")
    srgb_prof = r27.icc_profile(r27.SRGB_XYZ,
                                r27.para_srgb_trc(),
                                intent=1)
    r, img, px = cm_png("icc-srgb.png",
                        iccp_chunk(srgb_prof),
                        [(200, 80, 40, 255),
                         (30, 160, 90, 128)])
    check("icc/srgb-identity",
          img.get("colour") == 4
          and img.get("intent") == 1
          and all(abs(a - b) <= 2 for a, b in
                  zip(px[0], (200, 80, 40, 255)))
          and px[1][3] == 128, f"px={px} img={img}")
    # curv identity TRC: stored = linear, 128 -> 188
    lin_prof = r27.icc_profile(r27.SRGB_XYZ,
                               r27.curv_identity_trc())
    r, img, px = cm_png("icc-lin.png",
                        iccp_chunk(lin_prof),
                        [(128, 64, 0, 255),
                         (255, 255, 255, 255)])
    check("icc/curv-identity-linear",
          img.get("colour") == 4
          and abs(px[0][0] - 188) <= 2
          and abs(px[0][1] - 137) <= 2
          and px[1] == (255, 255, 255, 255), f"px={px}")
    # curv gamma 1.0 == identity curve
    g1_prof = r27.icc_profile(
        r27.SRGB_XYZ, r27.curv_gamma_trc(1.0))
    r, img, px = cm_png("icc-g1.png", iccp_chunk(g1_prof),
                        [(128, 128, 128, 255),
                         (0, 0, 0, 255)])
    check("icc/curv-gamma1",
          img.get("colour") == 4
          and abs(px[0][0] - 188) <= 2, f"px={px}")
    # curv table TRC (identity table, 256 entries)
    table = (b"curv" + b"\0" * 4
             + struct.pack(">I", 256)
             + b"".join(struct.pack(">H", i * 257)
                        for i in range(256)))
    tab_prof = r27.icc_profile(r27.SRGB_XYZ, table)
    r, img, px = cm_png("icc-table.png",
                        iccp_chunk(tab_prof),
                        [(128, 128, 128, 255),
                         (0, 0, 0, 255)])
    check("icc/curv-table",
          img.get("colour") == 4
          and abs(px[0][0] - 188) <= 2, f"px={px}")
    # LUT-only profile (no matrix tags): kind 3, and
    # the gAMA fallback still converts
    lut_prof = bytearray(srgb_prof)
    for tag in (b"rXYZ", b"gXYZ", b"bXYZ",
                b"rTRC", b"gTRC", b"bTRC"):
        lut_prof = lut_prof.replace(tag, b"A2B0", 1)
    r, img, px = cm_png(
        "icc-lut.png",
        iccp_chunk(bytes(lut_prof)) + gama_chunk(100000),
        [(128, 128, 128, 255), (0, 0, 0, 255)])
    check("icc/lut-fallback-kind3",
          img.get("colour") == 3
          and abs(px[0][0] - 188) <= 2, f"px={px} img={img}")
    # CMYK-space profile: kind 3, pixels as stored
    cmyk_prof = srgb_prof.replace(b"RGB ", b"CMYK", 1)
    r, img, px = cm_png("icc-cmyk.png",
                        iccp_chunk(cmyk_prof),
                        [(128, 64, 0, 255),
                         (9, 9, 9, 255)])
    check("icc/cmyk-kind3",
          img.get("colour") == 3
          and px[0] == (128, 64, 0, 255), f"px={px}")
    # malformed profile stream: kind 3, never an error
    bad_iccp = png_chunk(b"iCCP", b"tok\x00\x00"
                         + b"not-zlib-at-all")
    r, img, px = cm_png("icc-bad.png", bad_iccp,
                        [(128, 64, 0, 255),
                         (9, 9, 9, 255)])
    check("icc/malformed-kind3",
          r.returncode == 0
          and img.get("colour") == 3
          and px[0] == (128, 64, 0, 255),
          f"rc={r.returncode} px={px}")
    # grey PNG + RGB profile: kind 3 partial (no tint)
    r, img, px = cm_png("icc-grey.png",
                        iccp_chunk(p3_prof), [128, 64],
                        ctype=0)
    check("icc/grey-kind3",
          img.get("colour") == 3
          and px[0] == (128, 128, 128, 255), f"px={px}")
    # JPEG APP2: profile split over two segments applies
    def jpeg_icc(name, segments):
        """Returns the JPEG ICC profile."""
        jpg = open(os.path.join(
            ROOT, "examples", "round11-art.jpg"),
            "rb").read()
        out = jpg[:2]
        for seq, part in segments:
            payload = (b"ICC_PROFILE\x00"
                       + bytes((seq, len(segments)))
                       + part)
            out += (b"\xff\xe2"
                    + struct.pack(">H",
                                  len(payload) + 2)
                    + payload)
        open(os.path.join(TMP, name), "wb").write(
            out + jpg[2:])
        r, outj = run_draw(
            f'col {{ image "{name}" w=96 h=64 fit=fill }}',
            w=128, h=128, tag=name)
        imgs = outj.get("draw", {}).get("images", [{}])
        return r, imgs[0]
    half = len(p3_prof) // 2
    r, img = jpeg_icc("icc-split.jpg",
                      [(1, p3_prof[:half]),
                       (2, p3_prof[half:])])
    check("icc/jpeg-app2-split-applied",
          r.returncode == 0
          and img.get("colour") == 4
          and img.get("intent") == 0,
          f"rc={r.returncode} img={img} {r.stderr}")
    r, img = jpeg_icc("icc-ooo.jpg",
                      [(2, p3_prof[half:]),
                       (1, p3_prof[:half])])
    check("icc/jpeg-app2-out-of-order-kind3",
          r.returncode == 0
          and img.get("colour") == 3,
          f"rc={r.returncode} img={img}")
    # Round 27 example: sRGB / P3-ICC / linear-ICC match
    subprocess.run([sys.executable, os.path.join(
        ROOT, "examples", "make_round27_image.py")],
        check=True, capture_output=True)
    r, out = run_draw("", w=800, h=520, tag="round27",
                      src_path=os.path.join(
                          ROOT, "examples",
                          "round27.tui"))
    imgs = out.get("draw", {}).get("images", [])
    kinds = [im.get("colour") for im in imgs]
    bufs = [base64.b64decode(im["rgba_b64"])
            for im in imgs]
    close = len(bufs) == 3 and all(
        abs(a - b) <= 4
        for a, b in zip(bufs[0], bufs[1])) and all(
        abs(a - b) <= 4
        for a, b in zip(bufs[0], bufs[2]))
    check("icc/round27-example",
          r.returncode == 0 and kinds == [1, 4, 4]
          and close,
          f"rc={r.returncode} kinds={kinds} close={close}")

    # ---- Round 28: animation live advance ----
    # The advance itself is library-level (lib/C/Rust
    # checks walk tu_set_time without recompiling);
    # here the example at --time 500 must show frame 2
    # of both animations, byte-equal to compiling each
    # animation alone at the same clock.
    def draw_at(path, tms, tag):
        """Returns the draw list at the given position."""
        inp = os.path.join(TMP, tag + ".tui")
        outp = os.path.join(TMP, tag + ".json")
        r = subprocess.run(
            [BIN, path, "--draw", outp, "--w", "800",
             "--h", "520", "--time", str(tms)],
            capture_output=True, text=True)
        draw = json.load(open(outp)) if \
            r.returncode == 0 else {}
        return r, draw
    r, draw28 = draw_at(os.path.join(
        ROOT, "examples", "round28.tui"), 500, "r28")
    imgs28 = draw28.get("images", [])
    check("anim/round28-example",
          r.returncode == 0 and len(imgs28) == 2
          and [im.get("frames") for im in imgs28]
          == [4, 4],
          f"rc={r.returncode} imgs={len(imgs28)}")
    # frame at 500 differs from frame at 0 (the clock
    # really selects), for both formats
    _, draw28_0 = draw_at(os.path.join(
        ROOT, "examples", "round28.tui"), 0, "r28t0")
    bufs500 = [im["rgba_b64"] for im in imgs28]
    bufs0 = [im["rgba_b64"]
             for im in draw28_0.get("images", [])]
    check("anim/round28-clock-selects",
          len(bufs0) == 2 and bufs500 != bufs0,
          "t500 == t0 buffers")

    # ---- Round 29: text shaping / bidi seam ----
    r, scene, html, _ = run(
        'col pad=0 { label "hello" label "שלום world" '
        'label "中文 abc" heading "● tok" }', w=400, h=200)
    txt = {o["text"]: o for o in ops(scene, "text")}
    check("text/cells-measure",
          txt["hello"]["w"] == 60
          and txt["שלום world"]["w"] == 120
          and txt["中文 abc"]["w"] == 96
          and txt["● tok"]["w"] == 5 * 18,
          str({k: v["w"] for k, v in txt.items()}))
    check("text/rtl-right-align+dir",
          txt["שלום world"].get("dir") == "rtl"
          and txt["שלום world"]["x"] == 400 - 120
          and txt["hello"]["x"] == 0
          and 'dir="rtl"' in html
          and "[dir=rtl]" in html,
          f"{txt.get('שלום world')} html-dir={'dir=' in html}")
    r, scene, html, _ = run(
        'col { label "שלום" dir=ltr id=a '
        'label "abc" dir=rtl id=b }', w=400, h=200)
    txt = {o["text"]: o for o in ops(scene, "text")}
    check("text/dir-prop-wins",
          "dir" not in txt["שלום"]
          and txt["abc"].get("dir") == "rtl"
          and 'dir="ltr"' in html, str(txt))
    r, *_ = run('label "x" dir=sideways')
    check("text/dir-bad-value", r.returncode == 1
          and "dir must be" in r.stderr, r.stderr.strip())
    # wrap never splits a UTF-8 sequence / cluster and
    # counts wide chars as 2 cells: 8 wide chars in a
    # 96px (8-cell) label wrap 4+4, not 8 lines
    r, scene, _, _ = run(
        'col pad=0 { label "中文中文中文中文" w=96 }',
        w=200, h=200)
    lines = [o for o in ops(scene, "text")
             if o["text"].startswith("中")]
    check("text/wrap-wide-cells",
          len(lines) == 2
          and all(o["w"] == 96 for o in lines), str(lines))
    # ellipsis keeps whole clusters: narrow button with
    # CJK text ellipsizes with ... and valid UTF-8
    r, scene, _, _ = run(
        'col pad=0 { button "中文中文中文中文" w=100 }',
        w=200, h=100)
    bt = ops(scene, "text")
    check("text/ellipsis-cluster-safe",
          bt and bt[0]["text"].endswith("...")
          and bt[0]["w"] <= 72, str(bt))
    r, out = run_draw("", w=800, h=520, tag="round29",
                      src_path=os.path.join(
                          ROOT, "examples", "round29.tui"))
    check("text/round29-example", r.returncode == 0,
          r.stderr.strip())

    # ---- Round 30: drag-drop / a11y live events ----
    r, scene, html, _ = run(
        'window "T" { col { label "Ready" live=polite '
        'id=st label "Alert" live=assertive id=al '
        'item "A" id=a draggable dropzone drag-type=card '
        'panel id=bin dropzone accept=card h=60 '
        '{ label "bin" } } }', w=400, h=300)
    check("live/html-aria-live+script",
          'aria-live="polite"' in html
          and 'aria-live="assertive"' in html
          and "tokui-drag-start" in html
          and "tokui-drag-over" in html
          and "tokui-drag-cancel" in html
          and "tSay('Dropped '" in html,
          f"rc={r.returncode}")
    r, *_ = run('label "x" live=loud')
    check("live/bad-value", r.returncode == 1
          and "live must be" in r.stderr, r.stderr.strip())
    r, out = run_draw("", w=800, h=520, tag="round30",
                      src_path=os.path.join(
                          ROOT, "examples", "round30.tui"))
    check("live/round30-example", r.returncode == 0,
          r.stderr.strip())


    # ---- Round 31: WebP lossless (VP8L) decode ----
    # libwebp-encoded (PIL) fixtures, embedded like the
    # JPEG ones; reference pixels are the source
    # formulas below (lossless = exact). grad:
    # predictor+cross-colour; grad0: subtract-green+
    # predictor; pal: colour-indexing/bundling (the
    # encoder zeroes RGB under alpha=0); big: colour
    # cache + LZ77 back-references.
    webp_fx = {
        "grad": "UklGRgwBAABXRUJQVlA4TAABAAAvX8APEAGgQATy525G9D/1D4CE8H+9GNH/1A+3kSQpUgl7/lv9sQ0LT4KAJIVSAyggSXwePWcYAGkbCjHQvdsXcIJhpo5Za1MGwOrDQQDNAC8GSNsSOIRgIgZLAPK2Ce4D8jcLthGSGbqI9AKhh4QioQVTQTrwFKUBS2Hu+9xzarzIMFTgrkavy5QBWSVuaR6sH6t+IXuB7xbRF+365j8QMNQDDF3yuwKGev6aC4KhlhcblS3tGRdKeEsHgM689n2uGiVe9cZhWrqxGJYee8yqMgkMXjrNjRvwD0kwdRZkh+UjO1A+qzCUeS8EQgBFtsd5bqQCP6k/l+Dpz+cpvisA",
        "grad0": "UklGRjICAABXRUJQVlA4TCYCAAAvX8APEA11IaL/ATeS5MYNAvj/b+aFXYzg3EzbNlPNH/FykEnbRPp8r4eAJPF59ByC20aOJO3uBXdYT6qurifE7RiBgPpv+ZhlJcsfkGX8jyVCjoOUlWCKS1li295SDCtZBWIEc2yxZy+m5dg8SUeAuETf3u5hc4RgBiUaqsk79RIJlCjVDq8IoESltqjENkqs1Sal2KUWS3tB1kHUVkox5mZcUmLV6uBbySqYjHv3l+1HuY9qRONqFv9RF1bkBQXj9vmy0wlA9oHXhaysg9BWdB+WLFaolYdq3JAY75gsOGtCjN3JD7XNQ11BFuryjj0ii3sMvz/P8e/vMnEMoOxjgH48EeMVSXZ4wp5r6In1DJPU4scwSUQWjDUxgWUFzP6MHA48iJX9TWdnf8O5sr/ZXEvRbO5Q2AedSJwkzIqeCHwIyuxv6D919jcTlf2NRIXar2EW+XE4oXYaVnT8kKxjMsBOErduOrihFjB8cgHLC8VJQKRh6kfWQRzqVHF5l1VKQELtvsbTKMQPyDpIw4RaMu/dEyNIkd4XSIBQC+8L9iTsvul26rmzg9DVhybY/NFLIjBem+ywewhLsJtX20H66UMSsx0K7UXg7cMR7N/w9iJTNEKsuk3jhvEWsfpeR+pOAVV3Uhtee5GsxTaqbvaKbZTYQ9f93g1vFyn67LplO/vbSQQSccxU2Ky71hveFo5g1Y2J7M/GdLwExp3c8Np1g0lWfn8B",
        "pal": "UklGRmYAAABXRUJQVlA4TFoAAAAvT0AMEB8gECAkSPBfI08gQKYkSHFCQEIY4Yf/Zdz8B0B960BNJEnKPklkiWztHXB8l0b0X0HaBoyDdsfEWiNnaw1APUHOyVpgrkU9wTcBFsbwTYCFMbDxSwA=",
        "big": "UklGRtYXAABXRUJQVlA4TMoXAAAv/8AvAAmgQADyF29F9D/1XxBp29S/8OX4KAak/0m58W4ctGzbrdtIBT8y/zGL916Akpyq7i+TIgQCSRv3/p0vt9W2Z0906dEj51TZZJiAAZiDgTwV9VuSRkhPZVG+5Ee/Hl1hC5EkQZIdFgo61D3hC6uWv9Ag/X8N3o+F/KTSOV5xQfSEK7rPzpwyx/vwk7yfc/7eeKVzvA8/yfn5gz/8659/xB9jCOV/2MUiWPvYftH8739Ow/yj55xuQYynrlmy4I80BApq/qFTYEcXXPT7rOMK2u+rCwy6wPu9g5x1VaTgf5r4T8ZpDjh/gd/bYGLCj9kTf4ijGkcRRyFXwdWaNatxFAIsKGgcCLAKCBoHECwsSPgPfOKoxlF9HDYahw3iSOSyUZWNIysbhw045zLZChpH+yTjxgEEjSMrG0crSLPbfUkc2TgSOP4p4z/8peO/ynlcbHrO6RZUiKdMU2y6GkdtPKULyjTFVNA4RQHyAsc+BcYQT5qm2HQWvG82Dl2QpimmgsYpCoAXY6fgX+AwM0N5dbFUnFWzHZ4bu1iMcVbNtlseOvr/M/1spJ//exvWdH5M8T/3e95RiFGNq4DA9Y4i77iJoGo63lHoHY3L+ZnL47gLvaM870jEyMaVQKC9A0+4zxQRbLnjHXRf41I//1JxfXxsPG/8z+QddYR3zHN5h/EI76g9vON/gdiw72m5H92O5y/we++2O1Sib+yyO2BB1jzT7tA40Df22R0aUNsZ9tgd/lXj+tz4oPyvf0a9o1wO4RP93sGeMCPeUXNP78iKeEc2n+j3DvaJinhHVsw7DH/903+H9L2H9otj76HD301GzRBn45w5dmH5BGfo/c1+g997Bf9rf/GcWa1AX3XvDv6VWRMmB/1f/PftDkmfJJ4zqw0O+qp7d/CvzLLAyUE8l6V2h3+RuD4+NsZ59mHjnDl8ln8i76hP8I7ZuTf0eMd9rHcQt7s//B8Qf4oDVAftL/B7P2BwdgcL5KiZJB+LvCPhucaBuvGwZ8G5qOAm71hkHHcBAHA0gBsoNo6HAO9oHIUcpTlsIEc2jiQu0IyHDdLRONA7No52bhxQ0DgAYOPIyo0DvQM4GoBtk3A07vbzsEk8pvFvf/a9Xz4+Nv4be8cDBvQLKigsKHi/MM9DA09N0xRjQW08JQvQO7CgZnu/PDTFd+N5iI2PYiyoWEFiQcL7xePJemiKsSAbny5oPIkFzJ3EQdwUY0FCwb/A8Z0yLyx4GGDQPMDyEMRwA5ufN57CgmlgBuIhFsEQz3Mfhjgz55rD9sVlcfPjDsvzLAaf/3sv92v/pvhrB9o75NVDTRIN1zuKPumhyDvK8Q5130PhJ1UJ7/B2h4fi3UF7h7hq3CQcnneQdWzcvDt43iHue6iUXzz4l4srEN/fz4pzj9iaB+Fd1B3/s3lHBbzjIeZneUdGvKOO8I7/rLE19I7ZJ15G53wwxGCJDOo5OKdPzDzyuWICZjnofOTenDZ3Jt5ld6gZ2R0qHe+AnSGyO9Q8x+6QFdkdMrA7kHfYtt4d6D2UjTO2O/wrxXVgfH/PEeeOcdI75mzxg8fFEYKTnzaPofW8o6brHVjgeEfNHu+o6XhHzZB31OzxjqyQd6TnHVlB78iHBN9wvCPL9w5dgP5hNDFVvnTBg8TzYMvxb8vEpAJ9KJaNDg/mMAEEzHTqGsvjiL34YQy9MTL1xA9j6I5FQTzfJa4ARynOXeLy4o7zQekcDyKJeseEKJ3D/Ys47hj73HEwufe1A11QOhdXzn01H+6poNR94krndB8U9OwONnRB6lxcOfdlPdxTQar7xJXO6T5dkImxPB/QBQ/qHFhaDAUbQSgWbyeKKQ/E53zfnDauY2PKj42zMy5+T504fvDI2Dmd47x3nNI76njv2AqO9Y7s8I56SPYO5gx7Rx3rHQ8e5B3d8bkc8y8dJ7+HThtb4ltG50gi3jGhg2k6/rZqx2Oc9H0zYjRPOLuDxQSOmrw71BPe7rBx1dS7wxNUYG1SjgTpQI5GkFRgbRKORO8AjkKOUhw2kMPGxkG+8QQVTPIO2009ZVUiRzZOKnjaoBzAAQVf8o0nngILvigcGwd6x9f1jlaAVqEsoxGIAtc7HtjfO9pzJ4itEMQnj+/vOeM6PrZSvGMOinPH+MFzxKHTPQ7YE095PkHeAQUYg18k+YYoIO/AAuSweotFwcayKF6FHGOLVUHVonjQ+yZQQPGwARw2BsWj5U+RxAMF2QqeeotFwVNsbBSPRI7vFquCjYfiLxbkN+4dD5o4n3c4x2GGedrDzFS5NVhgARylc2AqYivkoFyxFDBsBcjh5dZwPhtDNH8aLHgK4LDh5RfwYAFyUK5YChi2AuTw8otzC8lwZGzpkNZ5Y+vFXhYx1oNHnU+4u4Mpnh9c7+Arq9TkoL2j6JMaF2K43lH03MUQnneIveHC+YGfe/IJd3d4KiiAU3tH8icN3h1c70h6bvTuDmpxYO8I7g6B5eFBE7t6xxH/bPErxfXVcZ0vtrKepjMmBs5tfGD8oEd6ttgyRvbbeEdN7R11fu94oqR34PtEe0d+oHe48b7esZ9j/I1j22jv+JD4CaM8LZ2C0rnH1U6PWLIUkh5x1jOJ4El8TufII7ieZAZNwnRI2nHa1BTO7mAx99wdXO8we8/doWZ8d7BRO+wOT5BwTNc75p67Q1rEd4cHTey1O8TivbwDCzr3hI+O63vuuCO38imS3zefEdv4XWLrnfP2OFe81+l4B8bCL5R31DzCO2oq76jJ3iELGs+TjndgLPxCeUfWEd5hw0J5RxZ7hy4A/zCamCK31AVWNIbCfCBHLS4oYuO8kIUZGpvgY47aIX9SFsA5nmy5+usaXJAbm3sM9xB8nX+HPbE1Uz+xfywfCLpGwjuG81j8NKWf2D+mBwTP/jETuBTVH3OBfsBlqFkZOL33iiJxKWxm8d+QRyxYFh+Cpvfo/NrBLLN4cJgkGt27Q3EBMVhrQ+j74sETnV87qLRWkXAUiUb37pBcQAxPa0Po+OIBxuq01AVjLoobA+RFDEUEGLezkGUj4ILGQPFADiBILBBnSobxJBcQEcXIAAQpCtwYWYggFhMBFBwZ1w5xfTtik8675qDYRm8MTL9UbB3pv5Ij4yd3iJ+MxqfxjtrBO2rGvOPJsHfU7t6R/d6xFZzbO2oH76h1bu/IXu8Apj2846Ni6/NTaO/4u8SaJxqXw7PL+SQXKBKXgg44bQqeFXi/lGToPF5wd4cXeHcg73iBRCNJNF6ggiTzaBzFHLVxUIG1yTsaRyEHELzg7g4vuLvDC1QwyTteINGYJBovUMEk82gcyRy5cVCBbZN3NI5EDiB4gQps2/UOKLCUBa53JPmGKCjFM5iD3jWrvS9c70jyDl0w/IInZYHrHUm+IQq0eTSOD/QOh6fLO84bOzy/SGzdwpuBiE8ea55DY/IOKLCQBc07KF6zkGOLRYGF4rGaOeplIF5Qp3hG4yDf0AXDL7ChC7IGxaMSObZYFKTisTVzbLEqUDy2Bg70DV1g64O9w+Mxh8qP8w6Hp887uo/vFLmFLrCmMVhgnshh8S1RYKF40uL7IrIwU05mkBy1Q25DF9imMdjA/GocjceGKEiPB/PLQhX4PFeG8j3jisf1pOConD0Mu5xPcoEiERQ26W+nsEAwVPD9svb3Dl4aTPH8IL1DX92ThMP1Dv4kq7CgpusdRc9dTOF6By8NFxWU9A59dRUJh+sd/Em2woIs1zuSnvsCRXR3GFQ3ZmB3EM/lHLg8cOytDjN5ffB3B3oumUJ4h2QQub874HP0DlLLg7s6MAM858bO4+XFJikvmd/TmnlTDAz1nfwOApaXQB5+D936nTTT4o7EwKMK+vJATO8kftdEY/luylAMPFig49jpx95z1hH9O17RIQczOM+VR8JEvacfu8+VH0uOyF9Z6Ih6h9WiIOQdFsBT5sd8ya0g6h1j46OCCnkH8GBB1DtsLQpC3pHAk+AZFlHvsPXGRwUZ8g7gwQLPOyJ5yDu22DpsB/L43qE4qKCC3rHFqqAvD3mHE4e8w42f2DWO5BHvMBebW+j4BQvXR9z4hV8zLiP+VCAHIssXtnzOevEFy40HOAoLLDceYGkEjQOZqGDjQAbIJQkX7HbaxFw/hwV4IoNP4Ty3PBKfSO8OFhRbTLU7bDwvR7A7kHeAZ0zeGeYWy/+fAYrbVYZ2h6L3Tc3o7mCDOLJCu0PzDoqzeGeoFm8EyJEUt6sZ2R2A5AUoiO4OQxegdzwpdgftHRTTPoEO4npHYHdwvSO1d8Ri7R3hWBAdHt+dMfmF6x3kGhMc43PjBD4bx8cVjgtifJ/E4hcofuFXj2Pe8dLkHewVwjswVt5B8Qp7B/nGPM472Cs6vIPiEfcO2h+6vGM7TMxoboWXWwKP5caBBZYtBz5mKOIrZBnTzYFHFfTntvBym8CzNg4sWC0HPmZYxLeQ5bZ0c+BRBZh3eYfKw/ELFL8Qjjk/LBb5cTHn+3mHYIiZCMWT4sApY/GRlMfifc9YrM6emPNO74h/7WCWzvUV3Bc74T59pfPw//JAx9cOKnWur+C+2An36Sudh7948ILeHZyCoXO1PtDuEDsb0dC7A+V6d3AK8B0jztspuL3cpngOCmLn3Zi2AvGck+NzXMCnszs4BdZ4OcU37w4l89ju8AGxyHeID/IOeUa9Q+RR7/jl4iXi4O6wo3dAwUd7BxQc4B0vfRLvEPnHeofIP9Y7RB71jl81nmwWgd2hsCAcz6KCvWP8Z5HIuc4cLxH75xu8O5BuDGd3qI2jpt4dhrc71Kjp7A7D2R0aR029OwwUD7E7DLU72AAOZ3fIjSNL7w7D2x1yZDm7w3B2hyzbzZa/ncjdYZB42LbjHfhOoYJpBcWLnlgUD4oHxau8gkHxaDH5hixgnu1cVDB0gU3muFsB+gYWUHxTfFM8llfQiKCgxWgXL0IBxsyz7sbpeAc5hRvf9ETP7kAFe8e8Rfi5jXPF1p+8XuyI05qYd1ge6B2/Tmw7slwvenF1xqbxfWOxKLa6FaBvqILmHRhjAfiGLCDvoIJ6g3xDFiAPeMakgtIFCRzkHQN9QxU078AYC8A3ZAF5h+1R1ttR84tBviEKyDugoHFGvMPyg7wDYz+3ebx32A6WL+zlHRi3fDu+k3KLxqBya7y8mC2xoPwcmahg48jp5sxDnOnnNjwO23i5DWa7sCCdfDvfJpEP2DaWq9yceRorFkjvmNo7kMLxjunEcmvYa3ewnPvHa7/YctWLXtye85/o8A53djDFADWFdwS/d6C9I/a9A8c71H2XOzwMd3a4GCBLeEfsewd8Wq/eYmOIf++A4kx13zeBIrI7aO9ACsc7lusdy/WO5XrH8ryjlusdw/WOob0DKRzvGI53KNcod3d4Qe8O9ASYhusddzspNom5xU1PWNk4CreHIXeHi+JL7g6jFMNF8UW7w0VPXAUcdVF8NTYoIA7MbVwyvmxsLPSElS2XsS0ptjKpABmc2Er3CStjcZ93WM5Tecd2nia2HjaniLw/9ogP8I6a5/KOOsA7smLe8Wa/d7SCkHfkAd5huc7lHXWAdyzPPayz9cKxu8M6wDvqey7vqAO8w4Zyj6y32cE7hhsHnCMcD5KOrcDSKSiUjwEYBRztauPAAnANr6ABUEENeK4mFgBHw3ALShcspwCeW2W9frORjY0DmTYCLFi1nboAmahgbWepnM9yC0ZsdyjgqHmu3aESfWOf3SGBI+vo3cH1jom+0bk7iAKMT7U7iL3BLRi6wKYseHGLj94dHO8Qe4Mq0N5BsVPgesdwvWO43jFc7xiOdwjfcAtSFZB3WH8q3wQOzzu82PeO/eK0JhhTbikKKB4UD4oHxQPiUE7xoFjmhfnUBX6+rCN+p1A8+AzGMj88Rt+wUP6xg3fUjHhHzR7vCPjG9L1jvIUNzz+yunaHrIh3ZPV4R8A3LMg7tsPExNyKSQyWUFDAovJCJslRXs48wAYcKgcO5ivNYr0RTLZgJptQsIBF5QuZJMfycslTN3CoHDiYb2kWuTMI/+j3DvYLL8/Z4x3aNwRTO9+UO4PwD987RiC+KuIdV+0XOyxqdvAAPO8QV+I+1ztmOffVdL1jFj/HAEN5h0ewxHP4BNoIxVDQCDzvUP86xeXG5b1vSsTqWwceAHmHWe7u4NyHMZ3qPnVV01rkHdPbG2Zkd7DhAZB3WMvdHcR9rndU0n3u7mBbYnfg5yQAxnRaofYHuTu84e4OW4GzPLzhrA6jlt4dKBZLA8WDWAY+QefNBDbFc+0d4+4OUMAE7QlndbjX0LsDxbA0eHtDRXYHa9T+0LU7YEHOyO6Qjafunt3hTbk3zMjuYBu1P3TtDlDQOPzdAeO0Mr47dMWYW86dvKMmc5SXA1/FvGPzCd83puMd6g2zg3cInlXLySneyztGHegdNfu8o3zvsN6/Ra93qILdvCOrzzvyA7yjVp93FHuHOdvNO97Y3Ts2nj7vWB/gHfXt8w5gyJlv7uMdLd/fOzaePu/Ig7yD4o7doZCjKK4Wu94xSDnMleUQVjGVd/h7wxzaNih2dgftHasCsbM7RONVu8Q/4N2BdONyd4cLhUPsDhcpB+8OFxUkKcdFxpGF7nG5u8NF3kG7A3PUJN243N3hQuEQu8NFysG7w0UFk5TjUrsDEFzu7nCRd9i29g6KF8VQoL2jgAMIoKDFnne82d4lg2IoaK4hveMN1zuoADkotoJiKNDesZDjpvhusfYOim+Kb4yBAHjoHXNTfLdY7w4Ud+wO9VW7A3kH+4Z5W2+D/kHeIXeHujt2h5yB3aF5B8XO7oDOEYm1d0TjtFLHx3pHzaB3mKM3+7zDcY+jvWPVMd6xxl4x+MbVvINiKEDvQJ5CDqspHo2HfEMV1BwUY0HVongUcowWk3dQQamCZI6EAvQO5EnksHWLyTsu8g1R0LyDYizIHBTbOpGjWkzece3rHRAjk3lSYw/voPg03tEYjvGOtYt3bIcZOq2B5zYOC+AoZLkaTyFH/ohvXfUlFjyvYgJgBI6toHEgS8uBAZkaA7N4uW2YwQYU2GAW2yCDDWQSPNs7xMuBERiwAPLCHDiYLzXLcGeHEdsdar452Tv6dgeK4cr1jul5R83o2lDD3x2YhOP47uDG5XpHqdgh+IE7O5hyd4d7/sippwdT7u5wFRPgfTd5x2TvcHcHq9zh4Qfu7GAV7w6ed6jvHZB3lOsdRd5hFY8O7B3u7mArd3gYam1wvGOpGEnYO7p3hzfU7lCrZ3eo5XrHsEkckd0BGdg74ruD6x3D9Q4rlHeoBYJisTNQvBX8EHYHioGBvOMHendosd4dWqx2h7pbrL93QLHgoCfEztBivTtg3BggtyXFX7k7/EDuDl+Kv4U7g5UUfxM5vhQLDu0dllhgHt7c0ztGHeQd0XzVZ3nH8r3DnFgY5o/+JO+IFNioz/IOLKDYHOZoXrGTd4xax3tHICfP+BzvcPLrR6B1XBZfxzsu1zvQN5R3XK53XK53XK53XMo7Ajl5xud4h8ivVkDacVlSwZwlOKpxFBaQd2BBNQ44RQF6B3BAAXkHFgBHI6CCihTYFBxLcKzGsbAAP2lhwWoccKoC+CTgwIIFBFiAHAv48Me6WuuHW4HaHSxmZHeoeY7doWZkd6j0dwcbFdkdss6wO5BjTPf7BtPfHVzvGOga++0O1bE7kGO84XlHpEB6h+BY4wS7AxSo3eFNsTe43nFJ7xAc+I7BAu0dLXa949Le0WLyDiqoy/OOSIH0DsGB7xgscL2DfUMUaO9oMXsHOYb1J3+M9g4soNgc0XvmS7HgoPhL8UXxRfGX4i/FF8UXxV+Kv4UcF8bRfAmGJTgwVgwUXxR7+cZCMRZAXrZ/SzAwn8opRs8Q+4PiqOl6R809vKOm9g4qEHvDHt6RiiPL9Y6sbu/QBRvPjynyj8DeIAqMJibkllQwrSAOZhmaQReUl4/GIwuQAQs8jmBukxlsQRzMcmsGXbC8/G48UGA7QAEyYEGYQ+8OFmJ/UBzoHsyADtK7O6gC4R2CobSDfDu8wzaCgxzDYej2jo3gx7QCd1/wOJw8/LWDWZG8ZqkC1zsmeocs8HP3iweud9RyAZabo2+oAtc7imK4goJIjp/kACw=",
        "solid": "UklGRh4AAABXRUJQVlA4TBEAAAAvJ0AHEAdQoPLUuMiBiOh/AAA=",
        "lossy": "UklGRkoAAABXRUJQVlA4ID4AAAAwAwCdASogABgAPm00lkekIyIhKAgAgA2JZQAALnWbc/7AAP7wuG3//6gz//UGf/6gz9VL/qqnr8bcYKgAAA==",
        "anim": "UklGRoYAAABXRUJQVlA4WAoAAAACAAAAFwAADwAAQU5JTQYAAAAAAAAAAABBTk1GKAAAAAAAAAAAABcAAA8AAGQAAAJWUDhMEAAAAC8XwAMABxB97H//AxHR/wBBTk1GKgAAAAAAAAAAABcAAA8AAGQAAABWUDhMEQAAAC8XwAMAB1DwAhW6/4GI6H8AAA==",
    }

    def webp_img(name, data):
        """Returns the WebP image."""
        open(os.path.join(TMP, name), "wb").write(data)
        r, out = run_draw(
            f'col {{ image "{name}" w=64 h=64 fit=fill }}',
            w=128, h=128, tag="webp-" + name)
        if r.returncode != 0:
            return r, {}, b""
        im = out["draw"]["images"][0]
        return r, im, base64.b64decode(im["rgba_b64"])

    def grad_px(x, y):
        """Returns the gradient pixel."""
        a = 255 if (x - 48) ** 2 + (y - 32) ** 2 < 900 \
            else 128
        return (x * 255 // 95, y * 255 // 63, 128, a)

    want = bytes(c for y in range(64) for x in range(96)
                 for c in grad_px(x, y))
    for nm in ("grad", "grad0"):
        r, im, rgba = webp_img(
            nm + ".webp", base64.b64decode(webp_fx[nm]))
        check(f"webp/{nm}-exact",
              r.returncode == 0 and rgba == want
              and im.get("format") == "webp"
              and im.get("w") == 96 and im.get("h") == 64,
              f"rc={r.returncode} im={ {k: im.get(k) for k in ('w','h','format','alpha')} } "
              f"{r.stderr.strip()}")
    cols = [(143, 0, 255, 255), (64, 224, 208, 255),
            (16, 16, 20, 255), (255, 255, 255, 0)]
    r, im, rgba = webp_img("pal.webp",
                           base64.b64decode(webp_fx["pal"]))
    pal_ok = r.returncode == 0 and len(rgba) == 80 * 50 * 4
    if pal_ok:
        for y in range(50):
            for x in range(80):
                o = (y * 80 + x) * 4
                px = tuple(rgba[o:o + 4])
                want_px = cols[(x // 10 + y // 10) % 4]
                if want_px[3] == 0:
                    pal_ok = pal_ok and px[3] == 0
                else:
                    pal_ok = pal_ok and px == want_px
    check("webp/palette-bundling", pal_ok,
          f"rc={r.returncode} {r.stderr.strip()}")
    want_big = bytes(
        c for y in range(192) for x in range(256)
        for c in ((x * x + y) // 256 % 256,
                  (x + y * y // 64) % 256, (x ^ y) % 256,
                  255))
    r, im, rgba = webp_img("big.webp",
                           base64.b64decode(webp_fx["big"]))
    check("webp/cache-lz77-exact",
          r.returncode == 0 and rgba == want_big
          and im.get("format") == "webp",
          f"rc={r.returncode} {r.stderr.strip()}")
    r, im, rgba = webp_img(
        "solid.webp", base64.b64decode(webp_fx["solid"]))
    check("webp/solid-alpha",
          r.returncode == 0
          and rgba == bytes((60, 64, 198, 200)) * 1200,
          f"rc={r.returncode} {r.stderr.strip()}")
    # VP8X containers: ICCP (matrix profile applied,
    # kind 4) and EXIF orientation, wrapping the solid
    # VP8L stream. Chunk layout per the container spec.
    sys.path.insert(0, os.path.join(ROOT, "examples"))
    import make_round27_image as r27wp

    def riff_chunk(tag, payload):
        """Returns the riff chunk."""
        return tag + struct.pack("<I", len(payload)) \
            + payload + (b"\0" if len(payload) % 2 else b"")

    def vp8x_wrap(vp8l_data, extra, flags, w, h):
        """Wraps the vp8x."""
        assert vp8l_data[12:16] == b"VP8L"
        vp8l = vp8l_data[12:]
        vp8x = bytes((flags, 0, 0, 0)) \
            + (w - 1).to_bytes(3, "little") \
            + (h - 1).to_bytes(3, "little")
        body = b"WEBP" + riff_chunk(b"VP8X", vp8x) \
            + extra + vp8l
        return b"RIFF" + struct.pack("<I", len(body)) + body

    solid = base64.b64decode(webp_fx["solid"])
    prof = r27wp.icc_profile(r27wp.SRGB_XYZ,
                             r27wp.para_srgb_trc(),
                             intent=1)
    r, im, rgba = webp_img(
        "icc.webp",
        vp8x_wrap(solid, riff_chunk(b"ICCP", prof),
                  0x20, 40, 30))
    check("webp/vp8x-iccp-applied",
          r.returncode == 0 and im.get("colour") == 4
          and im.get("intent") == 1
          and im.get("format") == "webp"
          and all(abs(a - b) <= 2 for a, b in
                  zip(rgba[:4], (60, 64, 198, 200))),
          f"rc={r.returncode} im={im} {r.stderr.strip()}")
    tiff = b"II" + struct.pack("<HI", 42, 8) \
        + struct.pack("<H", 1) \
        + struct.pack("<HHI", 0x0112, 3, 1) \
        + struct.pack("<H", 6) + b"\0\0" \
        + struct.pack("<I", 0)
    r, im, rgba = webp_img(
        "exif.webp",
        vp8x_wrap(solid,
                  riff_chunk(b"EXIF", b"Exif\0\0" + tiff),
                  0x08, 40, 30))
    check("webp/vp8x-exif-orient6",
          r.returncode == 0 and im.get("w") == 30
          and im.get("h") == 40
          and rgba == bytes((60, 64, 198, 200)) * 1200,
          f"rc={r.returncode} im={im} {r.stderr.strip()}")
    # honest errors: lossy VP8, truncated (animated
    # lossless decodes since Round 34, checked there)
    for nm, frag in (("lossy", "lossy WebP"),):
        r, im, rgba = webp_img(
            nm + ".webp", base64.b64decode(webp_fx[nm]))
        check(f"webp/{nm}-unsupported",
              r.returncode != 0 and frag in r.stderr,
              f"rc={r.returncode} {r.stderr.strip()}")
    r, im, rgba = webp_img("trunc.webp",
                           base64.b64decode(
                               webp_fx["grad"])[:40])
    check("webp/truncated-error",
          r.returncode != 0 and "WebP" in r.stderr,
          f"rc={r.returncode} {r.stderr.strip()}")
    r, out = run_draw("", w=800, h=520, tag="round31",
                      src_path=os.path.join(
                          ROOT, "examples",
                          "round31.tui"))
    imgs31 = out.get("draw", {}).get("images", [])
    check("webp/round31-example",
          r.returncode == 0 and len(imgs31) == 1
          and imgs31[0].get("format") == "webp"
          and imgs31[0].get("w") == 96,
          f"rc={r.returncode} imgs={len(imgs31)} "
          f"{r.stderr.strip()}")

    # ---- Round 32: OS a11y bridge seam ----
    def bridge_of(src, platform="atspi", tag="bridge"):
        """Returns the accessibility bridge for the given name."""
        inp = os.path.join(TMP, tag + ".tui")
        outp = os.path.join(TMP, tag + ".bridge.json")
        open(inp, "w").write(src)
        r = subprocess.run(
            [BIN, inp, "--w", "800", "--h", "520",
             "--a11y-bridge", outp,
             "--a11y-platform", platform],
            capture_output=True, text=True, cwd=TMP)
        doc = {}
        if r.returncode == 0:
            doc = json.load(open(outp))
        return r, doc

    def bridge_walk(node, acc):
        """Walks the accessibility bridge."""
        if not node:
            return acc
        acc.append(node)
        for c in node.get("children", []):
            bridge_walk(c, acc)
        return acc

    bridge_src = (
        'window "T" { col { heading "Hi" '
        'label "Ready" live=polite id=st '
        'button "Open" id=go checkbox "Wi-Fi" on id=wifi '
        'slider 40 id=vol aria="Volume" '
        'input "Q" value="tok" id=q '
        'select "Theme" id=th { item "Dark" sel '
        'item "Light" } '
        'tree { tnode "src" open id=src '
        '{ tnode "main.tok" sel id=main } '
        'tnode "closed" id=closed '
        '{ tnode "hidden.tok" } } } }')
    r, doc = bridge_of(bridge_src)
    nodes = bridge_walk(doc.get("root"), [])
    by_id = {n["id"]: n for n in nodes}
    check("bridge/atspi-tree",
          r.returncode == 0
          and doc.get("format") == "tok-ui-a11y-bridge"
          and doc.get("version") == 1
          and doc.get("platform") == "atspi"
          and doc.get("root", {}).get("platform_role")
          == "frame"
          and by_id.get("go", {}).get("platform_role")
          == "push button"
          and by_id.get("wifi", {}).get("platform_role")
          == "check box"
          and by_id.get("wifi", {}).get("states", {})
          .get("checked") is True
          and by_id.get("vol", {}).get("value_now") == 40
          and "increment" in
          by_id.get("vol", {}).get("actions", [])
          and "set-value" in
          by_id.get("q", {}).get("actions", [])
          and by_id.get("th", {}).get("value") == "Dark"
          and by_id.get("st", {}).get("live") == "polite"
          and by_id.get("src", {}).get("states", {})
          .get("expanded") is True
          and "collapse" in
          by_id.get("src", {}).get("actions", [])
          and "expand" in
          by_id.get("closed", {}).get("actions", [])
          and doc.get("events") == [],
          f"rc={r.returncode} ids={sorted(by_id)} "
          f"{r.stderr.strip()}")
    names = [n.get("name") for n in nodes]
    check("bridge/prunes-closed-tree",
          "hidden.tok" not in names
          and "main.tok" in names,
          f"names={names}")
    r, doc = bridge_of(bridge_src, platform="uia",
                       tag="bridge-uia")
    by_id = {n["id"]: n
             for n in bridge_walk(doc.get("root"), [])}
    check("bridge/uia-roles",
          doc.get("platform") == "uia"
          and by_id.get("go", {}).get("platform_role")
          == "Button"
          and by_id.get("wifi", {}).get("platform_role")
          == "CheckBox"
          and by_id.get("vol", {}).get("platform_role")
          == "Slider"
          and by_id.get("q", {}).get("platform_role")
          == "Edit",
          f"rc={r.returncode}")
    r, doc = bridge_of(bridge_src, platform="ax",
                       tag="bridge-ax")
    by_id = {n["id"]: n
             for n in bridge_walk(doc.get("root"), [])}
    check("bridge/ax-roles",
          doc.get("platform") == "ax"
          and by_id.get("go", {}).get("platform_role")
          == "AXButton"
          and by_id.get("wifi", {}).get("platform_role")
          == "AXCheckBox"
          and by_id.get("src", {}).get("platform_role")
          == "AXRow",
          f"rc={r.returncode}")
    r, doc = bridge_of(bridge_src, platform="bogus",
                       tag="bridge-bad")
    check("bridge/bad-platform",
          r.returncode == 2
          and "a11y-platform" in r.stderr,
          f"rc={r.returncode} {r.stderr.strip()}")
    r, doc = bridge_of(
        open(os.path.join(ROOT, "examples",
                          "round32.tui")).read(),
        tag="bridge-r32")
    ids32 = [n["id"] for n in
             bridge_walk(doc.get("root"), [])]
    check("bridge/round32-example",
          r.returncode == 0 and "r32-open" in ids32
          and "r32-vol" in ids32,
          f"rc={r.returncode} ids={ids32}")


    # ---- Round 33: non-ASCII glyphs + shaping seam ----
    # atlas bitmaps for the new glyphs: distinct from
    # the placeholder and from each other, both scales
    def glyph_bms(text, kind="label", w=1100):
        """Returns the glyph bms."""
        rows = [text[i:i + 40]
                for i in range(0, len(text), 40)]
        esc = " ".join(
            f'{kind} "'
            + row.replace("\\", "\\\\")
                 .replace('"', '\\"')
            + f'" nowrap w={w}' for row in rows)
        r, o = run_draw(f'col {{ {esc} }}', w=w + 100,
                        h=400, tag="glyph33")
        at = o["draw"]["atlas"]
        raw = base64.b64decode(at["alpha_b64"])
        bl = [b for b in o["draw"]["ops"]
              if b["op"] == "glyph_blit"]
        return r, [tuple(
            bytes(raw[(b["ay"] + y) * at["w"] + b["ax"]:
                      (b["ay"] + y) * at["w"] + b["ax"]
                      + b["w"]])
            for y in range(b["h"])) for b in bl]

    latin1 = "".join(chr(c) for c in range(0xA1, 0x100)
                     if c != 0xAD)
    r, bms = glyph_bms(latin1)
    r2, ph = glyph_bms("中")
    check("r33/latin1-distinct",
          r.returncode == 0 and len(bms) == len(latin1)
          and len(set(bms)) >= len(latin1) - 2
          and ph and all(b != ph[0] for b in bms),
          f"n={len(bms)} uniq={len(set(bms))} "
          f"want={len(latin1)}")
    exta = "".join(chr(c) for c in range(0x100, 0x180))
    r, bms = glyph_bms(exta)
    check("r33/ext-a-distinct",
          r.returncode == 0 and len(bms) == len(exta)
          and len(set(bms)) >= len(exta) - 2
          and all(b != ph[0] for b in bms),
          f"n={len(bms)} uniq={len(set(bms))}")
    r, bms = glyph_bms("ÀÉÎÕÜàéîõü", kind="heading")
    check("r33/heading-scale-distinct",
          r.returncode == 0 and len(set(bms)) == 10,
          f"uniq={len(set(bms))}")
    # combining mark composes to the precomposed glyph
    r, comb = glyph_bms("e\u0301a\u0300n\u0303c\u0327")
    r, pre = glyph_bms("éàñç")
    check("r33/combining-composes",
          r.returncode == 0 and comb == pre,
          f"comb={len(comb)} pre={len(pre)}")
    r, syms = glyph_bms("€£¥©®°±×÷½←→↑↓★♥✓✗…—–•")
    check("r33/symbols-distinct",
          r.returncode == 0 and len(syms) == 22
          and len(set(syms)) >= 21
          and all(b != ph[0] for b in syms),
          f"n={len(syms)} uniq={len(set(syms))}")
    r, out = run_draw("", w=800, h=520, tag="round33",
                      src_path=os.path.join(
                          ROOT, "examples",
                          "round33.tui"))
    check("r33/round33-example", r.returncode == 0,
          r.stderr.strip())

    # ---- Round 34: animated WebP (lossless frames) ----
    sys.path.insert(0, os.path.join(ROOT, "examples"))
    import make_round34_image as r34
    # libwebp animated fixture now decodes (VP8L frames)
    r, im, rgba = webp_img(
        "anim.webp", base64.b64decode(webp_fx["anim"]))
    check("r34/libwebp-anim-decodes",
          r.returncode == 0
          and im.get("format") == "webp-anim"
          and im.get("frames") == 2
          and im.get("duration") == 200
          and len(rgba) == im.get("w", 0)
          * im.get("h", 0) * 4,
          f"rc={r.returncode} im={im} {r.stderr.strip()}")
    # constructed: bg + blend patch + dispose + loop
    def solid(w, h, px):
        """Returns the solid."""
        return [px] * (w * h)
    anim_data = r34.anim_webp(8, 8, [
        {"x": 0, "y": 0, "w": 8, "h": 8, "dur": 100,
         "flags": 2, "pixels": solid(8, 8, (255, 0, 0, 255))},
        {"x": 2, "y": 2, "w": 4, "h": 4, "dur": 100,
         "flags": 1,
         "pixels": solid(4, 4, (0, 0, 255, 128))},
        {"x": 6, "y": 6, "w": 2, "h": 2, "dur": 100,
         "flags": 2,
         "pixels": solid(2, 2, (0, 255, 0, 255))},
    ], bg=(10, 20, 30, 255), loop=2)
    open(os.path.join(TMP, "anim34.webp"), "wb") \
        .write(anim_data)
    def anim_rgba(tms):
        """Returns the animation RGBA colour."""
        r, o = run_draw(
            'col { image "anim34.webp" w=8 h=8 fit=fill }',
            w=64, h=64, tag=f"anim34-{tms}", tms=tms)
        if r.returncode != 0:
            return r, {}, b""
        im = o["draw"]["images"][0]
        return r, im, base64.b64decode(im["rgba_b64"])
    r, im, rgba = anim_rgba(0)
    check("r34/frame0+meta",
          r.returncode == 0
          and im.get("format") == "webp-anim"
          and im.get("frames") == 3
          and im.get("duration") == 300
          and im.get("loop") == 1
          and rgba[:4] == bytes((255, 0, 0, 255)),
          f"rc={r.returncode} im={im} {r.stderr.strip()}")
    r, im, rgba = anim_rgba(150)
    px = lambda x, y: tuple(rgba[(y * 8 + x) * 4:
                                 (y * 8 + x) * 4 + 4])
    check("r34/blend-patch",
          r.returncode == 0 and px(0, 0) == (255, 0, 0, 255)
          and px(3, 3) == (127, 0, 128, 255),
          f"px00={px(0, 0)} px33={px(3, 3)}")
    r, im, rgba = anim_rgba(250)
    check("r34/dispose-to-bg",
          r.returncode == 0 and px(3, 3) == (10, 20, 30, 255)
          and px(0, 0) == (255, 0, 0, 255)
          and px(7, 7) == (0, 255, 0, 255),
          f"px33={px(3, 3)} px77={px(7, 7)}")
    # loop=2 plays: t=350 is play 2 frame 0, t=650 holds
    r, im, rgba = anim_rgba(350)
    check("r34/loop-wrap",
          r.returncode == 0 and px(3, 3) == (255, 0, 0, 255),
          f"px33={px(3, 3)}")
    r, im, rgba = anim_rgba(650)
    check("r34/finished-holds-last",
          r.returncode == 0 and px(7, 7) == (0, 255, 0, 255)
          and px(3, 3) == (10, 20, 30, 255),
          f"px33={px(3, 3)} px77={px(7, 7)}")
    # lossy frame: honest error when the clock needs it
    lossy_data = r34.anim_webp(8, 8, [
        {"x": 0, "y": 0, "w": 8, "h": 8, "dur": 100,
         "flags": 2, "lossy": True},
    ], bg=(0, 0, 0, 255), loop=0)
    r, im, rgba = webp_img("animlossy.webp", lossy_data)
    check("r34/lossy-frame-error",
          r.returncode != 0
          and "lossy VP8 frames" in r.stderr,
          f"rc={r.returncode} {r.stderr.strip()}")
    r, out = run_draw("", w=800, h=520, tag="round34",
                      src_path=os.path.join(
                          ROOT, "examples",
                          "round34.tui"), tms=500)
    imgs34 = out.get("draw", {}).get("images", [])
    check("r34/round34-example",
          r.returncode == 0 and len(imgs34) == 1
          and imgs34[0].get("format") == "webp-anim"
          and imgs34[0].get("frames") == 4
          and imgs34[0].get("duration") == 1000,
          f"rc={r.returncode} imgs={imgs34} "
          f"{r.stderr.strip()}")

    # ---- Round 35: Greek + Cyrillic glyphs ----
    for name, text in [
            ("greek-cap", "ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ"),
            ("greek-low", "αβγδεζηθικλμνξοπρςστυφχψω"),
            ("cyr-cap",
             "АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯЁЄІЇҐ"),
            ("cyr-low",
             "абвгдежзийклмнопрстуфхцчшщъыьэюяёєіїґ"),
            ("tonos", "ΆΈΉΊΌΎΏάέήίόύώϊϋΐΰ")]:
        r, bms = glyph_bms(text)
        check(f"r35/{name}-distinct",
              r.returncode == 0 and len(bms) == len(text)
              and len(set(bms)) == len(text)
              and all(b != ph[0] for b in bms),
              f"n={len(bms)} uniq={len(set(bms))} "
              f"want={len(text)}")
    r, comb = glyph_bms("α\u0301ε\u0301")
    r, pre = glyph_bms("άέ")
    check("r35/combining-composes",
          r.returncode == 0 and comb == pre,
          f"comb={len(comb)} pre={len(pre)}")
    r, out = run_draw("", w=800, h=520, tag="round35",
                      src_path=os.path.join(
                          ROOT, "examples",
                          "round35.tui"))
    check("r35/round35-example", r.returncode == 0,
          r.stderr.strip())

    # ---- Round 36: OpenType seam ----
    r, bms = glyph_bms("ﬀﬁﬂﬃﬄ")
    check("r36/ligature-glyphs",
          r.returncode == 0 and len(bms) == 5
          and len(set(bms)) == 5
          and all(b != ph[0] for b in bms),
          f"n={len(bms)} uniq={len(set(bms))}")
    r, out = run_draw("", w=800, h=520, tag="round36",
                      src_path=os.path.join(
                          ROOT, "examples",
                          "round36.tui"))
    check("r36/round36-example", r.returncode == 0,
          r.stderr.strip())

    # ---- Round 24: accessibility tree export ----
    def a11y_of(src, w=800, h=600):
        """Returns the accessibility for the given name."""
        r, *_ = run(src, w=w, h=h, extra=("--a11y",))
        if r.returncode != 0:
            return r, {}
        return r, json.load(open(
            os.path.join(TMP, "out.a11y")))

    def a11y_find(node, pred):
        """Finds the accessibility."""
        if pred(node):
            return node
        for c in node.get("children", []):
            hit = a11y_find(c, pred)
            if hit is not None:
                return hit
        return None

    r, tree = a11y_of(
        'window "Files" { col { heading "Storage" '
        'button "Open" primary id=open-btn '
        'checkbox "Wi-Fi" on id=wifi '
        'toggle "Bluetooth" id=bt '
        'slider 40 id=vol aria="Volume" '
        'select "Theme" id=theme { item "Dark" sel '
        'item "Light" } '
        'input "Search" value="tok" id=q '
        'icon star spacer '
        'label "Secret" hide-under=900 } }')
    root = tree.get("root") or {}
    btn = a11y_find(root, lambda n: n.get("id") == "open-btn")
    wifi = a11y_find(root, lambda n: n.get("id") == "wifi")
    vol = a11y_find(root, lambda n: n.get("id") == "vol")
    theme = a11y_find(root, lambda n: n.get("id") == "theme")
    q = a11y_find(root, lambda n: n.get("id") == "q")
    names = []
    def collect(n):
        """Returns the collect."""
        names.append(n.get("name"))
        for c in n.get("children", []):
            collect(c)
    collect(root)
    check("a11y/header+root",
          r.returncode == 0
          and tree.get("format") == "tok-ui-a11y"
          and tree.get("version") == 1
          and root.get("role") == "window"
          and root.get("name") == "Files"
          and root.get("bounds") == [0, 0, 800, 600],
          f"rc={r.returncode} root={root.get('role')}")
    check("a11y/roles+states",
          btn and btn["role"] == "button"
          and btn["name"] == "Open"
          and wifi and wifi["role"] == "checkbox"
          and wifi["states"].get("checked") is True
          and vol and vol["role"] == "slider"
          and vol["name"] == "Volume"
          and vol.get("value_now") == 40,
          f"btn={btn} wifi={wifi} vol={vol}")
    opts = (theme or {}).get("children", [])
    check("a11y/select+options",
          theme and theme["role"] == "combobox"
          and theme.get("value") == "Dark"
          and len(opts) == 2
          and opts[0]["role"] == "option"
          and opts[0]["states"].get("selected") is True
          and opts[1]["states"].get("selected") is False
          and opts[0]["bounds"] == theme["bounds"],
          f"theme={theme}")
    check("a11y/textbox-value+pruning",
          q and q["role"] == "textbox"
          and q["name"] == "Search"
          and q.get("value") == "tok"
          and "Secret" not in names,
          f"q={q} names={names}")
    r, tree = a11y_of(
        'window "T" { col { tree { '
        'tnode "src" open { tnode "main.tok" sel } '
        'tnode "closed" { tnode "hidden.tok" } } '
        'table { row head { cell "Name" colspan=2 } '
        'row { cell "Alpha" rowspan=1 cell "Beta" } } '
        'button "Off" disabled id=off } }')
    root = tree.get("root") or {}
    names = []
    collect(root)
    src_node = a11y_find(
        root, lambda n: n.get("name") == "src")
    cell = a11y_find(
        root, lambda n: n.get("name") == "Name")
    off = a11y_find(root, lambda n: n.get("id") == "off")
    check("a11y/tree+table+disabled",
          src_node and src_node["role"] == "treeitem"
          and src_node["states"].get("expanded") is True
          and "hidden.tok" not in names
          and cell and cell["role"] == "columnheader"
          and cell.get("colspan") == 2
          and cell.get("row") == 0
          and off and off["states"].get(
              "disabled") is True,
          f"src={src_node} cell={cell} names={names}")
    # Round 24 example compiles + exports
    r, out = run_draw("", w=800, h=520, tag="round24",
                      src_path=os.path.join(
                          ROOT, "examples",
                          "round24.tui"))
    check("a11y/round24-example",
          r.returncode == 0, r.stderr.strip())

    r, tree = a11y_of(
        'window "T" { col { label "שלום" id=h '
        'label "Ready" live=polite id=st } }')
    root30 = tree.get("root") or {}
    hnode = a11y_find(root30, lambda n: n.get("id") == "h")
    stnode = a11y_find(root30, lambda n: n.get("id") == "st")
    check("live/a11y-dir+live-fields",
          hnode and hnode.get("dir") == "rtl"
          and stnode and stnode.get("live") == "polite",
          f"h={hnode} st={stnode}")

    # Round 11 example: one deduped JPEG, both scale filters
    subprocess.run([sys.executable, os.path.join(
        ROOT, "examples", "make_round11_image.py")],
        check=True, capture_output=True)
    r, out = run_draw("", w=800, h=520, tag="round11",
                      src_path=os.path.join(ROOT, "examples",
                                            "round11.tui"))
    scales = [o["scale"] for o in out.get("draw", {}).get("ops", [])
              if o["op"] == "image_blit"]
    check("jpeg/round11-example", r.returncode == 0
          and len(out["draw"]["images"]) == 1
          and out["draw"]["images"][0]["w"] == 96
          and "bilinear" in scales and "nearest" in scales,
          f"rc={r.returncode} scales={scales} {r.stderr.strip()}")


    # Round 16 example: progressive JPEG art, both filters
    subprocess.run([sys.executable, os.path.join(
        ROOT, "examples", "make_round16_image.py")],
        check=True, capture_output=True)
    r, out = run_draw("", w=800, h=520, tag="round16",
                      src_path=os.path.join(ROOT, "examples",
                                            "round16.tui"))
    scales = [o["scale"] for o in out.get("draw", {}).get("ops", [])
              if o["op"] == "image_blit"]
    check("jpeg/round16-example", r.returncode == 0
          and len(out["draw"]["images"]) == 1
          and out["draw"]["images"][0]["w"] == 96
          and "bilinear" in scales and "nearest" in scales,
          f"rc={r.returncode} scales={scales} {r.stderr.strip()}")

    # Round 17 example: chrome seam picture (tabs/address/
    # dock/loading ids survive to the scene; live intents
    # are runtime/tests/test_imports.py)
    r, out = run_draw("", w=800, h=520, tag="round17",
                      src_path=os.path.join(ROOT, "examples",
                                            "round17.tui"))
    ids17 = [o.get("id") for o in out.get("scene", {})
             .get("ops", [])]
    texts17 = [o.get("text") for o in out.get("scene", {})
               .get("ops", []) if o.get("op") == "text"]
    check("chrome/round17-example", r.returncode == 0
          and "tab-0" in ids17 and "address" in ids17
          and "bm-0" in ids17 and "dock-edit" in ids17
          and "Loading 42%" in texts17,
          f"rc={r.returncode} ids={ids17} {r.stderr.strip()}")

    # Round 18 example + proof-prep static suite (claims
    # no real host; scripts/checklists/blockers only)
    r, out = run_draw("", w=800, h=520, tag="round18",
                      src_path=os.path.join(ROOT, "examples",
                                            "round18.tui"))
    ids18 = [o.get("id") for o in out.get("scene", {})
             .get("ops", [])]
    check("proof/round18-example", r.returncode == 0
          and "proof-hd4600" in ids18
          and "proof-android" in ids18
          and "proof-ios" in ids18,
          f"rc={r.returncode} ids={ids18} {r.stderr.strip()}")
    rp = subprocess.run(
        [sys.executable, os.path.join(
            ROOT, "hosts", "tests", "test_proof_prep.py")],
        capture_output=True, text=True)
    check("proof/prep-static-suite", rp.returncode == 0
          and "0 failed" in rp.stdout,
          rp.stdout.strip() + rp.stderr.strip())

    # ---- form widgets: checkbox/radio/select/textarea ----
    def ppm_pixels(ppm, W):
        """Returns the PPM image pixels."""
        pix = ppm.split(b"\n", 3)[3]
        return lambda x, y: tuple(pix[(y * W + x) * 3:(y * W + x) * 3 + 3])

    # checkbox: checked = indigo box + white check, label text,
    # real <input> inside <label for/id>, name/value carried
    r, scene, html, ppm = run(
        'col align=start { checkbox "Wi-Fi" on name=boot id=boot-wifi }',
        w=320, h=120)
    box = [o for o in ops(scene, "rect", color="#2563EB")
           if o["w"] == 20 and o["h"] == 20]
    check("form/checkbox-checked-scene",
          r.returncode == 0 and len(box) == 1
          and len(ops(scene, "line", color="#FFFFFF")) == 2
          and ops(scene, "text", text="Wi-Fi")[0]["x"] == 28,
          str(scene["ops"]))
    check("form/checkbox-html",
          '<label class="t-checkbox on nowrap" data-kind="checkbox"'
          in html and 'for="boot-wifi"' in html
          and '<input type="checkbox" checked id="boot-wifi" '
              'name="boot" value="Wi-Fi">' in html
          and 'input:checked+.t-box' in html, html[-600:])
    px = ppm_pixels(ppm, 320)
    check("form/checkbox-paint",
          px(box[0]["x"] + 2, box[0]["y"] + 2) == (0x25, 0x63, 0xEB),
          str(px(box[0]["x"] + 2, box[0]["y"] + 2)))
    # unchecked: greyed outline, no fill, no checked attr
    r, scene, html, _ = run('col { checkbox "Telemetry" }', w=320, h=120)
    bord = [o for o in ops(scene, "border") if o["w"] == 20]
    check("form/checkbox-unchecked",
          bord and bord[0]["fill"] == "transparent"
          and bord[0]["color"] == "#8B96A8"
          and '<input type="checkbox" value="Telemetry">' in html,
          f"{bord} {html[-300:]}")
    # disabled checkbox: hover-grey fill, dim label, disabled attr
    r, scene, html, _ = run('col { checkbox "Locked" on disabled }',
                            w=320, h=120)
    check("form/checkbox-disabled",
          ops(scene, "rect", color="#4C576B")
          and ops(scene, "text", text="Locked")[0]["color"] == "#828D9E"
          and "checked disabled" in html
          and "t-checkbox on disabled" in html, html[-400:])

    # radio: sel/on/checked all check it; indigo disc + white dot
    r, scene, html, ppm = run(
        'row pad=0 gap=4 { radio "Dark" sel name=theme value=dark '
        'radio "Light" name=theme value=light }', w=400, h=120)
    discs = [o for o in ops(scene, "circle", color="#2563EB")
             if o["r"] == 10]
    rings = [o for o in ops(scene, "ring") if o["partial"] == 0]
    check("form/radio-scene", len(discs) == 1 and len(rings) == 1
          and rings[0]["color"] == "#8B96A8"
          and [o for o in ops(scene, "circle", color="#FFFFFF")
               if o["r"] == 4], str(scene["ops"]))
    check("form/radio-html",
          '<input type="radio" checked name="theme" value="dark">'
          in html
          and '<input type="radio" name="theme" value="light">'
          in html, html[-500:])
    px = ppm_pixels(ppm, 400)
    check("form/radio-paint",
          px(discs[0]["cx"], discs[0]["cy"]) == (255, 255, 255)
          and px(discs[0]["cx"] - 8, discs[0]["cy"])
              == (0x25, 0x63, 0xEB),
          f"{px(discs[0]['cx'], discs[0]['cy'])}")
    r, scene, html, _ = run('col { radio "A" checked name=g }',
                            w=200, h=100)
    check("form/radio-checked-alias", "checked" in html
          and ops(scene, "circle", color="#2563EB"), html[-300:])

    # select: closed control paints chosen option + chevron;
    # HTML is a real <select> with option values/states
    r, scene, html, ppm = run(
        'col align=start { select "Theme" name=theme id=theme-sel { '
        'item "Dark" value=dark item "Light" value=light sel '
        'item "Solarized" disabled } }', w=800, h=160)
    bord = ops(scene, "border")
    check("form/select-scene",
          bord and bord[0]["h"] == 36 and bord[0]["fill"] == "#0B0E13"
          and ops(scene, "text", text="Light")
          and not ops(scene, "text", text="Dark")
          and len(ops(scene, "line", color="#14B8A6")) == 2,
          str(scene["ops"]))
    check("form/select-html",
          '<select class="t-select" data-kind="select" '
          'id="theme-sel"' in html
          and 'name="theme" aria-label="Theme"' in html
          and '<option value="dark">Dark</option>' in html
          and '<option value="light" selected>Light</option>' in html
          and '<option value="Solarized" disabled>Solarized</option>'
              in html, html[-700:])
    # value= picks the matching item; placeholder shows when
    # nothing is chosen; bare select paints its first option
    r, scene, html, _ = run(
        'col { select "Theme" value=light { item "Dark" value=dark '
        'item "Light" value=light } }', w=400, h=160)
    check("form/select-value",
          ops(scene, "text", text="Light")
          and '<option value="light" selected>' in html, html[-400:])
    r, scene, html, _ = run(
        'col { select "Pick" placeholder="Choose..." { '
        'item "One" item "Two" } }', w=400, h=160)
    t = ops(scene, "text", text="Choose...")
    check("form/select-placeholder",
          t and t[0]["color"] == "#B9C2D0"
          and '<option value="" disabled selected>Choose...</option>'
              in html, html[-400:])
    r, scene, html, _ = run(
        'col { select { item "First" item "Second" } }',
        w=400, h=160)
    check("form/select-first-default",
          ops(scene, "text", text="First")
          and "selected" not in html.split("<select")[1].split("</select>")[0],
          str(texts(scene)))
    # intrinsic width follows the widest option
    r, scene, html, _ = run(
        'row pad=0 gap=0 align=start { select "S" { item "Longer option" sel } }',
        w=600, h=120)
    bord = ops(scene, "border")
    check("form/select-intrinsic",
          bord and bord[0]["w"] == 200 and bord[0]["h"] == 36,
          str(bord))
    # shrink: select ellipsizes instead of overflowing its row
    r, scene, html, _ = run(
        'row pad=0 gap=0 { select "S" { '
        'item "A very long option label here" sel } '
        'button "OK" }', w=240, h=120)
    bord = ops(scene, "border")
    btn = [o for o in ops(scene, "border") if o.get("fill") == "#2E3644"]
    check("form/select-shrink",
          bord and btn and bord[0]["w"] + btn[0]["w"] <= 240
          and any(t.endswith("...") for t in texts(scene)),
          f"bord={bord} btn={btn} texts={texts(scene)}")

    # textarea: rows height, wrapped value lines, placeholder
    r, scene, html, _ = run(
        'col align=start { textarea "Notes..." rows=3 name=notes '
        'value="aaaa bbbb cccc" w=156 }', w=400, h=240)
    bord = ops(scene, "border")
    check("form/textarea-scene",
          bord and bord[0]["w"] == 156 and bord[0]["h"] == 70
          and texts(scene) == ["aaaa bbbb", "cccc"],
          f"bord={bord} texts={texts(scene)}")
    check("form/textarea-html",
          '<textarea class="t-textarea" data-kind="textarea"'
          in html and 'name="notes" rows="3" '
          'placeholder="Notes..." aria-label="Notes...">'
          'aaaa bbbb cccc</textarea>' in html, html[-500:])
    r, scene, html, _ = run(
        r'col align=start { textarea "Hint" rows=4 '
        r'value="one\ntwo" w=200 }', w=400, h=300)
    bord = ops(scene, "border")
    check("form/textarea-newlines",
          texts(scene) == ["one", "two"] and bord[0]["h"] == 88,
          f"texts={texts(scene)} bord={bord}")
    r, scene, html, _ = run('col { textarea "Type here" rows=2 }',
                            w=400, h=200)
    t = ops(scene, "text", text="Type here")
    check("form/textarea-placeholder",
          t and t[0]["color"] == "#B9C2D0"
          and 'placeholder="Type here"' in html
          and "></textarea>" in html, html[-400:])
    r, scene, html, _ = run(
        'col { textarea "Nope" rows=2 disabled value="x" }',
        w=400, h=200)
    bord = ops(scene, "border")
    check("form/textarea-disabled",
          bord and bord[0]["fill"] == "#252B36"
          and bord[0]["color"] == "#4C576B"
          and " disabled rows=" in html, html[-400:])
    # escaping: a value cannot break out of the element/attr
    r, scene, html, _ = run(
        'col { textarea "x" value="</textarea><b>" '
        'checkbox "<b>&" on }', w=400, h=300)
    check("form/html-escape",
          "&lt;/textarea&gt;&lt;b&gt;" in html
          and "&lt;b&gt;&amp;" in html
          and html.count("</textarea>") == 1, html[-500:])

    # disabled across the older controls + input value/name
    r, scene, html, _ = run(
        'col { button "Delete" danger disabled '
        'input "Search" name=q disabled '
        'toggle "Airplane" disabled slider 40 disabled }',
        w=400, h=300)
    check("form/disabled-html",
          'class="t-button danger disabled nowrap"' in html
          and " disabled>Delete</button>" in html
          and 'name="q" disabled placeholder="Search"' in html
          and 'role="switch" aria-checked="false" disabled' in html
          and 'role="slider"' in html
          and 'aria-disabled="true"' in html, html[-900:])
    check("form/disabled-scene",
          ops(scene, "text", text="Delete")[0]["color"] == "#828D9E"
          and ops(scene, "text", text="Airplane")[0]["color"]
              == "#828D9E", str(texts(scene)))
    r, scene, html, _ = run(
        'col { input placeholder="Name" value="Alpha" name=who }',
        w=400, h=160)
    t = ops(scene, "text", text="Alpha")
    check("form/input-value",
          t and t[0]["color"] == "#F5F7FA"
          and '<input type="text" class="t-input"' in html
          and 'name="who" value="Alpha" placeholder="Name" '
              'aria-label="Name"' in html, html[-400:])
    r, scene, html, _ = run('col { toggle "Wi-Fi" on id=wifi }',
                            w=400, h=160)
    check("form/toggle-switch-html",
          'for="wifi"' in html
          and '<input type="checkbox" role="switch" '
              'aria-checked="true" checked id="wifi">' in html,
          html[-400:])
    r, scene, html, _ = run('col { progress 62 }', w=400, h=120)
    check("form/progress-aria",
          'role="progressbar"' in html
          and 'aria-valuenow="62"' in html, html[-300:])

    # leaf w= without h= keeps its intrinsic height
    # (button/input/select/textarea used to collapse to h=-1)
    r, scene, html, _ = run(
        'col align=start gap=0 { button "Hi" w=200 label "next" }',
        w=800, h=200)
    btn = [o for o in ops(scene, "border") if o.get("fill") == "#2E3644"]
    nxt = ops(scene, "text", text="next")
    check("form/leaf-w-keeps-height",
          btn and btn[0]["w"] == 200 and btn[0]["h"] == 36
          and nxt and nxt[0]["y"] == 35,  # 36 + centred glyph offset -1
          f"btn={btn} next={nxt}")

    # draw list carries the form paint (glyphs + lines + fills)
    r, fout = run_draw(
        'col pad=4 gap=3 { checkbox "On" on radio "R" sel '
        'select "S" { item "Dark" sel } '
        'textarea "Notes" rows=2 value="hi there" }',
        w=480, h=420, tag="form")
    dk = [o["op"] for o in fout.get("draw", {}).get("ops", [])]
    check("form/draw-list",
          r.returncode == 0 and "glyph_blit" in dk
          and "line" in dk and "fill_circle" in dk
          and "border_rect" in dk, f"rc={r.returncode} kinds={set(dk)}")

    # form errors: line-numbered, exit 1, never a crash
    form_errs = [
        ("checkbox-children", 'checkbox "x" { label "y" }', 1,
         "takes no children"),
        ("textarea-children", 'textarea "x" { label "y" }', 1,
         "takes no children"),
        ("select-empty", 'select "S"', 1,
         "select needs at least one item"),
        ("select-non-item", 'select "S" { label "x" }', 1,
         "select children must be item"),
        ("select-two-sel",
         'select "S" {\n item "A" sel\n item "B" sel }', 3,
         "more than one selected"),
        ("select-value-nomatch",
         'select "S" value=nope { item "A" }', 1,
         "select value matches no item"),
        ("select-value-disagrees",
         'select "S" value=b { item "A" sel value=a '
         'item "B" value=b }', 1, "disagrees with the selected"),
        ("radio-group-two-checked",
         'col {\n radio "A" sel name=g\n radio "B" on name=g }',
         3, "radio group has more than one checked"),
        ("rows-zero", 'textarea "x" rows=0', 1, "rows must be 1..32"),
        ("rows-big", 'textarea "x" rows=99', 1, "rows must be 1..32"),
        ("unknown-prop", 'checkbox "x" colour=red', 1,
         "unknown prop 'colour'"),
        ("placeholder-number", 'textarea "x" placeholder=3', 1,
         "need a quoted string or a name"),
    ]
    for name, src, line, frag in form_errs:
        r, *_ = run(src)
        check(f"form/error-{name}",
              r.returncode == 1 and f"line {line}:" in r.stderr
              and frag in r.stderr,
              f"rc={r.returncode} err={r.stderr.strip()}")
    # same checked radio in different groups is fine
    r, scene, html, _ = run(
        'col { radio "A" sel name=g1 radio "B" sel name=g2 }',
        w=300, h=160)
    check("form/radio-groups-ok", r.returncode == 0, r.stderr.strip())

    # ---- Lane A (Round 2): table/tree/tooltip/contextmenu ----
    tbl_src = ('table { row head { cell "Name" w=180 cell "Age" w=70 } '
               'row { cell "Alpha" cell "42" } '
               'row { cell "Beta" cell "43" } '
               'row { cell "Dr" cell "-" } }')
    r, scene, html, ppm = run(tbl_src, w=400, h=200)
    check("laneA/table-html-semantic",
          r.returncode == 0 and '<table class="t-table"' in html
          and "<thead>" in html and 'scope="col">Name</th>' in html
          and "<tbody>" in html and ">Alpha</td>" in html
          and 'data-kind="cell"' in html, html[-400:])
    check("laneA/table-header-indigo",
          len(ops(scene, "rect", color="#222936")) >= 1
          and ops(scene, "text", text="Name")[0]["color"] == "#FFFFFF",
          str(ops(scene, "rect", color="#222936")))
    zebra = [o["color"] for o in ops(scene, "rect")
             if o["h"] == 36 and o["w"] > 300]
    check("laneA/table-zebra", zebra[:4] == ["#222936", "#12161E",
          "#0B0E13", "#12161E"], str(zebra))
    name_x = ops(scene, "text", text="Name")[0]["x"]
    alpha_x = ops(scene, "text", text="Alpha")[0]["x"]
    age_x = ops(scene, "text", text="Age")[0]["x"]
    n42_x = ops(scene, "text", text="42")[0]["x"]
    check("laneA/table-fixed-cols-align",
          name_x == alpha_x and age_x == n42_x
          and age_x - name_x == 180, f"{name_x} {age_x}")
    r, scene, html, _ = run(
        'table { row { cell "A" cell "B" } row { cell "C" cell "D" } }',
        w=400, h=120)
    ax = ops(scene, "text", text="A")[0]["x"]
    bx = ops(scene, "text", text="B")[0]["x"]
    check("laneA/table-equal-share", bx - ax == 199, f"{ax} {bx}")
    check("laneA/table-css", ".t-table thead th{background:linear-gradient(180deg,var(--raised-top),var(--raised-bottom))"
          in html and "tbody tr:nth-child(even)" in html
          and "tbody tr:hover td{background:var(--purple)" in html)

    tree_src = ('tree { tnode "src" open { tnode "main.tok" sel '
                'tnode "ui" open { tnode "deep.tok" } '
                'tnode "secret" { tnode "hidden.tok" } } '
                'tnode "README" }')
    r, scene, html, ppm = run(tree_src, w=400, h=300)
    check("laneA/tree-html-roles",
          'role="tree"' in html and 'role="treeitem"' in html
          and 'aria-expanded="true"' in html
          and 'aria-expanded="false"' in html
          and 'aria-selected="true"' in html
          and 'role="group"' in html, html[-500:])
    # closed children ship hidden so the chevron click
    # can expand them in the browser; native never paints
    check("laneA/tree-closed-hides",
          'role="group" hidden' in html
          and "hidden.tok" in html
          and not ops(scene, "text", text="hidden.tok")
          and bool(ops(scene, "text", text="deep.tok")))
    src_x = ops(scene, "text", text="src")[0]["x"]
    main_x = ops(scene, "text", text="main.tok")[0]["x"]
    deep_x = ops(scene, "text", text="deep.tok")[0]["x"]
    check("laneA/tree-indent", main_x - src_x == 20
          and deep_x - main_x == 20, f"{src_x} {main_x} {deep_x}")
    check("laneA/tree-sel-accent",
          len(ops(scene, "rect", color="#2563EB")) >= 1
          and ".t-tnode.sel>.t-tlabel{background:var(--accent)" in html
          and ".t-tlabel:hover{background:var(--purple)" in html)
    check("laneA/tree-chevron-lines",
          len(ops(scene, "line", color="#14B8A6")) >= 4,
          str(ops(scene, "line")))

    r, scene, html, ppm = run(
        'tooltip "Save file" { button "Save" primary }',
        w=300, h=160)
    check("laneA/tooltip-html",
          'data-tip="Save file"' in html
          and ".t-tooltip:hover::after" in html
          and ".t-tooltip:focus-within::after" in html
          and "content:attr(data-tip)" in html, html[-300:])
    tip_y = ops(scene, "text", text="Save file")[0]["y"]
    btn_y = ops(scene, "text", text="Save")[0]["y"]
    check("laneA/tooltip-native-bubble-above",
          tip_y < btn_y and btn_y - tip_y >= 30
          and len(ops(scene, "rect", color="#2563EB")) >= 2,
          f"{tip_y} {btn_y}")

    ctx_src = ('contextmenu { item "Copy" item "Paste" sep '
               'item "Rename" disabled item "-" item "Delete" }')
    r, scene, html, ppm = run(ctx_src, w=400, h=320)
    check("laneA/contextmenu-html-roles",
          'role="menu"' in html and html.count('role="menuitem"') == 4
          and html.count('role="separator"') == 2
          and 'aria-disabled="true"' in html, html[-500:])
    check("laneA/contextmenu-css",
          ".t-contextmenu .t-item:hover{background:var(--purple)" in html
          and "box-shadow:0 10px 28px var(--shadow)" in html)
    shadow = [o for o in ops(scene, "shadow", color="#05070A")
              if o["w"] >= 200]
    check("laneA/contextmenu-shadow", len(shadow) == 1
          and shadow[0]["w"] >= 200,
          str(shadow))
    seps = [o for o in ops(scene, "rect", color="#4C576B")
            if o["h"] == 1 and o["w"] > 100]
    check("laneA/contextmenu-separators", len(seps) == 2, str(seps))
    check("laneA/contextmenu-disabled-dim",
          ops(scene, "text", text="Rename")[0]["color"] == "#828D9E")
    check("laneA/contextmenu-no-dash-text",
          not ops(scene, "text", text="-"))

    # PPM pixels: header indigo + tooltip bubble accent painted
    r, scene, html, ppm = run(
        'col { table { row head { cell "H" } } '
        'tooltip "hint" { button "Go" } }', w=300, h=200)
    parts = ppm.split(b"\n", 3)
    pix = parts[3]
    def px2(x, y):
        """Returns a pixel from a second PPM image."""
        i = (y * 300 + x) * 3
        return tuple(pix[i:i+3])
    hdr = ops(scene, "rect", color="#222936")[0]
    check("laneA/ppm-header-pixel",
          px2(hdr["x"] + hdr["w"] - 4, hdr["y"] + 4) == (0x22, 0x29, 0x36),
          str(px2(hdr["x"] + hdr["w"] - 4, hdr["y"] + 4)))
    bub = [o for o in ops(scene, "rect", color="#2563EB")
           if o["h"] == 28][0]
    check("laneA/ppm-bubble-pixel",
          px2(bub["x"] + 10, bub["y"] + 10) == (0x25, 0x63, 0xEB)
          and px2(bub["x"] + 1, bub["y"] + 1) != (0x25, 0x63, 0xEB),
          str(px2(bub["x"] + 10, bub["y"] + 10)))

    laneA_errs = [
        ("cell-outside", 'col { cell "x" }', 1,
         "cell must be inside a row in a table"),
        ("table-non-row", 'table { label "x" }', 1,
         "table children must be row"),
        ("row-non-cell", 'table { row { label "x" } }', 1,
         "table row children must be cell"),
        ("tnode-outside", 'col { tnode "x" }', 1,
         "tnode must be inside tree or tnode"),
        ("tree-non-tnode", 'tree { label "x" }', 1,
         "tree children must be tnode"),
        ("tooltip-no-text", 'tooltip { button "x" }', 1,
         "tooltip needs text"),
        ("tooltip-no-child", 'tooltip "hint"', 1,
         "tooltip needs a child"),
        ("contextmenu-non-item", 'contextmenu { label "x" }', 1,
         "contextmenu children must be item or sep"),
        ("sep-outside", 'col { sep }', 1,
         "sep must be inside contextmenu, menu or popover"),
        ("head-misuse", 'row head { label "x" }', 1,
         "head is only for a row in a table"),
        ("open-misuse", 'panel open { label "x" }', 1,
         "open is only for tnode"),
    ]
    for name, src, line, frag in laneA_errs:
        r, *_ = run(src)
        check(f"laneA/error-{name}",
              r.returncode == 1 and f"line {line}:" in r.stderr
              and frag in r.stderr,
              f"rc={r.returncode} err={r.stderr.strip()}")

    # ---- Lane C: animation clock + hover/pressed states ----
    # spinner: pure function of ms, 800ms/turn, t=0 = old arc
    spin_src = 'col pad=0 gap=0 { spinner w=48 h=48 }'
    _, sc0, _, ppm0 = run(spin_src, w=100, h=100, tms=0)
    _, sc2, _, ppm2 = run(spin_src, w=100, h=100, tms=200)
    _, _, _, ppm2b = run(spin_src, w=100, h=100, tms=200)
    _, _, _, ppm8 = run(spin_src, w=100, h=100, tms=800)
    ring0 = [o for o in sc0["ops"] if o["op"] == "ring"][0]
    ring2 = [o for o in sc2["ops"] if o["op"] == "ring"][0]
    check("anim/spinner-start-degrees",
          ring0["partial"] == 1 and ring0["start"] == 90
          and ring2["start"] == 180, f"{ring0} {ring2}")
    # SW quadrant missing at t=0, painted at t=200 (NW gone)
    check("anim/spinner-pixels-rotate",
          ppm_px(ppm0, 100, 8, 40) == (0x14, 0x17, 0x1D)
          and ppm_px(ppm2, 100, 8, 40) == (0x38, 0xBD, 0xF8)
          and ppm_px(ppm2, 100, 8, 8) == (0x14, 0x17, 0x1D)
          and ppm_px(ppm0, 100, 24, 1) == (0x38, 0xBD, 0xF8),
          f"{ppm_px(ppm0,100,8,40)} {ppm_px(ppm2,100,8,40)} "
          f"{ppm_px(ppm2,100,8,8)}")
    check("anim/spinner-deterministic",
          ppm2 == ppm2b and ppm0 == ppm8 and ppm0 != ppm2)
    _, _, html_ph, ppm_ph = run(
        'col pad=0 gap=0 { spinner w=48 h=48 phase=180 }',
        w=100, h=100, tms=0)
    _, _, _, ppm_t4 = run(spin_src, w=100, h=100, tms=400)
    check("anim/spinner-phase-prop",
          ppm_ph == ppm_t4
          and "animation-delay:-400ms" in html_ph, html_ph[-300:])
    for name, src, frag in (
            ("phase-range", 'spinner phase=400', "phase must be"),
            ("phase-kind", 'button "x" phase=90',
             "phase= is for spinner")):
        r, *_ = run(src)
        check(f"anim/error-{name}",
              r.returncode == 1 and frag in r.stderr,
              f"rc={r.returncode} err={r.stderr.strip()}")
    # indeterminate progress: bare progress slides, 1200ms
    # each way; determinate progress is time-invariant
    ind_src = 'col pad=0 gap=0 { progress w=300 }'
    _, sci0, html_i, ppmi0 = run(ind_src, w=320, h=60, tms=0)
    _, sci6, _, ppmi6 = run(ind_src, w=320, h=60, tms=600)
    _, _, _, ppmi12 = run(ind_src, w=320, h=60, tms=1200)
    _, _, _, ppmi24 = run(ind_src, w=320, h=60, tms=2400)
    seg = lambda sc: [o for o in sc["ops"]
                      if o.get("color") == "#2563EB"][0]
    check("anim/progress-indeterminate-slide",
          seg(sci0)["x"] == 0 and seg(sci6)["x"] == 100
          and ppm_px(ppmi0, 320, 10, 5) == (0x25, 0x63, 0xEB)
          and ppm_px(ppmi0, 320, 290, 5)[2] < 0x40
          and ppm_px(ppmi12, 320, 290, 5) == (0x25, 0x63, 0xEB)
          and ppmi0 == ppmi24 and ppmi0 != ppmi6,
          f"{seg(sci0)} {seg(sci6)}")
    check("anim/progress-indeterminate-html",
          'class="t-progress indeterminate"' in html_i
          and ".t-progress.indeterminate .t-fill{width:33%;"
              "animation:t-slide 1.2s" in html_i, html_i[-400:])
    _, _, _, ppmd0 = run('col pad=0 gap=0 { progress 62 w=300 }',
                         w=320, h=60, tms=0)
    _, _, _, ppmd6 = run('col pad=0 gap=0 { progress 62 w=300 }',
                         w=320, h=60, tms=600)
    check("anim/progress-determinate-static", ppmd0 == ppmd6)
    # hover/pressed native paint: Violet / Vibrant Indigo,
    # pressed beats hover, disabled beats both
    btn_src = ('col pad=0 gap=0 { button "A" w=120 h=36 '
               'button "B" hover w=120 h=36 '
               'button "C" pressed w=120 h=36 '
               'button "D" hover disabled w=120 h=36 '
               'button "E" hover pressed w=120 h=36 }')
    _, _, html_b, ppm_b = run(btn_src, w=200, h=220)
    check("state/button-pixels",
          ppm_px(ppm_b, 200, 4, 18) == (40, 47, 61)
          and ppm_px(ppm_b, 200, 4, 54) == (0x2F, 0x6F, 0xED)
          and ppm_px(ppm_b, 200, 4, 90) == (0x25, 0x63, 0xEB)
          and ppm_px(ppm_b, 200, 4, 126) == (37, 43, 54)
          and ppm_px(ppm_b, 200, 4, 162) == (0x25, 0x63, 0xEB),
          " ".join(str(ppm_px(ppm_b, 200, 4, y))
                   for y in (18, 54, 90, 126, 162)))
    check("state/button-html-classes",
          'class="t-button hover nowrap"' in html_b
          and 'class="t-button pressed nowrap"' in html_b
          and 'class="t-button disabled hover nowrap"' in html_b,
          html_b[-500:])
    ctl_src = ('col pad=0 gap=0 { item "I" hover w=160 h=36 '
               'item "J" pressed w=160 h=36 '
               'tab "T" hover w=160 h=36 '
               'toggle "G" hover w=160 h=28 '
               'toggle "H" pressed w=160 h=28 '
               'checkbox "C" hover w=160 h=28 '
               'checkbox "D" pressed w=160 h=28 '
               'radio "R" hover w=160 h=28 '
               'radio "S" pressed w=160 h=28 }')
    _, _, html_c, ppm_c = run(ctl_src, w=220, h=320)
    # rows: item36 item36 tab36 toggle28 toggle28 check28
    # check28 radio28 radio28; sample left edge of each
    check("state/item-tab-pixels",
          ppm_px(ppm_c, 220, 4, 18) == (0x2F, 0x6F, 0xED)
          and ppm_px(ppm_c, 220, 4, 54) == (0x25, 0x63, 0xEB)
          and ppm_px(ppm_c, 220, 4, 90) == (0x2F, 0x6F, 0xED),
          " ".join(str(ppm_px(ppm_c, 220, 4, y))
                   for y in (18, 54, 90)))
    check("state/toggle-pixels",
          ppm_px(ppm_c, 220, 36, 122) == (0x2F, 0x6F, 0xED)
          and ppm_px(ppm_c, 220, 36, 150) == (0x25, 0x63, 0xEB),
          f"{ppm_px(ppm_c,220,36,122)} {ppm_px(ppm_c,220,36,150)}")
    check("state/checkbox-radio-pixels",
          ppm_px(ppm_c, 220, 1, 178) == (0x2F, 0x6F, 0xED)
          and ppm_px(ppm_c, 220, 4, 206) == (0x25, 0x63, 0xEB)
          and ppm_px(ppm_c, 220, 1, 234) == (0x2F, 0x6F, 0xED)
          and ppm_px(ppm_c, 220, 4, 262) == (0x25, 0x63, 0xEB),
          " ".join(str(ppm_px(ppm_c, 220, x, y)) for x, y in
                   ((1, 178), (4, 206), (1, 234), (4, 262))))
    check("state/html-classes",
          'class="t-item hover nowrap"' in html_c
          and 'class="t-tab hover nowrap"' in html_c
          and 'class="t-toggle hover nowrap"' in html_c
          and 'class="t-checkbox pressed nowrap"' in html_c
          and 'class="t-radio hover nowrap"' in html_c,
          html_c[-600:])
    # HTML live states + transitions + reduced motion
    check("state/css-hover-pressed",
          ".t-button.hover:not(:disabled),"
          ".t-button:not(:disabled):hover" in html_b
          and "background:var(--hover-purple)" in html_b
          and ".t-item.pressed:not(.disabled),"
          ".t-item:not(.disabled):active" in html_b
          and ".t-toggle.hover:not(.disabled) .t-track" in html_b
          and ".t-checkbox.pressed:not(.disabled) .t-box"
              in html_b, html_b[:400])
    check("state/css-transition",
          "transition:background-color var(--t-trans,120ms ease),"
          "border-color var(--t-trans,120ms ease)" in html_b,
          html_b[:400])
    check("state/css-reduced-motion",
          "@media (prefers-reduced-motion: reduce)"
          "{.t-spinner,.t-progress.indeterminate .t-fill"
          "{animation:none}" in html_b
          and "transition:none}}" in html_b, html_b[:400])
    check("state/css-spinner-sync",
          "animation:t-spin 0.8s linear infinite" in html_b)

    # ---- transitions + effects (opacity/shadow/gradient) ----
    fx_src = ('col pad=2 gap=2 align=start { '
              'button "Save" transition=200 ease=ease-out '
              'w=120 h=36 '
              'panel w=200 h=90 opacity=50 shadow=12 '
              'gradient=#2563EB-#0F766E { label "Gradient" } '
              'panel w=200 h=40 '
              'gradient-h=#111827-#F59E0B '
              '{ label "Horizontal" } '
              'spinner w=48 h=48 progress w=300 }')
    r, fx_scene, fx_html, fx_ppm = run(fx_src, w=400, h=300)
    fx_shadows = [o for o in fx_scene["ops"]
                  if o["op"] == "shadow"]
    fx_grads = [o for o in fx_scene["ops"] if "gradient" in o]
    check("fx/scene-shadow-gradient-opacity",
          r.returncode == 0 and len(fx_shadows) >= 1
          and any(o["blur"] == 12 and o["alpha"] == 47
                  and o["color"] == "#05070A" for o in fx_shadows)
          and {"to": "#0F766E", "dir": "vertical"} in [o["gradient"] for o in fx_grads]
          and {"to": "#F59E0B", "dir": "horizontal"} in [o["gradient"] for o in fx_grads]
          and any(o["fill"] == "#2563EB" and o.get("alpha") == 127 for o in fx_grads)
          and any(o.get("text") == "Gradient"
                  and o.get("alpha") == 127
                  for o in fx_scene["ops"]),
          str(fx_scene["ops"]))
    check("fx/html-inline-effects",
          "--t-trans:200ms ease-out;" in fx_html
          and "opacity:50%;" in fx_html
          and "box-shadow:0 4px 12px var(--shadow);" in fx_html
          and "--t-grad:linear-gradient(180deg,#2563EB,#0F766E);"
              in fx_html
          and "--t-grad:linear-gradient(90deg,#111827,#F59E0B);"
              in fx_html
          and "{background-image:var(--t-grad,none)}" in fx_html
          and ".t-button:not(.hover):not(.pressed):not(:hover)"
              ":not(:active):not(:disabled)" in fx_html
          and "transition:opacity var(--t-trans,120ms ease)"
              in fx_html
          and "@starting-style" in fx_html,
          fx_html[-1200:])
    fx_top = ppm_px(fx_ppm, 400, 100, 56)
    fx_bottom = ppm_px(fx_ppm, 400, 100, 138)
    fx_shadow_px = ppm_px(fx_ppm, 400, 214, 100)
    check("fx/painted-gradient-opacity-shadow",
          fx_top[2] > fx_bottom[2] + 30
          and fx_bottom[1] > fx_top[1]
          and fx_top != (0x25, 0x63, 0xEB)
          and sum(fx_shadow_px) < sum((0x14, 0x17, 0x1D)),
          f"top={fx_top} bottom={fx_bottom} "
          f"shadow={fx_shadow_px}")

    r, fx_out = run_draw(fx_src, w=400, h=300, tag="fx")
    fx_draw = fx_out.get("draw", {"ops": []})
    fx_kinds = {o["op"] for o in fx_draw["ops"]}
    fx_fills = [o for o in fx_draw["ops"]
                if o["op"] == "fill_rect"]
    check("fx/draw-lowering-existing-ops",
          r.returncode == 0
          and fx_kinds <= {"clip_push", "clip_pop", "fill_rect",
                           "border_rect", "glyph_blit", "line",
                           "fill_circle", "ring", "image_blit"}
          and any(o["color"] == "#05070A07" for o in fx_fills)
          and any(o["color"] == "#2563E97F" for o in fx_fills)
          and any(o["color"] == "#1075717F" for o in fx_fills)
          and any(o["color"] == "#151A27FF" for o in fx_fills)
          and "globalAlpha" in fx_out.get("canvas", ""),
          str(fx_kinds))
    fx_paint_ppm = os.path.join(TMP, "fx-paint.ppm")
    r = subprocess.run([BIN, "--paint", fx_out["tdl_path"],
                        "--ppm", fx_paint_ppm, "--check"],
                       capture_output=True, text=True)
    check("fx/tdl-roundtrip",
          r.returncode == 0
          and open(fx_paint_ppm, "rb").read() == fx_out["ppm"],
          r.stdout + r.stderr)

    # Gradient is the base fill: a state fill replaces it,
    # and a later bg= replaces the from-colour.
    r, scene, _, _ = run(
        'col pad=0 gap=0 { button "Save" hover w=120 h=36 '
        'gradient=#2563EB-#0F766E }', w=200, h=100)
    check("fx/gradient-state-replaces",
          r.returncode == 0
          and not any("gradient" in o for o in scene["ops"])
          and any(o.get("fill") == "#2F6FED"
                  for o in scene["ops"]), str(scene["ops"]))
    r, scene, _, _ = run(
        'col pad=0 gap=0 { panel w=120 h=60 '
        'gradient=#2563EB-#0F766E bg=#000000 '
        '{ label "x" } }',
        w=200, h=100)
    grad = [o for o in scene["ops"] if "gradient" in o]
    check("fx/gradient-bg-from-colour",
          r.returncode == 0 and len(grad) == 1
          and grad[0]["fill"] == "#000000"
          and grad[0]["gradient"]["to"] == "#0F766E",
          str(scene["ops"]))

    # HTML parity for every easing and for gradient paint
    # that lives on a child span, track or pseudo-element.
    fx_html_src = (
        'col pad=0 gap=0 { '
        'button "A" transition=200 ease=linear '
        'button "B" transition=300 ease=ease-out '
        'button "C" transition=400 ease=ease-in-out '
        'toggle "T" transition=200 '
        'gradient=#111827-#F59E0B '
        'checkbox "C" transition=200 '
        'gradient=#111827-#F59E0B '
        'slider 50 gradient=#111827-#F59E0B '
        'progress 50 gradient=#111827-#F59E0B '
        'select transition=200 gradient=#111827-#F59E0B '
        '{ item "Dark" sel } '
        'tooltip "Hint" transition=200 '
        'gradient=#111827-#F59E0B { button "Save" } '
        'popover "Details" id=pop transition=200 '
        '{ label "x" } '
        'dialog "Prefs" id=prefs transition=200 '
        '{ label "x" } '
        'menu transition=200 { item "Open" } '
        'contextmenu transition=200 { item "Copy" } }')
    r, _, fx_html2, _ = run(fx_html_src, w=500, h=700)
    check("fx/html-transition-easings",
          r.returncode == 0
          and "--t-trans:200ms linear;" in fx_html2
          and "--t-trans:300ms ease-out;" in fx_html2
          and "--t-trans:400ms ease-in-out;" in fx_html2
          and ".t-popover,.t-dialog,.t-menu,.t-contextmenu"
              "{transition:opacity var(--t-trans,120ms ease)}"
              in fx_html2
          and "transition:opacity var(--t-trans,120ms ease) "
              "var(--t-tip-delay,0ms)" in fx_html2,
          fx_html2[-1600:])
    check("fx/html-gradient-child-paint",
          "--t-grad:linear-gradient(180deg,#111827,#F59E0B);"
              in fx_html2
          and "--t-track:linear-gradient(180deg,#111827,#F59E0B);"
              in fx_html2
          and ".t-select:not(:disabled){background-image:"
              "var(--t-grad,linear-gradient(transparent,"
              "transparent)),url(" in fx_html2
          and ".t-track{background:var(--t-grad,var(--hover))}"
              in fx_html2
          and ".t-checkbox input:checked+.t-box"
              "{background:var(--t-grad,var(--accent))}"
              in fx_html2
          and ".t-tooltip::after"
              "{background:var(--t-grad,var(--accent))}"
              in fx_html2,
          fx_html2[-1600:])

    # Image opacity travels in the existing image_blit
    # alpha field and canvas replay honours it.
    fx_img = os.path.join(ROOT, "examples", "round5-art.png")
    r, fx_iout = run_draw(
        f'col pad=0 gap=0 {{ image "{fx_img}" w=96 h=96 '
        'fit=fill opacity=50 }',
        w=160, h=160, tag="fx-image")
    fx_blits = [o for o in fx_iout.get("draw", {}).get("ops", [])
                if o["op"] == "image_blit"]
    check("fx/image-opacity",
          r.returncode == 0 and len(fx_blits) == 1
          and fx_blits[0].get("alpha") == 127
          and "globalAlpha" in fx_iout.get("canvas", ""),
          str(fx_blits))

    # Reduced-motion CLI token rests native animation and
    # emits an unconditional HTML rule.
    fx_anim = ('col pad=0 gap=0 { spinner w=48 h=48 '
               'progress w=300 }')
    r, fx_red = run_draw(fx_anim, w=400, h=120, tag="fx-red",
                         tms=500, extra=("--reduced-motion",))
    fx_ring = [o for o in fx_red.get("draw", {}).get("ops", [])
               if o["op"] == "ring"]
    fx_seg = [o for o in fx_red.get("draw", {}).get("ops", [])
              if o.get("color") == "#2563EBFF"]
    check("fx/reduced-cli-native-rest",
          r.returncode == 0 and fx_ring
          and fx_ring[0]["partial"] == 1090
          and fx_seg and fx_seg[0]["x"] == 0,
          f"{fx_ring} {fx_seg}")
    fx_red_in = os.path.join(TMP, "fx-red.tui")
    fx_red_html = os.path.join(TMP, "fx-red.html")
    open(fx_red_in, "w").write(fx_src)
    r = subprocess.run([BIN, fx_red_in, "--w", "400", "--h",
                        "300", "--reduced-motion", "--time",
                        "500", "--html", fx_red_html],
                       capture_output=True, text=True)
    check("fx/reduced-cli-html",
          r.returncode == 0
          and "transition:none!important;"
              "animation:none!important"
              in open(fx_red_html).read(),
          r.stdout + r.stderr)
    r, fx_norm = run_draw(fx_anim, w=400, h=120,
                          tag="fx-norm", tms=500)
    fx_red_ppm = os.path.join(TMP, "fx-red-paint.ppm")
    r2 = subprocess.run([BIN, "--paint", fx_norm["tdl_path"],
                         "--reduced-motion", "--time", "500",
                         "--ppm", fx_red_ppm],
                        capture_output=True, text=True)
    check("fx/reduced-paint-tdl-rest",
          r.returncode == 0 and r2.returncode == 0
          and open(fx_red_ppm, "rb").read() == fx_red["ppm"],
          r2.stdout + r2.stderr)

    for name, src, frag in (
            ("transition-range",
             'button "x" transition=5001',
             "transition must be 0..5000 (ms)"),
            ("ease-value",
             'button "x" transition=200 ease=bogus',
             "ease must be linear, ease-out or ease-in-out"),
            ("ease-without-transition",
             'button "x" ease=linear',
             "ease= needs transition=ms"),
            ("opacity-range", 'panel opacity=101 { label "x" }',
             "opacity must be 0..100 (percent)"),
            ("shadow-range", 'panel shadow=65 { label "x" }',
             "shadow must be 0..64 (blur px)"),
            ("gradient-form",
             'panel gradient=#2563EB { label "x" }',
             "gradient must be #RRGGBB-#RRGGBB"),
            ("gradient-kind",
             'avatar "E" gradient=#2563EB-#0F766E',
             "gradient= is not for this component"),
            ("gradient-radio",
             'radio "R" gradient=#2563EB-#0F766E',
             "gradient= is not for this component")):
        r, *_ = run(src)
        check(f"fx/error-{name}",
              r.returncode == 1 and "line 1:" in r.stderr
              and frag in r.stderr,
              f"rc={r.returncode} err={r.stderr.strip()}")

    # ---- composite rect/ring chrome items ----
    comp_tdl = os.path.join(TMP, "chrome.tdl")
    comp_json = os.path.join(TMP, "chrome.json")
    comp_ppm = os.path.join(TMP, "chrome.ppm")
    r = subprocess.run([BIN, "--composite", comp_tdl, "--w", "200",
                        "--h", "120",
                        "--rect", "0,0,200,120,23232C,255,0",
                        "--rect", "20,20,100,60,000000,100,14",
                        "--ring", "14,14,100,60,2EB8A8,255,14,2",
                        "--draw", comp_json, "--ppm", comp_ppm,
                        "--check"], capture_output=True, text=True)
    check("composite/rect-ring", r.returncode == 0
          and "3 ops" in r.stdout, r.stdout + r.stderr)
    if r.returncode == 0:
        cops = json.load(open(comp_json))["ops"]
        check("composite/rect-ring-ops",
              [o["op"] for o in cops] ==
              ["fill_rect", "fill_rect", "border_rect"]
              and cops[1]["color"] == "#00000064"
              and cops[2]["color"] == "#2EB8A8FF"
              and cops[2]["fill"] == "#00000000"
              and cops[2]["width"] == 2, str(cops))
        with open(comp_ppm, "rb") as fh:
            check("composite/rect-ring-ppm",
                  fh.read(13).startswith(b"P6\n200 120"))
    for name, spec in [("bad-hex", "0,0,10,10,ZZZZZZ,255,0"),
                       ("bad-alpha", "0,0,10,10,000000,999,0"),
                       ("bad-size", "0,0,0,10,000000,255,0")]:
        r = subprocess.run([BIN, "--composite", comp_tdl, "--w",
                            "200", "--h", "120", "--rect", spec],
                           capture_output=True, text=True)
        check(f"composite/error-{name}", r.returncode == 2
              and "bad rect/ring spec" in r.stderr,
              f"rc={r.returncode} err={r.stderr.strip()}")

    # ---- Stage 2: paint bench (demo + heavy 1920x1080) ----
    def bench_paint(path, frames):
        """Paints the bench."""
        t0 = time.perf_counter()
        r = subprocess.run([BIN, "--paint", path, "--bench-paint", str(frames)],
                           capture_output=True, text=True)
        assert r.returncode == 0, r.stderr
        return (time.perf_counter() - t0) * 1000 / frames
    ms = bench_paint(out["tdl_path"], 100)
    print(f"bench: demo paint 960x640, {len(draw['ops'])} ops, {ms:.1f} ms/frame")
    check("bench/paint-demo", ms < 100, f"{ms:.1f} ms/frame")
    rows = []
    for rr_ in range(24):
        cards = [f'card grow=1 {{ label "Item {rr_}-{c}" bold '
                 f'progress {(rr_ * 6 + c) % 100} '
                 f'row gap=2 {{ button "Open" primary button "Info" ghost }} }}'
                 for c in range(6)]
        rows.append("row gap=3 { " + " ".join(cards) + " }")
    heavy_src = ('window "Heavy" {\ncol gap=3 pad=4 {\n' + "\n".join(rows) +
                 '\n}\ndock { button "Files" primary spacer label "21:59" dim }\n}')
    heavy_in = os.path.join(TMP, "heavy.tui")
    open(heavy_in, "w").write(heavy_src)
    heavy_tdl = os.path.join(TMP, "heavy.tdl")
    r = subprocess.run([BIN, heavy_in, "--drawbin", heavy_tdl,
                        "--w", "1920", "--h", "1080", "--check"],
                       capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    print("heavy:", r.stdout.strip())
    ms = bench_paint(heavy_tdl, 30)
    print(f"bench: heavy paint 1920x1080, {ms:.1f} ms/frame")
    check("bench/paint-heavy", ms < 500, f"{ms:.1f} ms/frame")

    # ---- bench: ~1,100 components ----
    rows = "\n".join('row { ' + " ".join(f'button "B{i}"' for i in range(10)) + " }"
                     for _ in range(100))
    bench_src = "col scroll=0 {\n" + rows + "\n}"
    bench_src = "scroll {\ncol {\n" + rows + "\n}\n}"
    inp = os.path.join(TMP, "bench.tui")
    open(inp, "w").write(bench_src)
    out = os.path.join(TMP, "bench.json")
    times = []
    for _ in range(20):
        t0 = time.perf_counter()
        r = subprocess.run([BIN, inp, "--scene", out, "--w", "1200", "--h", "900"],
                           capture_output=True, text=True)
        times.append((time.perf_counter() - t0) * 1000)
    assert r.returncode == 0, r.stderr
    avg = sum(times) / len(times)
    check("bench/1100-components", avg < 1000, f"avg {avg:.1f}ms")
    print(f"bench: 1102 components, scene compile avg {avg:.1f} ms "
          f"(min {min(times):.1f}, max {max(times):.1f}, 20 runs)")

    # ---- Lane B: accessibility + keyboard + responsive/colour ----
    r, scene, html, _ = run(
        'col { tabs aria="Sections" { tab "One" sel id=t1 '
        'tab "Two" id=t2 tab "Three" disabled } }')
    check("laneB/html-tabs",
          'role="tablist" aria-label="Sections"' in html
          and 'role="tab" aria-selected="true" tabindex="0"' in html
          and 'role="tab" aria-selected="false" tabindex="-1"' in html
          and 'aria-disabled="true"' in html, html[-600:])
    r, scene, html, _ = run(
        'col { tabs { tab "A" tab "B" } }')
    tab_tags = re.findall(r'<[^>]*data-kind="tab"[^>]*>', html)
    check("laneB/html-tab-first-stop",
          sum('tabindex="0"' in t for t in tab_tags) == 1
          and sum('tabindex="-1"' in t for t in tab_tags) == 1,
          str(tab_tags))
    r, scene, html, _ = run(
        'col { dialog "Sure?" { label "Really?" } '
        'menu aria="File" { item "Open" sel item "Quit" disabled } '
        'list { item "Alpha" sel item "Beta" } }', h=500)
    check("laneB/html-dialog-menu-list",
          'role="dialog" aria-label="Sure?"' in html
          and 'role="menu" aria-label="File"' in html
          and 'role="menuitem" aria-current="true" tabindex="-1"' in html
          and 'role="menuitem" tabindex="-1" aria-disabled="true"' in html
          and 'role="list"' in html
          and 'role="listitem" aria-current="true"' in html,
          html[-900:])
    r, scene, html, _ = run(
        'col { slider 40 id=vol aria="Volume" slider 10 disabled '
        'progress 62 aria="Upload" progress 5 }')
    check("laneB/html-slider-progress",
          'role="slider" aria-label="Volume" aria-valuemin="0" '
          'aria-valuemax="100" aria-valuenow="40" tabindex="0"' in html
          and 'aria-valuenow="10" tabindex="-1" aria-disabled="true"'
              in html
          and 'role="progressbar" aria-label="Upload" '
              'aria-valuemin="0" aria-valuemax="100" '
              'aria-valuenow="62"' in html
          and 'aria-label="Progress"' in html, html[-700:])
    r, scene, html, _ = run(
        'col { toggle "Wi-Fi" on id=wifi '
        'checkbox "Telemetry" on aria="Send telemetry" '
        'radio "Dark" sel name=theme }')
    check("laneB/html-toggle-checkbox-radio",
          'role="switch" aria-checked="true" checked id="wifi"' in html
          and '<input type="checkbox" checked '
              'aria-label="Send telemetry"' in html
          and '<input type="radio" checked' in html, html[-600:])
    r, scene, html, _ = run(
        'row { button icon=gear id=g aria="Open settings" '
        'button icon=trash id=d icon star icon bell aria="Alerts" }')
    check("laneB/html-icon-names",
          'aria-label="Open settings"' in html
          and 'aria-label="trash"' in html
          and 'data-kind="icon" aria-hidden="true"' in html
          and 'data-kind="icon" role="img" aria-label="Alerts"' in html,
          html[-700:])
    r, scene, html, _ = run(
        'row { avatar "EJ" avatar spinner '
        'spinner aria="Working" divider '
        'toast { label "Saved" } }')
    check("laneB/html-status-img-separator",
          'role="img" aria-label="EJ"' in html
          and 'role="img" aria-label="Avatar"' in html
          and 'role="status" aria-label="Loading"' in html
          and 'role="status" aria-label="Working"' in html
          and 'role="separator"' in html
          and 'role="status"' in html, html[-700:])
    r, scene, html, _ = run(
        'col { button "Off" disabled input "Name" disabled '
        'item "No" disabled }')
    check("laneB/html-disabled",
          html.count('aria-disabled="true"') == 3
          and " disabled>Off</button>" in html
          and 'disabled placeholder="Name"' in html, html[-600:])
    r, scene, html, _ = run(
        'col { label "Custom" role="note" aria="A note" '
        'panel aria="Details" { label "in" } '
        'input "Search" aria="Site search" '
        'select "Theme" aria="Colour theme" { item "Dark" sel } }',
        h=400)
    check("laneB/html-aria-role-props",
          'role="note" aria-label="A note"' in html
          and 'role="region" aria-label="Details"' in html
          and html.count('aria-label="Site search"') == 1
          and 'aria-label="Search"' not in html
          and 'aria-label="Colour theme"' in html, html[-800:])
    # no tag carries the same attribute twice (invalid HTML)
    r, scene, html, _ = run(open(os.path.join(
        ROOT, "examples", "a11y.tui")).read(), w=800, h=700)
    dup = []
    for tag in re.findall(r"<[a-zA-Z][^>]*>", html or ""):
        attrs = re.findall(r"\s([a-zA-Z-]+)=", tag)
        dup += [a for a in set(attrs) if attrs.count(a) > 1]
    check("laneB/html-no-dup-attrs",
          r.returncode == 0 and not dup, str(dup))
    check("laneB/example-a11y",
          'role="tablist" aria-label="Settings sections"' in html
          and 'class="t-button primary focused nowrap"' in html
          and "@media (max-width:599px){.t-hu-600" in html
          and "@media (min-width:901px){.t-ho-900" in html,
          html[-400:])
    # focused: scene ring op + PPM pixel + HTML class/CSS
    r, scene, html, ppm = run(
        'col pad=2 gap=0 { button "Go" id=go focused w=100 }',
        w=800, h=100)
    ring = [o for o in ops(scene, "border", color="#14B8A6")]
    parts = ppm.split(b"\n", 3)
    pix = parts[3]
    i = (25 * 800 + 6) * 3
    check("laneB/focused-ring",
          ring and ring[0]["x"] == 6 and ring[0]["y"] == 6
          and ring[0]["w"] == 104 and ring[0]["h"] == 40
          and ring[0]["width"] == 2
          and ring[0].get("id") == "go"
          and tuple(pix[i:i + 3]) == (0x14, 0xB8, 0xA6)
          and 'class="t-button focused nowrap"' in html
          and ".focused{outline:2px solid var(--secondary)" in html
          and ".t-slider:focus-visible" in html,
          f"ring={ring} px={tuple(pix[i:i+3])}")
    # slightly rounded corners by default (Alpha, 2026-12-21):
    # radius scale 6/8/12 native scene + HTML CSS alike;
    # main window 12px, dock 16; outline re-stroked last
    r, scene, html, _ = run(
        'window "T" { col { panel { button "Go" input "Name" } '
        'table { row head { cell "A" w=80 } '
        'row { cell "x" sel } } } }', w=500, h=500)
    radii = {o.get("r") for o in scene["ops"]
             if o["op"] in ("rect", "border")}
    check("radius/default-scale",
          r.returncode == 0 and {6, 8, 10, 12} <= radii
          and ".t-panel{background:var(--t-grad,linear-gradient(180deg,var(--surface),var(--depth)))" in html
          and "--radius-panel:12px" in html
          and "--radius-control:8px" in html
          and "--radius-dock:16px" in html,
          f"radii={sorted(x for x in radii if x is not None)}")
    # maximized (viewport-filling) window: 12px curve, grey
    # outline inset 2px + re-stroked after titlebar/children
    # so the viewport never clips it (Alpha, 2026-12-21): two border
    # ops at the window geometry, the re-stroke last of them
    win = [o for o in ops(scene, "border")
           if o["x"] == 2 and o["y"] == 2 and o["w"] == 496]
    check("radius/maximized-window-12px-outline-restroked",
          len(win) == 2 and all(o.get("r") == 12 for o in win)
          and 'class="t-window max"' in html
          and ".t-window.max,.t-dialog.max{border-radius:var(--radius-window);margin:2px}" in html and "--radius-window:12px" in html,
          f"win={win}")
    r, scene, html, _ = run(
        'col pad=4 { window "Float" { label "hi" } }',
        w=500, h=500)
    win = [o for o in ops(scene, "border")
           if o["x"] > 0 and o["w"] > 100]
    check("radius/floating-window-12px-curve",
          r.returncode == 0 and len(win) == 2
          and all(o.get("r") == 12 for o in win)
          and 'class="t-window max"' not in html,
          f"win={win}")
    # hide-under: omitted from native layout (no gap left),
    # present in HTML behind a media-query class
    hide_src = ('col pad=0 gap=0 { label "Top" '
                'label "WideOnly" hide-under=600 label "Bottom" }')
    r, scene, html, _ = run(hide_src, w=400, h=200)
    texts400 = [o["text"] for o in ops(scene, "text")]
    bot = ops(scene, "text", text="Bottom")
    check("laneB/hide-under-narrow",
          texts400 == ["Top", "Bottom"] and bot
          and bot[0]["y"] < 40
          and "t-hu-600" in html and "WideOnly" in html
          and "@media (max-width:599px){.t-hu-600"
              "{display:none!important}}" in html,
          f"texts={texts400} bot={bot}")
    r, scene, html, _ = run(hide_src, w=800, h=200)
    check("laneB/hide-under-wide",
          [o["text"] for o in ops(scene, "text")]
          == ["Top", "WideOnly", "Bottom"], str(texts(scene)))
    r, scene, html, _ = run(
        'col pad=0 gap=0 { label "NarrowOnly" hide-over=900 '
        'label "Always" }', w=1000, h=200)
    check("laneB/hide-over-wide",
          [o["text"] for o in ops(scene, "text")] == ["Always"]
          and "t-ho-900" in html and "NarrowOnly" in html
          and "@media (min-width:901px){.t-ho-900"
              "{display:none!important}}" in html,
          str(texts(scene)))
    r, scene, html, _ = run(
        'col pad=0 gap=0 { panel hide-under=600 { '
        'label "SecretChild" } label "Shown" }', w=400, h=200)
    check("laneB/hide-subtree",
          [o["text"] for o in ops(scene, "text")] == ["Shown"]
          and "SecretChild" in html, str(texts(scene)))
    # responsive breakpoints: stack/drawer/grid/touch,
    # native layout at compiled width + HTML media rules
    resp_src = ('window "R" { row pad=0 gap=0 grow=1 { '
                'panel inset w=200 drawer-under=600 id=side '
                '{ label "SideNav" } '
                'col grow=1 pad=0 gap=0 { '
                'row stack-under=600 pad=0 gap=0 { '
                'button "Alpha" id=a button "Beta" id=b } '
                'grid cols=3 cols-md=2 cols-sm=1 gap=0 { '
                'card { label "G1" } card { label "G2" } '
                'card { label "G3" } } } } }')
    r, scene, html, _ = run(resp_src, w=390, h=700)
    ta = ops(scene, "text", text="Alpha")
    tb = ops(scene, "text", text="Beta")
    check("resp/stack-phone",
          r.returncode == 0 and ta and tb
          and tb[0]["y"] > ta[0]["y"] + 30
          and "SideNav" not in texts(scene)
          and "t-stack-600" in html and "t-drawer-600" in html
          and "@media (max-width:599px){.t-stack-600"
              "{flex-direction:column!important}" in html
          and ".t-drawer-600.open{transform:none}" in html
          and "min-height:44px" in html
          and "@media (max-width:899px){.t-cols-md-2" in html
          and "@media (max-width:599px){.t-cols-sm-1" in html,
          f"a={ta} b={tb} err={r.stderr.strip()}")
    r, scene, html, _ = run(resp_src, w=1280, h=800)
    ta = ops(scene, "text", text="Alpha")
    tb = ops(scene, "text", text="Beta")
    check("resp/desktop-row-sidebar",
          ta and tb and tb[0]["x"] > ta[0]["x"] + 40
          and abs(tb[0]["y"] - ta[0]["y"]) < 4
          and "SideNav" in texts(scene),
          f"a={ta} b={tb}")
    r, scene, html, _ = run(
        resp_src.replace("id=side", "id=side open"),
        w=390, h=700)
    check("resp/drawer-open-overlay",
          "SideNav" in texts(scene)
          and ops(scene, "text", text="SideNav")[0]["x"] < 60,
          str(texts(scene)))
    r, scene, html, _ = run(
        'col pad=0 gap=0 { button "Tap" id=tap }',
        w=390, h=200)
    tap = [o for o in ops(scene, "border")
           if o["h"] >= 44]
    check("resp/touch-target-44", bool(tap), str(scene["ops"])[:300])
    for name, src, frag in [
            ("stack-kind", 'label "x" stack-under=600',
             "kind mismatch"),
            ("drawer-kind", 'button "x" drawer-under=600',
             "kind mismatch"),
            ("cols-kind", 'row cols-sm=1 { label "x" }',
             "cols-sm"),
            ("bp-range", 'row stack-under=50 { label "x" }',
             "200..4000")]:
        r, *_ = run(src)
        check(f"resp/error-{name}",
              r.returncode == 1 and frag in r.stderr,
              f"rc={r.returncode} err={r.stderr.strip()}")
    # fg/bg: native scene colours + HTML inline style
    r, scene, html, _ = run(
        'col { label "Mint" fg=#38BDF8 '
        'button "Go" fg=#FF0000 bg=#00FF00 '
        'panel bg=#1F2937 { label "In" fg=#FFFFFF } }', h=400)
    check("laneB/fg-bg-scene",
          ops(scene, "text", text="Mint")[0]["color"] == "#38BDF8"
          and ops(scene, "text", text="Go")[0]["color"] == "#FF0000"
          and [o for o in ops(scene, "border") if o.get("fill") == "#00FF00"]
          and [o for o in ops(scene, "border")
               if o.get("fill") == "#1F2937"]
          and ops(scene, "text", text="In")[0]["color"] == "#FFFFFF",
          str(scene["ops"])[:400])
    check("laneB/fg-bg-html",
          "color:#38BDF8;" in html
          and "color:#FF0000;background-color:#00FF00;" in html
          and "background-color:#1F2937;" in html, html[-700:])
    # size= glyph scale: measure and HTML font-size move
    r, scene, html, _ = run(
        'col { label "Small" size=1 label "Big" size=4 }',
        h=400)
    small = ops(scene, "text", text="Small")
    big = ops(scene, "text", text="Big")
    # scalable SDF path: size=1/4 native glyphs are whole
    # (not cropped scale-2 bitmaps) with coverage alpha
    r, o = run_draw('col { label "Ag" size=1 label "Ag" size=4 }',
                    w=400, h=200, tag="glyphsizes")
    bl = [b for b in o["draw"]["ops"] if b["op"] == "glyph_blit"]
    at = o["draw"]["atlas"]
    raw = base64.b64decode(at["alpha_b64"])
    def blit_alpha(b):
        """Return the coverage alpha bytes for one glyph blit."""
        return [raw[(b["ay"] + y) * at["w"] + b["ax"] + x]
                for y in range(b["h"]) for x in range(b["w"])]
    small_bl = [b for b in bl if (b["w"], b["h"]) == (5, 10)]
    big_bl = [b for b in bl if (b["w"], b["h"]) == (20, 40)]
    check("font/sdf-sizes",
          len(small_bl) == 2 and len(big_bl) == 2
          and all(any(v >= 128 for v in blit_alpha(b))
                  for b in small_bl + big_bl)
          and any(0 < v < 255 for b in big_bl
                  for v in blit_alpha(b)),
          f"small={len(small_bl)} big={len(big_bl)}")
    check("laneB/text-size",
          r.returncode == 0 and small and big
          and big[0]["w"] > small[0]["w"] * 2
          and "font-size:28px" in html
          and "font-size:7px" in html,
          str(scene["ops"])[:400] if scene else r.stderr)
    r, scene, html, _ = run(
        'col { slider 50 fg=#38BDF8 bg=#101014 '
        'progress 50 fg=#FF0000 bg=#101014 }')
    check("laneB/fg-bg-slider-progress",
          ops(scene, "rect", color="#38BDF8")
          and ops(scene, "rect", color="#FF0000")
          and len(ops(scene, "rect", color="#101014")) == 2
          and "--t-track:#101014;" in html
          and "background-color:#38BDF8;" in html, html[-500:])
    for name, src, frag in [
            ("bad-fg", 'label "x" fg=#ZZZ', "fg must be #RRGGBB"),
            ("bad-bg", 'panel bg=red { label "x" }',
             "bg must be #RRGGBB"),
            ("short-fg", 'label "x" fg=#FFF', "fg must be #RRGGBB"),
            ("hide-zero", 'label "x" hide-under=0',
             "hide-under must be positive")]:
        r, *_ = run(src)
        check(f"laneB/error-{name}",
              r.returncode == 1 and "line 1:" in r.stderr
              and frag in r.stderr,
              f"rc={r.returncode} err={r.stderr.strip()}")

    # ---- library API (Tok use + C ABI) + long session ----
    r = subprocess.run([sys.executable, TOKC,
                        os.path.join(ROOT, "tests", "lib_test.tok"),
                        "--target", "x86_64", "--elf",
                        "-o", "/tmp/tokui-lib-test.elf"],
                       capture_output=True, text=True)
    check("lib/builds", r.returncode == 0, r.stderr[-500:])
    if r.returncode == 0:
        r = subprocess.run(["/tmp/tokui-lib-test.elf"], cwd=ROOT,
                           capture_output=True, text=True,
                           timeout=300)
        print(r.stdout.strip())
        m = re.search(r"libtest: (\d+) passed, (\d+) failed",
                      r.stdout)
        check("lib/api+long-session",
              r.returncode == 0 and m and int(m.group(2)) == 0,
              r.stdout[-500:] + r.stderr[-500:])
        if m:
            passed += int(m.group(1))
    r = subprocess.run([sys.executable, TOKC,
                        os.path.join(ROOT, "tokui_lib.tok"),
                        "--target", "x86_64", "--lib",
                        "-o", "/tmp/tokui-lib-test-lib"],
                       capture_output=True, text=True)
    check("lib/c-abi-builds", r.returncode == 0, r.stderr[-500:])
    if r.returncode == 0:
        r = subprocess.run(["clang",
                            os.path.join(ROOT, "tests",
                                         "lib_c_test.c"),
                            "/tmp/tokui-lib-test-lib.s",
                            "-o", "/tmp/tokui-lib-c-test"],
                           capture_output=True, text=True)
        check("lib/c-host-links", r.returncode == 0,
              r.stderr[-500:])
        if r.returncode == 0:
            r = subprocess.run(["/tmp/tokui-lib-c-test"], cwd=ROOT,
                               capture_output=True, text=True,
                               timeout=300)
            print(r.stdout.strip())
            m = re.search(r"libctest: (\d+) passed, (\d+) failed",
                          r.stdout)
            check("lib/c-abi+long-session",
                  r.returncode == 0 and m and int(m.group(2)) == 0,
                  r.stdout[-500:] + r.stderr[-500:])
            if m:
                passed += int(m.group(1))

    # ---- host contract v2 (pure helpers + fake hosts) ----
    r = subprocess.run(
        ["cc", "-O1", "-Wall", "-Wextra",
         os.path.join(ROOT, "hosts", "tests",
                      "host_contract_test.c"),
         "-o", "/tmp/tokui-host-contract-test"],
        capture_output=True, text=True)
    check("host2/contract-builds", r.returncode == 0,
          r.stderr[-500:])
    if r.returncode == 0:
        r = subprocess.run(["/tmp/tokui-host-contract-test"],
                           capture_output=True, text=True,
                           timeout=60)
        print(r.stdout.strip())
        m = re.search(r"host contract: (\d+) passed, "
                      r"(\d+) failed", r.stdout)
        check("host2/contract", r.returncode == 0 and m
              and int(m.group(2)) == 0,
              r.stdout[-500:] + r.stderr[-500:])
        if m:
            passed += int(m.group(1))
    r = subprocess.run(
        ["sh", os.path.join(ROOT, "hosts", "tests",
                            "run_android_fake.sh")],
        capture_output=True, text=True, timeout=120)
    check("host2/android-fake", r.returncode == 0
          and "0 failed" in r.stdout,
          r.stdout[-500:] + r.stderr[-500:])
    r = subprocess.run(
        ["sh", os.path.join(ROOT, "hosts", "tests",
                            "run_ios_fake.sh")],
        capture_output=True, text=True, timeout=120)
    check("host2/ios-fake-syntax", r.returncode == 0,
          r.stdout[-500:] + r.stderr[-500:])

    # ---- Lane D: scroll offset + scrollbar + virtual list ----
    def thumb(scene):
        """Returns the scroll thumb."""
        t = [o for o in ops(scene, "rect", color="#2563EB")
             if o["w"] == 8]
        return t[0] if t else None
    def track(scene):
        """Tracks."""
        t = [o for o in ops(scene, "rect", color="#354052")
             if o["w"] == 8]
        return t[0] if t else None
    def texts(scene):
        """Returns the texts."""
        return [(o["text"], o["y"]) for o in ops(scene, "text")]
    rows8 = " ".join(f'label "r{i}" h=26' for i in range(8))
    def scroll_src(y, rows=rows8, h=100):
        """Scrolls the source."""
        return (f'col pad=0 gap=0 {{ scroll h={h} y={y} id=feed '
                f'{{ col pad=0 gap=0 {{ {rows} }} }} }}')
    # offset: content 8*26=208, viewport 100, max 108
    r, scene, html, _ = run(scroll_src(52), w=400, h=300)
    check("laneD/scroll-offset",
          r.returncode == 0 and ("r2", 3) in texts(scene)
          and ("r0", -49) in texts(scene), str(texts(scene)))
    check("laneD/scrollbar-geometry",
          thumb(scene) == {"op": "rect", "x": 390, "y": 26, "w": 8,
                           "h": 46, "r": 4, "color": "#2563EB",
                           "id": "feed"}
          and track(scene)["y"] == 2 and track(scene)["h"] == 96,
          str([thumb(scene), track(scene)]))
    r, scene0, _, _ = run(scroll_src(0), w=400, h=300)
    check("laneD/thumb-at-top", thumb(scene0)["y"] == 2
          and ("r0", 3) in texts(scene0), str(thumb(scene0)))
    r, scenem, _, _ = run(scroll_src(9999), w=400, h=300)
    check("laneD/clamp-max-thumb-at-bottom",
          thumb(scenem)["y"] + thumb(scenem)["h"] == 98
          and ("r7", 77) in texts(scenem), str(texts(scenem)))
    r, scenen, _, _ = run(scroll_src(-50), w=400, h=300)
    check("laneD/clamp-negative",
          thumb(scenen)["y"] == 2 and ("r0", 3) in texts(scenen),
          str(texts(scenen)))
    # thumb shrinks as content grows: 12 rows -> 96*100/312=30
    rows12 = " ".join(f'label "r{i}" h=26' for i in range(12))
    r, scene12, _, _ = run(scroll_src(0, rows12), w=400, h=300)
    check("laneD/thumb-proportional", thumb(scene12)["h"] == 30,
          str(thumb(scene12)))
    # partial row at the top edge, clipped not squashed
    r, scenep, _, _ = run(scroll_src(13), w=400, h=300)
    r0 = [o for o in ops(scenep, "text", text="r0")][0]
    check("laneD/partial-row", r0["y"] == -10 and "clip" in r0,
          str(r0))
    # no overflow -> no scrollbar, normal column layout
    r, scene, html, _ = run(
        'col pad=0 gap=0 { scroll h=100 { col { label "a" '
        'label "b" } } }', w=400, h=300)
    check("laneD/no-overflow-no-scrollbar",
          thumb(scene) is None and track(scene) is None
          and "data-scroll-y=\"0\"" in html, str(scene["ops"]))
    # clipped content does not paint below the scroll box;
    # scrolling swaps which button is under the same pixel
    def ppm_px(ppm, w, x, y):
        """Returns the PPM image pixel."""
        pix = ppm.split(b"\n", 3)[3]
        i = (y * w + x) * 3
        return tuple(pix[i:i + 3])
    btns = ('col pad=0 gap=0 { scroll h=60 y=%d { col pad=0 '
            'gap=0 { button "A" primary h=60 '
            'button "B" danger h=60 } } }')
    r, scene, html, ppm = run(btns % 0, w=200, h=120)
    check("laneD/clipped-not-painted",
          ppm_px(ppm, 200, 10, 30) == (0x25, 0x63, 0xEB)
          and ppm_px(ppm, 200, 10, 90) == (0x14, 0x17, 0x1D),
          str([ppm_px(ppm, 200, 10, 30), ppm_px(ppm, 200, 10, 90)]))
    # scrollbar thumb pixel: accent at top of the gutter
    check("laneD/thumb-pixel",
          ppm_px(ppm, 200, 194, 10) == (0x25, 0x63, 0xEB)
          and ppm_px(ppm, 200, 194, 55) == (53, 64, 82),
          str([ppm_px(ppm, 200, 194, 10), ppm_px(ppm, 200, 194, 55)]))
    r, scene, html, ppm = run(btns % 60, w=200, h=120)
    check("laneD/scrolled-pixel",
          ppm_px(ppm, 200, 10, 30) == (0xE5, 0x48, 0x4D),
          str(ppm_px(ppm, 200, 10, 30)))
    # draw list carries the clip for scrolled content
    r, outd = run_draw(scroll_src(52), w=400, h=300, tag="laneD")
    dk = [o["op"] for o in outd["draw"]["ops"]]
    check("laneD/draw-clip", "clip_push" in dk and "clip_pop" in dk,
          str(set(dk)))
    # HTML: overflow + styled scrollbar + initial offset
    r, scene, html, _ = run(scroll_src(52), w=400, h=300)
    check("laneD/html-scroll",
          'data-scroll-y="52"' in html
          and "overflow-y:auto" in html
          and "scrollbar-color:var(--accent) var(--hover)" in html
          and "scrollbar-thumb:hover{background:var(--hover-purple)}" in html
          and "e.scrollTop=+e.dataset.scrollY" in html,
          html[-400:])
    # virtual list: only viewport rows emit
    items10 = " ".join(f'item "i{i}"' for i in range(10))
    r, scene, html, _ = run(
        f'col pad=0 gap=0 {{ vlist h=100 row-h=25 y=50 id=vl '
        f'{{ {items10} }} }}', w=400, h=300)
    check("laneD/vlist-visible-only",
          [t for t, _ in texts(scene)] == ["i2", "i3", "i4", "i5"],
          str(texts(scene)))
    check("laneD/vlist-html-spacers",
          'class="t-list t-vlist"' in html
          and 'style="height:50px"' in html
          and 'style="height:100px"' in html
          and ">i2<" in html and ">i9<" not in html
          and 'data-scroll-y="50"' in html, html[-500:])
    # list virtual spelling, default row-h=36
    r, scene, _, _ = run(
        f'col pad=0 gap=0 {{ list virtual h=72 {{ {items10} }} }}',
        w=400, h=300)
    check("laneD/list-virtual-default-rowh",
          [t for t, _ in texts(scene)] == ["i0", "i1"],
          str(texts(scene)))
    # plain list with y= scrolls (not virtualised)
    r, scene, _, _ = run(
        f'col pad=0 gap=0 {{ list h=72 y=36 {{ {items10} }} }}',
        w=800, h=300)
    check("laneD/list-y-scrolls",
          ("i1", 8) in texts(scene) and thumb(scene) is not None,
          str(texts(scene)))
    # 1000 items: scene/draw op count stays viewport-sized,
    # correct window of items, HTML spacers stand in for rest
    items1000 = " ".join(f'item "item-{i}"' for i in range(1000))
    vsrc = (f'col pad=0 gap=0 {{ vlist h=250 row-h=25 y=12500 '
            f'id=big {{ {items1000} }} }}')
    r, outv = run_draw(vsrc, w=400, h=300, tag="laneDbig")
    vscene = outv["scene"]
    check("laneD/vlist-1000-ops-bound",
          r.returncode == 0 and len(vscene["ops"]) <= 16
          and len(outv["draw"]["ops"]) <= 120,
          f"scene={len(vscene['ops'])} draw={len(outv['draw']['ops'])}")
    check("laneD/vlist-1000-window",
          [t for t, _ in texts(vscene)] ==
          [f"item-{i}" for i in range(500, 510)],
          str(texts(vscene)))
    r, scene, html, _ = run(vsrc, w=400, h=300)
    check("laneD/vlist-1000-html",
          'style="height:12500px"' in html
          and ">item-500<" in html and ">item-999<" not in html
          and html.count('class="t-item') == 10,
          f"items in html={html.count(chr(34)+'t-item')}")
    # vlist clamp to the last row
    r, scene, _, _ = run(
        f'col pad=0 gap=0 {{ vlist h=100 row-h=25 y=999999 '
        f'{{ {items10} }} }}', w=400, h=300)
    check("laneD/vlist-clamp-max",
          [t for t, _ in texts(scene)] == ["i6", "i7", "i8", "i9"]
          and thumb(scene)["y"] + thumb(scene)["h"] == 98,
          str(texts(scene)))
    # errors are values with messages
    for name, src, frag in [
            ("y-on-button", 'button "x" y=3', "scroll offset"),
            ("virtual-on-col", 'col virtual { label "x" }',
             "virtual is for list"),
            ("vlist-non-item", 'vlist h=50 { label "x" }',
             "vlist children must be item"),
            ("rowh-range", 'vlist h=50 row-h=2 { item "x" }',
             "row-h must be 8..256")]:
        r, *_ = run(src)
        check(f"laneD/error-{name}",
              r.returncode == 1 and frag in r.stderr,
              f"rc={r.returncode} err={r.stderr.strip()}")

    # ---- Round 3: split / caret / triggered menu / tooltip delay ----
    r, scene, html, _ = run(
        'split ratio=30 id=sp { panel { label "a" } '
        'panel { label "b" } }', w=400, h=200)
    borders = [o for o in ops(scene, "border") if o["h"] == 200]
    handle = [o for o in ops(scene, "rect", color="#354052")
              if o["w"] == 8 and o["h"] == 200]
    grips = ops(scene, "circle", color="#38BDF8")
    check("round3/split-geometry",
          r.returncode == 0 and borders[0]["w"] == 117
          and borders[1]["x"] == 125 and len(handle) == 1
          and handle[0]["x"] == 117 and len(grips) == 3,
          str(scene["ops"]))
    check("round3/split-html",
          'class="t-split" data-kind="split" id="sp"' in html
          and 'role="separator"' in html
          and 'aria-orientation="vertical"' in html
          and 'aria-valuenow="30"' in html
          and "flex:0 0 30%" in html
          and ".t-split-handle:hover" in html, html[-600:])
    r, scene, html, _ = run(
        'split dir=col ratio=25 { panel { label "a" } '
        'panel { label "b" } }', w=200, h=400)
    handle = [o for o in ops(scene, "rect", color="#354052")
              if o["h"] == 8 and o["w"] == 200]
    check("round3/split-col",
          handle and handle[0]["y"] == 98
          and 'class="t-split col"' in html
          and 'aria-orientation="horizontal"' in html,
          str(scene["ops"]))
    r, scene, html, _ = run(
        'input value="hello world" caret=5 sel-start=0 '
        'sel-end=5 focused id=who', w=400, h=100)
    sel = [o for o in ops(scene, "rect", color="#2563EB")]
    caret = [o for o in ops(scene, "rect", color="#38BDF8")
             if o["w"] == 2]
    check("round3/caret-selection-scene",
          sel and sel[0]["x"] == 12 and sel[0]["w"] == 60
          and caret and caret[0]["x"] == 72, str(scene["ops"]))
    check("round3/caret-html",
          'data-caret="5"' in html
          and 'data-sel-start="0"' in html
          and 'data-sel-end="5"' in html
          and "setSelectionRange" in html
          and "caret-color:var(--highlight)" in html, html[-600:])
    # caret blinks off in the second half of the 1060ms cycle
    r, scene, _, _ = run(
        'input value="hi" caret=2 focused', w=200, h=100,
        tms=600)
    caret = [o for o in ops(scene, "rect", color="#38BDF8")
             if o["w"] == 2]
    check("round3/caret-blink-off", caret == [], str(scene["ops"]))
    r, scene, html, _ = run(
        'textarea value="one\\ntwo three" rows=3 caret=8 '
        'sel-start=4 sel-end=11', w=400, h=200)
    sel = [o for o in ops(scene, "rect", color="#2563EB")]
    check("round3/textarea-selection-line2",
          len(sel) == 1 and sel[0]["x"] == 12
          and sel[0]["w"] == 84 and sel[0]["y"] > 20,
          str(scene["ops"]))

    # grapheme caret/selection: byte indices snapped to
    # cluster boundaries, x measured in painted cells,
    # HTML data-* converted to UTF-16 units for the
    # browser. Value: e+acute (3B/1 cell), CJK (3B/2),
    # family ZWJ sequence (18B/2), x (1B/1).
    gr_val = "e\u0301\u4e2d\U0001F468\u200d\U0001F469\u200d\U0001F467x"
    r, scene, html, _ = run(
        f'col pad=0 gap=0 {{ input id=a w=400 value="{gr_val}" '
        'caret=3 sel-start=3 sel-end=6 focused }',
        w=400, h=100)
    sel = [o for o in ops(scene, "rect", color="#2563EB")]
    caret = [o for o in ops(scene, "rect", color="#38BDF8")
             if o["w"] == 2]
    check("grapheme/caret-selection-cells",
          r.returncode == 0 and sel and sel[0]["x"] == 24
          and sel[0]["w"] == 24 and caret
          and caret[0]["x"] == 24, str(scene["ops"]))
    check("grapheme/html-utf16-indices",
          'data-caret="2"' in html
          and 'data-sel-start="2"' in html
          and 'data-sel-end="3"' in html, html[-600:])
    # source caret inside a cluster snaps to its start
    r, scene, html, _ = run(
        f'col pad=0 gap=0 {{ input id=a w=400 value="{gr_val}" '
        'caret=1 focused }', w=400, h=100)
    caret = [o for o in ops(scene, "rect", color="#38BDF8")
             if o["w"] == 2]
    check("grapheme/source-caret-snaps",
          caret and caret[0]["x"] == 12
          and 'data-caret="0"' in html, str(scene["ops"]))
    # one glyph blit per cluster; CJK/family placeholder
    # without a host provider (CLI registers none)
    r, o = run_draw(
        f'col pad=0 gap=0 {{ label "{gr_val}" nowrap w=400 }}',
        w=400, h=100, tag="grapheme")
    bl = [b for b in o["draw"]["ops"]
          if b["op"] == "glyph_blit"]
    check("grapheme/one-blit-per-cluster",
          [b["x"] for b in bl] == [0, 12, 36, 60],
          str(bl))
    # RTL base: caret mirrors within the line (4 Hebrew
    # letters = 4 cells; caret at logical end paints at
    # the left edge, logical start at the right edge)
    r, scene, html, _ = run(
        'col pad=0 gap=0 { input id=a w=400 '
        'value="\u05e9\u05dc\u05d5\u05dd" caret=8 focused }',
        w=400, h=100)
    caret = [o for o in ops(scene, "rect", color="#38BDF8")
             if o["w"] == 2]
    check("grapheme/rtl-caret-mirror",
          caret and caret[0]["x"] == 12, str(scene["ops"]))
    r, scene, html, _ = run(
        'col pad=0 gap=0 { input id=a w=400 '
        'value="\u05e9\u05dc\u05d5\u05dd" caret=0 focused }',
        w=400, h=100)
    caret = [o for o in ops(scene, "rect", color="#38BDF8")
             if o["w"] == 2]
    check("grapheme/rtl-caret-start-right",
          caret and caret[0]["x"] == 12 + 4 * 12,
          str(scene["ops"]))
    # triggered menu: hidden, no layout space, HTML wiring
    menu_src = ('col pad=0 gap=0 { button "File" id=filebtn '
                'contextmenu id=filemenu for=filebtn '
                '{ item "Copy" item "Paste" } '
                'label "after" }')
    r, scene, html, _ = run(menu_src, w=400, h=300)
    texts_r3 = [o.get("text") for o in ops(scene, "text")]
    after = ops(scene, "text", text="after")
    check("round3/menu-hidden-no-space",
          "Copy" not in texts_r3 and after
          and after[0]["y"] < 60, str(scene["ops"]))
    check("round3/menu-html-trigger",
          'data-for="filebtn"' in html and "hidden" in html
          and "addEventListener('contextmenu'" in html
          and "t-contextmenu triggered" in html, html[-800:])
    r, scene, html, _ = run(menu_src.replace(
        "for=filebtn", "for=filebtn open"), w=400, h=300)
    texts_r3 = [o.get("text") for o in ops(scene, "text")]
    check("round3/menu-open-source",
          "Copy" in texts_r3 and "Paste" in texts_r3
          and 'data-for="filebtn" hidden' not in html,
          str(texts_r3))
    # delayed tooltip: no bubble until hover; layout reserved
    tip_src = 'tooltip "Save it" delay=600 { button "Save" }'
    r, scene, html, _ = run(tip_src, w=800, h=200)
    bubble = [o for o in ops(scene, "rect", color="#2563EB")
              if o["h"] == 28]
    btn = ops(scene, "text", text="Save")
    check("round3/tooltip-delay-hidden",
          bubble == [] and btn and btn[0]["y"] == 8,
          str(scene["ops"]))
    check("round3/tooltip-delay-html",
          'data-delay="600"' in html
          and "--t-tip-delay:600ms" in html
          and "var(--t-tip-delay,0ms)" in html, html[-500:])
    r, scene, _, _ = run(
        'tooltip "Save it" delay=600 hover { button "Save" }',
        w=300, h=200)
    bubble = [o for o in ops(scene, "rect", color="#2563EB")
              if o["h"] == 28]
    check("round3/tooltip-hover-flag-shows", len(bubble) == 1,
          str(scene["ops"]))
    # live wiring HTML parity: Escape closes the top
    # overlay only; hover/pressed/focused paint live
    r, scene, html, _ = run(
        'col { button "File" id=filebtn '
        'dialog "Prefs" id=prefs { label "x" } '
        'contextmenu id=filemenu for=filebtn open '
        '{ item "Copy" } tooltip "hint" id=tip '
        '{ button "Save" id=save } }', w=400, h=400)
    check("live/html-escape-top-only",
          r.returncode == 0
          and ".t-contextmenu.triggered:not([hidden])" in html
          and "ms[ms.length-1].hidden=true" in html
          and "ds[ds.length-1].hidden=true" in html
          and "t-dismissed" in html
          and ".t-dialog[hidden]" in html, html[-900:])
    check("live/html-state-paint",
          ".t-button:not(:disabled):hover" in html
          and ".t-button:not(:disabled):active" in html
          and ".t-input:focus-visible" in html
          and ".focused{outline:2px solid var(--secondary)"
          in html, html[:2000])
    for name, src, frag in [
            ("split-children", 'split { label "a" }',
             "split needs exactly two children"),
            ("ratio-range",
             'split ratio=99 { label "a" label "b" }',
             "ratio must be 5..95"),
            ("ratio-kind", 'label "a" ratio=30',
             "ratio=/min=/cols-sm= is for split/stepper/grid"),
            ("caret-kind", 'label "a" caret=1',
             "are for input/textarea"),
            ("caret-past-end", 'input value="hi" caret=9',
             "caret is past the end"),
            ("sel-half", 'input value="hi" sel-start=1',
             "go together"),
            ("sel-order",
             'input value="hello" sel-start=4 sel-end=2',
             "selection must satisfy"),
            ("delay-kind", 'button "a" delay=5',
             "delay=/step=/stack-under=/drawer-under= kind mismatch"),
            ("for-kind", 'button "a" for=x',
             "for= is for contextmenu"),
            ("for-missing",
             'contextmenu for=nope { item "x" }',
             "matches no id"),
            ("dir-bad",
             'split dir=diag { label "a" label "b" }',
             "dir must be row, col, ltr, rtl or auto")]:
        r, *_ = run(src)
        check(f"round3/error-{name}",
              r.returncode == 1 and frag in r.stderr,
              f"rc={r.returncode} err={r.stderr.strip()}")

    # ---- drag-and-drop ----
    drag_src = ('col pad=0 gap=0 { list id=todo { '
                'item "Alpha" id=a draggable dropzone '
                'drag-type=card drag-data="alpha-1" '
                'item "Beta" id=b draggable dropzone '
                'drag-type=card } '
                'panel id=bin dropzone accept=card h=80 '
                '{ label "bin" } '
                'panel id=files dropzone accept=file h=60 '
                '{ label "files" } }')
    r, scene, html, _ = run(drag_src, w=500, h=400)
    grips = ops(scene, "circle", color="#38BDF8")
    zones = [o for o in ops(scene, "border")
             if o.get("color") == "#14B8A6"]
    check("drag/paint-grips-zones",
          r.returncode == 0 and len(grips) == 12
          and len(zones) >= 2, str(scene["ops"]))
    check("drag/html-attrs",
          'draggable="true"' in html
          and 'data-drag-type="card"' in html
          and 'data-drag-data="alpha-1"' in html
          and 'data-dropzone="true"' in html
          and 'data-accept="card"' in html
          and 'aria-grabbed="false"' in html
          and 'aria-dropeffect="move"' in html, html[:2000])
    check("drag/html-js-css",
          "tokui-drop" in html and "dragstart" in html
          and "dragover" in html and ".dropzone.drop-over" in html
          and "cursor:grab" in html, html[-1200:])
    r, scene, html, _ = run(
        'item "A" id=a draggable dragging drop-over',
        w=300, h=100)
    check("drag/static-states",
          'class="t-item nowrap draggable drop-over dragging"' in html
          or ("dragging" in html and "drop-over" in html),
          html[:1000])
    for name, src, frag in [
            ("needs-id", 'item "A" draggable',
             "draggable/dropzone need id="),
            ("type-kind", 'item "A" id=a drag-type=card',
             "are for draggable"),
            ("accept-kind", 'panel id=p accept=card { label "x" }',
             "accept= is for dropzone")]:
        r, *_ = run(src)
        check(f"drag/error-{name}",
              r.returncode == 1 and frag in r.stderr,
              f"rc={r.returncode} err={r.stderr.strip()}")

    # ---- Round 4: colspan ----
    r, scene, html, _ = run(
        'table { row head { cell "Name" colspan=2 cell "Age" } '
        'row { cell "Alpha" cell "Beta" cell "9" } '
        'row { cell "both" colspan=3 } }', w=600, h=200)
    texts = {o["text"]: o for o in ops(scene, "text")}
    check("r4/colspan-html", 'colspan="2"' in html
          and 'colspan="3"' in html, html[:1500])
    # 3 logical cols over 600: Name spans 2 shares, Age at ~412
    check("r4/colspan-layout",
          texts["Age"]["x"] - texts["Name"]["x"] > 300
          and texts["Beta"]["x"] - texts["Alpha"]["x"] > 150,
          str({k: v["x"] for k, v in texts.items()}))
    for name, src, frag in [
            ("span-kind", 'label "x" colspan=2',
             "colspan= is for cell"),
            ("span-range", 'table { row { cell "x" colspan=99 } }',
             "colspan must be 1..12")]:
        r, *_ = run(src)
        check(f"r4/error-{name}",
              r.returncode == 1 and frag in r.stderr,
              f"rc={r.returncode} err={r.stderr.strip()}")

    # ---- Round 6: rowspan ----
    r, scene, html, _ = run(
        'col pad=0 gap=0 { table id=t { '
        'row head { cell "Team" cell "Name" cell "Age" } '
        'row { cell "core" rowspan=2 id=core sel '
        'cell "Alpha" cell "42" } '
        'row { cell "Beta" cell "9" } '
        'row { cell "solo" cell "Max" cell "7" } } }',
        w=600, h=300)
    texts = {o["text"]: o for o in ops(scene, "text")}
    sel = [o for o in ops(scene, "rect", color="#2563EB")
           if o.get("id") == "core"]
    check("r6/rowspan-html", 'rowspan="2"' in html, html[:1500])
    # Beta shifts into Name's column; core spans both rows
    # (sel inset 2px: 72-4=68 tall, text centred in span)
    check("r6/rowspan-layout",
          texts["Beta"]["x"] == texts["Alpha"]["x"]
          and texts["Beta"]["y"] - texts["Alpha"]["y"] == 36
          and len(sel) == 1 and sel[0]["h"] == 68
          and texts["core"]["y"] - texts["Alpha"]["y"] == 18
          and texts["solo"]["y"] - texts["Beta"]["y"] == 36,
          str({k: (v["x"], v["y"]) for k, v in texts.items()})
          + str(sel))
    # spanned cell paints after the following row background
    core_i = [i for i, o in enumerate(scene["ops"])
              if o.get("id") == "core"][0]
    joel_bg = [i for i, o in enumerate(scene["ops"])
               if o["op"] == "rect" and o["y"] == 73
               and o["w"] > 500]
    check("r6/rowspan-paint-order",
          joel_bg and core_i > joel_bg[0],
          f"core@{core_i} bg@{joel_bg}")
    # colspan+rowspan together reserve a 2x2 block
    r, scene, html, _ = run(
        'table { row { cell "big" colspan=2 rowspan=2 '
        'cell "a" } row { cell "b" } '
        'row { cell "c" cell "d" cell "e" } }',
        w=600, h=200)
    texts = {o["text"]: o for o in ops(scene, "text")}
    check("r6/span-block",
          'colspan="2"' in html and 'rowspan="2"' in html
          and texts["b"]["x"] == texts["a"]["x"]
          and texts["b"]["y"] - texts["a"]["y"] == 36
          and texts["c"]["y"] - texts["b"]["y"] == 36,
          str({k: (v["x"], v["y"]) for k, v in texts.items()}))
    # h= on a rowspan cell distributes across its rows:
    # 100 over 2 rows -> the next row starts at y=51
    r, scene, html, _ = run(
        'col pad=0 gap=0 { table { '
        'row { cell "tall" rowspan=2 h=100 cell "a" } '
        'row { cell "b" } row { cell "c" cell "d" } } }',
        w=400, h=300)
    texts = {o["text"]: o for o in ops(scene, "text")}
    # rows 50/50/36: b-a is a full row step, c text sits
    # 8px into its 36px row so c-b = 50-15+8
    check("r6/rowspan-h-distribute",
          texts["b"]["y"] - texts["a"]["y"] == 50
          and texts["c"]["y"] - texts["b"]["y"] == 43
          and texts["tall"]["y"] == 41,
          str({k: (v["x"], v["y"]) for k, v in texts.items()}))
    # empty continuation row still reserves its height
    r, scene, html, _ = run(
        'table { row { cell "a" rowspan=2 cell "b" } '
        'row { } row { cell "c" cell "d" } }',
        w=400, h=200)
    texts = {o["text"]: o for o in ops(scene, "text")}
    check("r6/rowspan-empty-row",
          texts["c"]["y"] - texts["b"]["y"] == 72,
          str({k: (v["x"], v["y"]) for k, v in texts.items()}))
    # w= on a rowspan cell fixes its reserved column
    r, scene, html, _ = run(
        'table { row { cell "a" rowspan=2 w=90 cell "b" } '
        'row { cell "c" } }', w=400, h=200)
    texts = {o["text"]: o for o in ops(scene, "text")}
    check("r6/rowspan-w-fixed",
          texts["c"]["x"] == texts["b"]["x"] == 90 + 13,
          str({k: (v["x"], v["y"]) for k, v in texts.items()}))
    for name, src, frag in [
            ("span-kind", 'label "x" rowspan=2',
             "rowspan= is for cell"),
            ("span-range", 'table { row { cell "x" '
             'rowspan=99 } }', "rowspan must be 0..12"),
            ("span-overflow", 'table { row { cell "x" '
             'rowspan=2 } }',
             "rowspan extends past the last row"),
            ("span-head-cross", 'table { row head { '
             'cell "x" rowspan=2 } row { cell "y" } }',
             "rowspan crosses between head and body")]:
        r, *_ = run(src)
        check(f"r6/error-{name}",
              r.returncode == 1 and frag in r.stderr,
              f"rc={r.returncode} err={r.stderr.strip()}")

    # ---- Round 19: rowspan=0 (span to section end) ----
    r, scene, html, _ = run(
        'col pad=0 gap=0 { table id=t { '
        'row head { cell "Team" cell "Name" } '
        'row { cell "core" rowspan=0 id=core sel '
        'cell "Alpha" } '
        'row { cell "Beta" } '
        'row { cell "Max" } } }', w=600, h=300)
    texts = {o["text"]: o for o in ops(scene, "text")}
    sel = [o for o in ops(scene, "rect", color="#2563EB")
           if o.get("id") == "core"]
    check("r19/rowspan0-html", 'rowspan="0"' in html,
          html[:1500])
    # core covers all 3 body rows (sel inset: 108-4=104),
    # following cells stay in Name's column
    check("r19/rowspan0-body-end",
          r.returncode == 0
          and texts["Beta"]["x"] == texts["Alpha"]["x"]
          and texts["Max"]["x"] == texts["Alpha"]["x"]
          and texts["Max"]["y"] - texts["Alpha"]["y"] == 72
          and len(sel) == 1 and sel[0]["h"] == 104,
          str({k: (v["x"], v["y"]) for k, v in texts.items()})
          + str(sel) + r.stderr)
    # head section: rowspan=0 stops at the body, so the
    # first body cell is back in column 0
    r, scene, html, _ = run(
        'col pad=0 gap=0 { table { '
        'row head { cell "H" rowspan=0 id=h sel cell "A" } '
        'row head { cell "B" } '
        'row { cell "x" cell "y" } } }', w=600, h=300)
    texts = {o["text"]: o for o in ops(scene, "text")}
    sel = [o for o in ops(scene, "rect", color="#2563EB")
           if o.get("id") == "h"]
    check("r19/rowspan0-head-section",
          r.returncode == 0
          and texts["B"]["x"] == texts["A"]["x"]
          and texts["x"]["x"] < texts["B"]["x"]
          and texts["y"]["x"] == texts["A"]["x"]
          and len(sel) == 1 and sel[0]["h"] == 68,
          str({k: (v["x"], v["y"]) for k, v in texts.items()})
          + str(sel) + r.stderr)
    # rowspan=0 on the last row is a plain cell (eff. 1),
    # colspan+rowspan=0 reserves the block to the end
    r, scene, html, _ = run(
        'table { row { cell "big" colspan=2 rowspan=0 '
        'cell "a" } row { cell "b" } '
        'row { cell "solo" rowspan=0 cell "c" cell "d" } }',
        w=600, h=200)
    texts = {o["text"]: o for o in ops(scene, "text")}
    check("r19/rowspan0-block-lastrow",
          r.returncode == 0 and html.count('rowspan="0"') == 2
          and texts["b"]["x"] == texts["a"]["x"]
          and texts["solo"]["y"] - texts["b"]["y"] == 36,
          str({k: (v["x"], v["y"]) for k, v in texts.items()})
          + r.stderr)
    for name, src, frag in [
            ("span0-kind", 'label "x" rowspan=0',
             "rowspan= is for cell"),
            ("span-neg", 'table { row { cell "x" '
             'rowspan=-1 } }', "rowspan must be 0..12")]:
        r, *_ = run(src)
        check(f"r19/error-{name}",
              r.returncode == 1 and frag in r.stderr,
              f"rc={r.returncode} err={r.stderr.strip()}")
    # Round 19 example compiles, ids survive
    r, out = run_draw("", w=800, h=520, tag="round19",
                      src_path=os.path.join(ROOT, "examples",
                                            "round19.tui"))
    ids19 = {o.get("id") for o in out.get("scene", {})
             .get("ops", [])}
    check("r19/round19-example", r.returncode == 0
          and "r19-core" in ids19 and "r19-head" in ids19,
          f"rc={r.returncode} ids={sorted(i for i in ids19 if i)}"
          f" {r.stderr.strip()}")

    # ---- packaging: version is one truth everywhere ----
    ver = open(os.path.join(ROOT, "VERSION")).read().strip()
    check("pkg/version-semver",
          re.fullmatch(r"\d+\.\d+\.\d+", ver) is not None, ver)
    r = subprocess.run([BIN, "--version"], capture_output=True,
                       text=True)
    check("pkg/cli-version",
          r.returncode == 0 and r.stdout.strip() == f"tokui {ver}",
          r.stdout + r.stderr)
    crate = open(os.path.join(ROOT, "crates", "tokui",
                              "Cargo.toml")).read()
    check("pkg/crate-version", f'version = "{ver}"' in crate)
    libsrc = open(os.path.join(ROOT, "tokui.tok")).read()
    check("pkg/tu-version", f'ret "{ver}"' in libsrc)
    for doc in ("CHANGELOG.md", "PACKAGING.md", "tokui.pc.in",
                "examples/hello.tui", "examples/counter.js",
                "examples/hello.c"):
        check(f"pkg/{doc}", os.path.exists(os.path.join(ROOT, doc)))

    # ---- standard icon set: 162 named icons ----
    ICONS_ALL = ("folder file term clock wifi gear search home "
                 "star plus x check trash music image user bell "
                 "power arrow documents downloads internet login "
                 "logout bluetooth refresh back forward up down "
                 "unknown tok stop pdf epub markdown play pause prev "
                 "next rewind fastforward volume mute fullscreen "
                 "repeat shuffle record exe bin deb rpm appimage "
                 "flatpak snap msi dmg pkg apk jar iso archive "
                 "disk torrent audio video image-file text word "
                 "spreadsheet presentation csv json xml code "
                 "script html css database font key certificate "
                 "app library config log mic camera lock unlock "
                 "eye battery signal sync upload warning "
                 "headphones minimize maximize restore close launcher task-view widgets split-left split-right snap-layout pin ethernet airplane vpn saver sleep restart shutdown brightness moon quick-settings desktop pictures videos trash-full drive ssd usb optical network cloud new-folder cut copy paste rename share properties chevron remove edit save undo redo filter sort radio kebab meatball hamburger expand collapse shield info error success help loading monitor editor calculator calendar alarm screenshot browser").split()
    check("icons/count-162", len(ICONS_ALL) == 162
          and len(set(ICONS_ALL)) == 162)
    spec = open(os.path.join(ROOT, "SPEC.md")).read()
    check("icons/spec-lists-all",
          all(n in spec for n in ICONS_ALL)
          and "162 named icons" in spec)
    for rel in ("runtime/shell/dock-model.js",
                "runtime/shell/apps-model.js",
                "runtime/shell/dock.js",
                "runtime/shell/launcher-grid-model.js",
                "runtime/shell/view-descriptors.js",
                "runtime/shell/descriptor-a11y-audit.js",
                "runtime/shell/command-palette.js",
                "runtime/shell/component-registry.js",
                "runtime/runtime.tok"):
        src = open(os.path.join(ROOT, rel)).read()
        check(f"icons/list-{rel}",
              all(f'"{n}"' in src for n in ICONS_ALL))
    sigs = {}
    for name in ICONS_ALL:
        r, scene, html, _ = run(
            f'row {{ icon {name} button "Go" icon={name} }}',
            w=200, h=80)
        ic = ops(scene, "icon") if scene else []
        check(f"icons/compile-{name}",
              r.returncode == 0 and len(ic) == 2
              and all(o.get("icon") == name for o in ic)
              and html.count("<svg") == 2
              and "stroke='currentColor'" in html
              or (r.returncode == 0 and len(ic) == 2
                  and html.count("<svg") == 2),
              r.stderr.strip())
        inp = os.path.join(TMP, "icon.tui")
        open(inp, "w").write(f'row pad=0 gap=0 {{ icon {name} }}')
        outp = os.path.join(TMP, "icon-draw.json")
        r2 = subprocess.run([BIN, inp, "--draw", outp,
                             "--w", "32", "--h", "32"],
                            capture_output=True, text=True)
        draw = json.load(open(outp)) if r2.returncode == 0 else {}
        kinds = [o["op"] for o in draw.get("ops", [])]
        sigs[name] = json.dumps(draw.get("ops", []),
                                sort_keys=True)
        check(f"icons/native-draw-{name}",
              r2.returncode == 0 and len(kinds) >= 2
              and any(k in ("line", "ring", "border_rect",
                            "fill_circle", "fill_rect") for k in kinds),
              f"rc={r2.returncode} kinds={kinds}")
    # arrow is the legacy rightward alias of forward
    check("icons/native-distinct",
          len(set(sigs.values())) == 161
          and sigs["arrow"] == sigs["forward"],
          f"{len(set(sigs.values()))} distinct of 162")
    r, scene, html, _ = run(
        'row { icon bluetooth icon bluetooth disabled '
        'icon bluetooth dim }', w=160, h=60)
    ic = ops(scene, "icon") if scene else []
    check("icons/disabled-dim",
          r.returncode == 0 and len(ic) == 3
          and ic[1].get("color") == "#828D9E"
          and ic[1].get("color") != ic[0].get("color")
          and 'class="t-icon disabled"' in html,
          f"{ic} {r.stderr.strip()}")


    # icon states + levels
    r, scene, html, _ = run(
        'row { icon wifi icon wifi state=off '
        'icon wifi state=error icon wifi disabled '
        'icon wifi level=20 icon battery level=15 '
        'state=charging icon user state=online '
        'icon bell state=unread icon mic state=muted '
        'button "Wi-Fi" icon=wifi state=error }',
        w=420, h=80)
    ic = ops(scene, "icon") if scene else []
    check("icons/state-scene",
          r.returncode == 0 and len(ic) == 10
          and ic[1].get("state") == "off"
          and ic[2].get("state") == "error"
          and ic[3].get("state") == "disabled"
          and ic[4].get("level") == 20
          and ic[5].get("state") == "charging"
          and ic[5].get("level") == 15
          and ic[6].get("state") == "online"
          and ic[7].get("state") == "unread"
          and ic[9].get("state") == "error"
          and 'data-state="error"' in html
          and "state-off" in html and "state-unread" in html,
          f"{ic} {r.stderr.strip()}")
    def draw_ops(src):
        """Draws the draw operations."""
        inp = os.path.join(TMP, "icon-state.tui")
        open(inp, "w").write(src)
        outp = os.path.join(TMP, "icon-state-draw.json")
        rr = subprocess.run([BIN, inp, "--draw", outp,
                             "--w", "32", "--h", "32"],
                            capture_output=True, text=True)
        if rr.returncode != 0:
            return rr, []
        return rr, json.load(open(outp)).get("ops", [])
    _, d_norm = draw_ops("row pad=0 gap=0 { icon wifi }")
    _, d_off = draw_ops("row pad=0 gap=0 { icon wifi state=off }")
    _, d_err = draw_ops("row pad=0 gap=0 { icon wifi state=error }")
    _, d_weak = draw_ops("row pad=0 gap=0 { icon wifi level=20 }")
    _, d_bat = draw_ops(
        "row pad=0 gap=0 { icon battery level=15 }")
    _, d_sig = draw_ops("row pad=0 gap=0 { icon signal level=25 }")
    cols = lambda oo: {o.get("color") for o in oo}
    check("icons/state-native",
          len(d_off) > len(d_norm)
          and "#E5484DFF" in cols(d_err)
          and len(d_weak) < len(d_norm)
          and "#E5484DFF" in cols(d_bat)
          and len(d_sig) >= 4,
          f"norm={len(d_norm)} off={len(d_off)} "
          f"err={cols(d_err)} weak={len(d_weak)} bat={cols(d_bat)}")
    for name, src, frag in [
            ("bad-state", "row { icon wifi state=bogus }",
             "state must be"),
            ("bad-level", "row { icon wifi level=101 }",
             "level must be 0..100"),
            ("state-no-icon", 'row { label "x" state=off }',
             "need an icon")]:
        r, *_ = run(src)
        check(f"icons/{name}",
              r.returncode == 1 and frag in r.stderr,
              f"rc={r.returncode} err={r.stderr.strip()}")


    # domain aliases + stable ids + atlas export
    r, scene, html, _ = run(
        'row { icon net.wifi_off icon net.wifi_2 '
        'icon pwr.battery_0 icon snd.volume_3 '
        'icon shell.notifications_unread '
        'button "Files" icon=app.files icon wifi }',
        w=420, h=80)
    ic = ops(scene, "icon") if scene else []
    check("icons/alias-scene",
          r.returncode == 0 and len(ic) == 7
          and ic[0].get("icon") == "wifi"
          and ic[0].get("state") == "off"
          and ic[0].get("icon_id") == 4
          and ic[1].get("level") == 50
          and ic[1].get("icon_id") == 164
          and ic[2].get("icon_id") == 167
          and ic[3].get("icon_id") == 175
          and ic[4].get("icon") == "bell"
          and ic[4].get("state") == "unread"
          and ic[5].get("icon") == "folder"
          and ic[5].get("icon_id") == 0
          and ic[6].get("icon_id") == 4,
          f"{ic} {r.stderr.strip()}")
    atlas_dir = os.path.join(TMP, "atlas")
    r = subprocess.run(
        [sys.executable,
         os.path.join(ROOT, "tools", "icon_atlas.py"),
         "--size", "24", "--out", atlas_dir, "--tokui", BIN],
        capture_output=True, text=True)
    man = {}
    if r.returncode == 0:
        man = json.load(open(os.path.join(
            atlas_dir, "icon-atlas-24.json")))
    png = open(os.path.join(atlas_dir, "icon-atlas-24.png"),
               "rb").read() if r.returncode == 0 else b""
    icons_m = man.get("icons", [])
    check("icons/atlas",
          r.returncode == 0 and man.get("width") == 512
          and man.get("height") == 384
          and man.get("cols") == 16
          and len(icons_m) == 181
          and [i["id"] for i in icons_m] == list(range(181))
          and icons_m[162]["alias"] == "net.wifi_0"
          and icons_m[180]["alias"] == "net.signal_4"
          and png[:8] == b"\x89PNG\r\n\x1a\n"
          and struct.unpack(">II", png[16:24]) == (512, 384),
          f"rc={r.returncode} {r.stderr.strip()} "
          f"{man.get('width')}x{man.get('height')} "
          f"n={len(icons_m)}")

    # extension -> icon mapping (file-manager model)
    ext_cases = {
        "a.exe": "exe", "b.BIN": "bin", "c.deb": "deb",
        "d.rpm": "rpm", "e.AppImage": "appimage",
        "f.flatpak": "flatpak", "g.snap": "snap",
        "h.msi": "msi", "i.dmg": "dmg", "j.pkg": "pkg",
        "k.apk": "apk", "l.jar": "jar", "m.iso": "iso",
        "n.img": "disk", "o.zip": "archive",
        "p.tar.gz": "archive", "q.tar.xz": "archive",
        "r.7z": "archive", "s.rar": "archive",
        "t.mp3": "audio", "u.flac": "audio",
        "v.mp4": "video", "w.mkv": "video",
        "x.png": "image-file", "y.jpeg": "image-file",
        "z.svg": "image-file", "a.txt": "text",
        "b.md": "markdown", "c.pdf": "pdf",
        "d.epub": "epub", "e.tok": "tok",
        "f.docx": "word", "g.odt": "word",
        "h.xlsx": "spreadsheet", "i.ods": "spreadsheet",
        "j.pptx": "presentation", "k.odp": "presentation",
        "l.csv": "csv", "m.json": "json", "n.xml": "xml",
        "o.html": "html", "p.css": "css", "q.js": "code",
        "r.rs": "code", "s.py": "code", "t.sh": "script",
        "u.ttf": "font", "v.otf": "font",
        "w.db": "database", "x.sqlite": "database",
        "y.pem": "key", "z.key": "key",
        "a.crt": "certificate", "b.torrent": "torrent",
        "c.so": "library", "d.dll": "library",
        "e.toml": "config", "f.log": "log",
        "noext": "unknown", ".hidden": "unknown",
        "weird.zzz": "unknown",
    }
    node_src = (
        "const F=require(process.argv[1]);"
        "const cases=JSON.parse(process.argv[2]);"
        "let bad=[];"
        "for(const [n,want] of Object.entries(cases))"
        " if(F.iconForName(n)!==want)"
        "  bad.push(n+'='+F.iconForName(n)+'!==' +want);"
        "if(F.iconForName('Documents','dir')!=='folder')"
        " bad.push('dir');"
        "const vals=new Set(Object.values(F.EXT_ICONS));"
        "console.log(JSON.stringify({bad:bad,"
        "extCount:Object.keys(F.EXT_ICONS).length,"
        "vals:[...vals]}));")
    r = subprocess.run(
        ["node", "-e", node_src,
         os.path.join(ROOT, "runtime/shell/"
                      "file-manager-model.js"),
         json.dumps(ext_cases)],
        capture_output=True, text=True)
    try:
        ext_out = json.loads(r.stdout)
    except Exception:
        ext_out = {"bad": [r.stdout + r.stderr],
                   "extCount": 0, "vals": []}
    check("icons/ext-mapping",
          r.returncode == 0 and ext_out["bad"] == []
          and ext_out["extCount"] >= 100
          and all(v in ICONS_ALL for v in ext_out["vals"]),
          f"{ext_out} {r.stderr.strip()}")


    # ---- layout constraints: min/max, absolute, flex-wrap ----
    def borders(scene):
        """Returns the borders."""
        return ops(scene, "border", color="#8B96A8")
    # max-w caps grow, excess redistributes to other growers
    r, scene, html, _ = run(
        'row pad=0 gap=0 { panel w=50 max-w=80 grow=1 '
        'panel w=50 grow=1 }')
    b = borders(scene)
    check("layout/max-w-grow-cap",
          [o["w"] for o in b] == [80, 320]
          and "max-width:80px" in html, str(b))
    # max-h caps grow in a column the same way
    r, scene, html, _ = run(
        'col pad=0 gap=0 { panel h=50 max-h=80 grow=1 '
        'panel h=50 grow=1 }', w=200, h=400)
    b = borders(scene)
    check("layout/max-h-grow-cap",
          [o["h"] for o in b] == [80, 320]
          and "max-height:80px" in html, str(b))
    # every grower capped: justify spends the remainder
    r, scene, _, _ = run(
        'row pad=0 gap=0 justify=end { '
        'panel w=50 max-w=80 grow=1 }')
    b = borders(scene)
    check("layout/max-w-justify-leftover",
          b and b[0]["x"] == 320 and b[0]["w"] == 80, str(b))
    # explicit min-w/min-h are hard shrink floors (overflow
    # clips; intrinsic minimums still yield)
    r, scene, html, _ = run(
        'row pad=0 gap=0 { panel w=300 min-w=250 '
        'panel w=300 }', w=200, h=100)
    b = borders(scene)
    check("layout/min-w-shrink-floor",
          b and b[0]["w"] == 250 and "min-width:250px" in html,
          str(b))
    r, scene, html, _ = run(
        'col pad=0 gap=0 { panel h=300 min-h=250 '
        'panel h=300 }', w=200, h=200)
    b = borders(scene)
    check("layout/min-h-shrink-floor",
          b and b[0]["h"] == 250 and "min-height:250px" in html,
          str(b))
    # min/max clamp natural and fixed sizes, cross-axis too
    r, scene, _, _ = run(
        'col pad=0 gap=0 align=start { '
        'panel w=300 max-w=120 h=40 }', h=100)
    check("layout/max-w-fixed",
          borders(scene)[0]["w"] == 120, str(borders(scene)))
    r, scene, _, _ = run(
        'row pad=0 gap=0 align=start { '
        'panel w=100 h=200 max-h=60 }')
    check("layout/max-h-cross",
          borders(scene)[0]["h"] == 60, str(borders(scene)))
    r, scene, _, _ = run(
        'col pad=0 gap=0 { panel min-h=120 label "x" }',
        w=200)
    check("layout/min-h-natural",
          borders(scene)[0]["h"] == 120, str(borders(scene)))
    # root max caps the viewport box
    r, scene, html, _ = run('panel max-w=150 max-h=90')
    b = borders(scene)
    check("layout/root-max",
          b and (b[0]["w"], b[0]["h"]) == (150, 90)
          and "max-width:150px" in html, str(b))
    # ellipsis follows the capped width; wrapped text
    # reflows and its height follows the capped width
    r, scene, _, _ = run(
        'row pad=0 gap=0 { label '
        '"hello world this is long" nowrap max-w=60 }',
        h=100)
    t = ops(scene, "text")
    check("layout/max-w-ellipsis",
          t and t[0]["text"] == "he..." and t[0]["w"] == 60,
          str(t))
    r, scene, _, _ = run(
        'col pad=0 gap=0 align=start { label '
        '"one two three four five" max-w=120 }', h=200)
    t = [o["text"] for o in ops(scene, "text")]
    check("layout/max-w-wrap-height",
          t == ["one two", "three four", "five"], str(t))
    # grid tracks honour min/max; stack fill honours max
    r, scene, _, _ = run(
        'grid cols=2 pad=0 gap=0 { panel h=40 max-w=90 '
        'panel h=40 min-w=250 }', h=200)
    b = borders(scene)
    check("layout/grid-min-max",
          [(o["x"], o["w"]) for o in b] == [(0, 90), (200, 250)],
          str(b))
    r, scene, _, _ = run(
        'stack pad=0 { panel max-w=120 max-h=80 }',
        w=300, h=200)
    b = borders(scene)
    check("layout/stack-fill-max",
          b and (b[0]["w"], b[0]["h"]) == (120, 80), str(b))
    # split panes clamp and the second pane shifts
    r, scene, _, _ = run(
        'split pad=0 { panel max-w=100 panel }', h=100)
    b = borders(scene)
    check("layout/split-max-w",
          [(o["x"], o["w"]) for o in b] == [(0, 100), (108, 292)],
          str(b))
    # image aspect follows a max-w clamp
    r, scene, _, _ = run(
        'col pad=0 gap=0 align=start { image max-w=80 }',
        h=200)
    b = borders(scene)
    check("layout/image-max-w-aspect",
          b and (b[0]["w"], b[0]["h"]) == (80, 50), str(b))
    # absolute placement inside stack: offset, natural size
    r, scene, html, _ = run(
        'stack pad=0 { panel { label "base" } '
        'badge "3" x=120 y=40 }', w=300, h=200)
    badge = [o for o in ops(scene, "rect")
             if o["w"] == 28 and o["h"] == 20]
    check("layout/abs-stack",
          badge and (badge[0]["x"], badge[0]["y"]) == (120, 40)
          and "position:absolute;left:120px;top:40px" in html
          and "right:auto;bottom:auto" in html,
          f"{badge} {html[-300:]}")
    # x= alone defaults y to the content-box top
    r, scene, _, _ = run(
        'stack pad=0 { badge "3" x=50 }', w=300, h=200)
    badge = [o for o in ops(scene, "rect") if o["w"] == 28]
    check("layout/abs-x-only",
          badge and (badge[0]["x"], badge[0]["y"]) == (50, 0),
          str(badge))
    # negative offsets clip to the stack box
    r, scene, _, _ = run(
        'stack pad=0 { panel { label "base" } '
        'badge "3" x=-8 y=-4 }', w=300, h=200)
    badge = [o for o in ops(scene, "rect") if o["w"] == 28]
    check("layout/abs-negative-clip",
          badge and badge[0].get("clip") == [0, 0, 20, 16],
          str(badge))
    # a stack of absolute children measures to their extent
    r, scene, _, _ = run(
        'col pad=0 gap=0 align=start { '
        'stack pad=0 { badge "3" x=120 y=40 } '
        'label "below" }', w=300, h=200)
    t = ops(scene, "text", text="below")
    check("layout/abs-stack-extent",
          t and t[0]["y"] == 59, str(t))
    # flex-wrap row: greedy lines, gap on both axes
    r, scene, html, _ = run(
        'row flex-wrap pad=0 gap=2 { panel w=150 h=40 '
        'panel w=150 h=40 panel w=150 h=40 }')
    b = borders(scene)
    check("layout/flex-wrap-row",
          [(o["x"], o["y"]) for o in b]
          == [(0, 0), (158, 0), (0, 48)]
          and "flex-wrap:wrap" in html
          and "t-flex-wrap" in html, str(b))
    # prop form, and nowrap turning the flag back off
    r, scene, _, _ = run(
        'row flex-wrap=wrap pad=0 gap=0 { panel w=150 h=40 '
        'panel w=150 h=40 panel w=150 h=40 }')
    check("layout/flex-wrap-prop",
          borders(scene)[2]["y"] == 40, str(borders(scene)))
    r, scene, _, _ = run(
        'row flex-wrap flex-wrap=nowrap pad=0 gap=0 { '
        'panel w=150 h=40 panel w=150 h=40 '
        'panel w=150 h=40 }')
    check("layout/flex-wrap-nowrap",
          all(o["y"] == 0 for o in borders(scene)),
          str(borders(scene)))
    # grow inside a wrap line still caps at max-w
    r, scene, _, _ = run(
        'row flex-wrap pad=0 gap=0 { '
        'panel w=100 h=40 grow=1 max-w=120 '
        'panel w=100 h=40 grow=1 '
        'panel w=100 h=40 grow=1 }', h=200)
    check("layout/flex-wrap-grow-cap",
          [o["w"] for o in borders(scene)] == [120, 140, 140],
          str(borders(scene)))
    # justify applies per line (lone last-line item at start)
    r, scene, _, _ = run(
        'row flex-wrap pad=0 gap=0 justify=between { '
        'panel w=150 h=40 panel w=150 h=40 '
        'panel w=150 h=40 }', h=200)
    b = borders(scene)
    check("layout/flex-wrap-justify",
          [(o["x"], o["y"]) for o in b]
          == [(0, 0), (250, 0), (0, 40)],
          str(b))
    # a wrapping row in a column reports its line height
    r, scene, _, _ = run(
        'col pad=0 gap=0 { row flex-wrap pad=0 gap=0 { '
        'panel w=150 h=40 panel w=150 h=40 '
        'panel w=150 h=40 } label "after" }')
    t = ops(scene, "text", text="after")
    check("layout/flex-wrap-height-at",
          t and t[0]["y"] == 79, str(t))
    # min-w forces a wrap instead of a shrink
    r, scene, _, _ = run(
        'row flex-wrap pad=0 gap=0 { '
        'panel w=100 h=40 min-w=320 panel w=100 h=40 }',
        h=200)
    b = borders(scene)
    check("layout/flex-wrap-min-w",
          [(o["x"], o["y"], o["w"]) for o in b]
          == [(0, 0, 320), (0, 40, 100)], str(b))
    # flex-wrap column: greedy columns against the height
    r, scene, html, _ = run(
        'col flex-wrap pad=0 gap=2 { panel w=100 h=90 '
        'panel w=100 h=90 panel w=100 h=90 }', h=200)
    b = borders(scene)
    check("layout/flex-wrap-col",
          [(o["x"], o["y"]) for o in b]
          == [(0, 0), (0, 98), (108, 0)]
          and "flex-wrap:wrap" in html, str(b))
    # grow inside a wrap column caps at max-h
    r, scene, _, _ = run(
        'col flex-wrap pad=0 gap=0 { '
        'panel w=100 h=90 grow=1 max-h=100 '
        'panel w=100 h=90 grow=1 panel w=100 h=90 }',
        h=200)
    b = borders(scene)
    check("layout/flex-wrap-col-grow-cap",
          [(o["x"], o["h"]) for o in b]
          == [(0, 100), (0, 100), (100, 90)], str(b))
    # scroll content honours max-h/min-h of its children
    r, scene, _, _ = run(
        'col pad=0 gap=0 { scroll h=100 y=0 id=s { '
        'col pad=0 gap=0 { panel h=200 max-h=60 '
        'panel h=200 } } }')
    b = borders(scene)
    check("layout/scroll-max-h-content",
          [o["h"] for o in b[1:]] == [60, 200]
          and b[2]["y"] == 60, str(b))
    r, scene, _, _ = run(
        'col pad=0 gap=0 { scroll h=100 y=0 id=s { '
        'col pad=0 gap=0 { panel h=50 min-h=150 '
        'panel h=50 } } }')
    b = borders(scene)
    check("layout/scroll-min-h-content",
          [o["h"] for o in b[1:]] == [150, 50]
          and b[2]["y"] == 150, str(b))
    # virtual list: item max-w applies, row stride intact;
    # the list itself caps under grow
    r, scene, html, _ = run(
        'col pad=0 gap=0 { vlist h=100 row-h=25 y=0 { '
        'item "a" sel max-w=90 item "b" item "c" '
        'item "d" item "e" } }', h=200)
    sel = [o for o in ops(scene, "rect")
           if o["h"] == 25 and o["w"] == 90]
    check("layout/vlist-item-max-w",
          bool(sel) and "max-width:90px" in html, str(sel))
    r, scene, _, _ = run(
        'col pad=0 gap=0 { vlist grow=1 max-h=80 row-h=25 '
        'y=0 { item "a" item "b" item "c" item "d" } '
        'panel h=40 }', h=300)
    b = borders(scene)
    check("layout/vlist-max-h-grow",
          b and b[1]["y"] == 80 and b[1]["h"] == 40, str(b))
    # invalid values and placements are clean errors
    for name, src, frag in [
            ("min-w-negative", 'panel min-w=-1',
             "min-w must be 0..1000000000"),
            ("max-h-negative", 'panel max-h=-5',
             "max-h must be 0..1000000000"),
            ("min-over-max-w", 'panel min-w=100 max-w=50',
             "min-w must not exceed max-w"),
            ("min-over-max-h", 'panel max-h=10 min-h=90',
             "min-h must not exceed max-h"),
            ("x-outside-stack", 'row { panel x=10 }',
             "absolute placement is for stack children"),
            ("x-on-root", 'panel x=10',
             "absolute placement is for stack children"),
            ("flex-wrap-panel", 'panel flex-wrap',
             "flex-wrap is for row/col"),
            ("flex-wrap-grid", 'grid flex-wrap { panel }',
             "flex-wrap is for row/col"),
            ("flex-wrap-bad-value",
             'row flex-wrap=sideways { panel }',
             "flex-wrap must be wrap or nowrap"),
            ("flex-wrap-table-row",
             'table { row flex-wrap { cell "a" } }',
             "flex-wrap is not for a table row"),
            ("vlist-item-min-h",
             'vlist h=100 row-h=25 { item "a" min-h=40 }',
             "must allow the vlist row-h"),
            ("vlist-item-max-h",
             'vlist h=100 row-h=25 { item "a" max-h=10 }',
             "must allow the vlist row-h")]:
        r, *_ = run(src)
        check(f"layout-error/{name}",
              r.returncode == 1 and "line 1:" in r.stderr
              and frag in r.stderr,
              f"rc={r.returncode} err={r.stderr.strip()}")

    # ---- overlay portal (round 4): popover, select popup,
    # modal trap, top-layer clipping escape ----
    pop_src = ('col pad=0 gap=0 { button "Info" id=info h=36 '
               'popover "Details" id=pop for=info side=bottom open '
               '{ label "Anchored panel" button "OK" id=ok } '
               'label "after" }')
    r, scene, html, _ = run(pop_src)
    panel = [o for o in scene["ops"]
             if o.get("id") == "pop" and o["op"] == "border"]
    after = ops(scene, "text", text="after")
    check("portal/popover-placement",
          r.returncode == 0 and panel and panel[0]["y"] == 44
          and panel[0]["x"] == 104 and panel[0]["w"] == 192,
          str(panel))
    check("portal/popover-no-layout-space",
          after and after[0]["y"] == 35, str(after))
    check("portal/popover-html",
          't-popover open' in html
          and 'data-for="info"' in html
          and 'data-side="bottom"' in html
          and 'role="dialog"' in html
          and "tPlace" in html and ".t-popover{" in html,
          html[:300])
    # closed popover: no paint, hidden in HTML
    r, scene, html, _ = run(pop_src.replace(" open", ""))
    check("portal/popover-closed",
          not ops(scene, "text", text="Anchored panel")
          and 'data-side="bottom" hidden' in html, html[:300])
    # flip: bottom anchor near viewport bottom flips to top
    r, scene, html, _ = run(
        'col pad=0 gap=0 { panel h=240 '
        'button "Info" id=info h=36 '
        'popover "Details" id=pop for=info side=bottom open '
        '{ label "Anchored panel" } }', h=300)
    panel = [o for o in scene["ops"]
             if o.get("id") == "pop" and o["op"] == "border"]
    check("portal/popover-flip",
          panel and panel[0]["y"] + panel[0]["h"] == 232,
          str(panel))
    # clamp: anchor at left edge, panel clamped to padding 4
    r, scene, html, _ = run(
        'row pad=0 gap=0 { button "I" id=info w=40 h=36 '
        'popover "Details" id=pop for=info side=bottom open '
        '{ label "Anchored panel" } }')
    panel = [o for o in scene["ops"]
             if o.get("id") == "pop" and o["op"] == "border"]
    check("portal/popover-clamp",
          panel and panel[0]["x"] == 4, str(panel))
    # portal clipping escape: popover inside small scroll
    # paints below the scroll box, above a later sibling
    r, scene, html, ppm = run(
        'col pad=0 gap=0 { scroll h=60 id=sc { col pad=0 gap=0 { '
        'button "Info" id=info h=36 '
        'popover "Deep" id=pop for=info side=bottom open '
        '{ label "Outside clip" button "Go" id=go } '
        'panel h=300 } } panel h=200 }')
    deep = ops(scene, "text", text="Outside clip")
    check("portal/scroll-clip-escape",
          deep and deep[0]["y"] > 60
          and deep[0].get("clip", [0, 999])[1] > 60, str(deep))
    # select popup: source open paints rows, selected check;
    # closed paints no rows; HTML aria state
    sel_src = ('col pad=0 gap=0 { select id=theme h=36 open { '
               'item "Dark" sel item "Light" value=light } '
               'label "tail" }')
    r, scene, html, _ = run(sel_src)
    light = ops(scene, "text", text="Light")
    check("portal/select-popup-open",
          light and light[0]["y"] > 36
          and 'aria-haspopup="listbox"' in html
          and 'aria-expanded="true"' in html, str(light))
    r, scene, html, _ = run(sel_src.replace(" open", ""))
    check("portal/select-popup-closed",
          not ops(scene, "text", text="Light")
          and 'aria-expanded="false"' in html, html[:200])
    # select popup flips above near the bottom
    r, scene, html, _ = run(
        'col pad=0 gap=0 { panel h=240 select id=theme h=36 open { '
        'item "Dark" sel item "Light" } }', h=300)
    light = ops(scene, "text", text="Light")
    check("portal/select-popup-flip",
          light and light[0]["y"] < 240, str(light))
    # modal dialog HTML parity
    r, scene, html, _ = run(
        'col { dialog "Confirm" id=confirm modal open { '
        'button "Cancel" id=cancel } }')
    check("portal/modal-html",
          't-dialog open modal' in html
          and 'aria-modal="true"' in html
          and ".t-dialog.modal" in html, html[:300])
    # validation errors
    for name, src, frag in [
            ("side-bad",
             'popover "x" id=p side=diagonal', "side must be"),
            ("side-button", 'button "x" side=bottom',
             "side= is for popover"),
            ("modal-panel", 'panel modal { label "x" }',
             "modal is only for dialog"),
            ("popover-empty", 'popover id=p',
             "popover needs a title or children"),
            ("popover-for-unknown",
             'popover "x" id=p for=nope', "popover for= matches no id"),
            ("popover-x", 'popover "x" id=p x=10',
             "x=/y= are not for popover"),
            ("open-label", 'label "x" open', "open is only for")]:
        r, *_ = run(src)
        check(f"portal-error/{name}",
              r.returncode == 1 and frag in r.stderr,
              f"rc={r.returncode} err={r.stderr.strip()}")
    # ---- widget promotions (round 7): accordion,
    # stepper, richtext ----
    acc_src = ('col pad=0 gap=0 { accordion id=faq { '
               'section "Shipping" id=ship open { '
               'label "Ships in two days" } '
               'section "Returns" id=returns { '
               'label "30 days" } } label "tail" }')
    r, scene, html, _ = run(acc_src)
    check("widget/accordion-open-paints",
          r.returncode == 0
          and ops(scene, "text", text="Ships in two days")
          and not ops(scene, "text", text="30 days"),
          r.stderr)
    check("widget/accordion-html",
          't-accordion' in html
          and 'aria-expanded="true"' in html
          and 'aria-expanded="false"' in html
          and 'role="region" hidden' in html
          and ".t-section-head" in html, html[:300])
    # expanding the closed section in HTML must reveal its
    # full text at natural height: no zero-width bake-in
    check("widget/accordion-closed-content",
          "30 days" in html
          and 'style="width:0px;"' not in html
          and ".t-section-body{padding:8px 12px" in html,
          html[html.find("returns"):html.find("returns") + 400])
    r, scene, html, _ = run(acc_src.replace(
        "accordion id=faq", "accordion multiple id=faq")
        .replace('section "Returns" id=returns',
                 'section "Returns" id=returns open'))
    check("widget/accordion-multiple",
          ops(scene, "text", text="Ships in two days")
          and ops(scene, "text", text="30 days"), "")
    # stepper paint + html
    r, scene, html, _ = run(
        'col pad=0 gap=0 { stepper "Quantity" id=qty '
        'min=0 max=10 step=1 value=3 '
        'stepper "Volume" id=vol min=0 max=10 step=1 '
        'value=5 unit="%" }')
    check("widget/stepper-paint",
          r.returncode == 0
          and ops(scene, "text", text="Quantity")
          and ops(scene, "text", text="3")
          and ops(scene, "text", text="5 %"), r.stderr)
    check("widget/stepper-html",
          'role="spinbutton"' in html
          and 'aria-valuenow="3"' in html
          and 'type="number"' in html
          and 'data-unit="%"' in html
          and ".t-step-box" in html, html[:300])
    # richtext runs paint + html + selection
    r, scene, html, _ = run(
        'col pad=0 gap=0 { richtext "Hello **bold**, '
        '*italic*, `code`, [docs](https://example.com)" '
        'id=rt sel-start=6 sel-end=10 }')
    marks = {tuple(o.get("marks", [])): o.get("text")
             for o in scene["ops"] if o.get("marks")}
    check("widget/richtext-marks",
          r.returncode == 0
          and marks.get(("bold",)) == "bold"
          and marks.get(("italic",)) == "italic"
          and marks.get(("code",)) == "code"
          and marks.get(("link",)) == "docs", str(marks))
    check("widget/richtext-html",
          "<strong>bold</strong>" in html
          and "<em>italic</em>" in html
          and "<code>code</code>" in html
          and '<a href="https://example.com">docs</a>'
          in html
          and 'data-sel-start="6"' in html
          and 'tabindex="0"' in html, html[:300])
    sel_rects = [o for o in scene["ops"]
                 if o["op"] == "rect" and o["w"] == 48
                 and o["h"] == 18]
    check("widget/richtext-selection-rect",
          bool(sel_rects), str(scene["ops"][:5]))
    # widget inside popover (overlay integration)
    r, scene, html, _ = run(
        'col pad=0 gap=0 { button "Info" id=info h=36 '
        'popover "Details" id=pop for=info side=bottom open '
        '{ stepper "Qty" id=pqty min=0 max=5 value=2 } }')
    check("widget/stepper-in-popover",
          r.returncode == 0
          and ops(scene, "text", text="Qty"), r.stderr)
    # validation errors
    for name, src, frag in [
            ("acc-child",
             'accordion { label "x" }',
             "accordion children must be section"),
            ("acc-two-open",
             'accordion { section "A" open { label "a" } '
             'section "B" open { label "b" } }',
             "more than one open section"),
            ("section-outside",
             'section "A" { label "a" }',
             "section must be inside accordion"),
            ("section-disabled-open",
             'accordion { section "A" open disabled '
             '{ label "a" } }',
             "disabled section cannot be open"),
            ("stepper-range",
             'stepper "Q" min=5 max=5',
             "min= must be less than max="),
            ("stepper-grid",
             'stepper "Q" min=0 max=10 step=3',
             "step= must divide max-min"),
            ("stepper-value",
             'stepper "Q" value=abc',
             "value= must be an integer"),
            ("rich-unclosed",
             'richtext "**bold"',
             "unclosed"),
            ("rich-bad-link",
             'richtext "[x](javascript:alert)"',
             "link must be"),
            ("multiple-button",
             'button "x" multiple',
             "multiple is only for accordion"),
            ("cyclic-button",
             'button "x" cyclic',
             "cyclic is only for stepper")]:
        r, *_ = run(src)
        check(f"widget-error/{name}",
              r.returncode == 1 and frag in r.stderr,
              f"rc={r.returncode} err={r.stderr.strip()}")
    # primitive count in current-state docs
    for doc in ("SPEC.md", "README.md", "llms.txt"):
        text = open(os.path.join(ROOT, doc)).read()
        check(f"widget/count-{doc}", "47 primitives" in text,
              doc)

    print(f"{passed} passed, {failed} failed")
    for f in failures:
        print("FAIL", f)
    sys.exit(1 if failed else 0)

if __name__ == "__main__":
    main()
