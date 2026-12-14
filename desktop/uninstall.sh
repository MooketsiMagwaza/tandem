#!/bin/sh
# Removes what install.sh added. Pairings and history in ~/.local/state/tandem are kept; delete that folder to forget them.
set -eu
data=${XDG_DATA_HOME:-"$HOME/.local/share"}
systemctl --user stop tandemd 2>/dev/null || true
rm -f "$HOME/.local/bin/tandem-desktop" "$HOME/.local/bin/tandemd" \
    "$data/applications/dev.tandem.desktop.desktop" \
    "$data/icons/hicolor/scalable/apps/dev.tandem.desktop.svg" \
    "$data/icons/hicolor/256x256/apps/dev.tandem.desktop.png"
if command -v update-desktop-database >/dev/null; then update-desktop-database -q "$data/applications" || true; fi
echo 'Removed.'
