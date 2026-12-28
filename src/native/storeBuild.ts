import { isPlayStoreModeFlag } from '../utils/moderationHelper';
import { t } from '../i18n/messages';

/**
 * True in the App Store / Google Play edition (`npm run build:mobile`).
 *
 * The store edition reads only comics the user adds. It ships no comics and has no
 * publisher scraping, no community gallery, no Python pipeline guide and
 * no card payments. Packs of AI conversions are sold only by Google Play, in the Android app.
 */
export const STORE_BUILD = isPlayStoreModeFlag(
  (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_PLAY_STORE_MODE
);

export const SUPPORT_EMAIL = 'elgan.sayer@gmail.com';
export const HOSTED_PRIVACY_URL = 'https://kanapanel.com/app/privacy/';
export const HOSTED_DELETION_URL = 'https://kanapanel.com/app/account-deletion/';

/** Prefilled email that reports an AI translation or AI-read line to the developer. */
export function buildAiReportMailto(input: { kana: string; original: string; translation: string }): string {
  const body = [
    t('What is wrong with this result (offensive, unsafe or incorrect)?'),
    '',
    '',
    '--- Reported text ---',
    `Kana: ${input.kana}`,
    `Original: ${input.original}`,
    `Translation: ${input.translation}`,
  ]
    .join('\n')
    .slice(0, 1800);
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('KanaPanel AI report')}&body=${encodeURIComponent(body)}`;
}
