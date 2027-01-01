import React, { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { LogIn } from 'lucide-react';
import { auth, getFirebaseAuthHeaders, signInWithGoogle, signOutUser } from '../firebase';
import { formatGoogleSignInError } from '../utils/authHelpers';
import { CAN_REPORT } from '../utils/improve';
import { clearOwnKeys } from '../utils/ownKeys';
import { resolveApiUrl } from '../utils/profileStorage';
import { useMenuLanguage } from '../i18n/menus';
import { t } from '../i18n/messages';
import { ReportProblem } from './ReportProblem';
import { Button } from '../ui/components';

/** `uid:time` of the last session cookie, so a returning reader does not wait for a new one. */
const SESSION_STORAGE_KEY = 'kanapanel.session.v1';
const RENEW_AFTER_MS = 12 * 60 * 60 * 1000;
const TRUST_FOR_MS = 5 * 24 * 60 * 60 * 1000;

function sessionAgeMs(uid: string): number {
  const [savedUid, savedAt] = (window.localStorage.getItem(SESSION_STORAGE_KEY) ?? '').split(':');
  return savedUid === uid ? Date.now() - Number(savedAt) : Infinity;
}

/** Gets the cookie that lets this browser load comic images. Returns why the server refused, if it did. */
async function startSession(user: User, signal: AbortSignal): Promise<string | null> {
  let res: Response;
  try {
    const headers = await getFirebaseAuthHeaders(user.uid, signal);
    res = await fetch(resolveApiUrl('/api/session'), { method: 'POST', headers, signal });
  } catch {
    return null; // Offline: comics saved on this device still open
  }
  if (signal.aborted || auth.currentUser !== user) return null;
  if (res.ok) {
    window.localStorage.setItem(SESSION_STORAGE_KEY, `${user.uid}:${Date.now()}`);
    return null;
  }
  return res.status === 401 ? t('Your sign-in has expired. Please sign in again.') : null;
}

/** Removes what the last reader left in this browser that a signed-out visitor could still open. */
async function endSession(accountChanged: boolean): Promise<void> {
  if (!accountChanged && !window.localStorage.getItem(SESSION_STORAGE_KEY)) return;
  window.localStorage.removeItem(SESSION_STORAGE_KEY);
  clearOwnKeys();
  await fetch(resolveApiUrl('/api/session'), { method: 'DELETE', signal: AbortSignal.timeout(15_000) }).catch(() => {});
  if ('caches' in window) {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith('manga-')).map((name) => caches.delete(name)));
  }
}

/** Set just before an account is deleted, because this page then takes the place of the app. */
export const ACCOUNT_DELETED_KEY = 'kanapanel.account-deleted';

