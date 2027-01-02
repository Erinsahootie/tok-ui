#!/usr/bin/env python3
"""Export a compact glyph atlas from tok-ui icon definitions.

Vector draw operations in tokui.tok remain the source of
truth; this tool rasterises each glyph once (through the
tokui CLI PPM output) into a 16-column alpha atlas that
hosts may upload as a texture and tint at runtime.

Cells are padded: cell = size + 2*pad. Glyph i sits at
col = i % 16, row = i // 16; its pixel rect is
(col*cell + pad, row*cell + pad, size, size) and its UV
rect is that divided by (atlas_w, atlas_h). Ids match the
scene "icon_id": canonical icons 0..161 in ICONS order,
then contiguous level blocks wifi 162..166,
battery 167..171, volume 172..175, signal 176..180.

Usage: python3 tools/icon_atlas.py [--size 20|24]
       [--pad 4] [--out DIR] [--tokui PATH]
Writes icon-atlas-<size>.png (8-bit grayscale alpha) and
icon-atlas-<size>.json (manifest with rects and UVs).
"""
import argparse, json, os, struct, subprocess, tempfile, zlib

ICONS = ['folder', 'file', 'term', 'clock', 'wifi', 'gear', 'search', 'home', 'star', 'plus', 'x', 'check', 'trash', 'music', 'image', 'user', 'bell', 'power', 'arrow', 'documents', 'downloads', 'internet', 'login', 'logout', 'bluetooth', 'refresh', 'back', 'forward', 'up', 'down', 'unknown', 'tok', 'stop', 'pdf', 'epub', 'markdown', 'play', 'pause', 'prev', 'next', 'rewind', 'fastforward', 'volume', 'mute', 'fullscreen', 'repeat', 'shuffle', 'record', 'exe', 'bin', 'deb', 'rpm', 'appimage', 'flatpak', 'snap', 'msi', 'dmg', 'pkg', 'apk', 'jar', 'iso', 'archive', 'disk', 'torrent', 'audio', 'video', 'image-file', 'text', 'word', 'spreadsheet', 'presentation', 'csv', 'json', 'xml', 'code', 'script', 'html', 'css', 'database', 'font', 'key', 'certificate', 'app', 'library', 'config', 'log', 'mic', 'camera', 'lock', 'unlock', 'eye', 'battery', 'signal', 'sync', 'upload', 'warning', 'headphones', 'minimize', 'maximize', 'restore', 'close', 'launcher', 'task-view', 'widgets', 'split-left', 'split-right', 'snap-layout', 'pin', 'ethernet', 'airplane', 'vpn', 'saver', 'sleep', 'restart', 'shutdown', 'brightness', 'moon', 'quick-settings', 'desktop', 'pictures', 'videos', 'trash-full', 'drive', 'ssd', 'usb', 'optical', 'network', 'cloud', 'new-folder', 'cut', 'copy', 'paste', 'rename', 'share', 'properties', 'chevron', 'remove', 'edit', 'save', 'undo', 'redo', 'filter', 'sort', 'radio', 'kebab', 'meatball', 'hamburger', 'expand', 'collapse', 'shield', 'info', 'error', 'success', 'help', 'loading', 'monitor', 'editor', 'calculator', 'calendar', 'alarm', 'screenshot', 'browser']
ALIASES = {'minimize': 'win.minimize', 'maximize': 'win.maximize', 'restore': 'win.restore', 'close': 'win.close', 'split-left': 'win.split_left', 'split-right': 'win.split_right', 'snap-layout': 'win.snap_layout', 'pin': 'win.pin', 'task-view': 'win.task_view', 'widgets': 'win.widgets', 'launcher': 'shell.launcher', 'search': 'shell.search', 'app': 'shell.apps', 'bell': 'shell.notifications', 'clock': 'app.clock', 'calendar': 'app.calendar', 'alarm': 'app.alarm', 'user': 'shell.user', 'home': 'nav.home', 'gear': 'app.settings', 'wifi': 'net.wifi', 'ethernet': 'net.ethernet', 'bluetooth': 'net.bluetooth', 'airplane': 'net.airplane', 'vpn': 'net.vpn', 'internet': 'net.internet', 'signal': 'net.signal', 'sync': 'net.sync', 'cloud': 'file.cloud', 'network': 'net.network', 'downloads': 'file.downloads', 'upload': 'act.upload', 'battery': 'pwr.battery', 'saver': 'pwr.saver', 'sleep': 'pwr.sleep', 'restart': 'pwr.restart', 'shutdown': 'pwr.shutdown', 'power': 'pwr.power', 'brightness': 'pwr.brightness', 'volume': 'snd.volume', 'mute': 'snd.mute', 'mic': 'snd.mic', 'headphones': 'snd.headphones', 'music': 'snd.music', 'audio': 'snd.audio', 'back': 'nav.back', 'forward': 'nav.forward', 'up': 'nav.up', 'down': 'nav.down', 'chevron': 'nav.chevron', 'refresh': 'nav.refresh', 'arrow': 'nav.arrow', 'plus': 'act.plus', 'remove': 'act.remove', 'edit': 'act.edit', 'save': 'act.save', 'undo': 'act.undo', 'redo': 'act.redo', 'filter': 'act.filter', 'sort': 'act.sort', 'cut': 'act.cut', 'copy': 'act.copy', 'paste': 'act.paste', 'rename': 'act.rename', 'share': 'act.share', 'trash': 'act.trash', 'trash-full': 'act.trash_full', 'properties': 'act.properties', 'new-folder': 'act.new_folder', 'login': 'act.login', 'logout': 'act.logout', 'stop': 'act.stop', 'play': 'act.play', 'pause': 'act.pause', 'prev': 'act.prev', 'next': 'act.next', 'rewind': 'act.rewind', 'fastforward': 'act.fastforward', 'repeat': 'act.repeat', 'shuffle': 'act.shuffle', 'record': 'act.record', 'fullscreen': 'act.fullscreen', 'check': 'ui.check', 'x': 'ui.x', 'radio': 'ui.radio', 'kebab': 'ui.kebab', 'meatball': 'ui.meatball', 'hamburger': 'ui.hamburger', 'expand': 'ui.expand', 'collapse': 'ui.collapse', 'eye': 'ui.eye', 'lock': 'ui.lock', 'unlock': 'ui.unlock', 'shield': 'ui.shield', 'key': 'ui.key', 'info': 'ui.info', 'warning': 'ui.warning', 'error': 'ui.error', 'success': 'ui.success', 'help': 'ui.help', 'loading': 'ui.loading', 'star': 'ui.star', 'unknown': 'ui.unknown', 'config': 'ui.config', 'quick-settings': 'shell.quick_settings', 'moon': 'shell.focus', 'folder': 'app.files', 'file': 'file.file', 'documents': 'file.documents', 'pictures': 'file.pictures', 'videos': 'file.videos', 'desktop': 'file.desktop', 'drive': 'file.drive', 'ssd': 'file.ssd', 'usb': 'file.usb', 'optical': 'file.optical', 'exe': 'file.exe', 'bin': 'file.bin', 'deb': 'file.deb', 'rpm': 'file.rpm', 'appimage': 'file.appimage', 'flatpak': 'file.flatpak', 'snap': 'file.snap', 'msi': 'file.msi', 'dmg': 'file.dmg', 'pkg': 'file.pkg', 'apk': 'file.apk', 'jar': 'file.jar', 'iso': 'file.iso', 'archive': 'file.archive', 'disk': 'file.disk', 'torrent': 'file.torrent', 'video': 'file.video', 'image-file': 'file.image_file', 'text': 'file.text', 'word': 'file.word', 'spreadsheet': 'file.spreadsheet', 'presentation': 'file.presentation', 'csv': 'file.csv', 'json': 'file.json', 'xml': 'file.xml', 'code': 'file.code', 'script': 'file.script', 'html': 'file.html', 'css': 'file.css', 'database': 'file.database', 'font': 'file.font', 'certificate': 'file.certificate', 'library': 'file.library', 'log': 'file.log', 'tok': 'file.tok', 'pdf': 'file.pdf', 'epub': 'file.epub', 'markdown': 'file.markdown', 'term': 'app.terminal', 'camera': 'dev.camera', 'image': 'app.image', 'monitor': 'app.monitor', 'editor': 'app.editor', 'calculator': 'app.calculator', 'screenshot': 'app.screenshot', 'browser': 'app.browser'}
LEVELS = [("wifi", [0, 25, 50, 75, 100]),
          ("battery", [0, 25, 50, 75, 100]),
          ("volume", [0, 33, 66, 100]),
          ("signal", [0, 25, 50, 75, 100])]

