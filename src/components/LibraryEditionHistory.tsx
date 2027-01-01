import { useMemo, useState } from 'react';
import { t } from '../i18n/messages';
import type { SeriesEntry } from '../types/reader';
import { groupComicEditions } from '../utils/comicEditions';

export function useLibraryEditions(comics: readonly SeriesEntry[]) {
  return useMemo(() => groupComicEditions(comics.filter((comic) => !comic.is_gallery && !comic.is_community)), [comics]);
}

export type SetPreferredEdition = (slug: string, preferred: boolean) => Promise<void>;

export function LibraryEditionHistory({ groups, compatible, onOpen, onSetPreferredEdition, onRestoreEarlierPages }: {
  groups: ReturnType<typeof useLibraryEditions>['groups'];
  compatible: readonly SeriesEntry[];
  onOpen: (slug: string) => void;
  onRestoreEarlierPages: (slug: string) => Promise<void>;
  onSetPreferredEdition: SetPreferredEdition;
}) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!groups.length && !compatible.length) return null;

  const run = async (action: () => Promise<void>) => {
    setPending(true);
    setFailed(false);
    try {
      await action();
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  };

  return <details className="rounded-2xl border p-3 space-y-3" data-testid="library-edition-history"
      style={{ borderColor: 'var(--reader-border)' }}>
    <summary className="min-h-12 p-2 font-bold cursor-pointer">{t('Earlier versions')}</summary>
    {failed && <p role="alert">{t('The current version could not be changed. Please try again.')}</p>}
    <ul className="space-y-4">
      {compatible.map((comic) => <li key={comic.series_slug} className="space-y-2">
        <h2 className="text-lg font-bold wrap-anywhere"><bdi>{comic.english_title}</bdi></h2>
        <button type="button" className="button" disabled={pending}
            onClick={() => void run(() => onRestoreEarlierPages(comic.series_slug))}>
          {t('Restore earlier pages')}
        </button>
      </li>)}
      {groups.map(({ active, earlier }) => (
        <li key={`edition:${active.series_slug}`} className="space-y-2">
          <h2 className="text-lg font-bold wrap-anywhere"><bdi>{active.english_title}</bdi></h2>
          {active.identification?.editionPreference?.preferred && <button type="button" className="button"
              disabled={pending} data-testid="restore-earlier-edition"
              onClick={() => void run(() => onSetPreferredEdition(active.series_slug, false))}>
            {t('Restore earlier version')}
          </button>}
          <ul className="space-y-2">
            {earlier.map((comic) => <li key={comic.series_slug} className="flex items-center gap-2 flex-wrap">
              <button type="button" className="button text-start" onClick={() => onOpen(comic.series_slug)}
                  data-testid={`open-edition-${comic.series_slug}`}>
                {t('Read earlier version')} <bdi>{comic.english_title}</bdi>
              </button>
              {comic.identification?.editionPreference && <button type="button" className="button"
                  disabled={pending} onClick={() => void run(() => onSetPreferredEdition(comic.series_slug, true))}>
                {t('Make this the current version')}
              </button>}
            </li>)}
          </ul>
        </li>
      ))}
    </ul>
  </details>;
}
