#!/usr/bin/env bash
# Runs the client test of an older version, built with the libraries it had then, against the service in this folder.
#   tools/old-client.sh <commit>
set -euo pipefail
root=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
old=$root/core/target/old-client/$1
mkdir -p "$old"
git -C "$root" archive "$1" core | tar -x -C "$old"
(cd "$root/core" && cargo build --locked -p tandemd)
cd "$old/core"
test=$(CARGO_TARGET_DIR=$old/target cargo test --locked -p tandemd --test websocket --no-run --message-format=json |
  sed -n 's/.*"name":"websocket".*"executable":"\([^"]*\)".*/\1/p' | tail -1)
[ -x "$test" ] || { echo "The old test was not built" >&2; exit 1; }
# The test starts the service that was built beside it. Give it today's instead.
cp "$root/core/target/debug/tandemd" "$old/target/debug/tandemd"
cd tandemd && "$test"
