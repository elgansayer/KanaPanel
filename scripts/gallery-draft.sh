#!/usr/bin/env bash
set -euo pipefail
. "$(dirname "$0")/deploy-common.sh"
[[ $# == 1 && $1 =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]] || fail "usage: npm run gallery:draft -- STORY_ID"
draft="$HOME/.local/share/kanapanel/stories/$1"
mkdir -p "$(dirname "$draft")"
mkdir "$draft" || fail "draft exists at $draft"
mkdir "$draft/mobile" "$draft/public"
cp -R mobile/art "$draft/mobile/"
cp -R public/menus "$draft/public/"
cp -R src scripts firebase-applet-config.json package.json bun.lock tsconfig.json "$draft/"
echo "Draft created in $draft"
cd "$draft"
bun install --frozen-lockfile
