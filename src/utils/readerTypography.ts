import type { FontFamilyId, LetterSpacingId, LineHeightId, ReaderSettings } from '../types/reader';
import { msg } from '../i18n/messages';
import { JAPANESE, lettersJoin } from './languages';

export const READING_TYPOGRAPHY_DEFAULTS = {
  fontSize: 28,
  fontWeight: 400,
  lineHeight: 'relaxed',
  letterSpacing: 'wide',
  fontFamily: 'biz-udpgothic',
} satisfies Pick<ReaderSettings, 'fontSize' | 'fontWeight' | 'lineHeight' | 'letterSpacing' | 'fontFamily'>;

export const FONT_OPTIONS: { id: FontFamilyId; label: string; sample: string; cssFamily: string }[] = [
  {
    id: 'biz-udpgothic',
    label: 'BIZ UDPGothic',
    sample: 'UD ゴシック — あいう カタカナ',
    cssFamily: '"BIZ UDPGothic", "Hiragino Kaku Gothic ProN", sans-serif',
  },
  {
    id: 'noto-sans-jp',
    label: 'Noto Sans JP',
    sample: 'Noto Sans — あいう カタカナ',
    cssFamily: '"Noto Sans JP", "Hiragino Sans", sans-serif',
  },
  {
    id: 'system-sans',
    label: msg('System Sans'),
    sample: 'システム標準 — あいう カタカナ',
    cssFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  },
];

export const LINE_HEIGHT_VALUES: Record<LineHeightId, number> = {
  normal: 1.55,
  relaxed: 1.85,
  loose: 2.2,
};

export const LETTER_SPACING_VALUES: Record<LetterSpacingId, string> = {
  normal: '0.02em',
  wide: '0.07em',
  wider: '0.13em',
};

/** The chosen fonts have Japanese letters only. Other languages get the fonts of the device, which knows them all. */
export function getFontCssFamily(fontId: FontFamilyId, language: string = JAPANESE): string {
  const id = language === JAPANESE ? fontId : 'system-sans';
  const match = FONT_OPTIONS.find((f) => f.id === id);
  return match ? match.cssFamily : FONT_OPTIONS[0].cssFamily;
}

/** Space between letters, except where it would pull the letters of a word apart. */
export const letterSpacingFor = (settings: Pick<ReaderSettings, 'letterSpacing'>, language: string): string =>
  lettersJoin(language) ? 'normal' : LETTER_SPACING_VALUES[settings.letterSpacing];
