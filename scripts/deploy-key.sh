#!/usr/bin/env bash
# Puts GEMINI_API_KEY from the project's .env on the server and restarts the app.
set -euo pipefail
. "$(dirname "$0")/deploy-common.sh"
load_server
[ -f .env ] || fail "there is no .env in the project folder"
key="$(node -e 'process.stdout.write((require("util").parseEnv(require("fs").readFileSync(".env", "utf8")).GEMINI_API_KEY || "").trim())')"
[ -n "$key" ] || fail "GEMINI_API_KEY is not set in .env"

# The key goes through stdin, so it never appears in a process list.
status="$(printf 'header = "x-goog-api-key: %s"\n' "$key" |
  curl -s -o /dev/null -w '%{http_code}' -K - 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1')"
[ "$status" = 200 ] || fail "Google refused the key (HTTP $status); the server was not changed"

printf '%s' "$key" | remote "set -e; cd $REMOTE_DIR; umask 077; key=\$(cat)
  { echo \"GEMINI_API_KEY=\$key\"; grep -v '^GEMINI_API_KEY=' app.env; } > app.env.new; mv app.env.new app.env"
start_app || fail "the app is not healthy with the new key"
echo "The server uses the key from .env."
