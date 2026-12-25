# Sourced by the deploy scripts.
cd "$(dirname "${BASH_SOURCE[0]}")/.."
DEPLOY_ENV="${HOME}/.config/kanapanel/deploy.env"
REMOTE_DIR="website-ops/kanapanel-web"
SITE_URL="https://kanapanel.com"

fail() { echo "deploy: $*" >&2; exit 1; }

load_server() {
  [ -f "$DEPLOY_ENV" ] || fail "missing $DEPLOY_ENV (see deploy/README.md)"
  # shellcheck disable=SC1090
  . "$DEPLOY_ENV"
  [ -n "${KANAPANEL_SSH:-}" ] || fail "KANAPANEL_SSH is not set in $DEPLOY_ENV"
}

remote() { ssh -o BatchMode=yes -o ConnectTimeout=10 "$KANAPANEL_SSH" "$@"; }

# Restarts the app and succeeds only once its health check passes.
start_app() {
  remote "cd $REMOTE_DIR && docker compose up -d --quiet-pull && for i in \$(seq 40); do
    [ \"\$(docker inspect -f '{{.State.Health.Status}}' kanapanel-app-1)\" = healthy ] && exit 0; sleep 2; done; exit 1"
}
