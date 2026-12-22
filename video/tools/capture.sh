#!/bin/sh
# Films both apps' demos into public/film, one picture for every sixtieth of a second.
# Needs what the phone app's tests need, and Chromium.
set -eu
cd "$(dirname "$0")/.."
out=$PWD/public/film
rm -rf "$out"
mkdir -p "$out" public/fonts
(cd ../android && ./gradlew :app:testDebugUnitTest --tests '*FilmTest*' -Pfilm="$out")
node tools/film-desktop.mjs "$out/desktop"
node tools/assets.mjs