/** The website works only for signed-in readers. Everyone else sees this page. */
export const SignInGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<'checking' | 'signed-out' | 'signed-in'>('checking');
  const [error, setError] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const userRef = useRef<User | null>(null);
  const sessionRef = useRef<AbortController | null>(null);
  const cleanupRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      const accountChanged = userRef.current !== null && userRef.current.uid !== user?.uid;
      sessionRef.current?.abort();
      const session = new AbortController();
      sessionRef.current = session;
      userRef.current = user;
      if (!user || accountChanged) {
        cleanupRef.current = cleanupRef.current.then(() => endSession(accountChanged)).catch(() => {});
      }
      if (!user) {
        setState('signed-out');
        if (sessionStorage.getItem(ACCOUNT_DELETED_KEY)) {
          sessionStorage.removeItem(ACCOUNT_DELETED_KEY);
          setDeleted(true);
        }
        return;
      }
      setError(null);
      if (accountChanged) setState('checking');
      else if (sessionAgeMs(user.uid) < TRUST_FOR_MS) setState('signed-in');
      await cleanupRef.current;
      if (session.signal.aborted || auth.currentUser !== user) return;
      const refused = await startSession(user, session.signal);
      if (session.signal.aborted || auth.currentUser !== user) return;
      if (refused) {
        await signOutUser().catch(() => {});
        setError(refused);
        return;
      }
      setState('signed-in');
    });
    return () => {
      unsubscribe();
      sessionRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const renew = async () => {
      const user = userRef.current;
      const session = sessionRef.current;
      if (!user || !session || document.hidden || sessionAgeMs(user.uid) <= RENEW_AFTER_MS) return;
      await cleanupRef.current;
      if (!session.signal.aborted && auth.currentUser === user) await startSession(user, session.signal);
    };
    document.addEventListener('visibilitychange', renew);
    window.addEventListener('online', renew);
    const timer = window.setInterval(renew, 60 * 60 * 1000);
    return () => {
      document.removeEventListener('visibilitychange', renew);
      window.removeEventListener('online', renew);
      window.clearInterval(timer);
    };
  }, []);

  useMenuLanguage();

  const signIn = useCallback(async () => {
    setError(null);
    setBusy(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(formatGoogleSignInError(err, navigator.userAgent));
    } finally {
      setBusy(false);
    }
  }, []);

  if (state === 'signed-in') return <>{children}</>;

  return (
    <div
      className="min-h-dvh flex flex-col px-5 sm:px-8"
      style={{ backgroundColor: 'var(--reader-bg)', color: 'var(--reader-text)' }}
    >
      <main className="flex-1 w-full max-w-xl lg:max-w-6xl mx-auto grid content-center lg:grid-cols-2 items-center gap-10 lg:gap-16 py-10">
        <div className="space-y-7">
          <div className="space-y-4">
            <h1 className="text-4xl sm:text-5xl font-bold ltr:tracking-tight">
              <a href="/" className="inline-flex items-center gap-4">
                <img src="/pwa-192x192.png" alt="" className="w-16 h-16 rounded-2xl" />
                KanaPanel
              </a>
            </h1>
            <p className="text-xl leading-relaxed max-w-lg">
              {t('Read comics and manga in any language, one panel at a time, with large, clear text.')}
            </p>
          </div>
          {state === 'checking' ? (
            <p role="status" className="text-lg font-semibold min-h-[64px]">
              {t('Opening...')}
            </p>
          ) : (
            <div className="space-y-4">
              {deleted && (
                <p role="status" className="text-lg font-bold leading-relaxed">
                  {t('Your account and its data have been deleted.')}
                </p>
              )}
              <Button variant="primary"
                type="button"
                data-testid="gate-sign-in"
                disabled={busy}
                onClick={() => void signIn()}
                className="w-full min-h-[64px] text-lg"
              >
                <LogIn aria-hidden="true" />
                {busy ? t('Waiting for Google...') : t('Sign in with Google')}
              </Button>
              {error && (
                <p role="alert" className="text-base font-bold leading-relaxed">
                  {t(error)}
                </p>
              )}
              {error && CAN_REPORT && (
                <Button type="button" data-testid="report-problem-btn" onClick={() => setReporting(true)} >
                  {t('Report a problem')}
                </Button>
              )}
              {reporting && <ReportProblem onClose={() => setReporting(false)} />}
              <p className="text-base leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                {t('Your comics, place and settings are saved to your account.')}
              </p>
            </div>
          )}
        </div>
        <img
          src="/site/panels/1.webp"
          alt=""
          width={800}
          height={880}
          className="hidden lg:block w-full max-w-md justify-self-end h-auto rounded-2xl border-4"
          style={{ borderColor: 'var(--reader-accent)' }}
        />
      </main>
      <nav aria-label={t('Legal and help')} className="w-full max-w-xl lg:max-w-6xl mx-auto pb-6 flex flex-wrap gap-x-6">
        {[
          [t('Privacy'), '/privacy'],
          [t('Terms'), '/terms'],
          [t('Delete account'), '/account-deletion'],
          [t('Support'), '/support'],
        ].map(([label, href]) => (
          <a key={href} href={href} className="min-h-[48px] inline-flex items-center text-base font-semibold underline underline-offset-4">
            {label}
          </a>
        ))}
      </nav>
    </div>
  );
};
