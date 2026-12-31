#!/bin/sh
# Lays out everything a package installs: packaging/files.sh <folder> <tandemd> <tandem-desktop>
# The Debian and Arch packages both use it, so they can't come to differ.
set -eu
cd "$(dirname "$0")/.."
root=$1 service=$2 app=$3
install -Dm755 "$service" "$root/usr/bin/tandemd"
install -Dm755 "$app" "$root/usr/bin/tandem-desktop"
install -Dm644 desktop/tandem.desktop "$root/usr/share/applications/tandem.desktop"
install -Dm644 desktop/src-tauri/icons/tandem.svg "$root/usr/share/icons/hicolor/scalable/apps/dev.tandem.desktop.svg"
install -Dm644 desktop/src-tauri/icons/icon.png "$root/usr/share/icons/hicolor/256x256/apps/dev.tandem.desktop.png"
install -Dm644 THIRD_PARTY.md "$root/usr/share/doc/tandem/THIRD_PARTY.md"
# The window carries these fonts and this code inside it, so their licences travel along.
install -m644 desktop/ui/fonts/doto-OFL.txt desktop/ui/fonts/inter-OFL.txt desktop/ui/qr-MIT.txt "$root/usr/share/doc/tandem/"
# Installed, not started: whoever installs this decides, with systemctl --user enable --now tandemd
mkdir -p "$root/usr/lib/systemd/user"
"$service" service print | sed 's|^ExecStart="[^"]*"|ExecStart=/usr/bin/tandemd|' > "$root/usr/lib/systemd/user/tandemd.service"
grep -q '^ExecStart=/usr/bin/tandemd run' "$root/usr/lib/systemd/user/tandemd.service"
