import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Globe, LogIn, Terminal, Upload } from 'lucide-react';
import type {
  ChapterData, CloudQuotaStatus, CreditPackInfo, MonthlyPlanInfo, SeriesEntry, SeriesManifest,
} from '../types/reader';
import { GUEST_PROFILE_ID, resolveApiUrl } from '../utils/profileStorage';
import { MonthlyPlan } from './MonthlyPlan';
import { assertFirebaseAccount, getFirebaseAuthHeaders } from '../firebase';
import { notifyInBackground, runConversion, type ConversionProgress } from '../utils/conversionClient';
import { useOwnKey } from '../utils/ownKeys';
import { OwnKey } from './OwnKey';
import { ConversionProgressBar } from './ConversionProgressBar';
import { Sheet } from './Sheet';
import { readProcessedComicImage, type PreparedComic } from '../utils/processedComic';
import { mainLanguage } from '../utils/comicLine';
import { cleanLanguage, UNKNOWN_LANGUAGE } from '../utils/languages';
import { msg, plural, t } from '../i18n/messages';
import { downloadComic } from '../native/downloadComic';
import { FolderImport, ImportPreview, ImportQueueList, ImportRecoveryNotice, useImportDuplicateReview, useImportDrop } from './ImportReview';
import { useImportQueue, type ImportItem } from './useImportQueue';
import { hasInvalidPublication } from '../utils/identificationEdits';
import { COMIC_FILE_ACCEPT, importChapterNumber, importLibraryEntries } from '../utils/importQueue';
import { conversionFiles, importCoverPage, importPageFiles, isUnprocessedImport, withPreparedComicImport } from '../utils/prepareComicImport';
import { applyDuplicateChoice, importBaseSlug, renumberImportedComic, requireImportDetails, saveDeviceImport, validateImportPages } from '../native/saveComicImport';
import { comicSlug } from '../native/comicImport';
import { findOwnedComicFingerprints, loadOwnComicDetails } from '../services/firestoreService';
import { chapterVolume, validVolume } from '../utils/uploadSuggestions';
import { findComicDuplicates, type StoredComicIdentification } from '../utils/identification';
import { cleanIdentification } from '../utils/libraryIdentification';
import type { SavedComic } from '../native/comicStore';
import { sendImportUpload } from '../utils/importUploadClient';
import { menuLanguageName } from '../i18n/languageNames';
import { Button, Status, TextField } from '../ui/components';
import { LocalOcrFields, LocalOcrPreview, useLocalOcrImport } from './LocalOcrImport';
import { canRecognizeImport, recognizeImportPages, type LocalOcrOptions } from '../utils/localOcrImport';
import { buildLocalOcrExport } from '../utils/localOcrExport';

export interface UploadedPipelineResult {
  series: SeriesEntry;
  manifest: SeriesManifest;
  chapters: Array<ChapterData & { data_url: string; has_spaced_kana: boolean }>;
  uploadedImageCount: number;
  shareToCommunity: boolean;
  appendToExisting?: boolean;
  accountUid?: string;
}

export type UploadMode = 'cloud-pdf' | 'python-folder';
type LocalMode = 'smart' | 'offline' | 'plain';
type ReviewedOcr = { id: number; mode: Exclude<LocalMode, 'plain'>; options: LocalOcrOptions };

interface AppendReview {
  target: SeriesEntry;
  chapters: Pick<ChapterData, 'chapter_id' | 'chapter_number'>[];
}

interface BackgroundUploads {
  enabled: boolean;
  quote: 0 | 1 | null;
  maxPages: number;
  jobs: Array<{ id: string; title: string; phase: 'staging' | 'queued' | 'submitting' | 'running' | 'ready' | 'failed' }>;
}

interface BackgroundUploadResult {
  seriesSlug: string;
  coverImageUrl: string;
  manifestUrl: string;
  chapterCount: number;
  uploadedImageCount: number;
  manifest: SeriesManifest & { original_author?: string; source_publisher?: string };
  chapters: UploadedPipelineResult['chapters'];
  identification?: StoredComicIdentification;
}

function backgroundId(item: ImportItem) {
  const value = item.operationToken;
  return [value.slice(0, 8), value.slice(8, 12), value.slice(12, 16), value.slice(16, 20), value.slice(20)].join('-');
}

const DEFAULT_CREDIT_PACKS: CreditPackInfo[] = [
  { id: 'pack_2', credits: 2, label: msg('+2 Comics'), priceCents: 199, priceDisplay: '$1.99' },
  { id: 'pack_5', credits: 5, label: msg('+5 Comics'), priceCents: 449, priceDisplay: '$4.49', popular: true },
  { id: 'pack_10', credits: 10, label: msg('+10 Comics'), priceCents: 799, priceDisplay: '$7.99' },
  { id: 'pack_20', credits: 20, label: msg('+20 Comics'), priceCents: 1499, priceDisplay: '$14.99' },
];

interface UploadPipelineModalProps {
  initialMode?: UploadMode;
  isSignedIn: boolean;

  profileId: string;
  profileUid: string | null;
  library?: readonly SeriesEntry[];
  readerLanguage: string;
  onSignIn?: () => void;
  onOpenPipelineGuide?: () => void;
  onUploadComplete: (result: UploadedPipelineResult, open?: boolean, signal?: AbortSignal, beforeOpen?: () => Promise<void>) => Promise<boolean>;
  onDeviceSaved: (comic: SavedComic, uploadToAccount?: boolean, open?: boolean, signal?: AbortSignal, beforeOpen?: () => Promise<void>) => Promise<void>;
  onUpdateIdentification?: (slug: string, details: StoredComicIdentification) => Promise<void>;
  onSetPreferredEdition?: (slug: string, preferred: boolean) => Promise<void>;
  onClose: () => void;
}

async function appendProcessed(form: FormData, comic: PreparedComic, signal: AbortSignal) {
  const paths: string[] = [];
  // The cloud importer accepts ASCII names. Preserve source page order and map
  // every panel to a unique path inside its own chapter.
  for (const chapter of comic.chapters) {
    const mapped = new Map<string, string>();
    const chapterPath = /^chapter_\d/.test(chapter.chapter_id) ? chapter.chapter_id : `chapter_${String(chapter.chapter_number).padStart(4, '0')}`;
    const panels: ChapterData['panels'] = [];
    for (const panel of chapter.panels) {
      const reused = mapped.get(panel.image_url);
      if (reused) {
        panels.push({ ...panel, image_url: reused });
        continue;
      }
      const image = await readProcessedComicImage(comic, panel.image_url, signal);
      if (!image) throw new Error(t('A page image was not saved on this device.'));
      const ext = image.type === 'image/png' ? '.png' : image.type === 'image/webp' ? '.webp' : '.jpg';
      const name = `page_${String(mapped.size + 1).padStart(4, '0')}${ext}`;
      const path = `${chapterPath}/${name}`;
      mapped.set(panel.image_url, path);
      paths.push(path);
      form.append('files', image, name);
      panels.push({ ...panel, image_url: path });
    }
    paths.push(`${chapterPath}/data.json`);
    form.append('files', new Blob([JSON.stringify({ ...chapter, panels })], { type: 'application/json' }), 'data.json');
  }
  form.append('relativePaths', JSON.stringify(paths));
}

