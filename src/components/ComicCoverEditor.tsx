import { useEffect, useRef, useState } from 'react';
import { getFirebaseAuthHeaders } from '../firebase';
import { t } from '../i18n/messages';
import { isBrowserComicFile, readBrowserComicFile } from '../native/browserComicFiles';
import { imagesBeside } from '../native/comicImport';
import { DEVICE_PREFIX, resolveMediaUrl } from '../native/devicePaths';
import type { ChapterData, SeriesEntry, SeriesManifest } from '../types/reader';
import { resizeComicCover } from '../utils/identificationCover';
import { MAX_COMIC_COVER_URL, seriesCover, validCoverDataUrl } from '../utils/libraryIdentification';
import { resolveApiUrl } from '../utils/profileStorage';
import { ComicImage } from './ComicImage';
import type { EditLibraryComic } from './LibraryIdentification';
import { Sheet } from './Sheet';
import { Button, Select } from '../ui/components';

const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const accountMedia = /^\/data\/(?:uploads|processed|scraped)\/[^?#]+$/;

async function readLocalComicFile(path: string, signal?: AbortSignal): Promise<Blob> {
  if (isBrowserComicFile(path)) return readBrowserComicFile(path);
  if (!path.startsWith(DEVICE_PREFIX) && !accountMedia.test(path)) throw new Error('Unavailable page');
  const headers = accountMedia.test(path) ? await getFirebaseAuthHeaders() : undefined;
  const url = path.startsWith(DEVICE_PREFIX) ? resolveMediaUrl(path) : resolveApiUrl(path);
  const response = await fetch(url, { headers, signal, redirect: 'error' });
  if (!response.ok) throw new Error('Unavailable page');
  return response.blob();
}

export async function thumbnailDataUrl(image: Blob): Promise<string | undefined> {
  if (image.size > MAX_IMAGE_BYTES) return;
  const blob = await resizeComicCover(image);
  if (!blob || blob.size * 4 / 3 + 32 > MAX_COMIC_COVER_URL) return;
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onerror = () => resolve(undefined);
    reader.onload = () => resolve(validCoverDataUrl(reader.result) ? reader.result : undefined);
    reader.readAsDataURL(blob);
  });
}

export async function existingCoverThumbnail(series: SeriesEntry, signal?: AbortSignal): Promise<string | undefined> {
  const cover = seriesCover(series);
  if (validCoverDataUrl(cover)) return cover;
  return thumbnailDataUrl(await readLocalComicFile(cover, signal));
}

export function ComicCoverEditor({ series, onSave, onClose }: {
  series: SeriesEntry;
  onSave: EditLibraryComic;
  onClose: () => void;
}) {
  const [cover, setCover] = useState('');
  const [busy, setBusy] = useState(false);
  const [pages, setPages] = useState<string[]>([]);
  const [page, setPage] = useState(0);
  const [status, setStatus] = useState('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const withRead = async (work: (signal: AbortSignal) => Promise<void>) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setStatus('');
    setBusy(true);
    try {
      await work(controller.signal);
    } catch {
      if (!controller.signal.aborted) setStatus(t('That cover could not be loaded. Try another image.'));
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  };
  const pickImage = async (image: Blob, signal: AbortSignal) => {
    const data = await thumbnailDataUrl(image);
    if (signal.aborted) return;
    if (!data) throw new Error('Invalid cover');
    setCover(data);
  };

  return <Sheet label={t('Choose a cover')} onClose={onClose} busy={busy} testId="edit-comic-cover">
    {(cover || seriesCover(series)) && <ComicImage src={cover || seriesCover(series)} alt={t('Comic cover')}
      className="block max-w-full max-h-64 object-contain" referrerPolicy="no-referrer" />}
    <label className="block min-w-0">
      {t('Choose a cover image')}
      <input type="file" aria-label={t('Choose a cover image')} accept="image/jpeg,image/png,image/webp" className="block w-full min-h-12" disabled={busy} onChange={(event) => {
        const image = event.currentTarget.files?.[0];
        if (image) void withRead((signal) => pickImage(image, signal));
      }} />
    </label>
    {!pages.length && <Button type="button" disabled={busy} onClick={() => void withRead(async (signal) => {
      const manifest = JSON.parse(await (await readLocalComicFile(series.manifest_url, signal)).text()) as SeriesManifest;
      const first = manifest.chapters?.[0]?.data_url;
      if (!first) throw new Error('Missing pages');
      const raw = JSON.parse(await (await readLocalComicFile(first, signal)).text()) as ChapterData;
      const chapter = imagesBeside(first, raw);
      const images = [...new Set(chapter.panels.map((panel) => panel.page_image_url || panel.image_url))]
        .filter((path) => path.startsWith(DEVICE_PREFIX) || accountMedia.test(path));
      if (!images.length) throw new Error('Missing pages');
      if (!signal.aborted) setPages(images);
    })}>{t('Use a comic page')}</Button>}
    {!!pages.length && <div className="space-y-2">
      <label className="block">
        {t('Page number')}
        <Select className="block w-full min-h-12 border rounded-lg" value={page} disabled={busy} onChange={(event) => setPage(Number(event.target.value))}>
          {pages.map((path, i) => <option key={path} value={i}>{i + 1}</option>)}
        </Select>
      </label>
      <Button type="button" disabled={busy} onClick={() => void withRead(async (signal) => {
        await pickImage(await readLocalComicFile(pages[page], signal), signal);
      })}>{t('Use selected page')}</Button>
    </div>}
    <Button variant="primary" type="button" disabled={!cover || busy} onClick={async () => {
      setBusy(true);
      try {
        await onSave({ ...series, identification: { ...series.identification, metadata: series.identification?.metadata ?? {}, coverDataUrl: cover } }, true);
        onClose();
      } catch {
        setStatus(t('The changes could not be saved. Please try again.'));
        setBusy(false);
      }
    }}>{t('Save cover')}</Button>
    <p role="status">{status}</p>
  </Sheet>;
}
