import React, { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { ImagePlus, Link, LogIn } from 'lucide-react';
import { tonariEpisode } from '../utils/gigaviewer';
import { downloadComic } from './downloadComic';
import { Sheet } from '../components/Sheet';
import { getFirebaseAuthHeaders } from '../firebase';
import type { ChapterData, CloudQuotaStatus } from '../types/reader';
import { MAX_CLOUD_UPLOAD_PAGES } from '../utils/pdfUploadHelper';
import { readProcessedComic, readCbzComic, readImageZipComic, readEpubComic, unzipComic, type ComicFileEntry, type ProcessedComic } from '../utils/processedComic';
import { mokuroToProcessedComic, readMokuroJson, type MokuroPageStatus, type MokuroPreview } from '../utils/mokuro';
import { deleteUploadedComicFiles } from '../utils/uploadedFiles';
import { menuLanguageName } from '../i18n/languageNames';
import { resolveApiUrl } from '../utils/profileStorage';
import { watchConversion } from '../utils/improve';
import { ownKeyHeaders, useOwnKey } from '../utils/ownKeys';
import {
  chapterIdFor,
  folderFor,
  isPageImage,
  nextChapterNumber,
  sortPages,
  type ComicMeta,
  type DeviceComics,
} from './comicImport';
import {
  findDeviceComics,
  PagesGoneError,
  savePlainComic,
  saveConvertedComic,
  saveProcessedComic,
  type SavedComic,
} from './comicStore';
import {
  conversionId,
  forgetUnsavedConversion,
  keepUnsavedConversion,
  loadUnsavedConversions,
} from './unsavedConversions';
import { plural, t } from '../i18n/messages';
import { chapterVolume, groupUploadPages, hasPossibleDuplicateFiles, placeUploadedChapter, suggestComicGrouping, suggestComicMetadata, validVolume } from '../utils/uploadSuggestions';
import { recognizeNativeLocalPage, supportsNativeLocalOcr } from './localOcr';
import { buildLocalOcrChapter } from '../utils/localOcrChapter';

type Method = 'ai' | 'local-ocr' | 'plain' | 'processed' | 'mokuro';

/** A .mokuro file with the page images it was made for, and what the page-mapping preview found. */
interface MokuroDraft {
  data: unknown;
  entries: ComicFileEntry[];
  preview: MokuroPreview;
  fileName: string;
  volume: string;
}

interface AddComicModalProps {
  initialMethod: Method;
  relink?: { title: string; chapterNumber: number; volume?: number };
  profileId: string;
  isSignedIn: boolean;
  /** What the lines are translated into. */
  readerLanguage: string;
  onSignIn: () => void;
  onReadFromLink: (url: string, englishTitle: string) => Promise<void>;
  onSaved: (comic: SavedComic, uploadToAccount?: boolean) => Promise<void>;
  onClose: () => void;
}

/** Google Play lets an app that sells nothing name its website in words, but not link to it. Apple mostly allows neither. */
const MAY_NAME_WEBSITE = Capacitor.getPlatform() !== 'ios';

const MAX_TOTAL_BYTES = 30 * 1024 * 1024; // Cloud Run rejects request bodies over 32 MB.

const fieldStyle: React.CSSProperties = {
  backgroundColor: 'var(--reader-surface)',
  borderColor: 'var(--reader-text-muted)',
  color: 'var(--reader-text)',
};

/** The page-mapping status shown next to each Mokuro page. */
function pageStatus(status: MokuroPageStatus): string {
  if (status === 'matched') return t('matched');
  if (status === 'mismatched') return t('mismatched');
  if (status === 'duplicate') return t('duplicate');
  return t('missing');
}

/** The form is taller than a phone screen, so bring a new message to the reader. */
const showMessage = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'center' });

