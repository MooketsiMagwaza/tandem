#!/bin/sh
# Puts built binaries into a Debian package. Run it on Debian or Ubuntu, after building both parts:
#   (cd core && cargo build --release) && (cd desktop/src-tauri && cargo build --release)
#   packaging/deb.sh [output folder]
# CORE_TARGET and DESKTOP_TARGET point at other target folders.
set -eu
cd "$(dirname "$0")/.."
out=${1:-packaging/build}
service=${CORE_TARGET:-core/target}/release/tandemd
app=${DESKTOP_TARGET:-desktop/src-tauri/target}/release/tandem-desktop
version=$(sed -n 's/^version *= *"\(.*\)"/\1/p' desktop/src-tauri/Cargo.toml | head -1 | tr - '~') # so that a candidate sorts before its release
arch=$(dpkg --print-architecture)
mkdir -p "$out"
root=$(mktemp -d "$out/tree.XXXXXX")
trap 'rm -rf "$root"' EXIT
chmod 755 "$root"
install -Dm755 "$service" "$root/usr/bin/tandemd"
install -Dm755 "$app" "$root/usr/bin/tandem-desktop"
install -Dm644 desktop/tandem.desktop "$root/usr/share/applications/tandem.desktop"
install -Dm644 desktop/src-tauri/icons/tandem.svg "$root/usr/share/icons/hicolor/scalable/apps/dev.tandem.desktop.svg"
install -Dm644 desktop/src-tauri/icons/icon.png "$root/usr/share/icons/hicolor/256x256/apps/dev.tandem.desktop.png"
install -Dm644 LICENSE "$root/usr/share/doc/tandem/copyright"
install -Dm644 THIRD_PARTY.md "$root/usr/share/doc/tandem/THIRD_PARTY.md"
# The window carries these fonts and this code inside it, so their licences travel along.
install -m644 desktop/ui/fonts/doto-OFL.txt desktop/ui/fonts/inter-OFL.txt desktop/ui/qr-MIT.txt "$root/usr/share/doc/tandem/"
# Installed, not started: whoever installs this decides, with systemctl --user enable --now tandemd
mkdir -p "$root/usr/lib/systemd/user"
"$service" service print | sed 's|^ExecStart="[^"]*"|ExecStart=/usr/bin/tandemd|' > "$root/usr/lib/systemd/user/tandemd.service"
grep -q '^ExecStart=/usr/bin/tandemd run' "$root/usr/lib/systemd/user/tandemd.service"

# Let dpkg work out which libraries, and which versions of them, the binaries need.
mkdir -p "$root/debian"
printf 'Source: tandem\n\nPackage: tandem\nArchitecture: any\n' > "$root/debian/control"
needs=$(cd "$root" && dpkg-shlibdeps -O usr/bin/tandemd usr/bin/tandem-desktop | sed 's/^shlibs:Depends=//')
rm -r "$root/debian"
mkdir "$root/DEBIAN"
cat > "$root/DEBIAN/control" <<EOF
Package: tandem
Version: $version
Architecture: $arch
Maintainer: Mooketsi Magwaza <MooketsiMagwaza@users.noreply.github.com>
Section: utils
Priority: optional
Homepage: https://github.com/MooketsiMagwaza/tandem
Installed-Size: $(du -sk "$root/usr" | cut -f1)
Depends: $needs, systemd
Recommends: wl-clipboard, tmux
Description: see your laptop, phone and coding agents from either device
 Tandem shows battery, processor, memory, running apps and coding agents
 on the laptop and on a paired Android phone.
EOF
# Without this the service would go on from memory after its files are gone. An update leaves it alone.
cat > "$root/DEBIAN/prerm" <<'EOF'
#!/bin/sh
set -e
if [ "$1" = remove ] && [ -d /run/systemd/system ] && command -v deb-systemd-invoke >/dev/null; then
    deb-systemd-invoke --user stop tandemd.service || true
fi
EOF
chmod 755 "$root/DEBIAN/prerm"
dpkg-deb --root-owner-group --build "$root" "$out/tandem_${version}_$arch.deb"
