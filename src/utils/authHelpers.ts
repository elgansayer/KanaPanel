import { t } from '../i18n/messages';

export function resolveFirebaseAuthDomain(options: {
  defaultAuthDomain: string;
  envAuthDomain?: string;
  useSameOriginAuth?: string;
  currentHost?: string;
  currentProtocol?: string;
}): string {
  const explicit = (options.envAuthDomain || '').trim();
  if (explicit && /^[a-z0-9.-]+(?::\d+)?$/i.test(explicit)) {
    return explicit;
  }

  const flag = (options.useSameOriginAuth || '').trim().toLowerCase();
  const explicitlyDisabled = flag === 'false' || flag === '0';
  const explicitlyEnabled = flag === 'true' || flag === '1';

  const host = (options.currentHost || '').trim();
  const isHttps = options.currentProtocol === 'https:';
  const isLocalhost = /^localhost(?::\d+)?$/i.test(host) || /^127\.0\.0\.1(?::\d+)?$/i.test(host);
  const isCloudRunHost = /\.run\.app$/i.test(host);

  if (
    !explicitlyDisabled &&
    (explicitlyEnabled || isCloudRunHost) &&
    isHttps &&
    host &&
    !isLocalhost &&
    /^[a-z0-9.-]+(?::\d+)?$/i.test(host)
  ) {
    return host;
  }

  return (options.defaultAuthDomain || '').trim();
}

export function isLikelyInAppOrRestrictedBrowser(userAgent = ''): boolean {
  const ua = userAgent || '';
  return /\b(FBAN|FBAV|Instagram|Twitter|Snapchat|TikTok|WebView|DuckDuckGo)\b|Line\/|; wv\)/i.test(ua);
}

export function isLikelyMobileBrowser(userAgent = ''): boolean {
  const ua = userAgent || '';
  return /\b(Android|iPhone|iPad|iPod|Mobile)\b/i.test(ua);
}

export function formatGoogleSignInError(err: unknown, userAgent = ''): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err && typeof (err as { code?: unknown }).code === 'string'
      ? (err as { code: string }).code
      : '';
  const rawMessage = err instanceof Error ? err.message : String(err || '');
  const combined = `${code} ${rawMessage}`.toLowerCase();

  const isMobile = isLikelyMobileBrowser(userAgent);
  const isInApp = isLikelyInAppOrRestrictedBrowser(userAgent);

  if (
    combined.includes('missing initial state') ||
    combined.includes('missing-initial-state') ||
    combined.includes('sessionstorage') ||
    combined.includes('web-storage-unsupported')
  ) {
    return t('Your mobile browser blocked or cleared sign-in storage (common in Firefox/Brave strict shields, Private mode, or in-app tabs). Tap the menu (⋮) and choose "Open in Chrome" or "Open in Safari", or temporarily lower tracking protection, then sign in again.');
  }

  if (code === 'auth/popup-blocked') {
    return isMobile
      ? t('Sign-in popup was blocked by your phone browser. Allow popups for this site (or tap ⋮ -> Open in Chrome/Safari) and try again.')
      : t('Sign-in popup was blocked by your browser. Please allow popups for this site and click Sign In again.');
  }

  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    if (isInApp || isMobile) {
      return t('Sign-in closed before finishing. If your phone showed a "missing initial state" page, open KanaPanel directly in Chrome or Safari (not an in-app browser) and tap Sign In again.');
    }
    return t('Google sign-in was closed before finishing. Tap Sign in with Google to try again.');
  }

  if (code === 'auth/unauthorized-domain') {
    return t('This app domain is not yet authorized in Firebase Authentication. Add this domain under Firebase Console -> Authentication -> Settings -> Authorized domains.');
  }

  if (code === 'auth/network-request-failed') {
    return t('Network error while connecting to Google Sign-In. Check your internet connection and try again.');
  }

  if (rawMessage && !rawMessage.startsWith('Firebase:')) {
    return rawMessage;
  }

  return isMobile
    ? t('Google sign-in could not finish in this mobile browser. Try opening KanaPanel directly in Chrome or Safari and signing in again.')
    : t('Google sign-in could not complete. Please try again.');
}
