#!/usr/bin/env bash
# Opens the release build of the phone app on a running emulator, tries to pair with nobody, and looks around the demo.
# Shrinking takes out what it thinks is unused, and only running the app shows when it was wrong.
#   tools/open-release.sh <apk> <folder for pictures>
set -euo pipefail
apk=$1 out=$2 app=dev.tandem.app
mkdir -p "$out"
alive() {
  adb logcat -d -b crash > "$out/crash.txt"
  if grep -q "$app" "$out/crash.txt" || ! adb shell pidof "$app" > /dev/null; then echo "The app closed: $1" >&2; cat "$out/crash.txt" >&2; exit 1; fi
}
screen() { adb exec-out uiautomator dump /dev/tty 2> /dev/null | sed 's/>/>\n/g' || true; }
# Finds what carries this text and prints its middle.
where() { screen | sed -n "s/.*text=\"$1\".*bounds=\"\[\([0-9]*\),\([0-9]*\)\]\[\([0-9]*\),\([0-9]*\)\]\".*/\1 \2 \3 \4/p" | head -1 | awk '{ print int(($1 + $3) / 2), int(($2 + $4) / 2) }'; }
see() {
  for _ in $(seq 15); do at=$(where "$1"); if [ -n "$at" ]; then return; fi; sleep 1; done
  adb exec-out screencap -p > "$out/missing.png"; alive "before \"$1\" appeared"; echo "\"$1\" never appeared" >&2; exit 1
}
adb install -r "$apk" > /dev/null
adb logcat -b crash -c
adb shell am start -W -n "$app/.MainActivity" > /dev/null
see 'Try the demo'
adb exec-out screencap -p > "$out/1-open.png"
alive 'on opening'
# The network library only wakes up when it is used.
see 'Tailscale IP or .ts.net name'
adb shell input tap $at && adb shell input text nobody.example.ts.net
see 'Pairing code'
adb shell input tap $at && adb shell input text ABCDEFGHJKMN
adb shell input keyevent KEYCODE_ESCAPE
see 'Pair'
adb shell input tap $at
sleep 3
alive 'while pairing'
adb exec-out screencap -p > "$out/2-pair.png"
see 'Try the demo'
adb shell input tap $at
see 'Demo'
adb exec-out screencap -p > "$out/3-demo.png"
for i in 4 5 6; do adb shell input swipe 900 1200 100 1200 200; sleep 2; adb exec-out screencap -p > "$out/$i-page.png"; alive 'between pages'; done
echo "The release build opens, tries to pair and shows the demo"
