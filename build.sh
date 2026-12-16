#!/bin/sh
# Build tokui (written in Tok) and regenerate the demo outputs.
set -eu
cd "$(dirname "$0")"
ROOT=${TOK_LANG:-../tok-lang}
python3 "$ROOT/tokc.py" tokui_cli.tok --target x86_64 --elf -o /tmp/tokui.elf
cp /tmp/tokui.elf tokui
python3 make_demo_image.py
./tokui demo.tui --html demo.html --scene demo.json --draw demo.draw.json --drawbin demo.tdl --canvas demo-canvas.html --ppm demo.ppm --w 960 --h 640 --check
if command -v ffmpeg >/dev/null 2>&1; then
  ffmpeg -y -loglevel error -i demo.ppm demo.png
  echo "demo: demo.html demo.json demo.draw.json demo.tdl demo-canvas.html demo.png"
else
  echo "demo: demo.html demo.json demo.draw.json demo.tdl demo-canvas.html demo.ppm (no ffmpeg for PNG)"
fi
