import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatGoogleSignInError,
  isLikelyInAppOrRestrictedBrowser,
  isLikelyMobileBrowser,
  resolveFirebaseAuthDomain,
} from './authHelpers';

test('resolveFirebaseAuthDomain auto-enables same-origin on HTTPS *.run.app and respects opt-out/opt-in flags', () => {
  // Automatically uses same-origin on HTTPS *.run.app to prevent mobile storage partitioning
  assert.equal(
    resolveFirebaseAuthDomain({
      defaultAuthDomain: 'neptune-bomberman.firebaseapp.com',
      currentHost: 'ais-pre.run.app',
      currentProtocol: 'https:',
    }),
    'ais-pre.run.app'
  );

  // Explicit opt-out falls back to firebaseapp.com
  assert.equal(
    resolveFirebaseAuthDomain({
      defaultAuthDomain: 'neptune-bomberman.firebaseapp.com',
      useSameOriginAuth: 'false',
      currentHost: 'ais-pre.run.app',
      currentProtocol: 'https:',
    }),
    'neptune-bomberman.firebaseapp.com'
  );

  // Non-run.app custom domain requires opt-in flag
  assert.equal(
    resolveFirebaseAuthDomain({
      defaultAuthDomain: 'neptune-bomberman.firebaseapp.com',
      currentHost: 'kanapanel.com',
      currentProtocol: 'https:',
    }),
    'neptune-bomberman.firebaseapp.com'
  );
  assert.equal(
    resolveFirebaseAuthDomain({
      defaultAuthDomain: 'neptune-bomberman.firebaseapp.com',
      useSameOriginAuth: 'true',
      currentHost: 'kanapanel.com',
      currentProtocol: 'https:',
    }),
    'kanapanel.com'
  );

  // Never switches to localhost even if flag is true
  assert.equal(
    resolveFirebaseAuthDomain({
      defaultAuthDomain: 'neptune-bomberman.firebaseapp.com',
      useSameOriginAuth: 'true',
      currentHost: 'localhost:3000',
      currentProtocol: 'http:',
    }),
    'neptune-bomberman.firebaseapp.com'
  );

  // Explicit envAuthDomain takes precedence
  assert.equal(
    resolveFirebaseAuthDomain({
      defaultAuthDomain: 'neptune-bomberman.firebaseapp.com',
      envAuthDomain: 'auth.kanapanel.app',
      currentHost: 'kanapanel.app',
      currentProtocol: 'https:',
    }),
    'auth.kanapanel.app'
  );
});

test('formatGoogleSignInError provides actionable mobile guidance for storage partitioning and popup closure', () => {
  const androidUa =
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
  assert.equal(isLikelyMobileBrowser(androidUa), true);
  assert.equal(isLikelyInAppOrRestrictedBrowser('Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36'), true);

  const missingStateMsg = formatGoogleSignInError(
    new Error('Unable to process request due to missing initial state. sessionStorage inaccessible.'),
    androidUa
  );
  assert.match(missingStateMsg, /Open in Chrome/i);

  const mobileClosedMsg = formatGoogleSignInError({ code: 'auth/popup-closed-by-user' }, androidUa);
  assert.match(mobileClosedMsg, /missing initial state/i);
  assert.match(mobileClosedMsg, /Chrome or Safari/i);

  const desktopClosedMsg = formatGoogleSignInError(
    { code: 'auth/popup-closed-by-user' },
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'
  );
  assert.match(desktopClosedMsg, /closed before finishing/i);
});
