#!/bin/sh
# Installs Tandem on a machine that has never had it, the way the README says, and removes it again.
#   sudo packaging/clean.sh arch|ubuntu
# The machine is a container with systemd, thrown away at the end. It builds everything, so it takes a while.
set -eu
cd "$(dirname "$0")/.."
kind=$1
box=tandem-clean-$kind
trap 'podman rm -ft 0 "$box" >/dev/null 2>&1 || true; podman rmi -f "$box" >/dev/null 2>&1 || true' EXIT
case $kind in
    arch) from=docker.io/library/archlinux:base-devel ready='pacman -Syu --noconfirm xorg-server-xvfb' ;;
    # The image has no systemd or sudo, and any installed Ubuntu has both.
    ubuntu) from=docker.io/library/ubuntu:24.04 ready='apt-get update && apt-get install -y systemd dbus-user-session sudo ca-certificates xvfb' ;;
    *) echo 'arch or ubuntu' >&2 && exit 2 ;;
esac
podman build -q -t "$box" - <<END
FROM $from
RUN $ready
RUN useradd -m me && echo 'me ALL=(ALL) NOPASSWD: ALL' > /etc/sudoers.d/me
CMD ["/usr/lib/systemd/systemd"]
END
podman run -d --name "$box" --systemd=always --privileged -v "$PWD:/source:ro" "$box" >/dev/null
for _ in $(seq 30); do podman exec "$box" loginctl enable-linger me 2>/dev/null && break; sleep 1; done
as() { podman exec -i -u me -w /home/me -e HOME=/home/me -e XDG_RUNTIME_DIR="/run/user/$(podman exec "$box" id -u me)" "$box" bash -eu -c "$1"; }
for _ in $(seq 30); do as 'test -S $XDG_RUNTIME_DIR/bus' && break; sleep 1; done
# The README is followed to the letter, but gets the code in this folder and not what is published.
as 'git config --version >/dev/null 2>&1 || true
printf "[url \"file:///source\"]\n\tinsteadOf = https://github.com/MooketsiMagwaza/tandem.git\n[safe]\n\tdirectory = *\n" > ~/.gitconfig'
if [ "$kind" = arch ]; then
    as 'mkdir get && cp /source/packaging/arch/* get && cd get
# makepkg does not read the settings above by itself.
export MAKEPKG_GIT_CONFIG=$HOME/.gitconfig
makepkg -si --noconfirm && systemctl --user enable --now tandemd'
else
    # What a person answers with yes.
    podman exec "$box" sh -c "echo 'APT::Get::Assume-Yes \"true\";' > /etc/apt/apt.conf.d/yes"
    # Every block under Install, up to the one that builds the phone app.
    { echo set -ex; sed -n '/^## Install/,/^## The code/p' README.md | awk '/^```sh/ { on = 1; block = ""; next } /^```/ && on { if (block ~ /gradlew/) exit; printf "%s", block; on = 0 } on { block = block $0 "\n" }'; } > "${TMPDIR:-/tmp}/$box.sh"
    grep -q 'enable --now tandemd' "${TMPDIR:-/tmp}/$box.sh"
    podman cp "${TMPDIR:-/tmp}/$box.sh" "$box:/steps.sh"
    as 'bash /steps.sh'
fi
as 'PATH=$HOME/.local/bin:$PATH
sleep 2
systemctl --user is-active tandemd
tandemd --version
tandemd status
for f in tandemd tandem-desktop; do if ldd "$(command -v $f)" | grep "not found"; then exit 1; fi; done
# Still open after a while is what counts. The end of the wait gives 124.
code=0; timeout 15 xvfb-run -a tandem-desktop || code=$?
test "$code" = 124'
if [ "$kind" = arch ]; then
    as 'pacman -Qlq tandem-git | grep tandem | grep -v "/$" > files
systemctl --user disable tandemd
sudo pacman -Rns --noconfirm tandem-git
while read -r f; do if [ -e "$f" ]; then echo "Left behind: $f"; exit 1; fi; done < files'
else
    as 'cd tandem && desktop/uninstall.sh'
fi
as 'if systemctl --user is-active tandemd; then echo "The service is still running"; exit 1; fi
echo "Left in the home folder:"
find ~ \( -path ~/tandem -o -path ~/get -o -path ~/.cargo -o -path ~/.rustup \) -prune -o -iname "*tandem*" -print | tee left
if grep -vE "^$HOME/(\.local/state/tandem|\.local/share/dev\.tandem|\.cache/)" left; then echo "More is left than the README says"; exit 1; fi'