def entries():
    """Returns the icon atlas entries UI: icon elements in the atlas."""
    out = [(i, n, ALIASES[n], None) for i, n in enumerate(ICONS)]
    nid = len(ICONS)
    for name, levels in LEVELS:
        for step, lv in enumerate(levels):
            out.append((nid, f"{name}_{step}",
                        f"{ALIASES[name]}_{step}", lv))
            nid += 1
    return out

def glyph_alpha(tokui, name, level, size, tmp):
    """Returns the alpha coverage of an icon glyph pixel UI: icon glyph coverage."""
    src = f"icon {name} w={size} h={size}"
    if level is not None:
        src += f" level={level}"
    tui = os.path.join(tmp, "g.tui")
    ppm = os.path.join(tmp, "g.ppm")
    open(tui, "w").write(f"row pad=0 gap=0 {{ {src} }}")
    subprocess.run([tokui, tui, "--ppm", ppm, "--w", str(size),
                    "--h", str(size)], check=True,
                   capture_output=True)
    data = open(ppm, "rb").read()
    _, _, pix = data.partition(b"255\n")
    alpha = bytearray(size * size)
    for i in range(size * size):
        m = max(pix[i * 3:i * 3 + 3])
        alpha[i] = max(0, min(255, (m - 0x2C) * 255 // (255 - 0x2C)))
    return alpha

def write_png(path, w, h, alpha):
    """Writes the icon atlas as a PNG file."""
    def chunk(tag, body):
        """Builds one PNG chunk with its CRC."""
        return (struct.pack(">I", len(body)) + tag + body
                + struct.pack(">I",
                              zlib.crc32(tag + body) & 0xffffffff))
    raw = b"".join(b"\x00" + bytes(alpha[y * w:(y + 1) * w])
                   for y in range(h))
    png = (b"\x89PNG\r\n\x1a\n"
           + chunk(b"IHDR",
                   struct.pack(">IIBBBBB", w, h, 8, 0, 0, 0, 0))
           + chunk(b"IDAT", zlib.compress(raw, 9))
           + chunk(b"IEND", b""))
    open(path, "wb").write(png)

def main():
    """Program entry point."""
    ap = argparse.ArgumentParser()
    ap.add_argument("--size", type=int, default=24, choices=(20, 24))
    ap.add_argument("--pad", type=int, default=4)
    ap.add_argument("--cols", type=int, default=16)
    ap.add_argument("--out", default=".")
    ap.add_argument("--tokui", default=os.path.join(
        os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
        "tokui"))
    a = ap.parse_args()
    ents = entries()
    cell = a.size + 2 * a.pad
    rows = (len(ents) + a.cols - 1) // a.cols
    W, H = a.cols * cell, rows * cell
    atlas = bytearray(W * H)
    manifest = {"size": a.size, "pad": a.pad, "cols": a.cols,
                "cell": cell, "width": W, "height": H, "icons": []}
    with tempfile.TemporaryDirectory() as tmp:
        for idx, (nid, name, alias, level) in enumerate(ents):
            base = name.rsplit("_", 1)[0] if level is not None else name
            alpha = glyph_alpha(a.tokui, base, level, a.size, tmp)
            cx = (idx % a.cols) * cell + a.pad
            cy = (idx // a.cols) * cell + a.pad
            for y in range(a.size):
                atlas[(cy + y) * W + cx:(cy + y) * W + cx + a.size] = \
                    alpha[y * a.size:(y + 1) * a.size]
            manifest["icons"].append({
                "id": nid, "name": name, "alias": alias,
                "level": level, "x": cx, "y": cy,
                "w": a.size, "h": a.size,
                "uv": [cx / W, cy / H, (cx + a.size) / W,
                       (cy + a.size) / H]})
    os.makedirs(a.out, exist_ok=True)
    png = os.path.join(a.out, f"icon-atlas-{a.size}.png")
    js = os.path.join(a.out, f"icon-atlas-{a.size}.json")
    write_png(png, W, H, atlas)
    json.dump(manifest, open(js, "w"), indent=1)
    print(f"{png} {W}x{H} {len(ents)} glyphs; {js}")

if __name__ == "__main__":
    main()
