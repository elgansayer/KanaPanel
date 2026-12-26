#!/usr/bin/env bash
# Puts the key of a Google service account on the server and restarts the app. From then on the Android
# app sells AI conversions: npm run deploy:play -- KEY_FILE.json
# The key is checked with Google first and is never shown. See mobile/docs/PLAY-BILLING.md.
set -euo pipefail
[ -f "${1:-}" ] || { echo "Usage: npm run deploy:play -- KEY_FILE.json" >&2; exit 1; }
file="$(realpath "$1")"
. "$(dirname "$0")/deploy-common.sh"
load_server

# Reading refunds needs the same permission as checking purchases
problem="$(KEY_FILE="$file" npx tsx scripts/check-play-key.ts 2>&1)" ||
  fail "$(grep -m1 -o 'Error: .*' <<<"$problem" || echo "the key could not be checked"); the server was not changed"

printf 'GOOGLE_PLAY_SERVICE_ACCOUNT=%s\n' "$(base64 -w0 "$file")" | remote "set -e; cd $REMOTE_DIR; umask 077
  { cat; grep -v '^GOOGLE_PLAY_SERVICE_ACCOUNT=' app.env; } > app.env.new; mv app.env.new app.env"
start_app || fail "the app is not healthy with the new key"
echo "The server now accepts purchases from Google Play. The Android app shows the packs once they are active in Play Console."
