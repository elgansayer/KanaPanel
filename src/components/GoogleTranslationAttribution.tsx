import { t } from '../i18n/messages';
import { STORE_BUILD } from '../native/storeBuild';

/** The official badge is bundled so the attribution also appears without a connection. */
export function GoogleTranslationAttribution() {
  const badge = (
    <img
      src="/google-translate-attribution.png"
      alt={t('Powered by Google Translate')}
      width={176}
      height={16}
      className="box-content max-w-[calc(100%-1rem)] h-auto px-2 py-1 rounded bg-white"
    />
  );
  return STORE_BUILD ? badge : (
    <a className="inline-flex min-h-11 items-center max-w-full" href="https://translate.google.com/" target="_blank" rel="noopener noreferrer">
      {badge}
    </a>
  );
}
