#!/usr/bin/env bash
# Asks for the live Stripe keys, checks them, puts them on the server and restarts the app.
# From then on the website sells AI conversions. The keys are not shown and not saved on this computer.
set -euo pipefail
. "$(dirname "$0")/deploy-common.sh"
load_server
read -rsp "Live secret key (sk_live_... or rk_live_...): " key; echo
read -rsp "Webhook signing secret (whsec_...): " hook; echo
# With a test key anyone could buy conversions with Stripe's public test card.
[[ "$key" =~ ^(sk|rk)_live_[A-Za-z0-9]+$ ]] || fail "that is not a live secret key; the server was not changed"
[[ "$hook" =~ ^whsec_[A-Za-z0-9+/=]+$ ]] || fail "that is not a webhook secret; the server was not changed"

# The keys go through stdin, so they never appear in a process list.
status="$(printf 'header = "Authorization: Bearer %s"\n' "$key" |
  curl -s -o /dev/null -w '%{http_code}' -K - 'https://api.stripe.com/v1/checkout/sessions?limit=1')"
[ "$status" = 200 ] || fail "Stripe refused the key (HTTP $status); the server was not changed"

printf 'STRIPE_SECRET_KEY=%s\nSTRIPE_WEBHOOK_SECRET=%s\n' "$key" "$hook" | remote "set -e; cd $REMOTE_DIR; umask 077
  { cat; grep -vE '^STRIPE_(SECRET_KEY|WEBHOOK_SECRET)=' app.env; } > app.env.new; mv app.env.new app.env"
start_app || fail "the app is not healthy with the new keys"
# Without a signature the answer is 400 when the secret is set, and 503 when it is not.
status="$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{}' "$SITE_URL/api/billing/stripe-webhook")"
[ "$status" = 400 ] || fail "the server does not use the webhook secret (HTTP $status)"
echo "kanapanel.com now sells AI conversions. Buy the smallest pack yourself to be sure, then refund it in Stripe."
