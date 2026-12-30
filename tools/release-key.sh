#!/usr/bin/env bash
# Makes the key that signs the phone app, and gives GitHub what it needs to sign with it. Run it once, by hand.
#   tools/release-key.sh [folder]     the folder is ~/.local/share/tandem-release unless you name another
# Android refuses an update signed with another key, so keep a copy of the folder somewhere that is not this computer.
set -euo pipefail
dir=${1:-${XDG_DATA_HOME:-$HOME/.local/share}/tandem-release}
repo=$(gh repo view --json nameWithOwner --jq .nameWithOwner)
root=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
case "$(realpath -m "$dir")/" in "$root"/*) echo "Choose a folder outside the repository." >&2; exit 1 ;; esac
key=$dir/tandem.jks pass=$dir/password
umask 077
if [ -e "$key" ] && [ -e "$pass" ]; then
  echo "Using the key that is already in $dir"
elif [ -e "$key" ] || [ -e "$pass" ]; then
  echo "$dir has only one of tandem.jks and password. Put the other one back first." >&2; exit 1
else
  have=$(gh secret list --env release --repo "$repo" --json name --jq '.[].name' 2>/dev/null || true)
  if grep -qx TANDEM_KEYSTORE_BASE64 <<< "$have"; then
    echo "GitHub already has a key, and it is not in $dir. A new one would lock out everyone who has the app." >&2; exit 1
  fi
  mkdir -p "$dir"
  head -c 32 /dev/urandom | base64 | tr -d '/+=\n' > "$pass"
  keytool -genkeypair -keystore "$key" -alias tandem -keyalg RSA -keysize 4096 -validity 10000 \
    -dname "CN=Tandem" -storepass:file "$pass" -keypass:file "$pass" 2> /dev/null
fi
print=$(keytool -exportcert -keystore "$key" -alias tandem -storepass:file "$pass" 2> /dev/null | sha256sum | cut -d' ' -f1)
# Only main may use the key.
gh api --silent -X PUT "repos/$repo/environments/release" --input - <<< '{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}'
gh api "repos/$repo/environments/release/deployment-branch-policies" --jq '.branch_policies[].name' | grep -qx main ||
  gh api --silent -X POST "repos/$repo/environments/release/deployment-branch-policies" -f name=main
base64 -w0 "$key" | gh secret set TANDEM_KEYSTORE_BASE64 --env release --repo "$repo"
gh secret set TANDEM_KEYSTORE_PASSWORD --env release --repo "$repo" < "$pass"
gh variable set TANDEM_CERT_SHA256 --env release --repo "$repo" --body "$print"
echo "GitHub can sign releases now. The certificate is $print"
echo "Copy $dir somewhere safe. Without it there can be no more updates."
