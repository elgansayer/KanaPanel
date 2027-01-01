import React, { useEffect, useState } from 'react';
import { languageLabel } from '../i18n/languageNames';
import { pictureText, plural, t } from '../i18n/messages';
import { resolveMediaUrl } from '../native/devicePaths';
import type { SeriesEntry } from '../types/reader';
import { fetchComicFile } from '../utils/comicFiles';
import { comicName } from '../utils/gallery';
import { resolveApiUrl } from '../utils/profileStorage';
import { readingGuide, type GallerySampleChapter } from '../utils/readingGuide';
import { Sheet } from './Sheet';
import { Button } from '../ui/components';

interface GalleryReadingGuideProps {
  comic: SeriesEntry;
  readerLanguage: string;
  onClose: () => void;
  onRead: () => void;
}

export function GalleryReadingGuide({ comic, readerLanguage, onClose, onRead }: GalleryReadingGuideProps) {
  const [chapter, setChapter] = useState<GallerySampleChapter | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const chapterUrl = comic.manifest_url.replace(/manifest\.json(?:\?.*)?$/, 'chapter.json');
    void fetchComicFile(resolveApiUrl(chapterUrl), chapterUrl, undefined, controller.signal)
      .then((response) => {
        if (!response.ok) throw new Error();
        return response.json() as Promise<GallerySampleChapter>;
      })
      .then(setChapter)
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [comic.manifest_url]);

  const sample = readingGuide(chapter, readerLanguage);
  const title = comicName(comic.english_title);
  return (
    <Sheet label={t('Reading guide for {title}', { title })} testId={`gallery-guide-${comic.series_slug}`} onClose={onClose}>
      <div className="p-4 sm:p-6 space-y-4 overflow-y-auto">
        <p className="text-sm font-semibold" style={{ color: 'var(--reader-text-muted)' }}>{t('Reading guide')}</p>
        <h2 className="pe-14 text-2xl font-bold leading-snug">{title}</h2>
        <p className="text-base" style={{ color: 'var(--reader-text-muted)' }}>{languageLabel(comic.language ?? '')}</p>
        {sample ? (
          <>
            <figure className="overflow-hidden rounded-xl border" style={{ borderColor: 'var(--reader-border)' }}>
              <img src={resolveMediaUrl(sample.panel.image_url)} alt={pictureText(sample.panel.alt)} className="block w-full max-h-[55vh] object-contain" />
              {sample.sourceText && (
                <figcaption className="space-y-1 p-4 text-lg leading-relaxed">
                  {sample.speakerId && <span className="block text-sm font-semibold" style={{ color: 'var(--reader-text-muted)' }}>{t(sample.speakerId)}</span>}
                  <bdi dir="auto" lang={comic.language} className="block">{sample.sourceText}</bdi>
                  {sample.translation && comic.language !== readerLanguage &&
                    <bdi dir="auto" className="block text-base" lang={sample.translationLanguage}>{sample.translation}</bdi>}
                </figcaption>
              )}
            </figure>
            <div className="space-y-2 text-base leading-relaxed">
              <h3 className="text-lg font-bold">{t('A gentle first read')}</h3>
              <p>{t('Editorial estimate: beginner friendly. The sample uses a short everyday line, “{sample}”, and the chapter has {panels}.', { sample: sample.sourceText, panels: plural(sample.panelCount, '{count} panel', '{count} panels') })}</p>
              <ul className="list-disc ps-6">
                <li>{t('One short chapter, about {time}', { time: plural(sample.minutes, '{count} minute', '{count} minutes') })}</li>
                <li>{sample.hasAid ? t('Reading aids are available in the chapter') : t('Read the dialogue alongside the panel descriptions')}</li>
              </ul>
            </div>
          </>
        ) : (
          <p role={failed ? 'alert' : 'status'} className="text-base leading-relaxed">
            {failed ? t('This sample is unavailable right now.') : t('Loading the first panel...')}
          </p>
        )}
        <Button variant="primary" type="button" data-testid="gallery-guide-read" onClick={onRead} className="min-h-[52px] w-full text-lg">
          {t('Read this comic')}
        </Button>
      </div>
    </Sheet>
  );
}
