#!/usr/bin/env bash
# Tests the site as a signed-in reader, with a local Firebase and a pretend Gemini. Nothing leaves
# this computer and no real account is used. Needs Java 21+ and Google Chrome.
# Pass a suite name to run only that browser test, for example `npm run test:signed-in share`.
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
# The packages can be shared. Vite's generated dependency cache must belong to
# this run, or another build can invalidate URLs in a browser already under test.
mkdir "$run/node_modules"
for dependency in "$PWD"/node_modules/* "$PWD"/node_modules/.bin; do
  [ ! -e "$dependency" ] || ln -s "$dependency" "$run/node_modules/"
done
command cp "$run/tests/signed-in/firebase.json" "$run/firebase.json"
cd "$run"
project="$(node -p 'require("./firebase-applet-config.json").projectId')"
suites=(link pay menus improve share admin dictionary background lazyTranslation boundaries selectable chapterEnd test)
command="$(printf 'node tests/signed-in/%s.mjs && rm -rf data .env && ' "${suites[@]}")true"
[ $# -eq 0 ] || command="node tests/signed-in/$1.mjs"
npx -y firebase-tools@16.0.1 emulators:exec --config firebase.json --project "$project" --only auth,firestore \
  "$command"
