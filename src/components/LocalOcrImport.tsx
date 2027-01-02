import { useEffect, useState } from 'react';
import { menuLanguageName } from '../i18n/languageNames';
import { t } from '../i18n/messages';
import { supportsNativeLocalOcr } from '../native/localOcr';
import { OCR_LANGUAGES } from '../utils/localOcrLanguages';
import type { LocalOcrPage } from '../utils/localOcrTypes';
import { defaultLocalOcrOptions, type LocalOcrOptions } from '../utils/localOcrImport';
import { Button, Select } from '../ui/components';

export function useLocalOcrImport(itemToken?: string) {
  const [options, setOptions] = useState(defaultLocalOcrOptions);
  const [status, setStatus] = useState('');
  const [preview, setPreview] = useState<{ files: File[]; recognized: LocalOcrPage[] }>();
  const [running, setRunning] = useState(false);
  useEffect(() => {
    setOptions(defaultLocalOcrOptions);
    setStatus('');
    setPreview(undefined);
  }, [itemToken]);
  return {
    options, setOptions, status, preview, running, setRunning, setStatusMessage: setStatus,
    setPreview: (files: File[], recognized: LocalOcrPage[]) => setPreview({ files, recognized }),
  };
}

export function LocalOcrFields({ value, onChange, nativeOnly, allowFallback }: {
  value: LocalOcrOptions;
  onChange: (value: LocalOcrOptions) => void;
  nativeOnly?: boolean;
  allowFallback?: boolean;
}) {
  const choices = OCR_LANGUAGES.filter((language) => !nativeOnly || supportsNativeLocalOcr(language));
  return (
    <section className="space-y-3 rounded-xl border p-3" data-testid="local-ocr-notice" style={{ borderColor: 'var(--reader-border)' }}>
      <p>{nativeOnly
        ? t('Choose page images. Recognition and saving stay on this device. Select the text language and reading direction for better results.')
        : allowFallback
          ? t('Recognition runs in your browser and does not use AI credits. The OCR language data downloads the first time you use it. Saving the comic uploads its pages and recognized text to your KanaPanel account.')
          : t('Offline mode never sends page images to AI. Browser language data must be available on this device.')}</p>
      <label className="block space-y-1.5">
        <span className="block font-bold">{t('Text language')}</span>
        <Select value={value.ocrLanguage} onChange={(event) => onChange({ ...value, ocrLanguage: event.target.value })}
          className="w-full min-h-[48px] px-3 rounded-xl border" style={{ backgroundColor: 'var(--reader-bg)' }}>
          <option value="">{t('Choose a language')}</option>
          {choices.map((language) => <option key={language} value={language}>{menuLanguageName(language)}</option>)}
        </Select>
      </label>
      <label className="block space-y-1.5">
        <span className="block font-bold">{t('Reading direction')}</span>
        <Select value={value.ocrDirection} onChange={(event) => onChange({ ...value, ocrDirection: event.target.value as LocalOcrOptions['ocrDirection'] })}
          className="w-full min-h-[48px] px-3 rounded-xl border" style={{ backgroundColor: 'var(--reader-bg)' }}>
          <option value="horizontal">{t('Horizontal')}</option>
          <option value="vertical">{t('Vertical, right to left')}</option>
          <option value="rtl">{t('Horizontal, right to left')}</option>
        </Select>
      </label>
      {allowFallback && <>
        <label className="flex items-start gap-3">
          <input type="checkbox" data-testid="smart-fallback-empty-pages" checked={value.allowCloudFallback}
            onChange={(event) => onChange({ ...value, allowCloudFallback: event.target.checked })} className="mt-1 size-5 shrink-0" />
          {t('If a page has no recognized text, send only those pages to Google Gemini. This uses one conversion.')}
        </label>
        <label className="flex items-start gap-3">
          <input type="checkbox" data-testid="smart-fallback-uncertain-pages" checked={value.allowUncertainAiFallback}
            onChange={(event) => onChange({ ...value, allowUncertainAiFallback: event.target.checked })} className="mt-1 size-5 shrink-0" />
          {t('For pages with unclear text, you may also send those page images to Google Gemini. Clear local text stays in the comic. This uses one conversion.')}
        </label>
        <label className="flex items-start gap-3">
          <input type="checkbox" data-testid="smart-fallback-text-correction" checked={value.allowTextCorrection}
            onChange={(event) => onChange({ ...value, allowTextCorrection: event.target.checked })} className="mt-1 size-5 shrink-0" />
          {t('For unclear lines with at least two nearby clear lines, send only those lines and their text context to Google Gemini for a cautious OCR correction. No page images are sent by this option. This uses one conversion.')}
        </label>
      </>}
    </section>
  );
}

export function LocalOcrPreview({ files, recognized }: { files: File[]; recognized: LocalOcrPage[] }) {
  const [index, setIndex] = useState(0);
  const [src, setSrc] = useState('');
  const page = Math.min(index, files.length - 1);
  const file = files[page];
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  if (!file) return null;
  return <section aria-label={t('Local page preview')} className="space-y-3 rounded-xl border p-3" style={{ borderColor: 'var(--reader-border)' }}>
    <div className="flex items-center justify-between gap-2">
      <Button type="button" className="min-h-[44px]" disabled={page === 0}
        onClick={() => setIndex(page - 1)}>{t('Previous page')}</Button>
      <p className="text-sm font-bold tabular-nums" aria-live="polite">{t('Page {pageNumber} of {total}', { pageNumber: page + 1, total: files.length })}</p>
      <Button type="button" className="min-h-[44px]" disabled={page === files.length - 1}
        onClick={() => setIndex(page + 1)}>{t('Next page')}</Button>
    </div>
    {src && <img src={src} alt={t('Page image {pageNumber}', { pageNumber: page + 1 })} className="max-h-80 w-full object-contain rounded-lg" />}
    <div aria-live="polite" aria-label={t('Recognized text')} className="min-h-16 rounded-lg border p-3">
      <p className="whitespace-pre-wrap">{recognized[page]?.text || (page < recognized.length ? t('No text was recognized on this page.') : t('This page is waiting to be read.'))}</p>
    </div>
  </section>;
}
