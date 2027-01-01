import { useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { ImagePlus, Link, LogIn } from 'lucide-react';
import { tonariEpisode } from '../utils/gigaviewer';
import { downloadComic } from './downloadComic';
import { Sheet } from '../components/Sheet';
import { assertFirebaseAccount, getFirebaseAuthHeaders } from '../firebase';
import type { ChapterData, CloudQuotaStatus, SeriesEntry } from '../types/reader';
import { MAX_CLOUD_UPLOAD_PAGES } from '../utils/pdfUploadHelper';
import { deleteUploadedComicFiles } from '../utils/uploadedFiles';
import { sendImportUpload } from '../utils/importUploadClient';
import { menuLanguageName } from '../i18n/languageNames';
import { GUEST_PROFILE_ID, resolveApiUrl } from '../utils/profileStorage';
import { watchConversion } from '../utils/improve';
import { ownKeyHeaders, useOwnKey } from '../utils/ownKeys';
import { chapterIdFor, folderFor, isPageImage, sortPages, type ComicMeta } from './comicImport';
import { findDeviceComics, PagesGoneError, savePlainComic, saveConvertedComic, type SavedComic } from './comicStore';
import { forgetUnsavedConversion, keepUnsavedConversion, loadUnsavedConversions } from './unsavedConversions';
import { plural, t } from '../i18n/messages';
import { FolderImport, ImportPreview, ImportQueueList, ImportRecoveryNotice, useImportDuplicateReview, useImportDrop } from '../components/ImportReview';
import { type ImportItem, useImportQueue } from '../components/useImportQueue';
import { hasInvalidPublication } from '../utils/identificationEdits';
import { COMIC_FILE_ACCEPT, importLibraryEntries } from '../utils/importQueue';
import type { StoredComicIdentification } from '../utils/identification';
import { importCoverPage, isUnprocessedImport } from '../utils/prepareComicImport';
import { LocalOcrFields, LocalOcrPreview, useLocalOcrImport } from '../components/LocalOcrImport';
import { canRecognizeImport, recognizeImportPages } from '../utils/localOcrImport';
import { applyDuplicateChoice, saveDeviceImport, validateImportPages } from './saveComicImport';
import { Button, TextField } from '../ui/components';

interface AddComicModalProps {
  initialMethod: 'ai' | 'plain' | 'processed' | 'mokuro';
  relink?: { title: string; chapterNumber: number; volume?: number };
  profileId: string;
  profileUid: string | null;
  isSignedIn: boolean;
  library?: readonly SeriesEntry[];
  readerLanguage: string;
  onSignIn: () => void;
  onReadFromLink: (url: string, englishTitle: string) => Promise<void>;
  onSaved: (comic: SavedComic, uploadToAccount?: boolean, open?: boolean, signal?: AbortSignal, beforeOpen?: () => Promise<void>, requireAccountSync?: boolean) => Promise<void>;
  onUpdateIdentification?: (slug: string, details: StoredComicIdentification) => Promise<void>;
  onSetPreferredEdition?: (slug: string, preferred: boolean) => Promise<void>;
  onClose: () => void;
}

const MAY_NAME_WEBSITE = Capacitor.getPlatform() !== 'ios';
const MAX_TOTAL_BYTES = 30 * 1024 * 1024;
const fieldStyle = {
  backgroundColor: 'var(--reader-surface)',
  borderColor: 'var(--reader-text-muted)',
  color: 'var(--reader-text)',
};
const showMessage = (element: HTMLElement | null) => element?.scrollIntoView({ block: 'center' });

export function AddComicModal({
  relink, profileId, profileUid, isSignedIn, library = [], readerLanguage, onSignIn, onReadFromLink,
  onSaved, onUpdateIdentification, onSetPreferredEdition, onClose,
}: AddComicModalProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const libraryEntries = useMemo(() => importLibraryEntries(library), [library]);
  const queue = useImportQueue(libraryEntries, relink ? undefined : profileUid ?? GUEST_PROFILE_ID);
  const [link, setLink] = useState('');
  const [remaining, setRemaining] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uploadToAccount, setUploadToAccount] = useState(false);
  const [relinkFiles, setRelinkFiles] = useState<File[]>([]);
  const [aiConsent, setAiConsent] = useState<number | null>(null);
  const hasOwnKey = useOwnKey('gemini') !== '';
  const active = queue.items.find((item) => item.id === queue.activeId);
  const [localOcrItem, setLocalOcrItem] = useState<string>();
  const localOcr = useLocalOcrImport(active?.operationToken);
  const localOcrSelected = Boolean(active && !active.ai && localOcrItem === active.operationToken);
  const canUseLocalOcr = Boolean(Capacitor.isNativePlatform() && active && !active.attempted?.length && canRecognizeImport(active) &&
    active.duplicate?.kind !== 'replace' && active.duplicate?.kind !== 'metadata');

  const { index: duplicateIndex, warnings: duplicateWarnings } = useImportDuplicateReview(queue.items, libraryEntries);
  const activeMatches = active ? duplicateIndex.matches(active) : [];
  const occupied = useRef(library);
  occupied.current = library;
  const setPreferredEdition = useRef(onSetPreferredEdition);
  setPreferredEdition.current = onSetPreferredEdition;
  const justSaved = useRef<SeriesEntry[]>([]);
  const confirmedPages = useRef(new WeakSet<File[]>());
  const committing = busy || queue.saving;
  const identifying = queue.loading || queue.items.some((item) => item.state === 'queued' || item.state === 'identifying');
  const noneLeft = remaining === 0 && !hasOwnKey && loadUnsavedConversions(profileId).length === 0;

  useEffect(() => {
    if (!isSignedIn || !profileUid) return;
    const controller = new AbortController();
    void (async () => {
      const response = await fetch(resolveApiUrl('/api/upload/quota'), {
        headers: await getFirebaseAuthHeaders(profileUid, controller.signal),
        signal: controller.signal,
      });
      if (!response.ok) return;
      const { quota } = (await response.json()) as { quota?: CloudQuotaStatus };
      if (quota && !controller.signal.aborted) setRemaining(quota.isUnlimitedAdmin ? Infinity : quota.totalRemaining);
    })().catch(() => {});
    return () => controller.abort();
  }, [isSignedIn, profileUid]);

  function addPicked(files: File[]) {
    setError(null);
    if (!relink) {
      queue.add(files);
      return;
    }
    const pages = files.filter((file) => isPageImage(file.name));
    if (pages.length !== files.length || !pages.length) {
      setRelinkFiles([]);
      setError(t('Choose PNG, JPG or WebP page images.'));
      return;
    }
    setRelinkFiles(sortPages(pages));
  }

  const drop = useImportDrop(addPicked, committing || queue.loading);
  const episode = tonariEpisode(link);

  async function openLink(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (committing || !link.trim()) return;
    if (episode && !isSignedIn) return onSignIn();
    setBusy(true);
    setError(null);
    const details = event.currentTarget.closest('details');
    try {
      assertFirebaseAccount(profileUid);
      if (episode) {
        await onReadFromLink(episode, '');
      } else {
        const file = await downloadComic(link);
        assertFirebaseAccount(profileUid);
        setLink('');
        if (details) details.open = false;
        drop.choose([file]);
      }
    } catch (error) {
      setError(error instanceof RangeError
        ? t('This comic file is too large. Split it into files with fewer chapters.')
        : episode ? t('This link could not be opened.')
        : t('Cannot open this link. Check that it goes straight to a file and the host allows downloads from other apps.'));
    } finally {
      setBusy(false);
    }
  }

  /** Asks the server to read the pages, unless it did so before and only saving them failed. */
  const readWithAi = async (meta: ComicMeta, id: string, conversionFiles: File[], signal: AbortSignal, item: ImportItem) => {
    if (!profileUid) throw new Error(t('Upload failed.'));
    assertFirebaseAccount(profileUid, signal);
    const made = loadUnsavedConversions(profileId).find((c) => c.id === id);
    if (made) return made;
    const total = conversionFiles.reduce((sum, f) => sum + f.size, 0);
    if (conversionFiles.length > MAX_CLOUD_UPLOAD_PAGES) {
      throw new Error(t('AI reading takes up to {count} pages at a time.', { count: MAX_CLOUD_UPLOAD_PAGES }));
    }
    if (total > MAX_TOTAL_BYTES) {
      throw new Error(t('AI reading takes up to 30 MB at a time. Add fewer pages.'));
    }
    const form = new FormData();
    // Kept apart from website uploads with the same title, because this copy is deleted below.
    const seriesSlug = `app-${item.uploadSlug}`;
    form.append('seriesSlug', seriesSlug);
    form.append('createOnly', '1');
    form.append('operationToken', item.operationToken);
    form.append('englishTitle', meta.title);
    form.append('originalAuthor', meta.author);
    form.append('chapterNumber', String(meta.chapterNumber));
    if (meta.volume) form.append('volume', String(meta.volume));
    form.append('chapterTitle', `Chapter ${meta.chapterNumber}`);
    form.append('language', readerLanguage);
    form.append('deferTranslation', 'true');
    for (const file of conversionFiles) form.append('files', file, file.name);
    const keyHeaders = ownKeyHeaders();
    const res = await sendImportUpload({ seriesSlug, operationToken: item.operationToken, kind: 'ai' }, profileUid, signal,
      Boolean(item.attempted?.includes('ai')), async () => {
        if (noneLeft) throw new Error(t('You have no AI conversions left. You can still add page images without AI.'));
        if (item.sourceMissing) throw new Error(t('Choose the original files again to add this comic.'));
        await queue.markAttempt(item.id, 'ai', true);
        const headers = { ...(await getFirebaseAuthHeaders(profileUid, signal)), ...keyHeaders };
        assertFirebaseAccount(profileUid, signal);
        return watchConversion('upload', { ownKey: Object.keys(keyHeaders).length > 0 }, () =>
          fetch(resolveApiUrl('/api/upload/cloud-ocr'), { method: 'POST', headers, body: form, signal }));
      }, item.attempted?.includes('ai') ? async () => queue.markAttempt(item.id, 'ai', false) : undefined);
    const payload = (await res.json()) as {
      chapters?: ChapterData[];
      manifestUrl?: string;
      error?: string;
      code?: string;
      quota?: CloudQuotaStatus;
    };
    assertFirebaseAccount(profileUid, signal);
    if (payload.quota) setRemaining(payload.quota.isUnlimitedAdmin ? Infinity : payload.quota.totalRemaining);
    if (!res.ok || !payload.chapters?.[0]) {
      throw new Error(
        res.status === 402
          ? t('You have no AI conversions left. You can still add page images without AI.')
          : payload.error || t('The comic could not be converted.')
      );
    }
    const conversion = { id, chapter: payload.chapters[0], manifestUrl: payload.manifestUrl ?? '' };
    keepUnsavedConversion(profileId, conversion);
    return conversion;
  };

  const convert = async (meta: ComicMeta, conversionFiles: File[], signal: AbortSignal, item: ImportItem): Promise<SavedComic> => {
    const id = item.operationToken;
    const { chapter: read } = await readWithAi(meta, id, conversionFiles, signal, item);
    assertFirebaseAccount(profileUid, signal);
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
      }, { uid: profileUid!, signal });
    } catch (err) {
      assertFirebaseAccount(profileUid, signal);
      console.error('The converted comic was not saved:', err);
      if (err instanceof PagesGoneError) {
        forgetUnsavedConversion(profileId, id);
        throw new Error(t('The finished pages are no longer on the server. Add the comic again to read them again.'));
      }
      throw new Error(
        t('AI has read the pages, but they could not be saved on this phone. Check your connection and free space, then try again with the same files. It will not use another conversion.')
      );
    }
    assertFirebaseAccount(profileUid, signal);
    return saved;
  };

  function save(ids: number[], approvedAi: readonly number[] = []) {
    const approved = new Set(approvedAi);
    setAiConsent(null);
    const open = ids.length === 1 && !queue.items.some((item) => item.state === 'ready' && item.selected && item.id !== ids[0]);
    queue.save(ids, async (item, { signal, progress, complete }) => {
      const occupiedSlugs = new Set(occupied.current.map((entry) => entry.series_slug));
      const currentLibrary = [...occupied.current, ...justSaved.current.filter((comic) =>
        !occupiedSlugs.has(comic.series_slug))];
      assertFirebaseAccount(profileUid, signal);
      if (item.sourceMissing && !item.ai) throw new Error(t('Choose the original files again to add this comic.'));
      if (item.ai && !approved.has(item.id)) throw new Error(t('Review the AI conversion cost before adding this comic.'));
      validateImportPages(item, confirmedPages.current);
      const duplicate = item.ai && item.attempted?.includes('ai') ? { handled: false }
        : await applyDuplicateChoice(item, currentLibrary, {
            profileId, update: onUpdateIdentification, signal, onProgress: progress,
          });
      assertFirebaseAccount(profileUid, signal);
      if (duplicate.handled) {
        if (duplicate.replacement) {
          const replacement = duplicate.replacement;
          const { saved } = replacement;
          await onSaved(saved, replacement.kind === 'edition' && uploadToAccount, false, signal);
          assertFirebaseAccount(profileUid, signal);
          queue.patch(item.id, { undo: async () => {
            assertFirebaseAccount(profileUid);
            if (replacement.kind === 'edition') {
              await setPreferredEdition.current?.(saved.series.series_slug, false);
              return;
            }
            const restored = await replacement.undo();
            assertFirebaseAccount(profileUid);
            await onSaved(restored, false, false);
          } });
        } else {
          queue.patch(item.id, { resultNote: t('Updated metadata') });
          if (open) {
            await complete();
            assertFirebaseAccount(profileUid, signal);
            onClose();
          }
        }
        return;
      }
      if (item.ai && (!isSignedIn || noneLeft && !Boolean(item.attempted?.includes('ai')))) throw new Error(t('You have no AI conversions left. You can still add page images without AI.'));
      const useLocalOcr = canUseLocalOcr && !item.ai && item.operationToken === localOcrItem;
      const comic = await saveDeviceImport(profileId, item, {
        library: currentLibrary, signal, onProgress: progress,
        accountId: !useLocalOcr && (uploadToAccount || item.ai) ? item.uploadSlug : undefined,
        recognize: useLocalOcr ? async (pages, chapterNumber, volume) => {
          localOcr.setRunning(true);
          try {
            const { chapter, imagePaths } = await recognizeImportPages(pages, {
              ...localOcr.options, nativeOnly: true, chapterNumber, volume, signal,
              setStatusMessage: localOcr.setStatusMessage, preview: localOcr.setPreview,
            });
            return { chapters: [chapter], images: new Map(imagePaths.map((path, index) => [path, async () => pages[index]])) };
          } finally {
            localOcr.setRunning(false);
          }
        } : undefined,
        convert: item.ai ? (meta, files) => convert(meta, files, signal, item) : undefined,
      });
      assertFirebaseAccount(profileUid, signal);
      justSaved.current.push(comic.series);
      const finish = async () => {
        await complete();
        if (!item.ai || !profileUid) return;
        const conversion = loadUnsavedConversions(profileId).find((entry) => entry.id === item.operationToken);
        if (!conversion) return;
        forgetUnsavedConversion(profileId, conversion.id);
        if (!loadUnsavedConversions(profileId).some((entry) => entry.manifestUrl === conversion.manifestUrl)) {
          void deleteUploadedComicFiles(conversion.manifestUrl, { uid: profileUid }).catch(() => {});
        }
      };
      await onSaved(comic, !useLocalOcr && (uploadToAccount || item.ai), open, signal, finish, item.ai);
      if (!open) await finish();
    });
  }

  async function saveRelink() {
    if (!relink || !relinkFiles.length) return;
    setBusy(true);
    setError(null);
    try {
      assertFirebaseAccount(profileUid);
      const { manifests } = await findDeviceComics(profileId);
      assertFirebaseAccount(profileUid);
      const meta: ComicMeta = { slug: folderFor(manifests, relink.title), ...relink, author: '' };
      const comic = await savePlainComic(profileId, meta, relinkFiles);
      assertFirebaseAccount(profileUid);
      await onSaved(comic, false);
    } catch (error) {
      setError(error instanceof Error ? error.message : t('The comic could not be added.'));
    } finally {
      setBusy(false);
    }
  }

  const activeCanRecover = Boolean(active && active.attempted?.includes('ai'));
  const mayUseAi = Boolean(active && isUnprocessedImport(active) && active.duplicate?.kind !== 'replace' && active.duplicate?.kind !== 'metadata');
  useEffect(() => setAiConsent(null), [active?.id, active?.ai, profileId, hasOwnKey]);
  useEffect(() => setLocalOcrItem(undefined), [active?.operationToken, profileId]);
  const maySubmit = Boolean(active?.state === 'ready' && !queue.paused && !identifying && !committing && !hasInvalidPublication(active.publicationDraft) &&
    active.details?.metadata.title?.trim() && !duplicateWarnings.has(active.id) &&
    (!localOcrSelected || localOcr.options.ocrLanguage) &&
    (!active.ai || (!noneLeft || activeCanRecover) && isSignedIn && aiConsent === active.id));

  const submitButton = relink || active?.state === 'ready' ? (
    <div className="shrink-0 border-t p-3" style={{ borderColor: 'var(--reader-border)' }}>
      <Button variant="primary" type="button" className="w-full min-h-[52px]"
        disabled={relink ? busy || !relinkFiles.length : !maySubmit}
        onClick={() => relink ? void saveRelink() : active && save([active.id], aiConsent === active.id ? [active.id] : [])}>
        {t('Add comic')}
      </Button>
    </div>
  ) : undefined;

  return <Sheet bar form label={t('Add a comic')} testId="add-comic" busy={committing} footer={submitButton} onClose={() => {
          void queue.flush().then(() => {
            assertFirebaseAccount(profileUid);
            onClose();
          }).catch(() => {});
        }}>
    <div className="space-y-4">
      {relink && <p role="status">{t('Choose the missing chapter pages again in the same order as before. They will be saved on this device.')}</p>}
      <div {...drop.dropProps} className="rounded-xl border-2 border-dashed p-4 space-y-3"
        style={{ borderColor: drop.dragging ? 'var(--reader-accent)' : 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}>
        {!relink && <p className="text-sm">{t('Drop files here, or choose comic files.')}</p>}
        <input ref={inputRef} type="file" multiple accept={relink ? '.png,.jpg,.jpeg,.webp' : COMIC_FILE_ACCEPT}
          onChange={(event) => {
            if (event.target.files?.length) drop.choose(Array.from(event.target.files));
            event.target.value = '';
          }}
          className="hidden" aria-label={t('Choose comic files')} />
        <Button variant="primary" type="button" disabled={committing || queue.loading} className="w-full min-h-[52px]"
          onClick={() => inputRef.current?.click()}>
          <ImagePlus aria-hidden="true" />
          {t('Choose comic files')}
        </Button>
        {!relink && <>
          <FolderImport disabled={committing || queue.loading} onFiles={drop.choose} />
          <details>
            <summary className="cursor-pointer font-bold min-h-[44px]">
              <Link aria-hidden="true" className="inline me-2" />{t('Add from a link')}
            </summary>
            <form onSubmit={openLink} className="space-y-3">
              <p className="text-sm">{t('Paste a free episode link from {publisher}. Sign in to read it with AI. This uses a conversion.', { publisher: 'Tonari no Young Jump' })}</p>
              <label className="block space-y-2">
                <span className="block">{t('Paste a direct HTTPS link to a PDF, page image, EPUB, ZIP, or CBZ file (up to 30 MB).')}</span>
                <TextField type="url" dir="ltr" autoComplete="off" placeholder="https://…" value={link}
                  onChange={(event) => setLink(event.target.value)} disabled={committing}
                  className="w-full min-h-[52px] px-4 rounded-xl border text-base" style={fieldStyle} />
              </label>
              <Button variant="primary" type="submit" disabled={committing || !link.trim()} className="w-full min-h-[52px]">
                {episode && !isSignedIn ? t('Sign in with Google') : busy ? t('Opening link...') : t('Read this link')}
              </Button>
            </form>
          </details>
        </>}
      </div>

      {!relink && <>
        <ImportRecoveryNotice queue={queue} />
        <ImportQueueList queue={queue} duplicateWarnings={duplicateWarnings} onSave={save} consentScope={profileId + String(hasOwnKey)}
          canSave={!busy && (!localOcrSelected || Boolean(localOcr.options.ocrLanguage)) && (!queue.items.some((item) => item.selected && item.ai && !Boolean(item.attempted?.includes('ai'))) || isSignedIn && !noneLeft)} />
        {active && active.chapterCount !== undefined && active.state === 'ready' && <p role="status">
          {plural(active.chapterCount, '{count} chapter found', '{count} chapters found')}
        </p>}
        {active && <ImportPreview profileUid={profileUid} key={active.id} item={active} duplicates={activeMatches} disabled={committing}
          onChange={(change) => queue.patch(active.id, change)} onSkip={() => queue.skip(active.id)}
          onPrepareCover={(page) => importCoverPage(active, page)} />}
        {active?.state === 'ready' && mayUseAi && <fieldset disabled={committing} className="space-y-2">
          <legend className="font-bold">{t('How do you want to read it?')}</legend>
          <label className="flex gap-2 min-h-[44px] items-center">
            <input type="radio" name="import-reading-method" className="h-5 w-5 shrink-0" checked={!active.ai && !localOcrSelected} disabled={activeCanRecover}
              onChange={() => { queue.patch(active.id, { ai: false }); setAiConsent(null); setLocalOcrItem(undefined); }} />
            {t('Show the pages')} · {t('Free and offline.')}
          </label>
          <label className="flex gap-2 min-h-[44px] items-center">
            <input type="radio" name="import-reading-method" className="h-5 w-5 shrink-0" checked={active.ai} disabled={activeCanRecover}
              onChange={() => { queue.patch(active.id, { ai: true }); setAiConsent(null); setLocalOcrItem(undefined); }} />
            {t('Read with AI')}
          </label>
          {canUseLocalOcr && <label className="flex gap-2 min-h-[44px] items-center">
            <input type="radio" name="import-reading-method" className="h-5 w-5 shrink-0" checked={localOcrSelected}
              onChange={() => { queue.patch(active.id, { ai: false }); setLocalOcrItem(active.operationToken); }} />
            {t('Recognize page images offline')}
          </label>}
          {localOcrSelected && <LocalOcrFields value={localOcr.options} onChange={localOcr.setOptions} nativeOnly />}
          {active.ai && <>
            {!activeCanRecover && <p>{t('Finds the words and translates them into this language: {language}. The pages go to KanaPanel and Google Gemini.', { language: menuLanguageName(readerLanguage) })}</p>}
            {isSignedIn && (!noneLeft || activeCanRecover) && <label className="flex gap-2 min-h-[44px] items-center">
              <input type="checkbox" className="h-5 w-5 shrink-0" checked={aiConsent === active.id}
                onChange={(event) => setAiConsent(event.target.checked ? active.id : null)} />
              {activeCanRecover ? t('Check for the finished conversion')
                : hasOwnKey ? t('Convert with my key') : t('Convert (uses 1 conversion)')}
            </label>}
            {!isSignedIn && <Button type="button" onClick={onSignIn}>
              <LogIn aria-hidden="true" />{t('Sign in with Google')}
            </Button>}
            {!hasOwnKey && remaining !== null && Number.isFinite(remaining) &&
              <p role="status" className="font-bold">{t('AI conversions left: {remaining}', { remaining })}</p>}
            {noneLeft && !activeCanRecover && <p role="status" data-testid="none-left" className="space-y-2 font-bold">
              <span className="block">{t('You have used your free AI conversions. We are not trying to make money, but we pay for the AI and the server each time a comic is converted. You can still add page images without AI.')}</span>
              {MAY_NAME_WEBSITE && <span className="block">{t('You can buy more on our website, {website}, and use them here with the same account.', { website: 'kanapanel.com' })}</span>}
            </p>}
          </>}
        </fieldset>}
        {isSignedIn && queue.items.some((item) => item.state === 'ready') && (
          <label className="flex gap-3 items-start">
            <input type="checkbox" className="h-5 w-5 mt-1 shrink-0" checked={uploadToAccount && !localOcrSelected}
              onChange={(event) => setUploadToAccount(event.target.checked)} disabled={committing || localOcrSelected} />
            <span>
              {t('Save a copy to my account so this comic is available on my other devices.')}
              {active?.ai && <span className="block text-sm">{t('AI conversions are also saved to your account.')}</span>}
            </span>
          </label>
        )}
        {active?.state === 'ready' && <p className="text-sm">{t('Only add comics you own or have permission to use.')}</p>}
      </>}
      {localOcr.status && <p role="status">{localOcr.status}</p>}
      {localOcr.preview && <LocalOcrPreview {...localOcr.preview} />}
      {localOcr.running && <Button type="button" onClick={queue.cancel}>{t('Cancel local OCR')}</Button>}
      {(error || drop.dropError) && <p ref={showMessage} role="alert" className="font-bold">{t(error || drop.dropError)}</p>}
    </div>
  </Sheet>;
}
