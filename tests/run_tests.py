#!/usr/bin/env python3
"""tok-ui tests: parser, layout, goldens, draw list, raster, bench,
library API (Tok + C ABI) and long-session arena stability.
Run: python3 tests/run_tests.py  (builds ./tokui first)"""
import base64, json, math, os, re, shutil, struct, subprocess, sys, tempfile, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TOKC = os.path.join(ROOT, "..", "tok-lang", "tokc.py")
BIN = os.path.join(ROOT, "tokui")
TMP = tempfile.mkdtemp(prefix="tokui-test-")
passed = failed = 0
failures = []

def check(name, cond, detail=""):
    global passed, failed
    if cond:
        passed += 1
    else:
        failed += 1
        failures.append(f"{name}: {detail}")

def build():
    r = subprocess.run([sys.executable, TOKC, os.path.join(ROOT, "tokui_cli.tok"),
                        "--target", "x86_64", "--elf", "-o", "/tmp/tokui-test.elf"],
                       capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    subprocess.run(["cp", "/tmp/tokui-test.elf", BIN], check=True)
    subprocess.run([sys.executable, os.path.join(ROOT, "make_demo_image.py")],
                   check=True, capture_output=True)

def run(src, w=400, h=300, extra=("--scene", "--html", "--ppm")):
    inp = os.path.join(TMP, "in.tui")
    open(inp, "w").write(src)
    args = [BIN, inp, "--w", str(w), "--h", str(h)]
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
    out = scene["ops"]
    if kind: out = [o for o in out if o["op"] == kind]
    if text is not None: out = [o for o in out if o.get("text") == text]
    if color: out = [o for o in out if o.get("color") == color]
    return out

def main():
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
    rects = [o for o in ops(scene, "border", color="#737382")]
    widths = sorted(o["w"] for o in rects)
    check("layout/flex-grow", r.returncode == 0 and widths == [75, 100, 225], str(widths))

    r, scene, _, _ = run('row pad=0 gap=0 justify=between { button "A" button "B" }')
    btns = ops(scene, "rect", color="#3D3D4A")
    check("layout/justify-between", len(btns) == 2 and btns[1]["x"] + btns[1]["w"] == 400,
          str(btns))

    r, scene, _, _ = run('col pad=0 align=center { label "Hi" }')
    t = ops(scene, "text", text="Hi")
    check("layout/align-center", t and t[0]["x"] == (400 - 24) // 2, str(t))

    r, scene, _, _ = run('grid cols=3 gap=0 pad=0 { panel h=50 panel h=50 panel h=50 '
                         'panel h=50 panel h=50 panel h=50 }')
    rects = sorted(ops(scene, "border", color="#737382"), key=lambda o: (o["y"], o["x"]))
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
                              "r": 0, "color": "#23232C"} and
          ops(scene, "text", text="Hi")[0]["scale"] == 2, str(scene)[:200])
    check("golden/html-tokens", "--accent:#3C40C6" in html and "--bg:#23232C" in html
          and 'data-kind="label"' in html, html[:200])

    r, scene, html, _ = run('button "Go" primary id=go-btn')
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

    # ---- rasterizer pixels ----
    r, scene, html, ppm = run('window "T" { button "Go" primary }', w=320, h=200)
    check("raster/ppm-header", ppm[:2] == b"P6", str(ppm[:20]))
    # parse P6: header lines then binary
    parts = ppm.split(b"\n", 3)
    pix = parts[3]
    W = 320
    def px(x, y):
        i = (y * W + x) * 3
        return tuple(pix[i:i+3])
    check("raster/bg-corner", px(2, 60) == (0x23, 0x23, 0x2C), str(px(2, 60)))
    btn = ops(scene, "rect", color="#3C40C6")[0]
    cx, cy = btn["x"] + 4, btn["y"] + btn["h"] // 2
    check("raster/button-accent", px(cx, cy) == (0x3C, 0x40, 0xC6), str(px(cx, cy)))
    white = sum(1 for i in range(0, len(pix), 3)
                if pix[i] > 230 and pix[i+1] > 230 and pix[i+2] > 230)
    check("raster/text-pixels", white > 50, str(white))
    # window title controls RIGHT, Windows order (Erin):
    # vibrant blue line minimize, violet square outline maximize,
    # red ring O close (no X, no fill). Window 320 wide: centres
    # 260/280/300, y=20.
    check("controls/minimize-vibrant-blue-line",
          px(260, 20) == (0x03, 0x39, 0xF8)
          and px(260, 14) == (0x4B, 0x00, 0x82)
          and px(260, 26) == (0x4B, 0x00, 0x82),
          f"{px(260,20)} {px(260,14)} {px(260,26)}")
    check("controls/maximize-violet-outline",
          px(274, 14) == (0x8F, 0x00, 0xFF)
          and px(285, 25) == (0x8F, 0x00, 0xFF)
          and px(280, 20) == (0x4B, 0x00, 0x82),
          f"{px(274,14)} {px(285,25)} {px(280,20)}")
    check("controls/close-red-ring-only",
          px(300, 14) == (0xE5, 0x48, 0x4D)
          and px(294, 20) == (0xE5, 0x48, 0x4D)
          and px(300, 20) == (0x4B, 0x00, 0x82),
          f"{px(300,14)} {px(294,20)} {px(300,20)}")
    check("controls/none-on-left",
          px(20, 20) == (0x4B, 0x00, 0x82)
          or px(20, 20)[0] > 200, str(px(20, 20)))
    check("controls/html-right-order",
          't-ctl min" title="minimize"' in html
          and 't-ctl max" title="maximize"' in html
          and 't-ctl close" title="close"></span>' in html
          and '.t-ctl.min{margin-left:auto;color:#0339F8}' in html
          and '.t-ctl.max{color:var(--purple)}' in html
          and '.t-ctl.close{background:transparent;'
              'border:2px solid var(--danger)' in html
          and html.index('title="minimize"')
          < html.index('title="maximize"')
          < html.index('title="close"')
          and html.index('class="t-title"')
          < html.index('title="minimize"'),
          html[:600])
    # vibrant identity exact hexes (Erin 2026-12-18)
    for var, hexv in (("--bg", "#23232C"), ("--hover", "#3D3D4A"),
                      ("--divider", "#3D3D4A"),
                      ("--text", "#FFFFFF"),
                      ("--accent", "#3C40C6"),
                      ("--secondary", "#2EB8A8"),
                      ("--purple", "#8F00FF"),
                      ("--depth", "#4B0082"),
                      ("--highlight", "#40E0D0")):
        check(f"palette/{var}", f"{var}:{hexv}" in html, html[:300])
    r, scene, html, ppm = run(
        'col { label "hi" label "muted" dim divider '
        'avatar "E" button "Go" primary }', w=320, h=300)
    cols = {o.get("color") for o in scene["ops"]}
    check("palette/scene-hexes",
          {"#FFFFFF", "#BEBEC9", "#8F00FF", "#3C40C6"} <= cols,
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
    def run_draw(src, w=960, h=640, tag="draw", src_path=None):
        inp = src_path or os.path.join(TMP, tag + ".tui")
        if not src_path:
            open(inp, "w").write(src)
        paths = {f: os.path.join(TMP, tag + f.replace("--", "."))
                 for f in ("--draw", "--drawbin", "--canvas", "--ppm", "--scene")}
        args = [BIN, inp, "--w", str(w), "--h", str(h)]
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
          and set(raw_atlas) <= {0, 255}, str({k: atlas.get(k) for k in ("w", "h")}))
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

    # ---- Tok Mono (Erin: "use our font everywhere") ----
    # Every printable glyph at both scales, reconstructed from
    # the draw-list atlas: pairwise distinct bitmaps, confusable
    # features present, placeholder/dot extras distinct too.
    def glyph_bitmaps(kind, scale, wpx, hpx):
        chars = "".join(chr(c) for c in range(33, 127))
        esc = chars.replace("\\", "\\\\").replace('"', '\\"')
        half = len(esc) // 2
        # split at a char boundary (escapes are 2 chars)
        while esc[half - 1] == "\\":
            half += 1
        src = (f'col {{ {kind} "{esc[:half]}" nowrap w=1200 '
               f'{kind} "{esc[half:]}" nowrap w=1200 }}')
        r, o = run_draw(src, w=1400, h=200, tag=f"font{scale}")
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
        check(f"font/distinct-scale{scale}",
              len(bm) == 94 and len(set(bm.values())) == 94,
              f"glyphs={len(bm)} distinct={len(set(bm.values()))}")
        if scale == 2:
            ink = lambda ch, x, y: bm[ch][y][x] == 255
            check("font/dotted-zero", ink("0", 4, 9) and not ink("O", 4, 9),
                  "0 centre dot / O centre empty")
            check("font/broken-pipe",
                  all(v == 0 for v in bm["|"][9]) and any(bm["l"][9]),
                  "pipe gap at mid-height, l continuous")
            check("font/confusables",
                  len({bm[c] for c in "1lI|"}) == 4
                  and len({bm[c] for c in "0Oo"}) == 3
                  and bm["r"] != bm["m"],
                  "1/l/I/|, 0/O/o, r/m all unlike")
    # non-ASCII paints the visible placeholder, never blank;
    # the identity dot is its own glyph
    r, o = run_draw('col { label "caf\\u00e9" nowrap w=400 }'.replace(
        "\\u00e9", "\u00e9"), w=600, h=200, tag="fontph")
    bl = [b for b in o["draw"]["ops"] if b["op"] == "glyph_blit"]
    at = o["draw"]["atlas"]
    raw = base64.b64decode(at["alpha_b64"])
    def blit_bm(b):
        return tuple(bytes(raw[(b["ay"] + y) * at["w"] + b["ax"]:
                               (b["ay"] + y) * at["w"] + b["ax"] + b["w"]])
                     for y in range(b["h"]))
    ph = blit_bm(bl[-1]) if bl else ()
    check("font/placeholder-visible",
          len(bl) == 5 and any(any(row) for row in ph)
          and ph == blit_bm(bl[-2]),
          f"blits={len(bl)} (2 placeholder bytes, same glyph)")
    r, o = run_draw('col { heading "\u25cf tok-ui" nowrap w=600 }',
                    w=800, h=200, tag="fontdot")
    bl = [b for b in o["draw"]["ops"] if b["op"] == "glyph_blit"]
    check("font/identity-dot", len(bl) == 7,
          f"blits={len(bl)} (dot + 6 letters, no placeholder bytes)")
    r, scene, html, _ = run('label "hi"')
    check("font/html-stack",
          '"Tok Mono",ui-monospace' in html, html[html.find("font:"):][:80])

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
        n = int(h[1:], 16)
        return (n >> 8) & 0xFFFFFF, n & 255
    rt_ok = True
    for i, o in enumerate(draw["ops"]):
        b = tdl[ops_base + i * 32: ops_base + (i + 1) * 32]
        kind, alpha, rr, x, y, w, h = struct.unpack("<BBHhhhh", b[:12])
        col = (b[12] << 16) | (b[13] << 8) | b[14]
        auxcol = (b[15] << 16) | (b[16] << 8) | b[17]
        aux, ax, ay, auxa = struct.unpack("<hHHB", b[18:25])
        if kind != kind_ids[o["op"]] or b[29:] != b"\0" * 3:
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
        cx, cy = x * 256 + w * 128, y * 256 + h * 128
        qx = abs((2 * px + 1) * 128 - cx) - (w * 128 - r * 256)
        qy = abs((2 * py + 1) * 128 - cy) - (h * 128 - r * 256)
        ax, ay = max(qx, 0), max(qy, 0)
        length = ax if ay == 0 else ay if ax == 0 else math.isqrt(ax * ax + ay * ay)
        d = length + min(max(qx, qy), 0) - r * 256
        return max(0, min(256, 128 - d))
    def blend(s, sa, cov, d, da=255):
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
        (6, 255, 10, 104, 72, 0, 0, 0x8F00FF, 0, 0, 0, 0, 255),        # circle
        (7, 255, 10, 24, 80, 0, 0, 0x3C40C6, 0, 3, 0, 0, 255),         # ring
        (5, 255, 0, 88, 88, 120, 88, 0xFFFFFF, 0, 2, 0, 0, 255),       # line
    ]
    craft = os.path.join(TMP, "craft.tdl")
    open(craft, "wb").write(mk_tdl(128, 96, 4, 4, craft_atlas, craft_ops))
    craft_ppm = os.path.join(TMP, "craft.ppm")
    r = subprocess.run([BIN, "--paint", craft, "--ppm", craft_ppm],
                       capture_output=True, text=True)
    pix = open(craft_ppm, "rb").read().split(b"\n", 3)[3]
    def cpx(x, y):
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
    check("pixel/circle-centre", cpx(104, 72) == (0x8F, 0x00, 0xFF), str(cpx(104, 72)))
    check("pixel/ring-top", cpx(24, 70) == (0x3C, 0x40, 0xC6), str(cpx(24, 70)))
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
    btns = ops(scene, "rect", color="#3D3D4A")
    check("shrink/row-fits", sum(o["w"] for o in btns) == 300
          and any(t.endswith("...") for t in texts(scene))
          and "B" in texts(scene),
          f"widths={[o['w'] for o in btns]} texts={texts(scene)}")
    r, scene, _, _ = run('row pad=0 gap=0 { label "alpha beta gamma delta '
                         'epsilon zeta eta theta" button "OK" }',
                         w=300, h=200)
    btn = ops(scene, "rect", color="#3D3D4A")
    check("shrink/wrap-first", btn and btn[0]["w"] == 52
          and "OK" in texts(scene) and len(texts(scene)) > 2,
          f"btn={btn} texts={texts(scene)}")
    r, scene, _, _ = run('row pad=0 gap=0 { button "Fixed" shrink=0 '
                         'button "A very long other button" }',
                         w=240, h=200)
    btns = ops(scene, "rect", color="#3D3D4A")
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
          and ppm_px(iout["ppm"], 200, 5, 25) == (0x2E, 0x2E, 0x38),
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
    exp = blend((255, 0, 0), 128, 256, (0x23, 0x23, 0x2C))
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


    # ---- form widgets: checkbox/radio/select/textarea ----
    def ppm_pixels(ppm, W):
        pix = ppm.split(b"\n", 3)[3]
        return lambda x, y: tuple(pix[(y * W + x) * 3:(y * W + x) * 3 + 3])

    # checkbox: checked = indigo box + white check, label text,
    # real <input> inside <label for/id>, name/value carried
    r, scene, html, ppm = run(
        'col align=start { checkbox "Wi-Fi" on name=boot id=boot-wifi }',
        w=320, h=120)
    box = [o for o in ops(scene, "rect", color="#3C40C6")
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
          px(box[0]["x"] + 2, box[0]["y"] + 2) == (0x3C, 0x40, 0xC6),
          str(px(box[0]["x"] + 2, box[0]["y"] + 2)))
    # unchecked: greyed outline, no fill, no checked attr
    r, scene, html, _ = run('col { checkbox "Telemetry" }', w=320, h=120)
    bord = [o for o in ops(scene, "border") if o["w"] == 20]
    check("form/checkbox-unchecked",
          bord and bord[0]["fill"] == "transparent"
          and bord[0]["color"] == "#737382"
          and '<input type="checkbox" value="Telemetry">' in html,
          f"{bord} {html[-300:]}")
    # disabled checkbox: hover-grey fill, dim label, disabled attr
    r, scene, html, _ = run('col { checkbox "Locked" on disabled }',
                            w=320, h=120)
    check("form/checkbox-disabled",
          ops(scene, "rect", color="#3D3D4A")
          and ops(scene, "text", text="Locked")[0]["color"] == "#BEBEC9"
          and "checked disabled" in html
          and "t-checkbox on disabled" in html, html[-400:])

    # radio: sel/on/checked all check it; indigo disc + white dot
    r, scene, html, ppm = run(
        'row pad=0 gap=4 { radio "Dark" sel name=theme value=dark '
        'radio "Light" name=theme value=light }', w=400, h=120)
    discs = [o for o in ops(scene, "circle", color="#3C40C6")
             if o["r"] == 10]
    rings = [o for o in ops(scene, "ring") if o["partial"] == 0]
    check("form/radio-scene", len(discs) == 1 and len(rings) == 1
          and rings[0]["color"] == "#737382"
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
              == (0x3C, 0x40, 0xC6),
          f"{px(discs[0]['cx'], discs[0]['cy'])}")
    r, scene, html, _ = run('col { radio "A" checked name=g }',
                            w=200, h=100)
    check("form/radio-checked-alias", "checked" in html
          and ops(scene, "circle", color="#3C40C6"), html[-300:])

    # select: closed control paints chosen option + chevron;
    # HTML is a real <select> with option values/states
    r, scene, html, ppm = run(
        'col align=start { select "Theme" name=theme id=theme-sel { '
        'item "Dark" value=dark item "Light" value=light sel '
        'item "Solarized" disabled } }', w=400, h=160)
    bord = ops(scene, "border")
    check("form/select-scene",
          bord and bord[0]["h"] == 36 and bord[0]["fill"] == "#101014"
          and ops(scene, "text", text="Light")
          and not ops(scene, "text", text="Dark")
          and len(ops(scene, "line", color="#2EB8A8")) == 2,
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
          t and t[0]["color"] == "#BEBEC9"
          and '<option value="" disabled selected>Choose...</option>'
              in html, html[-400:])
    r, scene, html, _ = run(
        'col { select { item "First" item "Second" } }',
        w=400, h=160)
    check("form/select-first-default",
          ops(scene, "text", text="First")
          and "selected" not in html.split("<select")[1],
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
    btn = ops(scene, "rect", color="#3D3D4A")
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
          t and t[0]["color"] == "#BEBEC9"
          and 'placeholder="Type here"' in html
          and "></textarea>" in html, html[-400:])
    r, scene, html, _ = run(
        'col { textarea "Nope" rows=2 disabled value="x" }',
        w=400, h=200)
    bord = ops(scene, "border")
    check("form/textarea-disabled",
          bord and bord[0]["fill"] == "#2E2E38"
          and bord[0]["color"] == "#3D3D4A"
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
          ops(scene, "text", text="Delete")[0]["color"] == "#BEBEC9"
          and ops(scene, "text", text="Airplane")[0]["color"]
              == "#BEBEC9", str(texts(scene)))
    r, scene, html, _ = run(
        'col { input placeholder="Name" value="Erin" name=who }',
        w=400, h=160)
    t = ops(scene, "text", text="Erin")
    check("form/input-value",
          t and t[0]["color"] == "#FFFFFF"
          and '<input type="text" class="t-input"' in html
          and 'name="who" value="Erin" placeholder="Name" '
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
        w=400, h=200)
    btn = ops(scene, "rect", color="#3D3D4A")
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

    print(f"{passed} passed, {failed} failed")
    for f in failures:
        print("FAIL", f)
    sys.exit(1 if failed else 0)

if __name__ == "__main__":
    main()
