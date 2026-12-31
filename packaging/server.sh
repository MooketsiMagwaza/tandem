#!/bin/sh
# Package a headless-only Linux build without installing anything on the host.
set -eu
cd "$(dirname "$0")/.."
out=${1:-dist}
bin=${CORE_TARGET:-core/target}/release/tandemd
version=$("$bin" --version | cut -d' ' -f2)
"$bin" service print | grep -q ' run --headless ' || {
    echo 'Build core with --no-default-features first.' >&2
    exit 1
}
name=tandem-headless-$version-linux-$(uname -m)
mkdir -p "$out"
stage=$(mktemp -d "$out/stage.XXXXXX")
trap 'rm -rf "$stage"' EXIT
mkdir -m755 "$stage/$name"
install -m755 "$bin" "$stage/$name/tandemd"
install -m644 docs/guide/headless.md "$stage/$name/README.md"
install -m644 docs/guide/network.md docs/guide/pair.md docs/guide/headless.md "$stage/$name/"
install -m644 LICENSE THIRD_PARTY.md "$stage/$name/"
tar --owner=0 --group=0 -C "$stage" -czf "$out/$name.tar.gz" "$name"
