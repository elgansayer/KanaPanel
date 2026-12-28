/**
 * What may leave the device in an error report or a usage count. Everything else is taken out just before
 * sending, so a mistake somewhere else in KanaPanel cannot send the words of a comic, a file name or an account.
 */

/** Where in KanaPanel something went wrong. */
export type Place = 'sign-in' | 'sync' | 'comic' | 'conversion' | 'panels' | 'screen' | 'unexpected';

type Value = string | number | boolean;

/** The only things a usage count or an error report may say. */
const ALLOWED = new Set([
  // Of every message
  'version', 'edition', 'os', 'browser', 'browser_version', 'screen', 'menu_language',
  // Of an error
  'place', 'code', 'action', 'handled',
  // Of what happened
  'result', 'what', 'kind', 'comic_language', 'own_key', 'seconds', 'feature',
  // Of the settings
  'menus_in_english', 'reader_language', 'letters', 'theme', 'font', 'text_size', 'translation_size', 'line_height',
  'letter_spacing', 'shows_translation', 'shows_pronunciation', 'voice_speed', 'voice_maker', 'translation_maker',
  'signed_in', 'installed',
]);

/** Names, codes and versions. Not sentences, addresses or anything in the letters of a comic. */
const SHORT_NAME = /^[\w .:/+-]{1,60}$/;

export function onlyAllowed(properties: Record<string, unknown>): Record<string, Value> {
  const kept: Record<string, Value> = {};
  for (const [key, value] of Object.entries(properties)) {
    if (!ALLOWED.has(key)) continue;
    if (typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) kept[key] = value;
    else if (typeof value === 'string' && SHORT_NAME.test(value) && !/:\/\//.test(value)) kept[key] = value;
  }
  return kept;
}

/**
 * Errors that the browser words itself. The text of all others can hold what the reader reads or typed. That is also
 * true of SyntaxError, which repeats the text that is not valid JSON.
 */
const WORDED_BY_BROWSER = new Set([
  'TypeError', 'ReferenceError', 'RangeError', 'InternalError', 'NotAllowedError', 'NotFoundError', 'NotSupportedError',
  'InvalidStateError', 'QuotaExceededError', 'SecurityError', 'DataCloneError', 'TransactionInactiveError', 'VersionError',
]);

/** The text of an error without anything that could come from the reader. */
export function safeMessage(type: string, message: string): string {
  if (!WORDED_BY_BROWSER.has(type)) return '';
  return message
    .replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, '[address]')
    .replace(/\S+@\S+/g, '[email]')
    .replace(/(["'`])(.*?)\1/g, (_, quote: string, inner: string) =>
      /^[A-Za-z_$][\w$.]{0,39}$/.test(inner) ? `${quote}${inner}${quote}` : `${quote}...${quote}`
    )
    .replace(/[^\x20-\x7e]+/g, '...')
    .replace(/\S*\/\S*\/\S*/g, '[path]')
    .replace(/\b(?=\w*\d)\w{16,}\b/g, '[id]')
    .slice(0, 200);
}

/** The code of an error from Firebase or our server, such as `auth/popup-blocked` or `HTTP 500`. */
export function errorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^[a-z][a-z0-9/_-]{1,59}$/i.test(code) ? code : '';
}

/** `users/abc/progress/one-piece` is an account and a comic; only `users/progress` may be told. */
export function collectionsOf(path: string | null): string {
  return (path ?? '')
    .split('/')
    .filter((part, i) => i % 2 === 0 && /^[A-Za-z]{1,30}$/.test(part))
    .join('/');
}

interface Frame {
  filename?: string;
  function?: string;
  lineno?: number;
  colno?: number;
  platform?: string;
  in_app?: boolean;
}

export interface SentException {
  type?: string;
  value?: string;
  mechanism?: unknown;
  stacktrace?: { frames?: Frame[]; type: string };
}

/** Takes the texts out of an error and keeps where in KanaPanel's own code it happened. */
export function cleanExceptions(list: SentException[], label: string): SentException[] {
  return list.slice(0, 3).map(({ type, value, mechanism, stacktrace }) => {
    const name = type && /^\w{1,60}$/.test(type) ? type : 'Error';
    return {
      type: name,
      value: safeMessage(name, value ?? '') || label,
      mechanism,
      ...(stacktrace && {
        stacktrace: {
          type: stacktrace.type,
          frames: (stacktrace.frames ?? []).slice(-30).map((frame) => ({
            platform: frame.platform,
            in_app: frame.in_app,
            lineno: frame.lineno,
            colno: frame.colno,
            // Only the name of the file, such as index-3f2a.js
            filename: /([\w.-]+\.(?:js|mjs|ts|tsx))(?:[?#].*)?$/.exec(frame.filename ?? '')?.[1] ?? '[other]',
            function: /^[\w$.<> ]{1,80}$/.test(frame.function ?? '') ? frame.function : '?',
          })),
        },
      }),
    };
  });
}

/** Errors that nobody can fix in KanaPanel: a lost connection, a browser add-on, or a reader who changed their mind. */
export function isNoise(error: unknown, online: boolean): boolean {
  const { name = '', message = '', stack = '' } = (error ?? {}) as Partial<Error>;
  if (name === 'AbortError' || /ResizeObserver loop|^Script error\.?$/.test(message)) return true;
  if (/(chrome|moz|safari-web)-extension:\/\//.test(stack)) return true;
  if (/^auth\/(popup-closed-by-user|cancelled-popup-request|user-cancelled|network-request-failed)$/.test(errorCode(error))) return true;
  const connection = /Failed to fetch|NetworkError|Load failed|client is offline/i.test(message) || errorCode(error) === 'unavailable';
  return connection && !online;
}
