#!/usr/bin/env bash
# Merge gate for KanaPanel.
# Runs the checks defined in package.json:
#   1. npm test       - unit tests (tsx --test src/utils/*.test.ts)
#   2. npm run lint   - TypeScript type check (tsc --noEmit)
#   3. npm run build  - production Vite build
# The repo has no package-lock.json (only bun.lock), so a fresh install uses npm --legacy-peer-deps.
# Exits non-zero on any failure. Run from the repository root.
set -euo pipefail

cd "$(dirname "$0")/.."

if [ ! -d node_modules ]; then
  echo "== install dependencies (node_modules missing) =="
  cache_dir="${NPM_CONFIG_CACHE:-${HOME:-/tmp}/.npm}"
  if [ ! -w "$cache_dir" ] && [ ! -w "$(dirname "$cache_dir")" ]; then
    cache_dir="${TMPDIR:-/tmp}/kanapanel-npm-cache"
  fi
  npm install --no-audit --no-fund --legacy-peer-deps --no-package-lock --cache "$cache_dir"
fi

echo "== npm test =="
npm test

echo "== npm run lint =="
npm run lint

echo "== npm run build =="
npm run build

echo "FACTORY VERIFY PASS"
