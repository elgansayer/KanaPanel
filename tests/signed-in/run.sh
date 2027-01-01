#!/usr/bin/env bash
# Tests the site as a signed-in reader, with a local Firebase and a pretend Gemini. Nothing leaves
# this computer and no real account is used. Needs Java 21+ and Google Chrome.
# `npm run test:signed-in link` runs only link.mjs, `... pay` only pay.mjs,
# `... menus`, `... boundaries`, `... improve`, `... share`, `... admin`, `... library`, `... import-consent` and `... test` select those scripts.
set -euo pipefail
cd "$(dirname "$0")/../.."
run="$HOME/.cache/kanapanel-signed-in-test"
# The folder and the ports are shared, so a second run waits for the first one to end.
exec 9>"$run.lock"
flock -n 9 || { echo "Another signed-in test is running. Waiting for it to end..."; flock 9; }
rm -rf "$run"
mkdir -p "$run"
trap 'rm -rf "$run"' EXIT

# A copy, because the server keeps its data next to its code.
git ls-files -co --exclude-standard | while IFS= read -r f; do [ -f "$f" ] && printf '%s\n' "$f"; done \
  | grep -Ev '^(android|ios|mobile|fastlane)/' | tar -cf - -T - | tar -xf - -C "$run"
# Each fixture server keeps its own Vite optimizer cache even when the packages are shared.
mkdir -p "$run/node_modules"
for package in "$PWD"/node_modules/* "$PWD"/node_modules/.bin; do
  if [ -e "$package" ]; then ln -s "$package" "$run/node_modules/"; fi
done
command cp "$run/tests/signed-in/firebase.json" "$run/firebase.json"
cd "$run"
project="$(node -p 'require("./firebase-applet-config.json").projectId')"
# Admin checks the exact upload count and withdraws its shared comic. Share leaves one published.
# The optimizer cache belongs to the fixture server that produced it.
command="clearFixtureData() { rm -rf data .env node_modules/.vite; }; node tests/signed-in/link.mjs && clearFixtureData && node tests/signed-in/pay.mjs && clearFixtureData && node tests/signed-in/menus.mjs && clearFixtureData && node tests/signed-in/improve.mjs && clearFixtureData && node tests/signed-in/admin.mjs && clearFixtureData && node tests/signed-in/share.mjs && clearFixtureData && node tests/signed-in/library.mjs && clearFixtureData && node tests/signed-in/import-consent.mjs && clearFixtureData && node tests/signed-in/boundaries.mjs && clearFixtureData && node tests/signed-in/test.mjs"
[ $# -eq 0 ] || command="node tests/signed-in/$1.mjs"
npx -y firebase-tools@16.0.1 emulators:exec --config firebase.json --project "$project" --only auth,firestore \
  "$command"
