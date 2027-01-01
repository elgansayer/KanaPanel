import assert from 'node:assert/strict';

/** Wait for the signed-in reader's expected settings to reach Firestore before reopening the app. */
export async function waitForSavedAccountSettings(tab, users, expected) {
  const reader = await tab.evaluate(async () => {
    const { auth } = await import('/src/firebase.ts');
    return auth.currentUser && { uid: auth.currentUser.uid, token: await auth.currentUser.getIdToken() };
  });
  assert.ok(reader, 'the reader is signed in before waiting for settings');
  const deadline = Date.now() + 30_000;
  let observed;
  while (Date.now() < deadline) {
    const response = await fetch(`${users}/${reader.uid}`, {
      headers: { Authorization: `Bearer ${reader.token}` },
      signal: AbortSignal.timeout(3000),
    }).catch(() => null);
    if (response?.ok) {
      const fields = (await response.json()).fields?.settings?.mapValue?.fields;
      observed = Object.fromEntries(Object.keys(expected).map((key) => [key, fields?.[key]?.stringValue ?? fields?.[key]?.booleanValue]));
      if (Object.entries(expected).every(([key, value]) => observed[key] === value)) return;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.deepEqual(observed, expected, 'the authenticated account saves the expected settings');
}
