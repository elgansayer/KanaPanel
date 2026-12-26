import React, { useEffect, useRef, useState } from 'react';
import { ImagePlus, LogIn, X } from 'lucide-react';
import { getFirebaseAuthHeaders } from '../firebase';
import type { ChapterData } from '../types/reader';
import { MAX_CLOUD_UPLOAD_PAGES } from '../utils/pdfUploadHelper';
import { readProcessedComic, unzipComic, type ProcessedComic } from '../utils/processedComic';
import { deleteUploadedComicFiles } from '../utils/uploadedFiles';
import { resolveApiUrl } from '../utils/profileStorage';
import { ownKeyHeaders, useOwnKey } from '../utils/ownKeys';
import { comicSlug, comicTitleKey } from '../utils/readerState';
import { chapterIdFor, isPageImage, nextChapterNumber, sortPages, type ComicManifest, type ComicMeta } from './comicImport';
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

type Method = 'ai' | 'plain' | 'processed';

interface AddComicModalProps {
  initialMethod: Method;
  profileId: string;
  isSignedIn: boolean;
  onSignIn: () => void;
  onSaved: (comic: SavedComic) => void;
  onClose: () => void;
}

const MAX_TOTAL_BYTES = 30 * 1024 * 1024; // Cloud Run rejects request bodies over 32 MB.

const fieldStyle: React.CSSProperties = {
  backgroundColor: 'var(--reader-surface)',
  borderColor: 'var(--reader-text-muted)',
  color: 'var(--reader-text)',
};

type DeviceComics = Map<string, ComicManifest>;

/** The folder a comic belongs in. Comics added by older versions keep the folder they have. */
function folderFor(comics: DeviceComics, title: string, fileSlug = ''): string {
  if (fileSlug) return comicSlug(fileSlug); // The file's own slug, so adding a newer file updates the same comic
  const key = comicTitleKey(title);
  for (const [slug, comic] of comics) if (comicTitleKey(comic.series_title) === key) return slug;
  return comicSlug(title);
}

/** The form is taller than a phone screen, so bring a new error to the reader. */
const showError = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'center' });

