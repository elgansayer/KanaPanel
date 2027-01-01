#!/usr/bin/env bash
# Tests the site as a signed-in reader, with a local Firebase and a pretend Gemini. Nothing leaves
# this computer and no real account is used. Needs Java 21+ and Google Chrome.
# Pass suite names to run a subset, such as `npm run test:signed-in share discovery`.
set -euo pipefail
cd "$(dirname "$0")/../.."
run="$HOME/.cache/kanapanel-signed-in-test"
mkdir -p "$HOME/.cache"
# The folder and the ports are shared, so a second run waits for the first one to end.
exec 9>"$run.lock"
flock -n 9 || { echo "Another signed-in test is running. Waiting for it to end..."; flock 9; }
rm -rf "$run"
mkdir -p "$run"
trap 'rm -rf "$run"' EXIT

# A copy, because the server keeps its data next to its code.
git ls-files -co --exclude-standard | while IFS= read -r f; do [ -f "$f" ] && printf '%s\n' "$f"; done \
  | grep -Ev '^(android|ios|mobile|fastlane)/' | tar -cf - -T - | tar -xf - -C "$run"
mkdir "$run/node_modules"
# Keep Vite's generated dependency cache local to this run while sharing installed dependencies.
while IFS= read -r -d '' package; do
  ln -s "$package" "$run/node_modules/"
done < <(find "$PWD/node_modules/" -mindepth 1 -maxdepth 1 ! -name '.vite*' -print0)
command cp "$run/tests/signed-in/firebase.json" "$run/firebase.json"
cd "$run"
# A demo project has no live Firebase resources and avoids sharing the hub identity
# with local emulators testing the real project. Only this scratch copy is changed.
project="demo-kanapanel-$$"
node -e '
  const fs = require("node:fs");
  const path = "firebase-applet-config.json";
  const config = JSON.parse(fs.readFileSync(path, "utf8"));
  fs.writeFileSync(path, JSON.stringify({ ...config, projectId: process.argv[1] }));
' "$project"
if [ "$#" -eq 0 ]; then
  set -- link pay menus improve share discovery admin library island-export import-consent dictionary background lazyTranslation boundaries selectable chapterEnd test
fi

status=0
for suite in "$@"; do
  if [[ ! "$suite" =~ ^[A-Za-z][A-Za-z0-9-]*$ ]] || [ ! -f "tests/signed-in/$suite.mjs" ]; then
    printf 'Unknown signed-in suite: %s\n' "$suite" >&2
    status=1
    continue
  fi
  # Every suite needs fresh Auth and Firestore emulators as well as fresh server data.
  # In particular, the administration suite inspects every upload in the database.
  node -e 'const fs = require("node:fs"); for (const path of ["data", ".env", "node_modules/.vite"]) fs.rmSync(path, { recursive: true, force: true });'
  if ! npx -y firebase-tools@16.0.1 emulators:exec --config firebase.json --project "$project" --only auth,firestore \
    "node tests/signed-in/$suite.mjs"; then
    status=1
  fi
done
exit "$status"
