#!/usr/bin/env bash
# Publishes firestore.rules to this app's database if they differ from the live ones.
# The Firebase project has other databases, so only this app's release is touched.
set -euo pipefail
. "$(dirname "$0")/deploy-common.sh"
command -v gcloud >/dev/null || fail "gcloud is needed to publish the Firestore rules"
GCLOUD_TOKEN="$(gcloud auth print-access-token)" node --input-type=module <<'JS'
import fs from 'node:fs';
const { projectId, firestoreDatabaseId } = JSON.parse(fs.readFileSync('firebase-applet-config.json', 'utf8'));
const rules = fs.readFileSync('firestore.rules', 'utf8');
const call = async (path, method = 'GET', body) => {
  const res = await fetch(`https://firebaserules.googleapis.com/v1/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.GCLOUD_TOKEN}`,
      'x-goog-user-project': projectId,
      'Content-Type': 'application/json',
    },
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
JS