export const AddComicModal: React.FC<AddComicModalProps> = ({
  initialMethod,
  profileId,
  isSignedIn,
  onSignIn,
  onSaved,
  onClose,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [method, setMethod] = useState<Method>(initialMethod);
  const [files, setFiles] = useState<File[]>([]);
  const [processed, setProcessed] = useState<ProcessedComic | null>(null);
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  /** Null until the reader types a number: then the next free one is used. */
  const [typedChapter, setChapter] = useState<string | null>(null);
  const [comics, setComics] = useState<DeviceComics>(() => new Map());
  /** Chapters that would be replaced, for the title and number that were in the form. */
  const [conflict, setConflict] = useState<{ form: string; chapters: number[] } | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busy, onClose]);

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

  const freeChapter = nextChapterNumber(
    comics.get(folderFor(comics, title, method === 'processed' ? processed?.slug : ''))?.chapters ?? []
  );
  const chapter = typedChapter ?? String(freeChapter);
  const form = `${method}|${title}|${chapter}|${processed?.slug ?? ''}`;

  useEffect(() => {
    if (!isSignedIn) {
      setRemaining(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      const res = await fetch(resolveApiUrl('/api/upload/quota'), { headers: await getFirebaseAuthHeaders() });
      if (!res.ok) return;
      const { quota } = (await res.json()) as {
        quota?: { totalRemaining: number; isUnlimitedAdmin?: boolean };
      };
      if (!cancelled && quota) setRemaining(quota.isUnlimitedAdmin ? Infinity : quota.totalRemaining);
    })().catch(() => {
      // The server checks the allowance again when the comic is sent.
    });
    return () => {
      cancelled = true;
    };
  }, [isSignedIn]);

  const pickProcessed = async (file: File) => {
    setProcessed(null);
    setBusy(true);
    try {
      const comic = readProcessedComic(await unzipComic(file));
      setProcessed(comic);
      setTitle(comic.title);
      setAuthor(comic.author);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The comic file could not be opened.');
    } finally {
      setBusy(false);
    }
  };

  const pickFiles = (list: FileList | null) => {
    setError(null);
    if (!list || list.length === 0) return;
    if (method === 'processed') {
      void pickProcessed(list[0]);
      return;
    }
    const picked = Array.from(list);
    const pdfs = picked.filter((f) => /\.pdf$/i.test(f.name));
    const images = picked.filter((f) => isPageImage(f.name));
    if (method === 'plain' && pdfs.length > 0) {
      setError('PDF files need AI reading. Choose "Read the text with AI", or pick page images.');
      return;
    }
    if (pdfs.length > 0 ? pdfs.length > 1 || images.length > 0 : images.length === 0) {
      setError('Pick one PDF, or one or more PNG, JPG or WebP page images.');
      return;
    }
    setFiles(pdfs.length > 0 ? pdfs : sortPages(images));
  };

  /** Asks the server to read the pages, unless it did so before and only saving them failed. */
  const readWithAi = async (meta: ComicMeta, id: string) => {
    const made = loadUnsavedConversions(profileId).find((c) => c.id === id);
    if (made) return made;
    const total = files.reduce((sum, f) => sum + f.size, 0);
    if (files.length > MAX_CLOUD_UPLOAD_PAGES) {
      throw new Error(`AI reading takes up to ${MAX_CLOUD_UPLOAD_PAGES} pages at a time.`);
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
    form.append('chapterTitle', `Chapter ${meta.chapterNumber}`);
    for (const file of files) form.append('files', file, file.name);
    const res = await fetch(resolveApiUrl('/api/upload/cloud-ocr'), {
      method: 'POST',
      headers: { ...(await getFirebaseAuthHeaders()), ...ownKeyHeaders() },
      body: form,
    });
    const payload = (await res.json()) as {
      chapters?: ChapterData[];
      manifestUrl?: string;
      error?: string;
      code?: string;
    };
    if (!res.ok || !payload.chapters?.[0]) {
      throw new Error(
        res.status === 402
          ? 'You have used your free AI conversions. You can still add page images without AI.'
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
        chapter_id: chapterIdFor(meta.chapterNumber),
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

  const add = async (choice: { replace?: boolean; chapterNumber?: number } = {}) => {
    setError(null);
    setConflict(null);
    const cleanTitle = title.trim().slice(0, 160);
    const chapterNumber = choice.chapterNumber ?? Number(chapter);
    if (method === 'processed' ? !processed : files.length === 0) {
      return setError(method === 'processed' ? 'Choose the comic file first.' : 'Choose the pages first.');
    }
    if (!cleanTitle) return setError('Enter a title.');
    if (method !== 'processed' && (!Number.isInteger(chapterNumber) || chapterNumber < 1 || chapterNumber > 9999)) {
      return setError('Enter a chapter number from 1 to 9999.');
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
        sourceUrl: method === 'processed' ? processed?.sourceUrl : undefined,
      };
      const adding = method === 'processed' ? processed!.chapters.map((c) => c.chapter_id) : [chapterIdFor(chapterNumber)];
      const taken = (manifests.get(meta.slug)?.chapters ?? []).filter((c) => adding.includes(c.chapter_id));
      if (taken.length > 0 && !choice.replace) {
        setConflict({ form, chapters: taken.map((c) => c.chapter_number) });
        return;
      }
      onSaved(
        method === 'processed' && processed
          ? await saveProcessedComic(profileId, meta, processed)
          : method === 'ai'
          ? await convert(meta)
          : await savePlainComic(profileId, meta, files)
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The comic could not be added.');
    } finally {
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
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-comic-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75"
    >
      <form
        onSubmit={submit}
        className="w-full sm:max-w-xl max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl border p-5 space-y-5"
        style={{
          backgroundColor: 'var(--reader-bg)',
          color: 'var(--reader-text)',
          borderColor: 'var(--reader-text-muted)',
          paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))',
        }}
      >
        <div className="flex items-center justify-between gap-4">
          <h2 id="add-comic-title" className="text-xl font-bold">
            Add a comic
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close"
            className="min-h-[48px] min-w-[48px] rounded-xl border flex items-center justify-center disabled:opacity-50"
            style={{ borderColor: 'var(--reader-text-muted)' }}
          >
            <X className="w-6 h-6" aria-hidden="true" />
          </button>
        </div>

        <fieldset className="space-y-2.5" disabled={busy}>
          <legend className="text-base font-bold mb-2">How do you want to read it?</legend>
          {(
            [
              {
                id: 'plain',
                label: 'Just show the pages',
                detail: 'Free, works offline. Images stay on this device.',
              },
              {
                id: 'ai',
                label: 'Read the text with AI',
                detail:
                  'Adds spaced kana and translation. Your pages are sent to the KanaPanel server and to Google Gemini. Needs Google sign-in; each account has a small free allowance.',
              },
              {
                id: 'processed',
                label: 'Add processed manga',
                detail:
                  'Free, works offline. Choose the .kanapanel.zip file made by the KanaPanel pipeline. It stays on this device.',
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
                  setMethod(option.id);
                  setFiles([]);
                  setProcessed(null);
                  setError(null);
                }}
                className="mt-1 w-5 h-5 shrink-0"
              />
              <span>
                <span className="block text-base font-bold">{option.label}</span>
                <span className="block text-sm mt-0.5" style={{ color: 'var(--reader-text-muted)' }}>
                  {option.detail}
                </span>
              </span>
            </label>
          ))}
          {method === 'ai' && !hasOwnKey && remaining !== null && Number.isFinite(remaining) && (
            <p role="status" className="text-sm font-bold">
              Free AI conversions left: {remaining}
            </p>
          )}
        </fieldset>

        {needsSignIn ? (
          <button
            type="button"
            onClick={onSignIn}
            className="w-full min-h-[52px] rounded-xl font-bold text-base inline-flex items-center justify-center gap-2"
            style={{ backgroundColor: 'var(--reader-accent)', color: 'var(--reader-accent-fg)' }}
          >
            <LogIn className="w-5 h-5" aria-hidden="true" />
            Sign in with Google
          </button>
        ) : (
          <>
            <input
              ref={inputRef}
              type="file"
              multiple={method !== 'processed'}
              // Listing PDF opens the file browser on Android. An image-only list opens the photo picker,
              // which hides downloads and replaces the file names that set the page order.
              accept={
                method === 'processed'
                  ? '.zip,application/zip,application/x-zip-compressed,application/octet-stream'
                  : 'application/pdf,image/png,image/jpeg,image/webp'
              }
              onChange={(e) => {
                pickFiles(e.target.files);
                e.target.value = ''; // Lets the same file be chosen again after an error.
              }}
              className="hidden"
              aria-label={method === 'processed' ? 'Processed comic file' : 'Comic pages'}
            />
            <button
              type="button"
              disabled={busy || noneLeft}
              onClick={() => inputRef.current?.click()}
              className="w-full min-h-[52px] px-4 rounded-xl border-2 border-dashed font-bold text-base inline-flex items-center justify-center gap-2 disabled:opacity-50"
              style={fieldStyle}
            >
              <ImagePlus className="w-5 h-5" aria-hidden="true" />
              {method === 'processed'
                ? processed
                  ? `${processed.chapters.length} chapter${processed.chapters.length === 1 ? '' : 's'} found`
                  : 'Choose a .kanapanel.zip file'
                : files.length === 0
                ? method === 'ai'
                  ? 'Choose a PDF or images'
                  : 'Choose page images'
                : `${files.length} file${files.length === 1 ? '' : 's'} chosen`}
            </button>

            <label className="block space-y-1.5">
              <span className="text-base font-bold">Title</span>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                disabled={busy}
                className="w-full min-h-[52px] px-4 rounded-xl border text-base"
                style={fieldStyle}
              />
            </label>
            <div className={method === 'processed' ? '' : 'grid grid-cols-[1fr_7rem] gap-3'}>
              <label className="block space-y-1.5">
                <span className="text-base font-bold">Author (optional)</span>
                <input
                  value={author}
                  onChange={(e) => setAuthor(e.target.value)}
                  disabled={busy}
                  className="w-full min-h-[52px] px-4 rounded-xl border text-base"
                  style={fieldStyle}
                />
              </label>
              {method !== 'processed' && (
                <label className="block space-y-1.5">
                  <span className="text-base font-bold">Chapter</span>
                  <input
                    value={chapter}
                    onChange={(e) => setChapter(e.target.value)}
                    inputMode="numeric"
                    disabled={busy}
                    className="w-full min-h-[52px] px-4 rounded-xl border text-base"
                    style={fieldStyle}
                  />
                </label>
              )}
            </div>
            <p className="text-sm" style={{ color: 'var(--reader-text-muted)' }}>
              Only add comics you own or have permission to use.
            </p>
            <button
              type="submit"
              disabled={busy || noneLeft}
              className="w-full min-h-[52px] rounded-xl font-bold text-base disabled:opacity-50"
              style={{ backgroundColor: 'var(--reader-accent)', color: 'var(--reader-accent-fg)' }}
            >
              {busy ? (method === 'ai' ? 'Reading the pages. This can take a minute...' : 'Saving...') : 'Add comic'}
            </button>
          </>
        )}

        {noneLeft && (
          <p role="status" className="text-base font-bold">
            You have used your free AI conversions. You can still add page images without AI.
          </p>
        )}
        {conflict?.form === form && !busy && (
          <div ref={showError} role="alert" className="space-y-3 text-base font-bold">
            <p>
              {conflict.chapters.length === 1
                ? `This comic already has chapter ${conflict.chapters[0]}.`
                : `This comic already has ${conflict.chapters.length} of these chapters.`}
            </p>
            {method !== 'processed' && (
              <button
                type="button"
                onClick={() => void add({ chapterNumber: freeChapter })}
                className="w-full min-h-[52px] px-4 rounded-xl border-2"
                style={fieldStyle}
              >
                Add as chapter {freeChapter}
              </button>
            )}
            <button
              type="button"
              onClick={() => void add({ replace: true })}
              className="w-full min-h-[52px] px-4 rounded-xl border-2"
              style={fieldStyle}
            >
              {conflict.chapters.length === 1 ? `Replace chapter ${conflict.chapters[0]}` : 'Replace these chapters'}
            </button>
          </div>
        )}
        {error && (
          <p key={error} ref={showError} role="alert" className="text-base font-bold">
            {error}
          </p>
        )}
      </form>
    </div>
  );
};
