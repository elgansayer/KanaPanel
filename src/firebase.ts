import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  connectAuthEmulator,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  deleteUser,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  signInWithCredential,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  connectFirestoreEmulator,
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  persistentSingleTabManager,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { clearNativeGoogleSession, getNativeGoogleCredential } from './native/nativeAuth';
import { isNativeApp } from './native/platform';
import { resolveFirebaseAuthDomain } from './utils/authHelpers';
import { alreadyReported, count, reportError } from './utils/improve';
import { errorCode } from './utils/improveRules';
import { clearOwnKeys } from './utils/ownKeys';

const viteEnv = (import.meta as { env?: Record<string, string | undefined> }).env;
const resolvedAuthDomain = resolveFirebaseAuthDomain({
  defaultAuthDomain: firebaseConfig.authDomain,
  envAuthDomain: viteEnv?.VITE_AUTH_DOMAIN,
  useSameOriginAuth: viteEnv?.VITE_USE_SAME_ORIGIN_AUTH,
  currentHost: typeof window !== 'undefined' ? window.location.host : undefined,
  currentProtocol: typeof window !== 'undefined' ? window.location.protocol : undefined,
});
const isSameOriginAuth =
  typeof window !== 'undefined' && Boolean(window.location.host) && resolvedAuthDomain === window.location.host;

const app = initializeApp({
  ...firebaseConfig,
  authDomain: resolvedAuthDomain,
});

function createCachedFirestore(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          // The app has one page. Sharing between tabs makes each start wait 4 s for the closed one's lock.
          tabManager: isNativeApp
            ? persistentSingleTabManager({ forceOwnership: true })
            : persistentMultipleTabManager(),
        }),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

function createResilientAuth(): Auth {
  if (typeof window === 'undefined') {
    return getAuth(app);
  }
  try {
    return initializeAuth(app, {
      persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence],
      // The resolver loads Google's web sign-in script, which cannot work inside a web view.
      popupRedirectResolver: isNativeApp ? undefined : browserPopupRedirectResolver,
    });
  } catch {
    return getAuth(app);
  }
}

export const db = createCachedFirestore();
export const auth = createResilientAuth();
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Only `npm run test:signed-in` sets this. It never talks to the real project.
const usesEmulators = import.meta.env?.VITE_FIREBASE_EMULATORS === 'true';
if (usesEmulators) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8085);
}

/** The pretend account of a test. A test with several readers at once gives each a name. */
const testReaderCredential = () => {
  const name = localStorage.getItem('test_reader') ?? 'reader';
  return GoogleAuthProvider.credential(JSON.stringify({ sub: `test-${name}`, email: `${name}@example.com`, email_verified: true }));
};

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  reportError('sync', error, { action: operationType, path });
  // Holds the account, so only the error above is ever reported
  throw alreadyReported(new Error(JSON.stringify(errInfo)));
}

let activeSignInPromise: Promise<User | null> | null = null;

if (typeof window !== 'undefined' && !isNativeApp) {
  void getRedirectResult(auth, browserPopupRedirectResolver).catch(() => {
    // Ignore benign no-pending-redirect states on startup
  });
}

export async function signInWithGoogle(): Promise<User | null> {
  if (activeSignInPromise) {
    return activeSignInPromise;
  }
  activeSignInPromise = (async () => {
    try {
      if (usesEmulators) {
        return (await signInWithCredential(auth, testReaderCredential())).user;
      }
      if (isNativeApp) {
        return (await signInWithCredential(auth, await getNativeGoogleCredential())).user;
      }
      const result = await signInWithPopup(auth, googleProvider, browserPopupRedirectResolver);
      return result.user;
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      // When same-origin /__/auth proxy is active, redirect sign-in is 100% first-party (no storage partitioning)
      if (
        isSameOriginAuth &&
        (code === 'auth/popup-blocked' ||
          code === 'auth/operation-not-supported-in-this-environment' ||
          code === 'auth/web-storage-unsupported')
      ) {
        await signInWithRedirect(auth, googleProvider, browserPopupRedirectResolver);
        return null;
      }
      throw err;
    }
  })().finally(() => {
    activeSignInPromise = null;
  });
  void activeSignInPromise.then(
    (user) => user && count('sign-in ended', { result: 'ok' }),
    (err) => {
      const code = errorCode(err);
      const stopped = /closed-by-user|cancell?ed/.test(code) || /cancel/i.test(err instanceof Error ? err.message : '');
      count('sign-in ended', { result: stopped ? 'stopped' : 'failed', code });
      if (!stopped) reportError('sign-in', err);
    }
  );
  return activeSignInPromise;
}

export async function signOutUser(): Promise<void> {
  clearOwnKeys();
  await signOut(auth);
  if (isNativeApp) await clearNativeGoogleSession();
}

/** Stops work started by a different account, including work started as a guest. */
export function assertFirebaseAccount(expectedUid: string | null, signal?: AbortSignal): void {
  signal?.throwIfAborted();
  if ((auth.currentUser?.uid ?? null) !== expectedUid) {
    throw new DOMException('The account changed.', 'AbortError');
  }
}

export async function getFirebaseAuthHeaders(expectedUid?: string, signal?: AbortSignal): Promise<Record<string, string>> {
  if (expectedUid !== undefined) assertFirebaseAccount(expectedUid, signal);
  const current = auth.currentUser;
  if (!current) return {};
  let token: string;
  try {
    token = await current.getIdToken();
  } catch (error) {
    if (expectedUid !== undefined) throw error;
    return {};
  }
  if (expectedUid !== undefined) {
    assertFirebaseAccount(expectedUid, signal);
    if (current !== auth.currentUser || !token) throw new DOMException('The account changed.', 'AbortError');
  }
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** Asks the reader to sign in with Google again. Google refuses to delete an account without a recent sign-in. */
export async function confirmWithGoogle(): Promise<void> {
  const current = auth.currentUser;
  if (!current) throw new Error('Sign in again first.');
  if (usesEmulators) await reauthenticateWithCredential(current, testReaderCredential());
  else if (isNativeApp) await reauthenticateWithCredential(current, await getNativeGoogleCredential());
  else await reauthenticateWithPopup(current, googleProvider, browserPopupRedirectResolver);
}

export async function deleteCurrentAuthUser(): Promise<void> {
  const current = auth.currentUser;
  if (!current) return;
  clearOwnKeys();
  try {
    await deleteUser(current);
  } catch (err) {
    // Deleting many comics can take longer than the sign-in counts as recent
    if ((err as { code?: string })?.code !== 'auth/requires-recent-login') throw err;
    await confirmWithGoogle();
    await deleteUser(current);
  }
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined') {
  window.setTimeout(() => {
    void testConnection();
  }, 2000);
}
