#!/usr/bin/env bash
set -euo pipefail
. "$(dirname "$0")/deploy-common.sh"
[[ $# -ge 1 && $# -le 2 && $1 =~ ^[a-z0-9]+(-[a-z0-9]+)*$ && (${2-} == "" || $2 == --live) ]] ||
  fail "usage: npm run gallery:publish -- STORY_ID [--live]"
id=$1
draft="$HOME/.local/share/kanapanel/stories/$id"
mkdir -p "$HOME/.cache/kanapanel-gallery"
stage=$(mktemp -d "$HOME/.cache/kanapanel-gallery/XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
(cd "$draft" && node --import tsx --test src/utils/gallery.test.ts)
node --import tsx scripts/gallery-pack.ts "$id" "$draft" "$stage"
if [[ ${2-} != --live ]]; then
  echo "Dry run complete. To publish, run npm run gallery:publish -- $id --live"
  exit
fi
load_server
# The container runs as the owner of the persistent data volume. Only the final rename
# makes this directory visible to readers. A second publisher cannot replace it.
tar -C "$stage" -cf - . | remote "cd $REMOTE_DIR && docker compose exec -T app sh -ec '
  grep -q /api/gallery server.js || { echo Deploy the gallery reader first >&2; exit 1; }
  mkdir -p data/gallery
  dest=data/gallery/$id
  test ! -e \"\$dest\" || { echo Story already exists >&2; exit 1; }
  stage=\$(mktemp -d data/.gallery-XXXXXXXX)
  trap \"rm -rf -- \$stage\" EXIT
  tar -xf - -C \"\$stage\"
  test -s \"\$stage/story.json\"
  mv -T \"\$stage\" \"\$dest\"
'"
echo "Published $id. Reload the signed-in library at $SITE_URL/app."
