import { isPlayStoreModeFlag } from '../utils/moderationHelper';

/**
 * True in the App Store / Google Play edition (`npm run build:mobile`).
 *
 * The store edition reads only comics the user adds plus one bundled original sample. It has no
 * publisher scraping, no community gallery, no Python pipeline guide and no purchases.
 */
export const STORE_BUILD = isPlayStoreModeFlag(
  (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_PLAY_STORE_MODE
);

export const SUPPORT_EMAIL = 'elgan.sayer@gmail.com';
export const HOSTED_PRIVACY_URL = 'https://elgansayer.github.io/KanaPanel/privacy/';
export const HOSTED_DELETION_URL = 'https://elgansayer.github.io/KanaPanel/account-deletion/';

/** Prefilled email that reports an AI translation or AI-read line to the developer. */
export function buildAiReportMailto(input: { kana: string; original: string; translation: string }): string {
  const body = [
    'What is wrong with this result (offensive, unsafe or incorrect)?',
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
