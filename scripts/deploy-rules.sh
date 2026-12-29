#!/usr/bin/env bash
# Publishes firestore.rules to this app's database if they differ from the live ones, and makes everybody in
# ADMIN_EMAILS on the server an owner in the database, so that the rules and the app know them too.
# The Firebase project has other databases, so only this app's release is touched.
set -euo pipefail
. "$(dirname "$0")/deploy-common.sh"
load_server
command -v gcloud >/dev/null || fail "gcloud is needed to publish the Firestore rules"
OWNERS="$(remote "sed -n 's/^ADMIN_EMAILS=//p' $REMOTE_DIR/app.env")" GCLOUD_TOKEN="$(gcloud auth print-access-token)" node --input-type=module <<'JS'
import fs from 'node:fs';
const headers = { Authorization: `Bearer ${process.env.GCLOUD_TOKEN}`, 'Content-Type': 'application/json' };
const { projectId, firestoreDatabaseId } = JSON.parse(fs.readFileSync('firebase-applet-config.json', 'utf8'));
const rules = fs.readFileSync('firestore.rules', 'utf8');
const call = async (path, method = 'GET', body) => {
  const res = await fetch(`https://firebaserules.googleapis.com/v1/${path}`, {
    method,
    headers: { ...headers, 'x-goog-user-project': projectId },
    body: body && JSON.stringify(body),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`Firebase rules API: ${json.error?.message ?? res.status}`);
  return json;
};
const name = `projects/${projectId}/releases/cloud.firestore/${firestoreDatabaseId}`;
const { rulesetName: before } = await call(name);
const live = await call(before);
if (live.source.files[0].content === rules) {
  console.log('Firestore rules are up to date.');
} else {
  const source = { files: [{ name: 'firestore.rules', content: rules }] };
  const { name: rulesetName } = await call(`projects/${projectId}/rulesets`, 'POST', { source });
  await call(name, 'PATCH', { release: { name, rulesetName } });
  console.log(`Published Firestore rules ${rulesetName} (before: ${before})`);
}

const owners = (process.env.OWNERS ?? '').replace(/["']/g, '').split(',').map((email) => email.trim().toLowerCase()).filter(Boolean);
for (const email of owners) {
  const res = await fetch(
    `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${firestoreDatabaseId}/documents/admins/${encodeURIComponent(email)}`,
    { method: 'PATCH', headers, body: JSON.stringify({ fields: { owner: { booleanValue: true } } }) }
  );
  if (!res.ok) throw new Error(`Firestore did not save an owner: ${res.status}`);
}
console.log(`Owners in the database: ${owners.length}`);
JS