export function UploadPipelineModal({
  initialMode = 'cloud-pdf', isSignedIn, library = [], profileId, profileUid, readerLanguage,
  onSignIn, onOpenPipelineGuide, onUploadComplete, onDeviceSaved, onUpdateIdentification, onSetPreferredEdition, onClose,
}: UploadPipelineModalProps) {
  const autoInputRef = useRef<HTMLInputElement>(null);
  const [moreLibrary, setMoreLibrary] = useState<SeriesEntry[]>([]);
  const [appendReviews, setAppendReviews] = useState<Record<number, AppendReview>>({});
  const reviewLibrary = useMemo(() => [...library, ...moreLibrary.filter((comic) =>
    !library.some((entry) => entry.series_slug === comic.series_slug))], [library, moreLibrary]);
  const libraryEntries = useMemo(() => importLibraryEntries(reviewLibrary), [reviewLibrary]);
  const queue = useImportQueue(libraryEntries, profileUid ?? GUEST_PROFILE_ID);
  const [quota, setQuota] = useState<CloudQuotaStatus | null>(null);
  const quotaRequest = useRef(0);
  const quotaRevision = useRef(0);
  const [packs, setPacks] = useState<CreditPackInfo[]>(DEFAULT_CREDIT_PACKS);
  const [stripeEnabled, setStripeEnabled] = useState(false);
  const [monthlyPlan, setMonthlyPlan] = useState<MonthlyPlanInfo | null>(null);
  const [tips, setTips] = useState<number[]>([]);
  const [progress, setProgress] = useState<ConversionProgress>({ done: 0, total: 0 });
  const ownKey = useOwnKey('gemini');
  const [loadingQuota, setLoadingQuota] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const [billingNotice, setBillingNotice] = useState<string | null>(null);
  const [directUrl, setDirectUrl] = useState('');
  const [fetchingFile, setFetchingFile] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shareToCommunity, setShareToCommunity] = useState(false);
  const [saveToAccount, setSaveToAccount] = useState(navigator.onLine);
  const [online, setOnline] = useState(navigator.onLine);
  const [aiConsent, setAiConsent] = useState<number | null>(null);
  const [aiBusy, setAiBusy] = useState<number | null>(null);
  const [backgroundState, setBackground] = useState<{ uid: string; data: BackgroundUploads } | null>(null);
  const background = backgroundState?.uid === profileUid ? backgroundState.data : undefined;
  const [backgroundChoice, setBackgroundChoice] = useState<{ id: number; quote: 0 | 1 }>();
  const [backgroundQueued, setBackgroundQueued] = useState(false);
  const recent = useRef<SeriesEntry[]>([]);
  const confirmedPages = useRef(new WeakSet<File[]>());
  const uploadedAwaitingPublish = useRef<Map<number, UploadedPipelineResult>>(new Map());
  const visibleLibrary = useRef(reviewLibrary);
  visibleLibrary.current = reviewLibrary;
  const setPreferredEdition = useRef(onSetPreferredEdition);
  setPreferredEdition.current = onSetPreferredEdition;
  const active = queue.items.find((item) => item.id === queue.activeId);
  const localOcr = useLocalOcrImport(active?.operationToken);
  const [localModes, setLocalModes] = useState<Record<number, LocalMode>>({});
  const [localSaveConsent, setLocalSaveConsent] = useState<string>();
  const availableOcr = (item: ImportItem) => canRecognizeImport(item) && !item.attempted?.length &&
    item.duplicate?.kind !== 'replace' && item.duplicate?.kind !== 'metadata';
  const localModeFor = (item: ImportItem) => item.ai || !availableOcr(item) ? 'plain' :
    localModes[item.id] ?? (isSignedIn && online ? 'smart' : 'plain');
  const localMode = active ? localModeFor(active) : 'plain';
  const localSmart = localMode === 'smart';
  const localOffline = localMode === 'offline';
  function changeReading(item: ImportItem, mode: LocalMode | 'ai') {
    queue.patch(item.id, { ai: mode === 'ai' });
    setLocalModes((current) => ({ ...current, [item.id]: mode === 'ai' ? 'plain' : mode }));
    setLocalSaveConsent(undefined);
    if (mode === 'smart' || mode === 'offline') setShareToCommunity(false);
    setAiConsent(null);
    setBackgroundChoice(undefined);
    localOcr.setOptions((current) => ({ ...current, allowCloudFallback: false, allowUncertainAiFallback: false, allowTextCorrection: false }));
  }

  const { index: duplicateIndex, warnings } = useImportDuplicateReview(queue.items, libraryEntries);
  const appendCandidate = active?.declaredSlug && !active.ai && !active.duplicate && isSignedIn && online && (saveToAccount || shareToCommunity);
  const activeMatches = active ? duplicateIndex.matches(active).filter(({ entry, exact }) =>
    !(appendCandidate && entry.id === active.declaredSlug && (!exact || active.attempted?.includes('processed')))) : [];
  const duplicateWarnings = active && !activeMatches.length && warnings.has(active.id)
    ? new Set([...warnings].filter((id) => id !== active.id)) : warnings;
  const appendReview = appendCandidate && active ? appendReviews[active.id] : undefined;
  const uploading = fetchingFile || queue.saving;
  useEffect(() => { if (queue.resumed) setSaveToAccount(false); }, [queue.resumed]);
  const identifying = queue.loading || queue.items.some((item) => item.state === 'queued' || item.state === 'identifying');
  const cloudCreditsExhausted = !ownKey && quota !== null && !quota.isUnlimitedAdmin && quota.totalRemaining <= 0;
  const fetchBackground = useCallback(async (signal?: AbortSignal) => {
    if (!isSignedIn || !profileUid || !online) return;
    const headers = await getFirebaseAuthHeaders(profileUid, signal);
    const response = await fetch(resolveApiUrl('/api/upload/background'), { headers, signal });
    assertFirebaseAccount(profileUid, signal);
    if (!response.ok) return;
    const data = await response.json() as BackgroundUploads;
    assertFirebaseAccount(profileUid, signal);
    setBackground({ uid: profileUid, data });
    return data;
  }, [isSignedIn, profileUid, online]);

  useEffect(() => {
    if (!isSignedIn || !online) return;
    const controller = new AbortController();
    const check = () => { void fetchBackground(controller.signal).catch(() => {}); };
    check();
    const timer = window.setInterval(check, 15_000);
    return () => { clearInterval(timer); controller.abort(); };
  }, [isSignedIn, online, fetchBackground]);
  const drop = useImportDrop((files) => {
    setError(null);
    setBackgroundQueued(false);
    queue.add(files);
  }, uploading || queue.loading);

  useEffect(() => {
    const change = () => setOnline(navigator.onLine);
    window.addEventListener('online', change);
    window.addEventListener('offline', change);
    return () => {
      window.removeEventListener('online', change);
      window.removeEventListener('offline', change);
    };
  }, []);

  const fetchQuota = useCallback(async (signal?: AbortSignal) => {
    const request = ++quotaRequest.current;
    const revision = quotaRevision.current;
    if (!isSignedIn || !profileUid) {
      setQuota(null);
      setLoadingQuota(false);
      return;
    }
    setLoadingQuota(true);
    try {
      const authHeaders = await getFirebaseAuthHeaders(profileUid, signal);
      assertFirebaseAccount(profileUid, signal);
      const res = await fetch(resolveApiUrl('/api/upload/quota'), {
        headers: authHeaders,
        signal,
      });
      if (res.ok) {
        const data = (await res.json()) as {
          quota?: CloudQuotaStatus;
          packs?: CreditPackInfo[];
          billingProviders?: { stripeEnabled: boolean };
          monthlyPlan?: MonthlyPlanInfo;
          tips?: number[];
        };
        assertFirebaseAccount(profileUid, signal);
        if (request !== quotaRequest.current) return;
        if (data.quota && revision === quotaRevision.current) setQuota(data.quota);
        if (Array.isArray(data.packs) && data.packs.length > 0) setPacks(data.packs);
        setStripeEnabled(Boolean(data.billingProviders?.stripeEnabled));
        setMonthlyPlan(data.monthlyPlan ?? null);
        setTips(data.tips ?? []);
      }
    } catch {
      // Keep defaults on transient offline state
    } finally {
      if (request === quotaRequest.current && !signal?.aborted) setLoadingQuota(false);
    }
  }, [isSignedIn, profileUid]);

  function applyConversionQuota(balance: CloudQuotaStatus) {
    quotaRevision.current += 1;
    setQuota(balance);
    setLoadingQuota(false);
  }

  const returnedBackgroundCredits = background?.jobs.filter(({ phase }) => phase === 'failed').map(({ id }) => id).join(',') || '';
  useEffect(() => {
    if (!isSignedIn) return;
    const controller = new AbortController();
    void fetchQuota(controller.signal);
    return () => controller.abort();
  }, [isSignedIn, fetchQuota, returnedBackgroundCredits]);

  const pay = async (what: { packId: string } | { tip: number }) => {
    setError(null);
    setBillingNotice(null);

    if (!isSignedIn) {
      onSignIn?.();
      return;
    }

    setOpening('tip' in what ? `tip-${what.tip}` : what.packId);
    try {
      const authHeaders = await getFirebaseAuthHeaders(profileUid ?? undefined);

      const res = await fetch(resolveApiUrl('/api/billing/create-checkout-session'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify(what),
      });
      const payload = (await res.json()) as { checkoutUrl?: string; error?: string; code?: string };
      if (!res.ok || !payload.checkoutUrl) {
        setBillingNotice(
          payload.error ||
            t('Checkout is not configured on this server yet. You can upload unlimited pre-processed Python comics for free!')
        );
        return;
      }

      // Same-tab navigation (avoids window.open popup blocks inside mobile browsers & PWAs)
      window.location.assign(payload.checkoutUrl);
    } catch (err) {
      setBillingNotice(
        err instanceof Error ? err.message : t('Unable to start checkout right now. Please try again.')
      );
    } finally {
      setOpening(null);
    }
  };

  async function openDirectUrl(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setFetchingFile(true);
    try {
      assertFirebaseAccount(profileUid);
      const file = await downloadComic(directUrl);
      assertFirebaseAccount(profileUid);
      setDirectUrl('');
      drop.choose([file]);
    } catch (err) {
      setError(err instanceof RangeError
        ? t('This comic file is too large. Split it into files with fewer chapters.')
        : t('Cannot open this link. Check that it goes straight to a file and the host allows downloads from other apps.'));
    } finally {
      setFetchingFile(false);
    }
  }

  async function openBackground(id: string, ready: boolean) {
    if (!profileUid) return;
    setFetchingFile(true);
    setError(null);
    try {
      const endpoint = resolveApiUrl(`/api/upload/background/${encodeURIComponent(id)}`);
      const headers = await getFirebaseAuthHeaders(profileUid);
      assertFirebaseAccount(profileUid);
      const acknowledge = async () => {
        assertFirebaseAccount(profileUid);
        const response = await fetch(endpoint, { method: 'DELETE', headers });
        assertFirebaseAccount(profileUid);
        if (!response.ok) throw new Error(t('This background conversion could not be cleared. Please try again.'));
        const item = queue.items.find((candidate) => candidate.backgroundQuote !== undefined && backgroundId(candidate) === id);
        if (item) {
          queue.patch(item.id, ready ? { state: 'saved', selected: false, files: [] } : {
            state: 'ready', error: undefined, backgroundQuote: undefined,
            attempted: item.attempted?.filter((kind) => kind !== 'ai'),
          });
          await queue.flush();
        }
      };
      if (!ready) {
        await acknowledge();
        await fetchBackground();
        return;
      }
      const response = await fetch(endpoint, { headers });
      assertFirebaseAccount(profileUid);
      if (!response.ok) throw new Error(t('This background conversion could not be opened. Please try again.'));
      const result = await response.json() as BackgroundUploadResult;
      assertFirebaseAccount(profileUid);
      const { manifest } = result;
      const saved = await onUploadComplete({
        series: {
          series_slug: result.seriesSlug,
          english_title: manifest.english_title || manifest.series_title,
          series_title: manifest.series_title,
          series_title_kana: manifest.series_title_kana ?? manifest.series_title,
          cover_image_url: result.coverImageUrl,
          source_site: manifest.source_publisher || 'community-upload',
          start_url: manifest.source_url || '',
          manifest_url: result.manifestUrl,
          chapter_count: result.chapterCount,
          source_type: 'uploaded',
          language: mainLanguage(result.chapters.flatMap((chapter) => chapter.panels)) ?? UNKNOWN_LANGUAGE,
          original_author: manifest.original_author,
          source_publisher: manifest.source_publisher,
          identification: cleanIdentification(result.identification),
        },
        manifest,
        chapters: result.chapters,
        uploadedImageCount: result.uploadedImageCount,
        shareToCommunity: false,
        accountUid: profileUid,
      }, true, undefined, acknowledge);
      assertFirebaseAccount(profileUid);
      if (!saved) throw new Error(t('Upload failed.'));
      onClose();
    } catch (failure) {
      try { assertFirebaseAccount(profileUid); } catch { return; }
      setError(failure instanceof Error ? failure.message : t('Upload failed.'));
    } finally {
      setFetchingFile(false);
    }
  }

  async function runServerSmartReprocess(
    seriesSlug: string,
    manifestUrl: string,
    language: string,
    direction: string,
    signal: AbortSignal,
  ) {
    const headers = await getFirebaseAuthHeaders(profileUid ?? undefined, signal);
    const res = await fetch(resolveApiUrl('/api/series/reprocess-upload'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({
        seriesSlug,
        manifestUrl,
        mode: 'smart',
        language,
        direction,
        allowAiHelp: true,
      }),
      signal,
    });
    const started = await res.json().catch(() => ({})) as { error?: string };
    if (!res.ok) throw new Error(started.error || t('The comic could not be converted.'));
    for (let attempt = 0; attempt < 600; attempt += 1) {
      await new Promise((resolve) => window.setTimeout(resolve, 2000));
      signal.throwIfAborted();
      const statusRes = await fetch(
        resolveApiUrl(`/api/series/reprocess-upload-status?seriesSlug=${encodeURIComponent(seriesSlug)}`),
        { cache: 'no-store', headers: await getFirebaseAuthHeaders(profileUid ?? undefined, signal), signal }
      );
      if (!statusRes.ok) continue;
      const status = await statusRes.json() as { status?: string; error?: string; totalChapters?: number; completedChapters?: number };
      if (status.totalChapters) setProgress({ done: status.completedChapters ?? 0, total: status.totalChapters });
      if (status.status === 'completed') return;
      if (status.status === 'idle') throw new Error(t('The connection to KanaPanel was lost. Please try again.'));
      if (status.status === 'error') throw new Error(status.error || t('The comic could not be converted.'));
    }
    throw new Error(t('The connection to KanaPanel was lost. Please try again.'));
  }

  async function upload(item: ImportItem, signal: AbortSignal, target?: SeriesEntry, ocr?: LocalOcrOptions): Promise<UploadedPipelineResult | undefined> {
    if (!profileUid) throw new Error(t('Upload failed.'));
    assertFirebaseAccount(profileUid, signal);
    const details = requireImportDetails(item);
    const cleanTitle = target?.english_title || details.metadata.title!.trim().slice(0, 160);
    const slug = item.uploadSlug;
    const alternateTitle = target?.series_title || details.metadata.alternativeTitles?.[0]?.slice(0, 160) || cleanTitle;
    const author = target ? target.original_author ?? '' : details.metadata.author?.trim().slice(0, 160) ?? '';
    const publisher = target ? target.source_publisher ?? '' : details.metadata.publisher?.trim().slice(0, 160) ?? '';
    const chapterNumber = importChapterNumber(details);
    const volume = validVolume(details.metadata.volume);
    const archiveAi = Boolean(item.ai && item.kind === 'archive' && isUnprocessedImport(item));
    const endpoint = item.ai && !archiveAi ? '/api/upload/cloud-ocr' : '/api/upload/processed';
    const kind = item.ai && !archiveAi ? 'ai' : 'processed';
    const attempted = item.attempted?.includes(kind) ?? false;
    const backgroundQuote = item.backgroundQuote;
    const jobId = backgroundId(item);
    if (backgroundQuote !== undefined && attempted) {
      const jobs = await fetchBackground(signal);
      if (!jobs) throw new Error(t('Upload failed.'));
      const job = jobs.jobs.find((known) => known.id === jobId);
      if (job?.phase === 'failed') throw new Error(t('Conversion stopped. Your credit or free conversion was returned.'));
      if (job) return;
      await queue.markAttempt(item.id, 'ai', false);
      throw new Error(t('No finished upload was found. Review your choices before retrying.'));
    }
    let sourceUrl = target?.start_url || '';
    const send = async () => {
        if (item.sourceMissing) throw new Error(t('Choose the original files again to add this comic.'));
        if (item.ai && cloudCreditsExhausted && backgroundQuote !== 0) throw new Error(t('No AI conversions left'));
        assertFirebaseAccount(profileUid, signal);
        const form = new FormData();
        form.append('seriesSlug', slug);
        if (item.appendToExisting) {
          form.append('appendToExisting', '1');
          form.append('replaceChapters', 'false');
        } else form.append('createOnly', '1');
        form.append('operationToken', item.operationToken);
        form.append('englishTitle', cleanTitle);
        form.append('japaneseTitle', alternateTitle);
        form.append('titleKana', alternateTitle);
        form.append('originalAuthor', author);
        form.append('sourcePublisher', publisher);
        form.append('startUrl', sourceUrl);
        form.append('language', readerLanguage);
        if (archiveAi) {
          await withPreparedComicImport(item, cleanTitle, { signal }, async (comic) => {
            sourceUrl = target?.start_url ?? comic.sourceUrl;
            form.set('startUrl', sourceUrl);
            await appendProcessed(form, renumberImportedComic(comic, chapterNumber, volume), signal);
          });
        } else if (item.ai) {
          form.append('deferTranslation', 'true');
          form.append('chapterNumber', String(chapterNumber));
          if (volume) form.append('volume', String(volume));
          form.append('chapterTitle', `Chapter ${chapterNumber}`);
          // Uploaded PDFs and page images read locally on the server first; Gemini handles only missing or unclear pages.
          form.append('localFirst', '1');
          form.append('sourceLanguage', cleanLanguage(details.metadata.language) ?? cleanLanguage(readerLanguage) ?? '');
          form.append('direction', details.metadata.direction ?? '');
          for (const file of conversionFiles(item)) form.append('files', file, file.name);
        } else if (ocr) {
          const pages = importPageFiles(item);
          localOcr.setStatusMessage(t('Reading pages on this device. The page images stay here during recognition. Files: {count}', { count: pages.length }));
          const { chapter, imagePaths } = await recognizeImportPages(pages, {
            ...ocr, readerLanguage, chapterNumber, volume, signal, uid: profileUid,
            setStatusMessage: localOcr.setStatusMessage, preview: localOcr.setPreview, setProgress,
            setQuota: (balance) => {
              assertFirebaseAccount(profileUid, signal);
              applyConversionQuota(balance);
            },
          });
          const comic: PreparedComic = {
            slug, title: cleanTitle, author, sourceUrl, chapters: [chapter],
            images: new Map(imagePaths.map((path, index) => [path, async () => pages[index]])),
          };
          await appendProcessed(form, comic, signal);
        } else {
          await withPreparedComicImport(item, cleanTitle, { signal }, async (comic) => {
            sourceUrl = target?.start_url ?? comic.sourceUrl;
            form.set('startUrl', sourceUrl);
            await appendProcessed(form, renumberImportedComic(comic, chapterNumber, volume), signal);
          });
        }
        if (backgroundQuote !== undefined) {
          form.append('background', 'true');
          form.append('backgroundId', jobId);
          form.append('backgroundQuote', String(backgroundQuote));
          form.append('identification', JSON.stringify(details));
        }
        queue.patch(item.id, { uploadSlug: slug, appendToExisting: item.appendToExisting, backgroundQuote });
        await queue.markAttempt(item.id, kind, true);
        assertFirebaseAccount(profileUid, signal);
        if (item.ai && !archiveAi && backgroundQuote === undefined) return runConversion(endpoint, { body: form }, setProgress, true, undefined, { uid: profileUid, signal });
        const headers = await getFirebaseAuthHeaders(profileUid, signal);
        assertFirebaseAccount(profileUid, signal);
        return fetch(resolveApiUrl(endpoint), { method: 'POST', headers, body: form, signal });
    };
    const response = backgroundQuote !== undefined ? await send()
      : await sendImportUpload({ seriesSlug: slug, operationToken: item.operationToken, kind }, profileUid, signal, attempted, send,
          attempted && (item.restored || item.ai || item.appendToExisting) ? async () => queue.markAttempt(item.id, kind, false) : undefined);
    const payload = await response.json();
    assertFirebaseAccount(profileUid, signal);
    if (backgroundQuote !== undefined) {
      if (response.ok && payload.backgroundId === jobId) return;
      const refusal = ({
        BACKGROUND_QUOTE_CHANGED: t('The background price changed. Check the price and submit again.'),
        BACKGROUND_BUSY: t('Finish your pending background conversion before sending another.'),
        BACKGROUND_IMAGE_LIMIT: t('Choose fewer page images for this background conversion.'),
        BACKGROUND_UNAVAILABLE: t('Background conversion is unavailable right now.'),
      } as Record<string, string>)[payload.code];
      if (refusal) {
        await queue.markAttempt(item.id, kind, false);
        void fetchBackground(signal).catch(() => {});
      }
      throw new Error(refusal || payload.error || t('Upload failed.'));
    }
    if (payload.quota) applyConversionQuota(payload.quota as CloudQuotaStatus);
    if (response.status === 409 && payload.code === 'UPLOAD_EXISTS' && item.declaredSlug === slug && !item.ai && !item.appendToExisting) {
      await queue.markAttempt(item.id, kind, false);
      throw new Error(t('Choose how to handle this duplicate.'));
    }
    if (!response.ok) throw new Error(payload.error || t('Upload failed.'));
    let chapters = payload.chapters as UploadedPipelineResult['chapters'];
    if (archiveAi) {
      const language = cleanLanguage(details.metadata.language) ?? readerLanguage;
      const direction = details.metadata.direction === 'vertical' ? 'vertical'
        : details.metadata.direction === 'rtl' ? 'rtl' : 'horizontal';
      await runServerSmartReprocess(payload.seriesSlug, payload.manifestUrl, language, direction, signal);
      const auth = await getFirebaseAuthHeaders(profileUid ?? undefined, signal);
      const manifestRes = await fetch(resolveApiUrl(payload.manifestUrl), { headers: auth, cache: 'no-cache', signal });
      if (manifestRes.ok) {
        const freshManifest = await manifestRes.json() as SeriesManifest;
        const freshChapters = [];
        for (const summary of freshManifest.chapters || []) {
          const dataUrl = resolveApiUrl(summary.data_url);
          const chapterRes = await fetch(dataUrl, { headers: auth, cache: 'no-cache', signal });
          if (!chapterRes.ok) continue;
          const freshChapter = await chapterRes.json() as ChapterData;
          freshChapters.push({
            ...freshChapter,
            data_url: summary.data_url,
            has_spaced_kana: freshChapter.panels.some((panel) => panel.dialogues.length > 0),
          });
        }
        if (freshChapters.length > 0) {
          chapters = freshChapters;
          payload.manifest = freshManifest;
          payload.manifest.chapters = freshManifest.chapters;
        }
      }
    }
    const series: SeriesEntry = {
      series_slug: payload.seriesSlug,
      english_title: cleanTitle,
      series_title: alternateTitle,
      series_title_kana: alternateTitle,
      cover_image_url: payload.coverImageUrl || '',
      source_site: publisher || 'community-upload',
      start_url: sourceUrl || payload.manifest?.source_url || '',
      manifest_url: payload.manifestUrl,
      chapter_count: payload.chapterCount,
      source_type: 'uploaded',
      language: details.metadata.language ?? mainLanguage(chapters.flatMap((chapter) => chapter.panels)) ?? UNKNOWN_LANGUAGE,
      original_author: author || undefined,
      description: details.metadata.description,
      source_publisher: publisher || undefined,
      source_attribution: [publisher && `Original source: ${publisher}`, author && `Creator rights belong to ${author}.`]
        .filter(Boolean).join('. '),
      identification: item.duplicate?.kind === 'edition' && !details.metadata.edition
        ? { ...details, metadata: { ...details.metadata, edition: t('Another edition') } }
        : details,
    };
    return {
      series,
      manifest: payload.manifest,
      chapters,
      uploadedImageCount: payload.uploadedImageCount,
      shareToCommunity: false,
      appendToExisting: item.appendToExisting,
      accountUid: profileUid,
    };
  }

  function save(ids: number[], approvedAi: readonly number[] = [], approvedAppend?: string, approvedBackground?: 0 | 1, reviewedOcr?: ReviewedOcr) {
    const approved = new Set(approvedAi);
    setAiConsent(null);
    setBackgroundChoice(undefined);
    const open = ids.length === 1 && !queue.items.some((item) => item.state === 'ready' && item.selected && item.id !== ids[0]);
    queue.save(ids, async (item, { signal, progress: itemProgress, complete }) => {
      const currentLibrary = [...visibleLibrary.current, ...recent.current.filter((comic) =>
        !visibleLibrary.current.some((entry) => entry.series_slug === comic.series_slug))];
      assertFirebaseAccount(profileUid, signal);
      if (item.ai && !approved.has(item.id)) throw new Error(t('Review the AI conversion cost before adding this comic.'));
      const previousBackground = item.attempted?.includes('ai') ? item.backgroundQuote : undefined;
      const backgroundQuote = previousBackground ?? approvedBackground;
      if ((item.backgroundQuote !== undefined || approvedBackground !== undefined) &&
          (ids.length !== 1 || backgroundQuote === undefined)) throw new Error(t('Review the AI conversion cost before adding this comic.'));
      if (approvedBackground !== undefined && (!item.ai || ownKey || !background?.enabled || background.quote !== approvedBackground)) {
        throw new Error(t('The background price changed. Check the price and submit again.'));
      }
      validateImportPages(item, confirmedPages.current);
      const local = reviewedOcr?.id === item.id && localModeFor(item) === reviewedOcr.mode ? reviewedOcr : undefined;
      if (localModeFor(item) !== 'plain' && !local) throw new Error(t('Choose the language printed on the pages.'));
      if (local?.mode === 'smart' && (!isSignedIn || !online || localSaveConsent !== item.operationToken)) {
        throw new Error(t('Confirm that you want to upload these pages and recognized text to your account.'));
      }
      if (local?.mode === 'offline') {
        const details = requireImportDetails(item);
        const title = details.metadata.title!.trim();
        const pages = importPageFiles(item);
        localOcr.setRunning(true);
        try {
          const { chapter, imagePaths } = await recognizeImportPages(pages, {
            ...local.options, chapterNumber: importChapterNumber(details), volume: validVolume(details.metadata.volume), signal,
            setStatusMessage: localOcr.setStatusMessage, preview: localOcr.setPreview,
          });
          const archive = await buildLocalOcrExport({
            slug: item.uploadSlug, title, seriesTitle: details.metadata.alternativeTitles?.[0] || title,
            author: details.metadata.author || '', sourceUrl: '',
          }, chapter, imagePaths, pages);
          assertFirebaseAccount(profileUid, signal);
          const url = URL.createObjectURL(new Blob([archive], { type: 'application/zip' }));
          const download = document.createElement('a');
          download.href = url;
          download.download = `${item.uploadSlug}.kanapanel.zip`;
          download.click();
          window.setTimeout(() => URL.revokeObjectURL(url), 0);
          localOcr.setStatusMessage(t('Offline comic exported as a processed ZIP. Nothing was uploaded.'));
        } finally {
          localOcr.setRunning(false);
        }
        return;
      }

      const recovering = uploadedAwaitingPublish.current.has(item.id) ||
        Boolean(item.attempted?.includes(item.ai ? 'ai' : 'processed'));
      const account = isSignedIn && online && (saveToAccount || shareToCommunity || item.ai || recovering || local?.mode === 'smart');
      const declared = account && !item.ai && !item.duplicate && !item.attempted?.length ? item.declaredSlug : undefined;
      if (approvedAppend && !declared) throw new Error(t('This comic is no longer available.'));
      let target: SeriesEntry | undefined;
      if (profileUid && account && !item.attempted?.length) {
        const details = requireImportDetails(item);
        const decision = item.duplicate;
        const slugs = !decision ? [importBaseSlug(details), comicSlug(details.metadata.title!), ...(declared ? [declared] : [])]
          : decision.kind === 'metadata' || decision.kind === 'replace' ? [decision.slug] : [];
        const outsidePage = [...new Set(slugs)].filter((slug) => slug === declared ||
          !currentLibrary.some((entry) => entry.series_slug === slug));
        const [bySlug, byFingerprint] = await Promise.all([
          Promise.all(outsidePage.map((slug) => loadOwnComicDetails(profileUid, slug))),
          !decision && details.fingerprint ? findOwnedComicFingerprints(profileUid, details.fingerprint) : [],
        ]);
        const found = [...new Map([...bySlug, ...byFingerprint].filter((series): series is SeriesEntry => Boolean(series))
          .map((series) => [series.series_slug, series])).values()];
        assertFirebaseAccount(profileUid, signal);
        if (found.length) {
          for (const match of found) if (!currentLibrary.some((entry) => entry.series_slug === match.series_slug)) currentLibrary.push(match);
          setMoreLibrary((entries) => [...entries, ...found.filter((comic) => !entries.some((entry) => entry.series_slug === comic.series_slug))]);
        }
        if (declared) {
          target = found.find((entry) => entry.series_slug === declared && entry.source_type === 'uploaded' &&
            entry.manifest_url.startsWith('/data/uploads/'));
          if (approvedAppend) {
            setAppendReviews((reviews) => {
              const { [item.id]: _confirmed, ...remaining } = reviews;
              return remaining;
            });
            if (!target || approvedAppend !== target.manifest_url) throw new Error(t('This comic is no longer available.'));
          } else if (target) {
            const chapters = await withPreparedComicImport(item, details.metadata.title!, { signal }, async (comic) => {
              if (comic.slug !== declared) throw new Error(t('This comic is no longer available.'));
              return comic.chapters.map(({ chapter_id, chapter_number }) => ({ chapter_id, chapter_number }));
            });
            assertFirebaseAccount(profileUid, signal);
            const review = { target, chapters };
            setAppendReviews((reviews) => ({ ...reviews, [item.id]: review }));
            setSaveToAccount(true);
            setShareToCommunity(false);
            return 'review';
          }
        }
        if (!decision && !target && found.length && findComicDuplicates({
          metadata: details.metadata, fingerprint: details.fingerprint ?? '',
        }, importLibraryEntries(found)).length) return 'review';
      }
      if (item.appendToExisting && !item.attempted?.length && !target) {
        throw new Error(t('This comic is no longer available.'));
      }
      const duplicate = target || item.attempted?.length ? { handled: false }
        : await applyDuplicateChoice(item, currentLibrary, {
            profileId, update: onUpdateIdentification, signal, onProgress: itemProgress,
          });
      assertFirebaseAccount(profileUid, signal);
      if (duplicate.handled) {
        if (duplicate.replacement) {
          const replacement = duplicate.replacement;
          const { saved } = replacement;
          await onDeviceSaved(saved, replacement.kind === 'edition' && saveToAccount, false, signal);
          assertFirebaseAccount(profileUid, signal);
          queue.patch(item.id, { undo: async () => {
            assertFirebaseAccount(profileUid);
            if (replacement.kind === 'edition') {
              await setPreferredEdition.current?.(saved.series.series_slug, false);
              return;
            }
            const restored = await replacement.undo();
            assertFirebaseAccount(profileUid);
            await onDeviceSaved(restored, false, false);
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
      if (!account && recovering) throw new Error(t('Upload failed.'));
      if (!account && item.ai) throw new Error(t('Sign in and connect to the internet to use AI.'));
      if (!account) {
        const saved = await saveDeviceImport(profileId, item, { library: currentLibrary, signal, onProgress: itemProgress });
        assertFirebaseAccount(profileUid, signal);
        recent.current.push(saved.series);
        await onDeviceSaved(saved, false, open, signal, complete);
        return;
      }
      const completed = uploadedAwaitingPublish.current.get(item.id);
      if (item.ai) setAiBusy(item.id);
      if (local) localOcr.setRunning(true);
      try {
        const request = declared && !item.attempted?.length
          ? { ...item, uploadSlug: declared, appendToExisting: Boolean(target) } : item;
        const result = completed ?? await upload({ ...request, backgroundQuote }, signal, target, local?.options);
        assertFirebaseAccount(profileUid, signal);
        if (!result) {
          await complete({ remove: true });
          assertFirebaseAccount(profileUid, signal);
          await Promise.all([fetchQuota(signal), fetchBackground(signal).catch(() => {})]);
          assertFirebaseAccount(profileUid, signal);
          setBackgroundQueued(true);
          void notifyInBackground(t('Background conversions'), t('Queued. Open Add a comic again to check your background conversion.'));
          return;
        }
        uploadedAwaitingPublish.current.set(item.id, result);
        try {
          const isPrivateOcr = Boolean(local) || result.chapters.some((chapter) => chapter.local_ocr);
          const saved = await onUploadComplete({ ...result, shareToCommunity: !isPrivateOcr && !result.appendToExisting && shareToCommunity }, open, signal, complete);
          if (!saved) throw new Error(t('Upload failed.'));
        } catch {
          assertFirebaseAccount(profileUid, signal);
          throw new Error(t('The pages uploaded, but account sync did not finish. Retry to finish saving.'));
        }
        assertFirebaseAccount(profileUid, signal);
        uploadedAwaitingPublish.current.delete(item.id);
        recent.current.push(result.series);
        if (item.ai) void notifyInBackground(t('Ready to read'), t('{cleanEnglish} is converted.', { cleanEnglish: result.series.english_title }));
        if (open) onClose();
      } catch (error) {
        assertFirebaseAccount(profileUid, signal);
        if (item.ai && backgroundQuote === undefined) void notifyInBackground(t('Conversion stopped'), t('Upload failed.'));
        throw error;
      } finally {
        setAiBusy(null);
        if (local) localOcr.setRunning(false);
      }
    });
  }

  const canRecoverAi = (item: ImportItem) => Boolean(item.attempted?.includes('ai')) || uploadedAwaitingPublish.current.has(item.id);
  const activeRecoveringAi = Boolean(active?.attempted?.includes('ai'));
  const canUseAi = Boolean(active && isUnprocessedImport(active) && active.duplicate?.kind !== 'replace' && active.duplicate?.kind !== 'metadata');
  // An unprocessed PDF or archive is converted by default. Showing untouched pages stays an explicit choice.
  useEffect(() => {
    if (!active || active.state !== 'ready' || !canUseAi || availableOcr(active)) return;
    if (!isSignedIn || !online || active.attempted?.length) return;
    if (localModes[active.id] !== undefined || active.ai) return;
    queue.patch(active.id, { ai: true });
  }, [active, canUseAi, isSignedIn, online, localModes, queue]);
  const selectedPages = active?.kind === 'pages' ? importPageFiles(active).length : 0;
  const canUseBackground = Boolean(canUseAi && active?.ai && !activeRecoveringAi && !ownKey && background?.enabled &&
    background.quote !== null && selectedPages && selectedPages <= background.maxPages);
  const approvedBackground = canUseBackground && backgroundChoice && backgroundChoice.id === active?.id && backgroundChoice.quote === background?.quote
    ? backgroundChoice.quote : undefined;
  useEffect(() => { setAiConsent(null); setBackgroundChoice(undefined); setLocalSaveConsent(undefined); }, [active?.id, active?.ai, profileId, ownKey]);
  const maySubmit = Boolean(active?.state === 'ready' && !queue.paused && !identifying && !uploading && !hasInvalidPublication(active.publicationDraft) &&
    active.details?.metadata.title?.trim() && !duplicateWarnings.has(active.id) &&
    (localMode === 'plain' || localOcr.options.ocrLanguage && (!localSmart || isSignedIn && online && localSaveConsent === active.operationToken)) &&
    (!active.ai || isSignedIn && online && (!cloudCreditsExhausted || canRecoverAi(active) || approvedBackground === 0) &&
      (approvedBackground !== undefined || aiConsent === active.id && (active.backgroundQuote === undefined || activeRecoveringAi))));

  const submitButton = active?.state === 'ready' ? (
    <div className="shrink-0 border-t p-3" style={{ borderColor: 'var(--reader-border)' }}>
      <Button type="button" disabled={!maySubmit} data-testid="upload-submit-btn" variant="primary"
        className="w-full min-h-[52px]"
        onPress={() => save([active.id], aiConsent === active.id || approvedBackground !== undefined ? [active.id] : [],
          appendReview?.target.manifest_url, approvedBackground,
          localMode !== 'plain' ? { id: active.id, mode: localMode, options: localOcr.options } : undefined)}>
        <BookOpen aria-hidden="true" />{activeRecoveringAi || active.restored && active.attempted?.includes('processed') ? t('Recover this upload')
          : appendReview ? appendReview.chapters.length !== 1 ? t('Save')
            : t('Add as chapter {chapterNumber}', { chapterNumber: appendReview.chapters[0].chapter_number })
          : approvedBackground !== undefined ? t('Queue background conversion')
          : active.ai ? t('Convert and add comic') : localOffline ? t('Export processed ZIP') : t('Add comic (free)')}
      </Button>
    </div>
  ) : undefined;

  return (
    <Sheet bar form label={t('Add a comic')} testId="upload-pipeline-modal" busy={uploading} footer={submitButton} onClose={() => {
          void queue.flush().then(() => {
            assertFirebaseAccount(profileUid);
            onClose();
          }).catch(() => {});
        }}>
      <div className="space-y-4">
        <div {...drop.dropProps} className="rounded-xl border-2 border-dashed p-4 space-y-3"
          style={{ borderColor: drop.dragging ? 'var(--reader-accent)' : 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}>
          <p>{t('Drop files here, or choose comic files.')}</p>
          <input ref={autoInputRef} type="file" multiple accept={COMIC_FILE_ACCEPT}
            className="hidden" aria-label={t('Choose comic files')} data-testid="upload-auto-file-input"
            onChange={(event) => {
              if (event.target.files?.length) drop.choose(Array.from(event.target.files));
              event.target.value = '';
            }} />
          <Button type="button" disabled={uploading || queue.loading} onPress={() => autoInputRef.current?.click()}
            variant="primary" className="w-full" data-testid="upload-auto-file-btn">
            <Upload aria-hidden="true" />{t('Choose comic files')}
          </Button>
          <FolderImport disabled={uploading || queue.loading} onFiles={drop.choose} />
          <details>
            <summary className="cursor-pointer font-bold min-h-[44px]">{t('Add from a link')}</summary>
            <form onSubmit={openDirectUrl} className="space-y-2">
              <label htmlFor="upload-direct-url" className="block">{t('Direct HTTPS file URL')}</label>
              <div className="flex flex-wrap gap-2">
                <TextField id="upload-direct-url" type="url" dir="ltr" autoComplete="off" value={directUrl}
                  onChange={(event) => setDirectUrl(event.target.value)} placeholder="https://…" disabled={uploading}
                  className="flex-1 min-w-0 min-h-[48px] px-3 rounded-xl border"
                  style={{ backgroundColor: 'var(--reader-bg)', borderColor: 'var(--reader-text-muted)', color: 'var(--reader-text)' }} />
                <Button type="submit" disabled={uploading || !directUrl.trim()}>{t('Open file')}</Button>
              </div>
            </form>
          </details>
        </div>
        <ImportRecoveryNotice queue={queue} />
        {backgroundQueued && !queue.saving && <Status as="p">{t('Queued. Open Add a comic again to check your background conversion.')}</Status>}
        {!!background?.jobs.length && <section className="space-y-2" aria-label={t('Background conversions')}>
          <h3 className="text-base font-bold">{t('Background conversions')}</h3>
          <ul className="space-y-2">
            {background.jobs.map((job) => <li key={job.id} className="rounded-xl border p-3 space-y-1" style={{ borderColor: 'var(--reader-border)' }}>
              <p className="break-words font-bold"><bdi>{job.title}</bdi></p>
              {job.phase === 'ready' ? (
                <Button type="button" disabled={uploading} onPress={() => void openBackground(job.id, true)}>{t('Save to your comics')}</Button>
              ) : job.phase === 'failed' ? <>
                <Status as="p">{t('Conversion stopped. Your credit or free conversion was returned.')}</Status>
                <Button type="button" disabled={uploading} onPress={() => void openBackground(job.id, false)}>{t('Dismiss')}</Button>
              </> : <Status as="p">{t('Conversion pending')}</Status>}
            </li>)}
          </ul>
        </section>}
        {appendReview && active?.state === 'ready' && <section role="status" data-testid="import-append-review" className="space-y-2 rounded-xl border p-4" style={{ borderColor: 'var(--reader-border)' }}>
          <p>{t('Comic in your library')} <bdi>{appendReview.target.english_title}</bdi></p>
          <p>{plural(appendReview.chapters.length, '{count} chapter found', '{count} chapters found')}</p>
          <ul className="max-h-40 overflow-auto">
            {appendReview.chapters.map((chapter) => <li key={chapter.chapter_id}>
              {t('Chapter {chapterNumber}', { chapterNumber: chapter.chapter_number })}
              {chapterVolume(chapter.chapter_id) && <> · {t('Volume')} {chapterVolume(chapter.chapter_id)}</>}
            </li>)}
          </ul>
        </section>}
        <ImportQueueList queue={queue} duplicateWarnings={duplicateWarnings} onSave={save} consentScope={profileId + String(Boolean(ownKey))}
          canSave={!uploading && !queue.items.some((item) => item.selected && item.state === 'ready' && localModeFor(item) !== 'plain') &&
            (!queue.items.some((item) => item.selected && item.ai && !canRecoverAi(item)) || isSignedIn && online && !cloudCreditsExhausted)} />
        {active && active.chapterCount !== undefined && active.state === 'ready' && <p role="status">
          {plural(active.chapterCount, '{count} chapter found', '{count} chapters found')}
        </p>}
        {active && <ImportPreview profileUid={profileUid} key={active.id} item={active} duplicates={activeMatches} disabled={uploading}
          onChange={(change) => queue.patch(active.id, change)} onSkip={() => queue.skip(active.id)}
          onPrepareCover={(page) => importCoverPage(active, page)} />}
        {active?.state === 'ready' && canUseAi && <fieldset disabled={uploading} className="space-y-2">
          <legend className="font-bold">{t('How do you want to read it?')}</legend>
          <label className="flex gap-2 min-h-[44px] items-center">
            <input type="radio" name="upload-reading-method" className="h-5 w-5 shrink-0" checked={!active.ai && localMode === 'plain'}
              disabled={activeRecoveringAi || active.backgroundQuote !== undefined}
              onChange={() => changeReading(active, 'plain')} />
            {t('Show the pages')} · {t('Free and offline.')}
          </label>
          {availableOcr(active) && <>
            {isSignedIn && online && <label className="flex gap-2 min-h-[44px] items-center">
              <input type="radio" name="upload-reading-method" data-testid="upload-tab-local-ocr" className="h-5 w-5 shrink-0"
                checked={localSmart} onChange={() => changeReading(active, 'smart')} />
              {t('Smart')}
            </label>}
            <label className="flex gap-2 min-h-[44px] items-center">
              <input type="radio" name="upload-reading-method" data-testid="upload-tab-offline" className="h-5 w-5 shrink-0"
                checked={localOffline} onChange={() => changeReading(active, 'offline')} />
              {t('Recognize page images offline')}
            </label>
          </>}
          <label className="flex gap-2 min-h-[44px] items-center">
            <input type="radio" name="upload-reading-method" className="h-5 w-5 shrink-0" checked={active.ai}
              disabled={activeRecoveringAi || active.backgroundQuote !== undefined}
              onChange={() => changeReading(active, 'ai')} />
            {t('Read with AI')}
          </label>
          {(localSmart || localOffline) && <LocalOcrFields value={localOcr.options} onChange={localOcr.setOptions} allowFallback={localSmart} />}
          {localSmart && <label className="flex gap-3 items-start">
            <input type="checkbox" data-testid="local-account-save-consent" className="h-5 w-5 mt-1 shrink-0"
              checked={localSaveConsent === active.operationToken}
              onChange={(event) => setLocalSaveConsent(event.target.checked ? active.operationToken : undefined)} />
            {t('I want to save this comic to my KanaPanel account. Its page images and recognized text will be uploaded.')}
          </label>}
          {active.ai && <>
            {!activeRecoveringAi && <p>{t('Finds the words and translates them into this language: {language}. The pages go to KanaPanel and Google Gemini.', { language: menuLanguageName(readerLanguage) })}</p>}
            {canUseBackground && background?.quote !== null && background?.quote !== undefined && <label className="flex items-start gap-3 rounded-xl border p-3.5 cursor-pointer" style={{ borderColor: 'var(--reader-border)' }}>
              <input type="checkbox" className="mt-1 w-5 h-5 shrink-0" checked={approvedBackground !== undefined}
                onChange={(event) => {
                  setAiConsent(null);
                  const quote = background.quote;
                  setBackgroundChoice(event.target.checked && quote !== null ? { id: active.id, quote } : undefined);
                }} />
              <span>
                <span className="block font-bold">{t('Convert in the background')}</span>
                <span className="block">{background.quote === 0 ? t('Free background conversion') : t('Uses one credit. Your next background conversion is free if this one completes.')}</span>
                <span className="block">{t('Pages wait in a private Gemini batch that can take two days. Open Add a comic again to save the result privately.')}</span>
              </span>
            </label>}
            {approvedBackground === undefined && (active.backgroundQuote === undefined || activeRecoveringAi) && <label className="flex gap-2 min-h-[44px] items-center">
              <input type="checkbox" className="h-5 w-5 shrink-0" checked={aiConsent === active.id}
                onChange={(event) => setAiConsent(event.target.checked ? active.id : null)} />
              {activeRecoveringAi ? t('Check for the finished conversion')
                : ownKey ? t('Convert with my key') : t('Convert (uses 1 conversion)')}
            </label>}
            {!isSignedIn && <Button type="button" onClick={onSignIn}>
              <LogIn aria-hidden="true" />{t('Sign in with Google')}
            </Button>}
          </>}
        </fieldset>}
        {localOcr.status && <Status as="p">{localOcr.status}</Status>}
        {localOcr.preview && <LocalOcrPreview {...localOcr.preview} />}
        {localOcr.running && <Button type="button" onPress={queue.cancel}>{t('Cancel local OCR')}</Button>}
        {isSignedIn && online && localMode === 'plain' && <>
          <label className="flex gap-3 items-start">
            <input type="checkbox" className="h-5 w-5 mt-1 shrink-0" checked={saveToAccount}
              onChange={(event) => setSaveToAccount(event.target.checked)} disabled={uploading || shareToCommunity} />
            {t('Save a copy to my account so this comic is available on my other devices.')}
          </label>
          <label className="flex gap-3 items-start rounded-xl border p-3.5"
            style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}>
            <input type="checkbox" className="h-5 w-5 mt-1 shrink-0"
              checked={shareToCommunity && !appendReview && !active?.appendToExisting && approvedBackground === undefined && active?.backgroundQuote === undefined}
              disabled={uploading || Boolean(appendReview || active?.appendToExisting) || approvedBackground !== undefined || active?.backgroundQuote !== undefined}
              onChange={(event) => setShareToCommunity(event.target.checked)} />
            <span>
              <span className="font-bold flex items-center gap-1.5"><Globe className="w-4 h-4 shrink-0" aria-hidden="true" />{t('Share with other readers')}</span>
              <span className="block text-sm">{t('Shows this comic to every reader (with your display name, original creator credit, and source link — your email is never shown). You can delete your own upload anytime, and community members can report copyright or safety issues.')}</span>
            </span>
          </label>
        </>}
        {(error || drop.dropError) && <Status as="p" tone="error" className="font-bold">{t(error || drop.dropError)}</Status>}
        {aiBusy !== null && <ConversionProgressBar progress={progress} startingLabel={t('Uploading and preparing pages...')} />}
        {isSignedIn && online && (
          <details open={Boolean(active?.ai) || (!queue.items.length && initialMode === 'cloud-pdf')}>
            <summary className="cursor-pointer font-bold min-h-[44px]">{t('AI conversions')}</summary>
          <section
            aria-label={t('AI conversions')}
            data-testid="cloud-ai-cost-notice"
            className="rounded-2xl border p-4 space-y-4"
            style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}
          >
              <div data-testid="cloud-quota-summary" className="space-y-1">
                <h3 className="text-base font-bold tabular-nums">
                  {ownKey
                    ? t('Using your own Gemini key')
                    : quota?.isUnlimitedAdmin
                      ? t('Administrator: unlimited AI conversions')
                      : quota
                        ? t('AI conversions left: {count}', { count: quota.totalRemaining })
                        : loadingQuota
                          ? t('Checking your AI conversions...')
                          : t('Read with AI')}
                </h3>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                  {ownKey
                    ? t('Google bills your key directly. KanaPanel credits are not used.')
                    : t('Your first AI conversion is free')}
                </p>
              </div>

              {monthlyPlan?.current && (
                <MonthlyPlan
                  plan={monthlyPlan.current}
                  credits={monthlyPlan.credits}
                  onChange={(current) => setMonthlyPlan({ ...monthlyPlan, current })}
                />
              )}

              {!ownKey && stripeEnabled && (
                <div className="space-y-2">
                  <h4 className="text-sm font-bold">{t('Add conversions')}</h4>
                  <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                    {t('We are not trying to make money, but we pay for the AI and the server each time a comic is converted. These packs help pay for that.')}
                  </p>
                  <div data-testid="credit-packs-grid" className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {packs.map((pack) => (
                      <Button variant="unstyled"
                        key={pack.id}
                        type="button"
                        disabled={uploading || opening !== null}
                        data-testid={`buy-credit-pack-${pack.credits}`}
                        onClick={() => void pay({ packId: pack.id })}
                        className="min-h-[64px] p-2.5 rounded-xl border text-start disabled:opacity-55"
                        style={{ borderColor: 'var(--reader-text-muted)', backgroundColor: 'var(--reader-bg)' }}
                      >
                        <span className="block text-sm font-bold tabular-nums">{t('Chapters: {count}', { count: `+${pack.credits}` })}</span>
                        <span className="block text-sm tabular-nums" style={{ color: 'var(--reader-text-muted)' }}>
                          {opening === pack.id ? t('Opening...') : pack.priceDisplay}
                        </span>
                      </Button>
                    ))}
                  </div>
                  {monthlyPlan?.forSale && !monthlyPlan.current && (
                    <>
                      <Button variant="unstyled"
                        type="button"
                        disabled={uploading || opening !== null}
                        data-testid="buy-monthly-plan"
                        onClick={() => void pay({ packId: 'monthly' })}
                        className="w-full min-h-[64px] p-2.5 rounded-xl border text-start disabled:opacity-55"
                        style={{ borderColor: 'var(--reader-text-muted)', backgroundColor: 'var(--reader-bg)' }}
                      >
                        <span className="block text-sm font-bold tabular-nums">
                          {t('Chapters each month: {count}', { count: `+${monthlyPlan.credits}` })}
                        </span>
                        <span className="block text-sm tabular-nums" style={{ color: 'var(--reader-text-muted)' }}>
                          {opening === 'monthly' ? t('Opening...') : t('{price} each month', { price: monthlyPlan.priceDisplay })}
                        </span>
                      </Button>
                      <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                        {t('For readers who convert a lot. You pay again each month until you stop it here, with one button. Conversions you have not used stay yours.')}
                      </p>
                    </>
                  )}
                  {tips.length > 0 && (
                    <details data-testid="tips">
                      <summary className="min-h-[48px] flex items-center text-sm font-bold underline underline-offset-4 cursor-pointer">
                        {t('Give a tip')}
                      </summary>
                      <div className="space-y-2">
                        <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                          {t('A tip helps pay for the AI and the server. You pay once, and it adds nothing to your account.')}
                        </p>
                        <div className="grid grid-cols-3 gap-2">
                          {tips.map((dollars) => (
                            <Button variant="unstyled"
                              key={dollars}
                              type="button"
                              disabled={uploading || opening !== null}
                              data-testid={`tip-${dollars}`}
                              onClick={() => void pay({ tip: dollars })}
                              className="min-h-[48px] p-2.5 rounded-xl border text-sm font-bold tabular-nums disabled:opacity-55"
                              style={{ borderColor: 'var(--reader-text-muted)', backgroundColor: 'var(--reader-bg)' }}
                            >
                              {opening === `tip-${dollars}` ? t('Opening...') : `$${dollars}`}
                            </Button>
                          ))}
                        </div>
                      </div>
                    </details>
                  )}
                  {billingNotice && (
                    <p role="status" data-testid="billing-notice" className="text-sm font-bold">
                      {t(billingNotice)}
                    </p>
                  )}
                </div>
              )}

              {ownKey ? (
                <OwnKey id="gemini" disabled={uploading} />
              ) : (
                <details data-testid="own-key-section">
                  <summary className="min-h-[48px] flex items-center text-sm font-bold underline underline-offset-4 cursor-pointer">
                    {t('Use my own Gemini key')}
                  </summary>
                  <div className="pt-1">
                    <OwnKey id="gemini" />
                  </div>
                </details>
              )}
          </section>
          </details>
        )}
        {onOpenPipelineGuide && (
          <details>
            <summary className="cursor-pointer font-bold min-h-[44px]">{t('Advanced options')}</summary>
            <p>{t('A comic you processed on a computer uses no AI conversions. Add as many as you want.')}</p>
            <Button type="button" data-testid="upload-open-pipeline-guide-btn" onClick={onOpenPipelineGuide}
              className="mt-2"><Terminal aria-hidden="true" />{t('How to make one')}</Button>
          </details>
        )}
      </div>
    </Sheet>
  );
}
