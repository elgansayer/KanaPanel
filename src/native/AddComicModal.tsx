import React, { useEffect, useRef, useState } from 'react';
import { ImagePlus, LogIn } from 'lucide-react';
import { Sheet } from '../components/Sheet';
import { getFirebaseAuthHeaders } from '../firebase';
import type { ChapterData } from '../types/reader';
import { MAX_CLOUD_UPLOAD_PAGES } from '../utils/pdfUploadHelper';
import { readProcessedComic, unzipComic, type ProcessedComic } from '../utils/processedComic';
import { deleteUploadedComicFiles } from '../utils/uploadedFiles';
import { resolveApiUrl } from '../utils/profileStorage';
import { slugifySeriesName } from '../utils/readerState';
import { isPageImage, sortPages, type ComicMeta } from './comicImport';
import { savePlainComic, saveConvertedComic, saveProcessedComic, type SavedComic } from './comicStore';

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

/** The form is taller than a phone screen, so bring a new message to the reader. */
const showMessage = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'center' });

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
  const [chapter, setChapter] = useState('1');
  const [remaining, setRemaining] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pdfNote, setPdfNote] = useState(false);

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
    if (pdfs.length > 0 ? pdfs.length > 1 || images.length > 0 : images.length === 0) {
      setError('Pick one PDF, or one or more PNG, JPG or WebP page images.');
      return;
    }
    // Only AI reading can open a PDF. Nothing is sent before the reader presses Add comic.
    setPdfNote(method === 'plain' && pdfs.length > 0);
    if (pdfs.length > 0) setMethod('ai');
    setFiles(pdfs.length > 0 ? pdfs : sortPages(images));
  };

  const convert = async (meta: ComicMeta): Promise<SavedComic> => {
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
      headers: await getFirebaseAuthHeaders(),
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
    try {
      return await saveConvertedComic(profileId, meta, payload.chapters[0]);
    } finally {
      // The comic lives on this device. If this fails, deleting the account still removes the server copy.
      await deleteUploadedComicFiles(payload.manifestUrl ?? '').catch(() => {});
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanTitle = title.trim().slice(0, 160);
    const chapterNumber = Number(chapter);
    if (method === 'processed' ? !processed : files.length === 0) {
      return setError(method === 'processed' ? 'Choose the comic file first.' : 'Choose the pages first.');
    }
    if (!cleanTitle) return setError('Enter a title.');
    if (method !== 'processed' && (!Number.isInteger(chapterNumber) || chapterNumber < 1 || chapterNumber > 9999)) {
      return setError('Enter a chapter number from 1 to 9999.');
    }
    const meta: ComicMeta = {
      // The file's own slug, so adding a newer file updates the same comic.
      slug: slugifySeriesName((method === 'processed' && processed?.slug) || cleanTitle),
      title: cleanTitle,
      author: author.trim().slice(0, 160),
      chapterNumber,
      sourceUrl: method === 'processed' ? processed?.sourceUrl : undefined,
    };
    setBusy(true);
    try {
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

  const needsSignIn = method === 'ai' && !isSignedIn;
  const noneLeft = method === 'ai' && remaining !== null && remaining <= 0;

  return (
    <Sheet bar form label="Add a comic" testId="add-comic" busy={busy} onClose={onClose}>
      <form onSubmit={submit} className="space-y-5">
        <fieldset className="space-y-2.5" disabled={busy}>
          <legend className="sr-only">How do you want to read it?</legend>
          {(
            [
              {
                id: 'plain',
                label: 'Show the pages',
                detail: 'Free and offline.',
              },
              {
                id: 'ai',
                label: 'Read with AI',
                detail: 'Adds kana and English. The pages go to KanaPanel and Google Gemini.',
              },
              {
                id: 'processed',
                label: 'Processed comic',
                detail: 'A .kanapanel.zip file made on a computer. Free and offline.',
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
              A PDF needs AI, so “Read with AI” is now chosen.
            </p>
          )}
          {method === 'ai' && remaining !== null && Number.isFinite(remaining) && (
            <p role="status" className="text-base font-bold">
              AI conversions left: {remaining}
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
                ? 'Choose a PDF or images'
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
            <div className={method === 'processed' ? '' : 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,14ch),1fr))] gap-3'}>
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
        {error && (
          <p key={error} ref={showMessage} role="alert" className="text-base font-bold">
            {error}
          </p>
        )}
      </form>
    </Sheet>
  );
};
