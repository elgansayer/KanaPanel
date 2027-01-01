import { useEffect, useId, useRef, useState } from 'react';
import { menuLanguageName } from '../i18n/languageNames';
import { menuLanguage, t } from '../i18n/messages';
import { dictionaryPackKey, type DictionaryPair } from '../utils/dictionary';
import {
  availableDictionaries,
  downloadedDictionaries,
  installDictionary,
  removeDictionary,
  subscribeToDictionaryChanges,
} from '../utils/dictionaryClient';
import { Button, Select, Status } from '../ui/components';

const packKey = ({ source, target }: DictionaryPair) => dictionaryPackKey(source, target);
const packLabel = ({ source, target }: DictionaryPair) => t('{from} to {to}', {
  from: menuLanguageName(source),
  to: menuLanguageName(target),
});

type DictionaryList = DictionaryPair[] | 'loading' | 'failed';

export function OfflineDictionaries({ signedIn, online }: { signedIn: boolean; online: boolean }) {
  const [downloaded, setDownloaded] = useState<DictionaryList>('loading');
  const [available, setAvailable] = useState<DictionaryList>('loading');
  const [retry, setRetry] = useState(0);
  const [selection, setSelection] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [failed, setFailed] = useState(false);
  const downloadedId = useId();
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let mounted = true;
    const refresh = () => {
      void downloadedDictionaries().then(
        (packs) => { if (mounted) setDownloaded(packs); },
        () => { if (mounted) setDownloaded('failed'); },
      );
    };
    refresh();
    const unsubscribe = subscribeToDictionaryChanges(refresh);
    return () => { mounted = false; unsubscribe(); };
  }, []);

  useEffect(() => {
    if (!signedIn || !online) return;
    const request = new AbortController();
    setAvailable('loading');
    void availableDictionaries(request.signal).then(
      (packs) => { if (!request.signal.aborted) setAvailable(packs); },
      () => { if (!request.signal.aborted) setAvailable('failed'); },
    );
    return () => request.abort();
  }, [online, retry, signedIn]);

  const byLabel = (left: DictionaryPair, right: DictionaryPair) => packLabel(left).localeCompare(packLabel(right), menuLanguage());
  const installedKeys = new Set(Array.isArray(downloaded) ? downloaded.map(packKey) : []);
  const choices = Array.isArray(available) && Array.isArray(downloaded)
    ? available.filter((pack) => !installedKeys.has(packKey(pack))).sort(byLabel)
    : [];
  const selected = choices.find((pack) => packKey(pack) === selection) ?? choices[0];

  async function changePack(pack: DictionaryPair, remove: boolean) {
    if (busy) return;
    const control = document.activeElement;
    setBusy(packKey(pack));
    setNotice('');
    setFailed(false);
    try {
      const change = remove ? removeDictionary : installDictionary;
      await change(pack.source, pack.target);
      const controlWillDisappear = remove || choices.length === 1;
      if (controlWillDisappear && (document.activeElement === control || document.activeElement === document.body)) {
        heading.current?.focus();
      }
      setNotice(t('Done'));
    } catch {
      setFailed(true);
      setNotice(t('Could not change the downloaded dictionary.'));
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="space-y-[var(--ui-section-space)]">
      <Status as="p" className={notice && !failed ? 'text-sm' : 'sr-only'}>{!failed && notice}</Status>
      {failed && <Status as="p" className="text-sm" tone="error">{notice}</Status>}
      <section aria-labelledby={downloadedId} className="space-y-3">
        <h3 ref={heading} id={downloadedId} tabIndex={-1} className="font-bold">{t('On this device')}</h3>
        {downloaded === 'loading' && <Status as="p">{t('Loading...')}</Status>}
        {downloaded === 'failed' && <Status as="p" tone="error">{t('Something went wrong')}</Status>}
        {Array.isArray(downloaded) && (downloaded.length ? (
          <ul role="list" className="space-y-2">
            {[...downloaded].sort(byLabel).map((pack) => {
              const key = packKey(pack);
              const language = packLabel(pack);
              return (
                <li key={key} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--reader-border)] p-3">
                  <Button
                    type="button"
                    data-testid={`dictionary-remove-${key}`}
                    disabled={Boolean(busy)}
                    aria-busy={busy === key}
                    onPress={() => void changePack(pack, true)}
                  >
                    {busy === key ? t('Please wait...') : t('Remove downloaded dictionary ({language})', { language })}
                  </Button>
                </li>
              );
            })}
          </ul>
        ) : <p>{t('No dictionaries downloaded.')}</p>)}
      </section>

      <section className="space-y-3">
        {!online ? <p>{t('Network unavailable — offline mode active.')}</p>
          : !signedIn ? <p>{t('Dictionary download requires signing in.')}</p>
            : available === 'loading' ? <Status as="p">{t('Loading...')}</Status>
              : available === 'failed' ? (
                <>
                  <Status as="p" tone="error">{t('Dictionary download unavailable.')}</Status>
                  <Button type="button" onPress={() => setRetry(retry + 1)}>{t('Try again')}</Button>
                </>
              ) : selected ? (
                <>
                  <Select
                    label={t('Choose a language')}
                    data-testid="dictionary-download-choice"
                    value={packKey(selected)}
                    disabled={Boolean(busy)}
                    onChange={(event) => setSelection(event.target.value)}
                  >
                    {choices.map((pack) => <option key={packKey(pack)} value={packKey(pack)}>{packLabel(pack)}</option>)}
                  </Select>
                  <Button
                    type="button"
                    data-testid="dictionary-download"
                    disabled={Boolean(busy)}
                    aria-busy={busy === packKey(selected)}
                    onPress={() => void changePack(selected, false)}
                  >
                    {busy === packKey(selected) ? t('Downloading…') : t('Download')}
                  </Button>
                </>
              ) : available.length === 0 && <p>{t('Dictionary download unavailable.')}</p>}
      </section>
    </div>
  );
}
