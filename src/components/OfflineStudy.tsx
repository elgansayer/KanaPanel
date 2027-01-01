import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { resolveMediaUrl } from '../native/devicePaths';
import { t } from '../i18n/messages';
import { getOfflineImages, type OfflineDownload } from '../utils/offlineStudy';

export const OfflineImages = createContext<ReadonlyMap<string, string> | undefined>(undefined);

/** Reader views use the saved image first when a chapter has been downloaded. */
export function useStudyImageUrl(): (url: string, retryUrl?: string) => string {
  const saved = useContext(OfflineImages);
  return useCallback((url: string, retryUrl = url) => saved?.get(url) ?? resolveMediaUrl(retryUrl), [saved]);
}

export function useOfflineImages(profile: string, slug: string, chapterId: string, downloads: OfflineDownload[]) {
  const isSaved = downloads.some(({ series, summary }) => series.series_slug === slug && summary.chapter_id === chapterId);
  const [loaded, setLoaded] = useState<{ profile: string; slug: string; chapterId: string; urls: Map<string, string> }>();
  useEffect(() => {
    if (!isSaved) return;
    let active = true;
    const urls = new Map<string, string>();
    void getOfflineImages(profile, slug, chapterId).then((images) => {
      if (!active) return;
      for (const [url, blob] of images) urls.set(url, URL.createObjectURL(blob));
      setLoaded({ profile, slug, chapterId, urls });
    }).catch(() => {});
    return () => {
      active = false;
      for (const url of urls.values()) URL.revokeObjectURL(url);
    };
  }, [profile, slug, chapterId, isSaved, downloads]);
  return isSaved && loaded?.profile === profile && loaded.slug === slug && loaded.chapterId === chapterId
    ? loaded.urls
    : undefined;
}

interface DownloadControlsProps {
  chapterSaved: boolean;
  comicSaved: boolean;
  chapterCount: number;
  online: boolean;
  progress: string;
  error: boolean;
  onSave: (wholeComic: boolean) => void;
  onRemove: (wholeComic: boolean) => void;
  onCancel: () => void;
}

export function OfflineDownloadControls({
  chapterSaved, comicSaved, chapterCount, online, progress, error, onSave, onRemove, onCancel,
}: DownloadControlsProps) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {progress ? (
          <button type="button" className="button" onClick={onCancel}>{t('Cancel')}</button>
        ) : (
          <>
            <button
              type="button" className="button" data-testid="offline-save-chapter"
              disabled={!chapterSaved && !online}
              onClick={() => chapterSaved ? onRemove(false) : onSave(false)}
            >
              {chapterSaved ? t('Remove offline chapter') : t('Save chapter for offline reading')}
            </button>
            {chapterCount > 1 && (
              <button
                type="button" className="button" data-testid="offline-save-comic"
                disabled={!comicSaved && !online}
                onClick={() => comicSaved ? onRemove(true) : onSave(true)}
              >
                {comicSaved ? t('Remove offline comic') : t('Save comic for offline reading')}
              </button>
            )}
          </>
        )}
      </div>
      <p className="text-sm" role="status">
        {progress || (comicSaved ? t('Comic available offline.') : chapterSaved ? t('Chapter available offline.') : '')}
      </p>
      {error && <p className="text-sm font-bold" role="alert">{t('Could not save or remove the offline copy. Check your connection and available storage, then try again.')}</p>}
    </div>
  );
}
