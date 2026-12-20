#!/usr/bin/env bash
set -euo pipefail
command -v javac >/dev/null || { echo "Install JDK 21 first." >&2; exit 1; }
sdk="$HOME/.local/share/android-sdk"
mkdir -p "$sdk/cmdline-tools"
tmp=$(mktemp -d "$sdk/.setup.XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT
version=17093898
tools="$sdk/cmdline-tools/$version"
if [[ ! -x "$tools/bin/sdkmanager" ]]; then
  curl -fL "https://dl.google.com/android/repository/commandlinetools-linux-${version}_latest.zip" -o "$tmp/tools.zip"
  echo "004febf4fc1c08a429c3a8bb9811ce5b48c69652  $tmp/tools.zip" | sha1sum -c -
  unzip -q "$tmp/tools.zip" -d "$tmp"
  mv -T "$tmp/cmdline-tools" "$tools"
fi
"$tools/bin/sdkmanager" --sdk_root="$sdk" platform-tools 'platforms;android-37.2' 'build-tools;37.0.0'
