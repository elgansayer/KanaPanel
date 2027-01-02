import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { resolveMediaUrl } from '../native/devicePaths';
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
