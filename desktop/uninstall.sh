#!/bin/sh
# Removes what install.sh added, the service's unit and Tandem's own Claude hooks.
# Pairings and history in ~/.local/state/tandem are kept; delete that folder to forget them.
set -eu
data=${XDG_DATA_HOME:-"$HOME/.local/share"}
bin=$HOME/.local/bin
unit=${XDG_CONFIG_HOME:-"$HOME/.config"}/systemd/user/tandemd.service
# While the program is still there: only it knows which hooks are its own. Left behind, they would call something that is gone.
if [ -x "$bin/tandemd" ] && ! "$bin/tandemd" hooks remove >/dev/null; then
    echo "Claude's hooks could not be changed. Remove the ones that call 'tandemd hook' from its settings.json." >&2
fi
systemctl --user stop tandemd 2>/dev/null || true
# A unit somebody wrote for another copy of the service stays.
if [ -f "$unit" ] && grep -qF "$bin/tandemd" "$unit"; then
    systemctl --user disable tandemd 2>/dev/null || true
    rm -f "$unit"
    systemctl --user daemon-reload 2>/dev/null || true
fi
rm -f "$bin/tandem-desktop" "$bin/tandemd" \
    "$data/applications/tandem.desktop" \
    "$data/icons/hicolor/scalable/apps/dev.tandem.desktop.svg" \
    "$data/icons/hicolor/256x256/apps/dev.tandem.desktop.png"
if command -v update-desktop-database >/dev/null; then update-desktop-database -q "$data/applications" || true; fi
echo 'Removed. Pairings and readings are still in ~/.local/state/tandem.'
