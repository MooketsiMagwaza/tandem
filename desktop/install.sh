#!/bin/sh
set -eu
cd "$(dirname "$0")"
bin=src-tauri/target/release/tandem-desktop
if [ ! -x "$bin" ]; then
    echo 'Build first with cargo build --release in src-tauri.' >&2
    exit 1
fi
data=${XDG_DATA_HOME:-"$HOME/.local/share"}
install -Dm755 "$bin" "$HOME/.local/bin/tandem-desktop"
install -Dm644 src-tauri/icons/tandem.svg "$data/icons/hicolor/scalable/apps/dev.tandem.desktop.svg"
install -Dm644 src-tauri/icons/icon.png "$data/icons/hicolor/256x256/apps/dev.tandem.desktop.png"
install -Dm644 tandem.desktop "$data/applications/dev.tandem.desktop.desktop"
