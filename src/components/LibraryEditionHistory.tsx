import { useMemo, useState } from 'react';
import { t } from '../i18n/messages';
import type { SeriesEntry } from '../types/reader';
import { groupComicEditions } from '../utils/comicEditions';
import { Button } from '../ui/components';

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

  return <details className="rounded-2xl border p-3 sm:p-4 space-y-3" data-testid="library-edition-history"
      style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}>
    <summary className="disclosure-summary min-h-12 p-1 font-bold cursor-pointer">{t('Earlier versions')}</summary>
    {failed && <p role="alert">{t('The current version could not be changed. Please try again.')}</p>}
    <ul className="space-y-4">
      {compatible.map((comic) => <li key={comic.series_slug} className="space-y-2">
        <h2 className="text-lg font-bold wrap-anywhere"><bdi>{comic.english_title}</bdi></h2>
        <Button type="button" disabled={pending}
            onClick={() => void run(() => onRestoreEarlierPages(comic.series_slug))}>
          {t('Restore earlier pages')}
        </Button>
      </li>)}
      {groups.map(({ active, earlier }) => (
        <li key={`edition:${active.series_slug}`} className="space-y-2">
          <h2 className="text-lg font-bold wrap-anywhere"><bdi>{active.english_title}</bdi></h2>
          {active.identification?.editionPreference?.preferred && <Button type="button"
              disabled={pending} data-testid="restore-earlier-edition"
              onClick={() => void run(() => onSetPreferredEdition(active.series_slug, false))}>
            {t('Restore earlier version')}
          </Button>}
          <ul className="space-y-2">
            {earlier.map((comic) => <li key={comic.series_slug} className="flex items-center gap-2 flex-wrap">
              <Button type="button" className="text-start" onClick={() => onOpen(comic.series_slug)}
                  data-testid={`open-edition-${comic.series_slug}`}>
                {t('Read earlier version')} <bdi>{comic.english_title}</bdi>
              </Button>
              {comic.identification?.editionPreference && <Button type="button"
                  disabled={pending} onClick={() => void run(() => onSetPreferredEdition(comic.series_slug, true))}>
                {t('Make this the current version')}
              </Button>}
            </li>)}
          </ul>
        </li>
      ))}
    </ul>
  </details>;
}
