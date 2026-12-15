#!/bin/sh
# Installs Tandem for the current user: the app, its background service, the icon and an app menu entry.
# Build first: cargo build --release, here in src-tauri and in ../core.
set -eu
cd "$(dirname "$0")"
app=${CARGO_TARGET_DIR:-src-tauri/target}/release/tandem-desktop
service=
for f in ../core/target/release/tandemd "${TANDEMD:-}"; do
    if [ -n "$f" ] && [ -x "$f" ]; then service=$f; fi
done
if [ ! -x "$app" ]; then
    echo 'Build first with: cd src-tauri && cargo build --release' >&2
    exit 1
fi
bin=$HOME/.local/bin
data=${XDG_DATA_HOME:-"$HOME/.local/share"}
install -Dm755 "$app" "$bin/tandem-desktop"
if [ -n "$service" ]; then
    install -Dm755 "$service" "$bin/tandemd"
elif [ ! -x "$bin/tandemd" ]; then
    echo 'Note: tandemd is not built, so Tandem will only show the demo. Build it in ../core and run this again.' >&2
fi
install -Dm644 src-tauri/icons/tandem.svg "$data/icons/hicolor/scalable/apps/dev.tandem.desktop.svg"
install -Dm644 src-tauri/icons/icon.png "$data/icons/hicolor/256x256/apps/dev.tandem.desktop.png"
mkdir -p "$data/applications"
rm -f "$data/applications/dev.tandem.desktop.desktop" # its name in early builds
# Launchers often have a shorter PATH than a terminal, so the entry names the file itself.
sed "s|^Exec=.*|Exec=\"$bin/tandem-desktop\"|" tandem.desktop > "$data/applications/tandem.desktop"
if command -v update-desktop-database >/dev/null; then update-desktop-database -q "$data/applications" || true; fi
if command -v gtk-update-icon-cache >/dev/null; then gtk-update-icon-cache -qtf "$data/icons/hicolor" 2>/dev/null || true; fi

echo 'Installed. Open Tandem from the app menu.'
