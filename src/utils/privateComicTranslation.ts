import type { Maker } from './makers';

/** Private local OCR chapters can auto-translate only when the reader selected a device translator. */
export function canAutoTranslatePrivateOcr(maker: Maker): boolean {
  return maker === 'device';
}
