#!/usr/bin/env bash
# Draws cover/index.html, the picture for the README on GitHub. tools/cover.sh <out.webp>
# Needs Chromium, ImageMagick, and Python for a web server on this computer only.
# The two screens in cover/ are the real apps' demos in cobalt: the window at 1240 x 780, and the phone's from ScreensTest.coverAgents.
set -euo pipefail
cd "$(dirname "$0")/.."
big=$(mktemp --suffix .png)
python3 -m http.server 8932 --bind 127.0.0.1 -d .. >/dev/null 2>&1 &
trap 'kill $!; rm -f "$big"' EXIT
sleep 1
"${CHROMIUM:-chromium}" --headless=new --hide-scrollbars --force-device-scale-factor=2 --default-background-color=00000000 \
  --window-size=1440,900 --virtual-time-budget=8000 --screenshot="$big" http://127.0.0.1:8932/video/cover/index.html 2>/dev/null
magick "$big" -resize 1440x900 -quality 90 -define webp:method=6 "$1"
