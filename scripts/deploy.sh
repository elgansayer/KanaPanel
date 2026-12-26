#!/usr/bin/env bash
# Releases the current commit to kanapanel.com. See deploy/README.md.
set -euo pipefail
. "$(dirname "$0")/deploy-common.sh"
load_server

[ -z "$(git status --porcelain)" ] || fail "commit your changes first"
git fetch -q origin main
git merge-base --is-ancestor HEAD origin/main || fail "push this commit to main first"
[ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] || fail "main has newer commits; pull first"
tag="$(git rev-parse --short HEAD)"

echo "== install packages =="
bun install --frozen-lockfile
echo "== check =="
./.factory/verify.sh
npm run test:site
echo "== build image $tag =="
docker build -q -t "kanapanel-web:$tag" .
echo "== copy image =="
docker save "kanapanel-web:$tag" | gzip -1 | remote 'gunzip | docker load'
echo "== firestore rules =="
bash scripts/deploy-rules.sh
echo "== restart =="
previous="$(remote "sed -n 's/^KANAPANEL_TAG=//p' $REMOTE_DIR/.env")"
remote "cp -p $REMOTE_DIR/compose.yaml $REMOTE_DIR/compose.yaml.previous && cat > $REMOTE_DIR/compose.yaml" < deploy/compose.yaml
remote "echo KANAPANEL_TAG=$tag > $REMOTE_DIR/.env"
if ! start_app; then
  echo "deploy: $tag is not healthy, going back to $previous" >&2
  remote "cd $REMOTE_DIR && docker compose logs app --tail 30; mv compose.yaml.previous compose.yaml && echo KANAPANEL_TAG=$previous > .env"
  start_app || fail "$previous did not start either"
  fail "released nothing; $previous is running"
fi
curl -fsS --retry 5 --retry-all-errors "$SITE_URL/api/health"
for page in / /app /app/privacy/ /site/app.mp4; do
  curl -fsS -o /dev/null "$SITE_URL$page" || fail "$SITE_URL$page does not open"
done
[[ "$(curl -fsS "$SITE_URL/app")" == *'id="root"'* ]] || fail "$SITE_URL/app is not the reader"
[[ "$(curl -fsS "$SITE_URL/")" == */site/reader.js* ]] || fail "$SITE_URL/ is not the front page"
echo
echo "Released $tag (before: $previous)"
