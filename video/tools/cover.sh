#!/usr/bin/env bash
# Draws cover.html, the picture for the README on GitHub. tools/cover.sh <out.webp>
# Needs Chromium, ImageMagick, Python for a web server on this computer only, and the pictures that `npm run capture` takes.
set -euo pipefail
cd "$(dirname "$0")/.."
big=$(mktemp --suffix .png)
python3 -m http.server 8932 --bind 127.0.0.1 -d .. >/dev/null 2>&1 &
trap 'kill $!; rm -f "$big"' EXIT
sleep 1
"${CHROMIUM:-chromium}" --headless=new --hide-scrollbars --force-device-scale-factor=2 --default-background-color=00000000 \
  --window-size=1440,900 --virtual-time-budget=8000 --screenshot="$big" http://127.0.0.1:8932/video/cover.html 2>/dev/null
magick "$big" -resize 1440x900 -quality 90 -define webp:method=6 "$1"