export const AddComicModal: React.FC<AddComicModalProps> = ({
  initialMethod,
  relink,
  profileId,
  isSignedIn,
  readerLanguage,
  onSignIn,
  onReadFromLink,
  onSaved,
  onClose,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const autoTitleRef = useRef(true);
  const autoAuthorRef = useRef(true);
  const methodChosenRef = useRef(false);
  const [link, setLink] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [method, setMethod] = useState<Method>(relink ? 'plain' : initialMethod);
  const [files, setFiles] = useState<File[]>([]);
  const [processed, setProcessed] = useState<ProcessedComic | null>(null);
  const [mokuro, setMokuro] = useState<MokuroDraft | null>(null);
  const [title, setTitle] = useState(relink?.title ?? '');
  const [author, setAuthor] = useState('');
  /** Null until the reader types a number: then the next free one is used. */
  const [typedChapter, setChapter] = useState<string | null>(relink ? String(relink.chapterNumber) : null);
  const [suggestedChapter, setSuggestedChapter] = useState<number>();
  const [suggestedVolume, setSuggestedVolume] = useState<number>();
  const [typedVolume, setVolume] = useState<string | null>(relink?.volume ? String(relink.volume) : null);
  const [groupableArchive, setGroupableArchive] = useState(false);
  const confirmedFiles = useRef<readonly File[] | null>(null);
  const [comics, setComics] = useState<DeviceComics>(() => new Map());
  /** Chapters that would be replaced, for the title and number that were in the form. */
  const [conflict, setConflict] = useState<{ form: string; chapters: number[] } | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pdfNote, setPdfNote] = useState(false);
  const [uploadPlainToAccount, setUploadPlainToAccount] = useState(false);
  const [ocrLanguage, setOcrLanguage] = useState('');
  const [ocrDirection, setOcrDirection] = useState<'horizontal' | 'vertical' | 'rtl'>('horizontal');
  const [ocrProgress, setOcrProgress] = useState<string | null>(null);
  const [ocrPreview, setOcrPreview] = useState<Array<{ page: number; text: string }>>([]);
  const ocrControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let cancelled = false;
    void findDeviceComics(profileId)
      .then((found) => {
        if (!cancelled) setComics(found.manifests);
      })
      .catch(() => {
        // Only the offered number depends on this. It is checked again before anything is saved.
      });
    return () => {
      cancelled = true;
    };
  }, [profileId]);

  const volume = typedVolume ?? (suggestedVolume ? String(suggestedVolume) : '');
  const markedGroups = method === 'plain' && !relink ? groupUploadPages(files, (file) => file.webkitRelativePath || file.name).groups : [];
  const hasChapterBatch = markedGroups.length > 1 || (method === 'processed' && Boolean(processed && processed.chapters.length > 1));
  const canPlaceChapter = !hasChapterBatch && (method !== 'processed' || groupableArchive);
  const existingChapters = comics.get(folderFor(comics, title, method === 'processed' ? processed?.slug : ''))?.chapters ?? [];
  const freeChapter = nextChapterNumber(existingChapters.filter((item) => chapterVolume(item.chapter_id) === validVolume(volume)));
  const chapter = typedChapter ?? String(suggestedChapter ?? freeChapter);
  const form = `${method}|${title}|${chapter}|${volume}|${processed?.slug ?? ''}|${mokuro?.fileName ?? ''}`;

  const showQuota = (quota: CloudQuotaStatus) =>
    setRemaining(quota.isUnlimitedAdmin ? Infinity : quota.totalRemaining);

  useEffect(() => {
    if (!isSignedIn) {
      setRemaining(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      const res = await fetch(resolveApiUrl('/api/upload/quota'), { headers: await getFirebaseAuthHeaders() });
      if (!res.ok) return;
      const { quota } = (await res.json()) as { quota?: CloudQuotaStatus };
      if (cancelled) return;
      if (quota) showQuota(quota);
    })().catch(() => {
      // The server checks the allowance again when the comic is sent.
    });
    return () => {
      cancelled = true;
    };
  }, [isSignedIn]);

  const loadMokuro = (entries: ComicFileEntry[], jsonText: string, fileName: string) => {
    const imagePaths = entries.filter((entry) => isPageImage(entry.path)).map((entry) => entry.path);
    const parsed = readMokuroJson(jsonText, imagePaths);
    const data = JSON.parse(jsonText) as unknown;
    setMokuro({ data, entries, preview: parsed.preview, fileName, volume: parsed.meta.volume });
    setTitle(parsed.meta.title || parsed.meta.volume || fileName.replace(/\.mokuro$/i, ''));
  };

  const pickProcessed = async (file: File, mokuroFile?: File) => {
    setProcessed(null);
    setMokuro(null);
    setFiles([]);
    setBusy(true);
    try {
      const entries = await unzipComic(file);
      const embeddedMokuro = entries.find((entry) => /\.mokuro$/i.test(entry.path));
      const hasProcessedData = entries.some(({ path }) => /(?:^|\/)(?:manifest|data)\.json$/i.test(path));
      if (mokuroFile || (embeddedMokuro && !hasProcessedData)) {
        setMethod('mokuro');
        loadMokuro(
          entries,
          mokuroFile ? await mokuroFile.text() : new TextDecoder().decode(embeddedMokuro!.bytes),
          mokuroFile?.name ?? embeddedMokuro!.path
        );
        return;
      }
      const grouping = suggestComicGrouping([file.name]);
      const titleFromFilename = grouping.title || file.name.replace(/\.(?:epub|cbz|zip)$/i, '').replace(/[-_]+/g, ' ');
      const comic = /\.epub$/i.test(file.name) || entries.some(({ path }) => /^META-INF\/container\.xml$/i.test(path))
        ? readEpubComic(entries, titleFromFilename)
        : /\.cbz$/i.test(file.name)
          ? readCbzComic(entries, titleFromFilename)
          : hasProcessedData
            ? readProcessedComic(entries)
            : readImageZipComic(entries, titleFromFilename);
      const placeSingle = !hasProcessedData && comic.chapters.length === 1;
      setGroupableArchive(placeSingle);
      setSuggestedChapter(placeSingle ? grouping.chapter : undefined);
      setSuggestedVolume(placeSingle ? grouping.volume : undefined);
      setProcessed(comic);
      if (autoTitleRef.current) setTitle(comic.title);
      if (autoAuthorRef.current) setAuthor(comic.author || grouping.author);
    } catch (err) {
      setProcessed(null);
      setTitle('');
      setAuthor('');
      autoTitleRef.current = true;
      autoAuthorRef.current = true;
      setError(err instanceof Error ? err.message : t('The comic file could not be opened.'));
    } finally {
      setOcrProgress(null);
      setBusy(false);
    }
  };

  /** Reads a .mokuro file with its page images, or one ZIP or CBZ that holds both, and previews the mapping. */
  const pickMokuro = async (picked: File[]) => {
    setMokuro(null);
    setBusy(true);
    setError(null);
    try {
      const archives = picked.filter((f) => /\.(zip|cbz)$/i.test(f.name));
      let entries: ComicFileEntry[];
      let jsonText: string;
      let fileName: string;
      if (archives.length > 0) {
        if (picked.length > 1) {
          setError(t('Pick one ZIP or CBZ, or one .mokuro file with its page images.'));
          return;
        }
        const unzipped = await unzipComic(archives[0]);
        const mokuroEntry = unzipped.find((entry) => /\.mokuro$/i.test(entry.path));
        if (!mokuroEntry) {
          setError(t('This archive has no .mokuro file inside.'));
          return;
        }
        entries = unzipped;
        jsonText = new TextDecoder().decode(mokuroEntry.bytes);
        fileName = mokuroEntry.path;
      } else {
        const mokuroFiles = picked.filter((f) => /\.mokuro$/i.test(f.name));
        const imageFiles = picked.filter((f) => isPageImage(f.name));
        if (mokuroFiles.length !== 1) {
          setError(t('Pick one .mokuro file with its page images.'));
          return;
        }
        if (mokuroFiles.length + imageFiles.length !== picked.length) {
          setError(t('Pick one .mokuro file with PNG, JPG or WebP page images, or one ZIP or CBZ.'));
          return;
        }
        entries = await Promise.all(
          imageFiles.map(async (file) => ({
            path: file.name,
            bytes: new Uint8Array(await file.arrayBuffer()) as Uint8Array<ArrayBuffer>,
          }))
        );
        jsonText = await mokuroFiles[0].text();
        fileName = mokuroFiles[0].name;
      }
      loadMokuro(entries, jsonText, fileName);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('The comic file could not be opened.'));
    } finally {
      setBusy(false);
    }
  };

  const pickFiles = (list: FileList | File[] | null, reading = method) => {
    setError(null);
    if (!list || list.length === 0) return;
    if (relink) {
      const picked = Array.from(list);
      const blocked = picked.some((file) => /\.(pdf|zip|cbz|epub|mokuro)$/i.test(file.name));
      const images = picked.filter((file) => isPageImage(file.name));
      if (blocked || images.length === 0) {
        setFiles([]);
        setError(t('Pick one PDF, or one or more PNG, JPG or WebP page images.'));
        return;
      }
      setPdfNote(false);
      setFiles(sortPages(images));
      return;
    }
    if (reading === 'mokuro') {
      void pickMokuro(Array.from(list));
      return;
    }
    const picked = Array.from(list);
    const archives = picked.filter((file) => /\.(zip|cbz|epub)$/i.test(file.name));
    const mokuroFiles = picked.filter((file) => /\.mokuro$/i.test(file.name));
    const archive = archives[0];
    const mokuro = mokuroFiles[0];
    if (mokuroFiles.length > 0 && archives.length === 0) {
      void pickMokuro(picked);
      return;
    }
    if (archive || mokuro) {
      if (archives.length > 1 || mokuroFiles.length > 1 || !archive || picked.length !== archives.length + mokuroFiles.length) {
        setFiles([]);
        setProcessed(null);
        setTitle('');
        setAuthor('');
        setError(t('Choose one EPUB, ZIP, or CBZ file, optionally with its matching Mokuro file.'));
        return;
      }
      setMethod('processed');
      void pickProcessed(archive, mokuro);
      return;
    }
    const pdfs = picked.filter((f) => /\.pdf$/i.test(f.name));
    const images = picked.filter((f) => isPageImage(f.name));
    if (pdfs.length > 0 ? pdfs.length > 1 || images.length > 0 : images.length === 0) {
      setError(t('Pick one PDF, or one or more PNG, JPG or WebP page images.'));
      return;
    }
    // Only AI reading can open a PDF. Nothing is sent before the reader presses Add comic.
    setPdfNote(pdfs.length > 0);
    if (pdfs.length > 0) setMethod('ai');
    else if (reading === 'processed') setMethod('plain');
    else if (method === 'plain' && !methodChosenRef.current) setMethod('local-ocr');
    const selected = pdfs.length > 0 ? pdfs : sortPages(images);
    const replacingPdf = files.some((file) => /\.pdf$/i.test(file.name));
    if (pdfs.length === 0 && replacingPdf) setMethod('plain');
    setFiles(selected);
    if (selected.length > 0) {
      const suggestion = suggestComicGrouping(selected.map((file) => file.webkitRelativePath || file.name));
      if (autoTitleRef.current && suggestion.title) setTitle(suggestion.title);
      if (autoAuthorRef.current && suggestion.author) setAuthor(suggestion.author);
      setSuggestedChapter(suggestion.chapter);
      setSuggestedVolume(suggestion.volume);
    }
  };

  const episode = tonariEpisode(link);
  const openLink = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || !link.trim()) return;
    if (episode) {
      if (!isSignedIn) return onSignIn();
      setBusy(true);
      setError(null);
      try {
        await onReadFromLink(episode, '');
      } catch (err) {
        setError(err instanceof Error ? err.message : t('This link could not be opened.'));
      } finally {
        setBusy(false);
      }
      return;
    }
    setError(null);
    setBusy(true);
    setDownloading(true);
    const details = event.currentTarget.closest('details');
    try {
      const file = await downloadComic(link);
      setFiles([]);
      setProcessed(null);
      setMokuro(null);
      setConflict(null);
      setPdfNote(false);
      setLink('');
      if (details) details.open = false;
      if (method === 'processed') {
        setTitle('');
        setAuthor('');
      }
      if (file.type === 'application/zip' || /\.(zip|cbz|epub)$/i.test(file.name)) {
        setMethod('processed');
        await pickProcessed(file);
      } else {
        const reading = method === 'processed' ? 'plain' : method;
        setMethod(reading);
        pickFiles([file], reading);
      }
    } catch (err) {
      setError(err instanceof RangeError
        ? t('This comic file is too large. Split it into files with fewer chapters.')
        : t('Cannot open this link. Check that it goes straight to a file and the host allows downloads from other apps.'));
    } finally {
      setDownloading(false);
      setBusy(false);
    }
  };

  /** Asks the server to read the pages, unless it did so before and only saving them failed. */
  const readWithAi = async (meta: ComicMeta, id: string) => {
    const made = loadUnsavedConversions(profileId).find((c) => c.id === id);
    if (made) return made;
    const total = files.reduce((sum, f) => sum + f.size, 0);
    if (files.length > MAX_CLOUD_UPLOAD_PAGES) {
      throw new Error(t('AI reading takes up to {count} pages at a time.', { count: MAX_CLOUD_UPLOAD_PAGES }));
    }
    if (total > MAX_TOTAL_BYTES) {
      throw new Error('AI reading takes up to 30 MB at a time. Add fewer pages.');
    }
    const form = new FormData();
    // Kept apart from website uploads with the same title, because this copy is deleted below.
    form.append('seriesSlug', `app-${meta.slug}`.slice(0, 60).replace(/-+$/, ''));
    form.append('englishTitle', meta.title);
    form.append('originalAuthor', meta.author);
    form.append('chapterNumber', String(meta.chapterNumber));
    if (meta.volume) form.append('volume', String(meta.volume));
    form.append('chapterTitle', `Chapter ${meta.chapterNumber}`);
    form.append('language', readerLanguage);
    form.append('deferTranslation', 'true');
    for (const file of files) form.append('files', file, file.name);
    const headers = { ...(await getFirebaseAuthHeaders()), ...ownKeyHeaders() };
    const res = await watchConversion('upload', { ownKey: Object.keys(ownKeyHeaders()).length > 0 }, () =>
      fetch(resolveApiUrl('/api/upload/cloud-ocr'), { method: 'POST', headers, body: form })
    );
    const payload = (await res.json()) as {
      chapters?: ChapterData[];
      manifestUrl?: string;
      error?: string;
      code?: string;
    };
    if (!res.ok || !payload.chapters?.[0]) {
      throw new Error(
        res.status === 402
          ? 'You have no AI conversions left. You can still add page images without AI.'
          : payload.error || 'The comic could not be converted.'
      );
    }
    const conversion = { id, chapter: payload.chapters[0], manifestUrl: payload.manifestUrl ?? '' };
    keepUnsavedConversion(profileId, conversion);
    return conversion;
  };

  const convert = async (meta: ComicMeta): Promise<SavedComic> => {
    const id = conversionId(files);
    const { chapter: read, manifestUrl } = await readWithAi(meta, id);
    let saved: SavedComic;
    try {
      const name = `Chapter ${meta.chapterNumber}`;
      saved = await saveConvertedComic(profileId, meta, {
        ...read,
        // The reader may have changed the number since the pages were read
        chapter_id: chapterIdFor(meta.chapterNumber, meta.volume),
        chapter_number: meta.chapterNumber,
        title: name,
        title_kana: name,
      });
    } catch (err) {
      console.error('The converted comic was not saved:', err);
      if (err instanceof PagesGoneError) {
        forgetUnsavedConversion(profileId, id);
        throw new Error('The finished pages are no longer on the server. Add the comic again to read them again.');
      }
      throw new Error(
        'AI has read the pages, but they could not be saved on this phone. Check your connection and free space, then try again with the same files. It will not use another conversion.'
      );
    }
    forgetUnsavedConversion(profileId, id);
    // The comic lives on this device now. If this fails, deleting the account still removes the server copy.
    if (!loadUnsavedConversions(profileId).some((c) => c.manifestUrl === manifestUrl)) {
      await deleteUploadedComicFiles(manifestUrl).catch(() => {});
    }
    return saved;
  };

  const convertLocally = async (meta: ComicMeta): Promise<SavedComic> => {
    if (!ocrLanguage) throw new Error(t('Choose the language printed on the pages.'));
    if (!supportsNativeLocalOcr(ocrLanguage)) {
      throw new Error(t('Local OCR for this language is not available on this device.'));
    }
    const pages = files.filter((file) => isPageImage(file.name));
    if (pages.length === 0 || pages.length !== files.length) {
      throw new Error(t('Local OCR works with PNG, JPG or WebP page images.'));
    }
    const recognized = [];
    const controller = new AbortController();
    ocrControllerRef.current = controller;
    setOcrPreview([]);
    for (const [index, file] of pages.entries()) {
      if (controller.signal.aborted) throw new DOMException('OCR cancelled.', 'AbortError');
      setOcrProgress(t('Reading page {done} of {total} on this device.', { done: index + 1, total: pages.length }));
      const page = await recognizeNativeLocalPage(file, ocrLanguage);
      if (controller.signal.aborted) throw new DOMException('OCR cancelled.', 'AbortError');
      recognized.push(page);
      setOcrPreview((current) => [...current, { page: index + 1, text: page.text }]);
    }
    const built = buildLocalOcrChapter(pages, recognized, {
      language: ocrLanguage,
      direction: ocrDirection,
      number: meta.chapterNumber,
      title: `Chapter ${meta.chapterNumber}`,
    });
    setOcrProgress(null);
    const images = new Map<string, Uint8Array<ArrayBuffer>>();
    for (const [index, file] of pages.entries()) {
      images.set(built.imagePaths[index], new Uint8Array(await file.arrayBuffer()) as Uint8Array<ArrayBuffer>);
    }
    return saveProcessedComic(profileId, meta, {
      slug: meta.slug,
      title: meta.title,
      author: meta.author,
      sourceUrl: '',
      chapters: [{ ...built.chapter, chapter_id: chapterIdFor(meta.chapterNumber) }],
      images,
    });
  };

  const add = async (choice: { replace?: boolean; chapterNumber?: number } = {}) => {
    if (method === 'ai' && !isSignedIn) return;
    setError(null);
    setConflict(null);
    const cleanTitle = title.trim().slice(0, 160);
    const chapterNumber = choice.chapterNumber ?? Number(chapter);
    if (method === 'mokuro' && !mokuro) return setError(t('Choose the comic file first.'));
    if (method === 'mokuro' && !mokuro!.preview.importable) {
      return setError(t('Fix the missing or duplicate pages before adding this comic.'));
    }
    if (method === 'processed' ? !processed : method === 'mokuro' ? false : files.length === 0) {
      return setError(method === 'processed' ? t('Choose the comic file first.') : t('Choose the pages first.'));
    }
    if (!cleanTitle) return setError(t('Enter a title.'));
    if (method === 'ai' && groupUploadPages(files, (file) => file.webkitRelativePath || file.name).hasMixedChapters) {
      return setError(t('The selected pages may belong to different chapters. Choose pages for one chapter at a time when using AI.'));
    }
    if (canPlaceChapter && (!Number.isInteger(chapterNumber) || chapterNumber < 1 || chapterNumber > 9999)) {
      return setError(t('Enter a chapter number from 1 to 9999.'));
    }
    const volumeNumber = canPlaceChapter ? validVolume(volume) : undefined;
    if (canPlaceChapter && volume.trim() && !volumeNumber) return setError(t('Enter a volume number from 1 to 9999.'));
    if ((method === 'plain' || method === 'ai') && hasPossibleDuplicateFiles(files) && confirmedFiles.current !== files) {
      confirmedFiles.current = files;
      return setError(t('Some selected files may be duplicates. Submit again to keep them all.'));
    }
    setBusy(true);
    try {
      const { manifests } = await findDeviceComics(profileId);
      setComics(manifests);
      const meta: ComicMeta = {
        slug: folderFor(manifests, cleanTitle, method === 'processed' ? processed?.slug : ''),
        title: cleanTitle,
        author: author.trim().slice(0, 160),
        chapterNumber,
        volume: volumeNumber,
        sourceUrl: method === 'processed' ? processed?.sourceUrl : undefined,
      };
      const groupedPages = markedGroups.length > 1
        ? readCbzComic(await Promise.all(files.map(async (file) => ({
            path: file.webkitRelativePath || file.name,
            bytes: new Uint8Array(await file.arrayBuffer()),
          }))), cleanTitle)
        : null;
      const chosenComic = method === 'processed' && processed && groupableArchive
        ? { ...processed, chapters: [placeUploadedChapter(processed.chapters[0], chapterNumber, volumeNumber)] }
        : method === 'processed' ? processed : groupedPages;
      const adding = chosenComic ? chosenComic.chapters.map((c) => c.chapter_id) : [chapterIdFor(chapterNumber, volumeNumber)];
      const taken = (manifests.get(meta.slug)?.chapters ?? []).filter((c) => adding.includes(c.chapter_id));
      if (taken.length > 0 && !choice.replace) {
        setConflict({ form, chapters: taken.map((c) => c.chapter_number) });
        return;
      }
      const saved = chosenComic
          ? await saveProcessedComic(profileId, meta, chosenComic)
          : method === 'mokuro' && mokuro
          ? await saveProcessedComic(
              profileId,
              meta,
              mokuroToProcessedComic(mokuro.data, mokuro.entries, {
                chapterNumber,
                chapterId: chapterIdFor(chapterNumber, volumeNumber),
                chapterTitle: mokuro.volume || `Chapter ${chapterNumber}`,
                title: cleanTitle,
                slug: meta.slug,
                author: meta.author,
              }).comic
            )
          : method === 'ai'
          ? await convert(meta)
          : method === 'local-ocr'
          ? await convertLocally(meta)
          : await savePlainComic(profileId, meta, files);
      await onSaved(
        { ...saved, replaceAccountChapters: choice.replace },
        !relink && method !== 'local-ocr' && (method !== 'plain' || uploadPlainToAccount)
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : t('The comic could not be added.'));
    } finally {
      ocrControllerRef.current = null;
      setOcrProgress(null);
      setBusy(false);
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void add();
  };

  const needsSignIn = method === 'ai' && !isSignedIn;
  const hasOwnKey = useOwnKey('gemini') !== '';
  const noneLeft =
    method === 'ai' &&
    remaining !== null &&
    remaining <= 0 &&
    !hasOwnKey &&
    // Pages that were read but not saved need no other conversion
    loadUnsavedConversions(profileId).length === 0;

  return (
    <Sheet bar form label={t('Add a comic')} testId="add-comic" busy={busy} onClose={onClose}>
      {!relink && <details className="mb-5">
        <summary className="cursor-pointer text-lg font-bold py-3">
          <Link aria-hidden="true" className="inline me-2" />
          {t('Add from a link')}
        </summary>
        <form onSubmit={openLink} className="space-y-3">
          <label className="block space-y-2">
            <span className="block">{t('Paste a free episode link from {publisher}. Sign in to read it with AI. This uses a conversion.', { publisher: 'Tonari no Young Jump' })}</span>
            <span className="block">{t('Paste a direct HTTPS link to a PDF, page image, EPUB, ZIP, or CBZ file (up to 30 MB).')}</span>
            <input
              type="url"
              dir="ltr"
              autoComplete="off"
              placeholder="https://…"
              value={link}
              onChange={(event) => setLink(event.target.value)}
              disabled={busy}
              className="w-full min-h-[52px] px-4 rounded-xl border text-base"
              style={fieldStyle}
            />
          </label>
          <button disabled={busy || !link.trim()} className="button button-main w-full min-h-[52px]">
            {episode && !isSignedIn ? t('Sign in with Google')
              : downloading ? t('Downloading…') : busy ? t('Opening link...') : t('Read this link')}
          </button>
        </form>
      </details>}
      <form onSubmit={submit} className="space-y-5">
        {relink && (
          <p role="status" className="text-sm" style={{ color: 'var(--reader-text-muted)' }}>
            {t('Choose the missing chapter pages again in the same order as before. They will be saved on this device.')}
          </p>
        )}
        {isSignedIn && method === 'plain' && !relink && (
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              checked={uploadPlainToAccount}
              onChange={(event) => setUploadPlainToAccount(event.target.checked)}
              className="mt-1 w-5 h-5 shrink-0"
            />
            <span>{t('Save a copy to my account so this comic is available on my other devices.')}</span>
          </label>
        )}
        {!relink && <fieldset className="space-y-2.5" disabled={busy}>
          <legend className="sr-only">{t('How do you want to read it?')}</legend>
          {(
            [
              {
                id: 'plain',
                label: t('Show the pages'),
                detail: t('Free and offline.'),
              },
              {
                id: 'ai',
                label: t('Enhanced AI'),
                detail: t('Finds the words and translates them into this language: {language}. The pages go to KanaPanel and Google Gemini.', { language: menuLanguageName(readerLanguage) }),
              },
              {
                id: 'local-ocr',
                label: t('Offline'),
                detail: t('Reads text on this device. Page images are not sent to AI and no conversion credits are used.'),
              },
              {
                id: 'mokuro',
                label: t('Mokuro file'),
                detail: t('A .mokuro file with its page images, or a ZIP or CBZ with both. Free and offline.'),
              },
              {
                id: 'processed',
                label: t('Processed comic'),
                detail: t('An EPUB, CBZ, ZIP, Mokuro, or processed comic. Free and offline.'),
              },
            ] as const
          ).map((option) => (
            <label
              key={option.id}
              className="flex items-start gap-3 rounded-xl border-2 p-3.5 cursor-pointer"
              style={{
                borderColor: method === option.id ? 'var(--reader-accent)' : 'var(--reader-border)',
                backgroundColor: 'var(--reader-surface)',
              }}
            >
              <input
                type="radio"
                name="method"
                checked={method === option.id}
                onChange={() => {
                  methodChosenRef.current = true;
                  setMethod(option.id);
                  setFiles([]);
                  setProcessed(null);
                  setMokuro(null);
                  setError(null);
                  setPdfNote(false);
                }}
                className="mt-1 w-6 h-6 shrink-0"
              />
              <span>
                <span className="block text-base font-bold">{option.label}</span>
                <span className="block text-sm mt-0.5" style={{ color: 'var(--reader-text-muted)' }}>
                  {option.detail}
                </span>
              </span>
            </label>
          ))}
          {pdfNote && (
            <p ref={showMessage} role="status" className="text-base font-bold">
              {t('A PDF needs AI, so “Read with AI” is now chosen.')}
            </p>
          )}
          {method === 'local-ocr' && (
            <div className="space-y-3 rounded-xl border p-3.5" style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                {t('Choose page images. Recognition and saving stay on this device. Select the text language and reading direction for better results.')}
              </p>
              <label className="block space-y-1.5">
                <span className="block text-sm font-bold">{t('Text language')}</span>
                <select value={ocrLanguage} onChange={(event) => setOcrLanguage(event.target.value)} disabled={busy} className="w-full min-h-[48px] px-3 rounded-xl border text-base" style={fieldStyle}>
                  <option value="">{t('Choose a language')}</option><option value="ja">{t('Japanese')}</option><option value="en">{t('English')}</option><option value="zh">{t('Chinese')}</option><option value="zh-hant">{t('Traditional Chinese')}</option><option value="ko">{t('Korean')}</option><option value="th">{t('Thai')}</option><option value="ar">{t('Arabic')}</option><option value="es">{t('Spanish')}</option><option value="fr">{t('French')}</option><option value="de">{t('German')}</option><option value="it">{t('Italian')}</option><option value="pt">{t('Portuguese')}</option><option value="ru">{t('Russian')}</option><option value="vi">{t('Vietnamese')}</option><option value="hi">{t('Hindi')}</option>
                </select>
              </label>
              <label className="block space-y-1.5">
                <span className="block text-sm font-bold">{t('Reading direction')}</span>
                <select value={ocrDirection} onChange={(event) => setOcrDirection(event.target.value as typeof ocrDirection)} disabled={busy} className="w-full min-h-[48px] px-3 rounded-xl border text-base" style={fieldStyle}>
                  <option value="horizontal">{t('Horizontal')}</option><option value="vertical">{t('Vertical, right to left')}</option><option value="rtl">{t('Horizontal, right to left')}</option>
                </select>
              </label>
            </div>
          )}
          {method === 'local-ocr' && ocrPreview.length > 0 && (
            <section aria-live="polite" aria-label={t('Recognized pages')} className="max-h-64 overflow-auto rounded-xl border p-3 space-y-3" style={fieldStyle}>
              {ocrPreview.map((page) => <article key={page.page} className="space-y-1"><h3 className="font-bold">{t('Page {pageNumber}', { pageNumber: page.page })}</h3><p className="text-sm whitespace-pre-wrap">{page.text || t('No text was recognized on this page.')}</p></article>)}
            </section>
          )}
          {method === 'ai' && !hasOwnKey && remaining !== null && Number.isFinite(remaining) && (
            <p role="status" className="text-base font-bold">{t('AI conversions left: {remaining}', { remaining })}
            </p>
          )}
        </fieldset>}

          <>
            <input
              ref={inputRef}
              type="file"
              multiple
              // Listing PDF opens the file browser on Android. An image-only list opens the photo picker,
              // which hides downloads and replaces the file names that set the page order.
              accept={
                '.pdf,.png,.jpg,.jpeg,.webp,.epub,.zip,.cbz,.mokuro,application/pdf,image/png,image/jpeg,image/webp,application/epub+zip,application/zip,application/x-zip-compressed,application/octet-stream'
              }
              onChange={(e) => {
                pickFiles(e.target.files);
                e.target.value = ''; // Lets the same file be chosen again after an error.
              }}
              className="hidden"
              aria-label={method === 'mokuro' ? t('Mokuro file and page images') : t('Choose comic files')}
            />
            <button
              ref={files.length || processed || mokuro ? showMessage : undefined}
              type="button"
              disabled={busy}
              onClick={() => inputRef.current?.click()}
              className="w-full min-h-[52px] px-4 rounded-xl border-2 border-dashed font-bold text-base inline-flex items-center justify-center gap-2 disabled:opacity-50"
              style={fieldStyle}
            >
              <ImagePlus className="w-5 h-5" aria-hidden="true" />
              {method === 'mokuro'
                ? mokuro
                  ? plural(mokuro.preview.pages.length, '{count} Mokuro page found', '{count} Mokuro pages found')
                  : t('Choose a .mokuro file, a ZIP or CBZ, or its page images')
                : method === 'processed' && processed
                ? plural(processed.chapters.length, '{count} chapter found', '{count} chapters found')
                : method !== 'processed' && files.length > 0
                  ? plural(files.length, '{count} file chosen', '{count} files chosen')
                  : t('Choose comic files')}
            </button>
            {pdfNote && (
              <div ref={showMessage} role="status" className="space-y-1 text-base">
                <p className="font-bold">{t('A PDF needs AI, so “Read with AI” is now chosen.')}</p>
                <p className="text-sm" style={{ color: 'var(--reader-text-muted)' }}>
                  {t('Finds the words and translates them into this language: {language}. The pages go to KanaPanel and Google Gemini.', { language: menuLanguageName(readerLanguage) })}
                </p>
              </div>
            )}
            {method === 'mokuro' && mokuro && (
              <div ref={showMessage} data-testid="mokuro-preview" className="rounded-xl border p-3 space-y-2 text-sm" style={fieldStyle}>
                <p className="font-bold">
                  {plural(mokuro.preview.matched, '{count} page image matched', '{count} page images matched')}
                </p>
                <ul className="space-y-1" aria-label={t('Page mapping')}>
                  {mokuro.preview.pages.map((page) => (
                    <li key={`${page.index}:${page.imgPath}`}>
                      {t('Page {pageNumber}', { pageNumber: page.index })}: {page.imgPath} → {page.image ?? t('missing')} ({pageStatus(page.status)})
                    </li>
                  ))}
                </ul>
                {mokuro.preview.missing.length > 0 && (
                  <p role="alert" className="font-bold">
                    {t('Missing pages')}: {mokuro.preview.missing.join(', ')}
                  </p>
                )}
                {mokuro.preview.duplicate.length > 0 && (
                  <p role="alert" className="font-bold">
                    {t('Duplicate pages')}: {mokuro.preview.duplicate.join(', ')}
                  </p>
                )}
                {mokuro.preview.mismatched.length > 0 && (
                  <p>
                    {t('Mismatched pages')}: {mokuro.preview.mismatched.join(', ')}
                  </p>
                )}
                {!mokuro.preview.importable && (
                  <p role="alert" className="font-bold">{t('Fix the missing or duplicate pages before adding this comic.')}</p>
                )}
              </div>
            )}

            <label className="block space-y-1.5">
              <span className="text-base font-bold">{t('Title')}</span>
              <input
                value={title}
                readOnly={Boolean(relink)}
                onChange={(e) => {
                  autoTitleRef.current = false;
                  setTitle(e.target.value);
                }}
                disabled={busy}
                className="w-full min-h-[52px] px-4 rounded-xl border text-base"
                style={fieldStyle}
              />
            </label>
            {hasChapterBatch && (
              <p role="status" className="text-sm">
                {t('To change chapter or volume numbers, choose the pages for one chapter at a time.')}
              </p>
            )}
            <div className={canPlaceChapter ? 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,14ch),1fr))] gap-3' : ''}>
              <label className="block space-y-1.5">
                <span className="text-base font-bold">{t('Author (optional)')}</span>
                <input
                  value={author}
                  onChange={(e) => {
                    autoAuthorRef.current = false;
                    setAuthor(e.target.value);
                  }}
                  disabled={busy}
                  className="w-full min-h-[52px] px-4 rounded-xl border text-base"
                  style={fieldStyle}
                />
              </label>
              {canPlaceChapter && (
                <label className="block space-y-1.5">
                  <span className="text-base font-bold">{t('Chapter')}</span>
                  <input
                    value={chapter}
                    readOnly={Boolean(relink)}
                    onChange={(e) => setChapter(e.target.value)}
                    inputMode="numeric"
                    disabled={busy}
                    className="w-full min-h-[52px] px-4 rounded-xl border text-base"
                    style={fieldStyle}
                  />
                </label>
              )}
              {canPlaceChapter && (
                <label className="block space-y-1.5">
                  <span className="text-base font-bold">{t('Volume (optional)')}</span>
                  <input value={volume} readOnly={Boolean(relink)} onChange={(e) => setVolume(e.target.value)}
                    inputMode="numeric" disabled={busy} className="w-full min-h-[52px] px-4 rounded-xl border text-base"
                    style={fieldStyle} />
                </label>
              )}
            </div>
            <p className="text-sm" style={{ color: 'var(--reader-text-muted)' }}>
              {t('Only add comics you own or have permission to use.')}
            </p>
            {needsSignIn ? (
              <button type="button" onClick={onSignIn} className="button button-main w-full min-h-[52px]">
                <LogIn aria-hidden="true" />
                {t('Sign in with Google')}
              </button>
            ) : (
              <button
                type="submit"
                disabled={busy || noneLeft || (method === 'mokuro' && !mokuro?.preview.importable)}
                className="button button-main w-full min-h-[52px]"
              >
                {downloading ? t('Downloading…') : busy ? (method === 'local-ocr' ? ocrProgress || t('Reading pages on this device...') : method === 'ai' ? t('Reading the pages. This can take a minute...') : t('Saving...')) : t('Add comic')}
              </button>
            )}
            {busy && method === 'local-ocr' && <button type="button" className="button w-full min-h-[48px]" onClick={() => ocrControllerRef.current?.abort()}>{t('Cancel local OCR')}</button>}
          </>

        {noneLeft && (
          <div role="status" data-testid="none-left" className="space-y-3 text-base font-bold">
            <p>
              {t('You have used your free AI conversions. We are not trying to make money, but we pay for the AI and the server each time a comic is converted. You can still add page images without AI.')}
            </p>
            {MAY_NAME_WEBSITE && (
              <p>{t('You can buy more on our website, {website}, and use them here with the same account.', { website: 'kanapanel.com' })}</p>
            )}
          </div>
        )}
        {conflict?.form === form && !busy && (
          <div ref={showMessage} role="alert" className="space-y-3 text-base font-bold">
            <p>
              {conflict.chapters.length === 1
                ? t('This comic already has chapter {chapterNumber}.', { chapterNumber: conflict.chapters[0] })
                : t('This comic already has some of these chapters: {count}', { count: conflict.chapters.length })}
            </p>
            {canPlaceChapter && !relink && (
              <button
                type="button"
                onClick={() => void add({ chapterNumber: freeChapter })}
                className="w-full min-h-[52px] px-4 rounded-xl border-2"
                style={fieldStyle}
              >
                {t('Add as chapter {chapterNumber}', { chapterNumber: freeChapter })}
              </button>
            )}
            <button
              type="button"
              onClick={() => void add({ replace: true })}
              className="w-full min-h-[52px] px-4 rounded-xl border-2"
              style={fieldStyle}
            >
              {conflict.chapters.length === 1 ? t('Replace chapter {chapterNumber}', { chapterNumber: conflict.chapters[0] }) : t('Replace these chapters')}
            </button>
          </div>
        )}
        {error && (
          <p key={error} ref={showMessage} role="alert" className="text-base font-bold">
            {t(error)}
          </p>
        )}
      </form>
    </Sheet>
  );
};
