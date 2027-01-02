import { useEffect, useState } from 'react';
import { t } from '../i18n/messages';
import { menuLanguageName } from '../i18n/languageNames';
import { WIKTIONARY_LICENSE, wiktionaryEntryUrl, type DictionaryAttribution } from '../utils/dictionary';
import { installDictionary, installedDictionary, removeDictionary, subscribeToDictionaryChanges } from '../utils/dictionaryClient';
import { Status, Button } from '../ui/components';

export function DictionarySource({ attribution }: { attribution: DictionaryAttribution }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 text-sm wrap-anywhere" style={{ color: 'var(--reader-text-muted)' }}>
      <span>{t('Adapted from Wiktionary')}</span>
      {attribution.words.map((word) => (
        <a
          key={word}
          href={wiktionaryEntryUrl(word, attribution.edition)}
          target="_blank"
          rel="noreferrer"
          className="underline"
          dir="auto"
        >
          {word}
        </a>
      ))}
      <a href={WIKTIONARY_LICENSE} target="_blank" rel="noreferrer" className="underline" lang="en" dir="ltr">CC BY-SA 4.0</a>
    </div>
  );
}

export function DictionaryPackControl({ source, target, signedIn }: {
  source: string;
  target: string;
  signedIn: boolean;
}) {
  const [installed, setInstalled] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let mounted = true;
    const refresh = () => {
      void installedDictionary(source, target).then((stored) => { if (mounted) setInstalled(stored); });
    };
    refresh();
    const unsubscribe = subscribeToDictionaryChanges(refresh);
    return () => { mounted = false; unsubscribe(); };
  }, [source, target]);

  if (installed === null || (!signedIn && !installed)) return null;
  const language = menuLanguageName(source);

  async function toggle() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      if (installed) await removeDictionary(source, target);
      else await installDictionary(source, target);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-1">
      <Button variant="unstyled"
        type="button"
        className="min-h-[var(--ui-control-min-size)] max-w-full rounded-lg py-2 text-start text-sm font-semibold underline underline-offset-4"
        aria-busy={busy}
        disabled={busy}
        onClick={() => void toggle()}
      >
        {busy ? t('Please wait...') : installed
          ? t('Remove downloaded dictionary ({language})', { language })
          : t('Download dictionary for offline use ({language})', { language })}
      </Button>
      {failed && <Status as="p" className="text-sm">{t('Could not change the downloaded dictionary.')}</Status>}
    </div>
  );
}
