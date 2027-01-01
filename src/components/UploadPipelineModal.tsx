import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  CloudUpload,
  FolderUp,
  Globe,
  Images,
  Infinity as InfinityIcon,
  LogIn,
  Terminal,
  Upload,
} from 'lucide-react';
import type {
  ChapterData,
  CloudQuotaStatus,
  CreditPackInfo,
  MonthlyPlanInfo,
  SeriesEntry,
  SeriesManifest,
} from '../types/reader';
import { comicSlug, comicTitleKey } from '../native/comicImport';
import { resolveApiUrl } from '../utils/profileStorage';
import { MonthlyPlan } from './MonthlyPlan';
import { auth, getFirebaseAuthHeaders } from '../firebase';
import { loadOwnComicDetails } from '../services/firestoreService';
import { notifyInBackground, runConversion, type ConversionProgress } from '../utils/conversionClient';
import { useOwnKey } from '../utils/ownKeys';
import { OwnKey } from './OwnKey';
import { ConversionProgressBar } from './ConversionProgressBar';
import { Sheet } from './Sheet';
import { unzipComic, readProcessedComic, readMokuroComic, readCbzComic, readImageZipComic, readEpubComic, type ProcessedComic } from '../utils/processedComic';
import { mainLanguage } from '../utils/comicLine';
import { UNKNOWN_LANGUAGE } from '../utils/languages';
import { MAX_CLOUD_UPLOAD_PAGES, MAX_PDF_BYTES, sanitizeAttributionUrl } from '../utils/pdfUploadHelper';
import { groupUploadPages, hasPossibleDuplicateFiles, placeUploadedChapter, suggestComicGrouping, suggestComicMetadata, validVolume } from '../utils/uploadSuggestions';
import { msg, t } from '../i18n/messages';
import { downloadComic } from '../native/downloadComic';
import { createBrowserOcrWorker, recognizeBrowserPages, type LocalOcrPage } from '../utils/browserLocalOcr';
import { recognizeNativeLocalPage, supportsNativeLocalOcr } from '../native/localOcr';
import { applyContextualCorrections, contextualLocalCorrections, mergeAiFallbackPage, retryBrowserLocalRegions, uncertainLocalBoxes } from '../utils/localOcrRetry';
import { buildLocalOcrChapter } from '../utils/localOcrChapter';
import { buildLocalOcrExport } from '../utils/localOcrExport';
import { Button, Status, TextField } from '../ui/components';

export interface UploadedPipelineResult {
  series: SeriesEntry;
  manifest: SeriesManifest;
  chapters: Array<ChapterData & { data_url: string; has_spaced_kana: boolean }>;
  uploadedImageCount: number;
  shareToCommunity: boolean;
  /** A pending background result must be saved to this account before its receipt is cleared. */
  accountUid?: string;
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
}

export type UploadMode = 'cloud-pdf' | 'local-ocr' | 'offline' | 'python-folder';

const isLocalOcrMode = (mode: UploadMode) => mode === 'local-ocr' || mode === 'offline';

const DEFAULT_CREDIT_PACKS: CreditPackInfo[] = [
  { id: 'pack_2', credits: 2, label: msg('+2 Comics'), priceCents: 199, priceDisplay: '$1.99' },
  { id: 'pack_5', credits: 5, label: msg('+5 Comics'), priceCents: 449, priceDisplay: '$4.49', popular: true },
  { id: 'pack_10', credits: 10, label: msg('+10 Comics'), priceCents: 799, priceDisplay: '$7.99' },
  { id: 'pack_20', credits: 20, label: msg('+20 Comics'), priceCents: 1499, priceDisplay: '$14.99' },
];

interface UploadPipelineModalProps {
  initialMode?: UploadMode;
  isSignedIn: boolean;
  userId: string | null;
  /** Slugs of the comics that the reader already has. */
  ownSeries: readonly SeriesEntry[];
  /** What the lines are translated into. */
  readerLanguage: string;
  onSignIn?: () => void;
  onOpenPipelineGuide?: () => void;
  onUploadComplete: (result: UploadedPipelineResult) => Promise<boolean>;
  onClose: () => void;
}

/** The form is taller than a phone screen, so bring a new error to the reader. */
const showError = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'center' });

/** Convert normalized page data back to the processed upload contract; this path never invokes AI. */
function filesForProcessedComic(comic: ProcessedComic): Array<{ file: File; path: string }> {
  const files: Array<{ file: File; path: string }> = [];
  for (const chapter of comic.chapters) {
    const path = `${chapter.chapter_id}/data.json`;
    const assigned = new Map<string, string>();
    const panels = chapter.panels.map((panel) => {
      const bytes = comic.images.get(panel.image_url);
      if (!bytes) return panel;
      let imagePath = assigned.get(panel.image_url);
      if (!imagePath) {
        const sourceName = panel.image_url.split('/').pop() || 'page.jpg';
        const name = `${assigned.size + 1}_${sourceName}`;
        imagePath = `${chapter.chapter_id}/${name}`;
        assigned.set(panel.image_url, imagePath);
        files.push({ file: new File([bytes], name), path: imagePath });
      }
      return { ...panel, image_url: imagePath };
    });
    files.push({ file: new File([JSON.stringify({ ...chapter, panels })], 'data.json', { type: 'application/json' }), path });
  }
  return files;
}

const LocalOcrPageImage: React.FC<{ file: File; pageNumber: number }> = ({ file, pageNumber }) => {
  const [src, setSrc] = useState('');
  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    setSrc(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);
  return <img src={src} alt={t('Page image {pageNumber}', { pageNumber })} className="max-h-80 w-full object-contain rounded-lg" />;
};

export const UploadPipelineModal: React.FC<UploadPipelineModalProps> = ({
  initialMode = 'cloud-pdf',
  isSignedIn,
  userId,
  ownSeries,
  readerLanguage,
  onSignIn,
  onOpenPipelineGuide,
  onUploadComplete,
  onClose,
}) => {
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const filesInputRef = useRef<HTMLInputElement | null>(null);
  const autoInputRef = useRef<HTMLInputElement | null>(null);
  const autoFieldsRef = useRef({ title: true, slug: true, author: true, url: true });
  const groupingEdited = useRef({ chapter: false, volume: false });
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const [mode, setMode] = useState<UploadMode>(initialMode);
  const modeChosenRef = useRef(false);
  const [ocrLanguage, setOcrLanguage] = useState('');
  const [ocrDirection, setOcrDirection] = useState<'horizontal' | 'vertical' | 'rtl'>('horizontal');
  const [localUploadConsent, setLocalUploadConsent] = useState(false);
  const [allowCloudFallback, setAllowCloudFallback] = useState(false);
  const [allowUncertainAiFallback, setAllowUncertainAiFallback] = useState(false);
  const [allowTextCorrection, setAllowTextCorrection] = useState(false);
  const [englishTitle, setEnglishTitle] = useState('');
  const [japaneseTitle, setJapaneseTitle] = useState('');
  const [seriesSlug, setSeriesSlug] = useState('');
  const [originalAuthor, setOriginalAuthor] = useState('');
  const [sourcePublisher, setSourcePublisher] = useState('');
  const [startUrl, setStartUrl] = useState('');
  const [chapterNumber, setChapterNumber] = useState('1');
  const [volume, setVolume] = useState('');
  const [groupableComic, setGroupableComic] = useState<ProcessedComic | null>(null);
  const [duplicateFiles, setDuplicateFiles] = useState(false);
  /** The comic and chapter that the reader agreed to add to a comic they already have. */
  const agreedRef = useRef('');
  const replaceRef = useRef('');
  const [chapterTitle, setChapterTitle] = useState('');
  const [shareToCommunity, setShareToCommunity] = useState(false);

  const [cloudFiles, setCloudFiles] = useState<File[]>([]);
  const [selectedPageFiles, setSelectedPageFiles] = useState<File[]>([]);
  const [useAiForPageImages, setUseAiForPageImages] = useState(false);
  const [pythonFiles, setPythonFiles] = useState<Array<{ file: File; path: string }>>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [ocrPreview, setOcrPreview] = useState<LocalOcrPage[]>([]);
  const [ocrPreviewFiles, setOcrPreviewFiles] = useState<File[]>([]);
  const [ocrPreviewIndex, setOcrPreviewIndex] = useState(0);
  const ocrControllerRef = useRef<AbortController | null>(null);

  const applyGrouping = (files: File[], editableNumbers: boolean) => {
    agreedRef.current = '';
    replaceRef.current = '';
    setDuplicateFiles(hasPossibleDuplicateFiles(files));
    const grouping = suggestComicGrouping(files.map((file) => file.webkitRelativePath || file.name));
    if (autoFieldsRef.current.title && grouping.title) setEnglishTitle(grouping.title.slice(0, 160));
    if (autoFieldsRef.current.author && grouping.author) setOriginalAuthor(grouping.author);
    if (editableNumbers) {
      if (!groupingEdited.current.chapter) setChapterNumber(String(grouping.chapter ?? 1));
      if (!groupingEdited.current.volume) setVolume(grouping.volume ? String(grouping.volume) : '');
    }
    return grouping;
  };

  const applyArchiveMetadata = (comic: ProcessedComic, fallbackTitle: string) => {
    if (autoFieldsRef.current.title) setEnglishTitle(comic.title || fallbackTitle);
    if (autoFieldsRef.current.slug) setSeriesSlug(comic.slug);
    if (autoFieldsRef.current.author) setOriginalAuthor(comic.author);
    if (autoFieldsRef.current.url) setStartUrl(comic.sourceUrl);
  };

  // Server-authoritative Cloud AI upload quota & top-up packs
  const [quota, setQuota] = useState<CloudQuotaStatus | null>(null);
  const [packs, setPacks] = useState<CreditPackInfo[]>(DEFAULT_CREDIT_PACKS);
  const [stripeEnabled, setStripeEnabled] = useState(false);
  const [monthlyPlan, setMonthlyPlan] = useState<MonthlyPlanInfo | null>(null);
  const [tips, setTips] = useState<number[]>([]);
  const [progress, setProgress] = useState<ConversionProgress>({ done: 0, total: 0 });
  const ownKey = useOwnKey('gemini');
  const [loadingQuota, setLoadingQuota] = useState(false);
  /** The button that is opening Stripe's page. */
  const [opening, setOpening] = useState<string | null>(null);
  const [billingNotice, setBillingNotice] = useState<string | null>(null);
  const [directUrl, setDirectUrl] = useState('');
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [backgroundState, setBackground] = useState<{ owner: string; data: BackgroundUploads } | null>(null);
  const backgroundOwner = isSignedIn ? auth.currentUser?.uid : undefined;
  const background = backgroundOwner && backgroundState?.owner === backgroundOwner ? backgroundState.data : null;
  const [backgroundChoice, setBackgroundChoice] = useState(false);
  const backgroundAttempt = useRef<{ input: string; id: string } | null>(null);

  const fetchBackground = useCallback(async () => {
    if (!backgroundOwner) return;
    try {
      const headers = await getFirebaseAuthHeaders();
      if (auth.currentUser?.uid !== backgroundOwner) return;
      const res = await fetch(resolveApiUrl('/api/upload/background'), { headers });
      if (!res.ok) return;
      const data = await res.json() as BackgroundUploads;
      if (auth.currentUser?.uid === backgroundOwner) setBackground({ owner: backgroundOwner, data });
    } catch {
      // A connection drop does not cancel a submitted job.
    }
  }, [backgroundOwner]);

  useEffect(() => {
    setBackgroundChoice(false);
    backgroundAttempt.current = null;
    setBackground(null);
    if (!backgroundOwner) return;
    void fetchBackground();
    const timer = window.setInterval(() => void fetchBackground(), 15_000);
    return () => window.clearInterval(timer);
  }, [backgroundOwner, fetchBackground]);


  const fetchQuota = useCallback(async () => {
    if (!isSignedIn) {
      setQuota(null);
      return;
    }
    setLoadingQuota(true);
    try {
      const authHeaders = await getFirebaseAuthHeaders();
      const res = await fetch(resolveApiUrl('/api/upload/quota'), {
        headers: authHeaders,
      });
      if (res.ok) {
        const data = (await res.json()) as {
          quota?: CloudQuotaStatus;
          packs?: CreditPackInfo[];
          billingProviders?: { stripeEnabled: boolean };
          monthlyPlan?: MonthlyPlanInfo;
          tips?: number[];
        };
        if (data.quota) setQuota(data.quota);
        if (Array.isArray(data.packs) && data.packs.length > 0) setPacks(data.packs);
        setStripeEnabled(Boolean(data.billingProviders?.stripeEnabled));
        setMonthlyPlan(data.monthlyPlan ?? null);
        setTips(data.tips ?? []);
      }
    } catch {
      // Keep defaults on transient offline state
    } finally {
      setLoadingQuota(false);
    }
  }, [isSignedIn]);

  useEffect(() => {
    if (isSignedIn) {
      void fetchQuota();
    }
  }, [isSignedIn, fetchQuota]);

  useEffect(() => {
    if (mode !== 'local-ocr') setAllowTextCorrection(false);
  }, [mode]);

  const activeFiles = mode === 'cloud-pdf' || isLocalOcrMode(mode) ? cloudFiles : pythonFiles;
  const backgroundOption = isSignedIn && !ownKey && mode === 'cloud-pdf' && background?.enabled &&
    background.quote !== null && cloudFiles.length > 0 && cloudFiles.length <= background.maxPages &&
    cloudFiles.every((file) => file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name));
  const useBackground = Boolean(backgroundChoice && backgroundOption);
  const cloudCreditsExhausted =
    (mode === 'cloud-pdf' || (mode === 'local-ocr' && allowCloudFallback)) &&
    isSignedIn &&
    !ownKey &&
    quota !== null &&
    !quota.isUnlimitedAdmin &&
    quota.totalRemaining <= 0 && !(useBackground && background?.quote === 0);

  const pay = async (what: { packId: string } | { tip: number }) => {
    setError(null);
    setBillingNotice(null);

    if (!isSignedIn) {
      onSignIn?.();
      return;
    }

    setOpening('tip' in what ? `tip-${what.tip}` : what.packId);
    try {
      const authHeaders = await getFirebaseAuthHeaders();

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

  const handleCloudFilesSelected = (fileList: FileList | File[] | null) => {
    setError(null);
    setStatusMessage(null);
    setLocalUploadConsent(false);
    setAllowCloudFallback(false);
    setAllowUncertainAiFallback(false);
    setAllowTextCorrection(false);
    setOcrPreview([]);
    setOcrPreviewFiles([]);
    setOcrPreviewIndex(0);
    if (!fileList || fileList.length === 0) return;
    setCloudFiles([]);
    const picked = Array.from(fileList).filter((f) =>
      /\.(pdf|png|jpg|jpeg|webp)$/i.test(f.name)
    );
    if (picked.length === 0) {
      setError(t('Choose a PDF, or PNG, JPG or WebP page images.'));
      return;
    }
    setCloudFiles(picked);

    setGroupableComic(null);
    applyGrouping(picked, true);
  };

  const handleAutoFilesSelected = async (fileList: FileList | File[] | null) => {
    if (!fileList?.length) return;
    setLocalUploadConsent(false);
    setAllowCloudFallback(false);
    setAllowUncertainAiFallback(false);
    setAllowTextCorrection(false);
    setOcrPreview([]);
    setOcrPreviewFiles([]);
    const picked = Array.from(fileList);
    setSelectedPageFiles([]);
    setUseAiForPageImages(modeChosenRef.current && mode === 'cloud-pdf');
    const archives = picked.filter((file) => /\.(epub|zip|cbz)$/i.test(file.name));
    const mokuroFiles = picked.filter((file) => /\.mokuro$/i.test(file.name));
    const pdfs = picked.filter((file) => /\.pdf$/i.test(file.name));
    const pages = picked.filter((file) => /\.(png|jpe?g|webp)$/i.test(file.name));
    if (archives.length || mokuroFiles.length) {
      if (archives.length > 1 || mokuroFiles.length > 1 || (archives.length === 0 && mokuroFiles.length > 0) || picked.length !== archives.length + mokuroFiles.length) {
        setPythonFiles([]);
        setCloudFiles([]);
        setEnglishTitle('');
        setSeriesSlug('');
        setOriginalAuthor('');
        setStartUrl('');
        autoFieldsRef.current = { title: true, slug: true, author: true, url: true };
        setError(t('Choose one EPUB, ZIP, or CBZ file, optionally with its matching Mokuro file.'));
        return;
      }
      setMode('python-folder');
      setCloudFiles([]);
      await handlePythonFilesSelected(picked);
      return;
    }
    if (pdfs.length) {
      if (pdfs.length > 1 || pages.length) {
        setCloudFiles([]);
        setPythonFiles([]);
        setError(t('Choose one PDF or page images, not both.'));
        return;
      }
      setMode('cloud-pdf');
      setPythonFiles([]);
      handleCloudFilesSelected(picked);
      return;
    }
    if (pages.length) {
      if (pages.length !== picked.length) {
        setCloudFiles([]);
        setPythonFiles([]);
        setError(t('Choose page images of one kind at a time.'));
        return;
      }
      setError(null);
      setStatusMessage(null);
      setSelectedPageFiles(pages);
      try {
        const entries = await Promise.all(pages.map(async (file) => ({
          path: file.webkitRelativePath || file.name,
          bytes: new Uint8Array(await file.arrayBuffer()) as Uint8Array<ArrayBuffer>,
        })));
        const grouping = applyGrouping(pages, true);
        const suggestedTitle = grouping.title;
        const comic = readImageZipComic(entries, suggestedTitle);
        if (!modeChosenRef.current) setMode('local-ocr');
        setCloudFiles(pages);
        setGroupableComic(comic.chapters.length === 1 ? comic : null);
        setPythonFiles(filesForProcessedComic(comic));
        applyArchiveMetadata(comic, suggestedTitle);
        if (autoFieldsRef.current.author && !comic.author && grouping.author) setOriginalAuthor(grouping.author);
      } catch (err) {
        setCloudFiles([]);
        setPythonFiles([]);
        setEnglishTitle('');
        setSeriesSlug('');
        setOriginalAuthor('');
        setStartUrl('');
        autoFieldsRef.current = { title: true, slug: true, author: true, url: true };
        setError(err instanceof Error ? err.message : t('The comic file could not be opened.'));
      }
      return;
    }
    setError(t('Choose a PDF, page images, EPUB, ZIP, CBZ, or Mokuro files.'));
  };

  const openDirectUrl = async () => {
    setError(null);
    try {
      const file = await downloadComic(directUrl);
      setDirectUrl('');
      await handleAutoFilesSelected([file]);
    } catch (err) {
      setCloudFiles([]);
      setPythonFiles([]);
      setEnglishTitle('');
      setSeriesSlug('');
      setOriginalAuthor('');
      setStartUrl('');
      autoFieldsRef.current = { title: true, slug: true, author: true, url: true };
      setError(err instanceof RangeError
        ? t('This comic file is too large. Split it into files with fewer chapters.')
        : t('Cannot open this link. Check that it goes straight to a file and the host allows downloads from other apps.'));
    }
  };

  const handlePythonFilesSelected = async (fileList: FileList | File[] | null) => {
    setError(null);
    setStatusMessage(null);
    if (!fileList || fileList.length === 0) return;
    const picked = Array.from(fileList);
    setPythonFiles([]);
    setCloudFiles([]);
    setGroupableComic(null);
    applyGrouping(picked, false);
    const archives = picked.filter((file) => /\.(zip|cbz|epub)$/i.test(file.name));
    const mokuroFiles = picked.filter((file) => /\.mokuro$/i.test(file.name));
    if (archives.length && (archives.length > 1 || mokuroFiles.length > 1 || picked.length !== archives.length + mokuroFiles.length)) {
      setError(t('Choose one EPUB, ZIP, or CBZ file, optionally with its matching Mokuro file.'));
      return;
    }
    const [archive] = archives;
    const [mokuro] = mokuroFiles;
    if (mokuro && !archive) {
      setEnglishTitle('');
      setSeriesSlug('');
      setOriginalAuthor('');
      setStartUrl('');
      autoFieldsRef.current = { title: true, slug: true, author: true, url: true };
      setError(t('Choose the matching .zip or .cbz file with this .mokuro file.'));
      return;
    }
    if (archive) {
      try {
        const entries = await unzipComic(archive);
        const isEpub = /\.epub$/i.test(archive.name) || entries.some(({ path }) => /^META-INF\/container\.xml$/i.test(path));
        const isCbz = /\.cbz$/i.test(archive.name);
        const hasProcessedData = entries.some(({ path }) => /(?:^|\/)(?:manifest|data)\.json$/i.test(path));
        const grouping = suggestComicGrouping([archive.name]);
        const titleFromName = grouping.title || suggestComicMetadata(archive.name).title;
        const comic = mokuro
          ? readMokuroComic(JSON.parse(await mokuro.text()), entries)
          : isEpub
            ? readEpubComic(entries, titleFromName)
            : isCbz
              ? readCbzComic(entries, titleFromName)
              : hasProcessedData
                ? readProcessedComic(entries)
                : readImageZipComic(entries, titleFromName);
        setPythonFiles(mokuro || isEpub || isCbz || !hasProcessedData
          ? filesForProcessedComic(comic)
          : entries.map(({ path, bytes }) => ({ file: new File([bytes], path.split('/').pop() ?? path), path })));
        if ((mokuro || isEpub || isCbz || !hasProcessedData) && comic.chapters.length === 1) {
          setGroupableComic(comic);
          applyGrouping([archive], true);
          if (!groupingEdited.current.chapter && !grouping.chapter) setChapterNumber(String(comic.chapters[0].chapter_number));
        }
        applyArchiveMetadata(comic, titleFromName);
        const suggestion = suggestComicMetadata(archive.name);
        if (autoFieldsRef.current.author && !comic.author && suggestion.author) setOriginalAuthor(suggestion.author);
      } catch (err) {
        const message = err instanceof Error ? err.message : t('The comic file could not be opened.');
        setPythonFiles([]);
        setEnglishTitle('');
        setSeriesSlug('');
        setOriginalAuthor('');
        setStartUrl('');
        autoFieldsRef.current = { title: true, slug: true, author: true, url: true };
        setError(message.startsWith('A Mokuro page image is missing:')
          ? t('A page image listed in the Mokuro file is missing from the archive: {file}', { file: message.slice(message.indexOf(':') + 1).trim() })
          : message);
      }
      return;
    }
    if (picked.some((f) => /\.mokuro$/i.test(f.name))) {
      setPythonFiles([]);
      setEnglishTitle('');
      setSeriesSlug('');
      setOriginalAuthor('');
      setStartUrl('');
      autoFieldsRef.current = { title: true, slug: true, author: true, url: true };
      setError(t('Choose the matching .zip or .cbz file with this .mokuro file.'));
      return;
    }
    const allowed = picked
      .filter((f) => /\.(json|webp|jpg|jpeg|png)$/i.test(f.name))
      .map((file) => ({ file, path: file.webkitRelativePath || file.name }));
    setPythonFiles(allowed);

    const firstRel = allowed[0]?.file.webkitRelativePath || '';
    if (firstRel && !seriesSlug) {
      const topFolder = firstRel.split('/')[0];
      if (topFolder && !/^chapter_/i.test(topFolder)) {
        const suggestedTitle = suggestComicMetadata(topFolder).title;
        const suggestion = suggestComicMetadata(topFolder);
        const inferredSlug = comicSlug(suggestedTitle);
        setSeriesSlug(inferredSlug);
        if (autoFieldsRef.current.title) {
          setEnglishTitle(suggestedTitle);
        }
        if (autoFieldsRef.current.author && suggestion.author) setOriginalAuthor(suggestion.author);
      }
    }
  };

  const openBackground = async (id: string, ready: boolean) => {
    if (!backgroundOwner || auth.currentUser?.uid !== backgroundOwner) return;
    setUploading(true);
    setError(null);
    try {
      const endpoint = resolveApiUrl(`/api/upload/background/${id}`);
      const headers = await getFirebaseAuthHeaders();
      if (auth.currentUser?.uid !== backgroundOwner) return;
      if (ready) {
        const res = await fetch(endpoint, { headers });
        if (!res.ok) throw new Error(t('This background conversion could not be opened. Please try again.'));
        const result = await res.json() as BackgroundUploadResult;
        if (auth.currentUser?.uid !== backgroundOwner) return;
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
          },
          manifest,
          chapters: result.chapters,
          uploadedImageCount: result.uploadedImageCount,
          shareToCommunity: false,
          accountUid: backgroundOwner,
        });
        if (!saved) throw new Error(t('Upload failed.'));
      }
      if (auth.currentUser?.uid !== backgroundOwner) return;
      const acknowledged = await fetch(endpoint, { method: 'DELETE', headers });
      if (!acknowledged.ok) throw new Error(t('This background conversion could not be cleared. Please try again.'));
      if (ready) onClose();
      else await fetchBackground();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Upload failed.'));
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const isCurrentUser = () => mounted.current && auth.currentUser?.uid === userId;
    if (uploading || !isSignedIn || !userId || !isCurrentUser()) return;
    setError(null);
    setStatusMessage(null);

    if (cloudCreditsExhausted) {
      setError(
        t('You have used your free AI conversion. Add credits or your own Gemini key above, or upload a comic you processed yourself.')
      );
      return;
    }

    const cleanEnglish = englishTitle.trim();
    if (!cleanEnglish) {
      setError(t('Enter the title.'));
      return;
    }
    const matchingSeries = ownSeries.filter((series) =>
      [series.english_title, series.series_title].some((title) => comicTitleKey(title) === comicTitleKey(cleanEnglish)));
    const finalSlug = comicSlug(seriesSlug.trim() || (matchingSeries.length === 1 ? matchingSeries[0].series_slug : cleanEnglish));
    if (activeFiles.length === 0) {
      setError(
        mode === 'cloud-pdf' || isLocalOcrMode(mode)
          ? t('Choose a PDF or page images.')
          : t('Please select your processed folder or chapter data.json + WebP panel files.')
      );
      return;
    }
    if (mode === 'cloud-pdf' &&
        groupUploadPages(cloudFiles, (file) => file.webkitRelativePath || file.name).hasMixedChapters) {
      setError(t('The selected pages may belong to different chapters. Choose pages for one chapter at a time when using AI.'));
      return;
    }

    const chapterVolume = validVolume(volume);
    if (volume.trim() && !chapterVolume && (mode === 'cloud-pdf' || groupableComic)) {
      setError(t('Enter a volume number from 1 to 9999.'));
      return;
    }
    const joining = `${finalSlug}|${chapterNumber}|${volume}`;
    const cleanAuthor = originalAuthor.trim().slice(0, 160);
    const cleanPublisher = sourcePublisher.trim().slice(0, 160);
    const cleanSourceUrl = sanitizeAttributionUrl(startUrl, 500);

    setUploading(true);
    setStatusMessage(
      mode === 'cloud-pdf'
        ? t('Uploading, and reading the pages with AI. This can take a minute. Files: {count}', { count: activeFiles.length })
        : isLocalOcrMode(mode)
          ? t('Reading pages on this device. The page images stay here during recognition. Files: {count}', { count: activeFiles.length })
          : t('Uploading. Files: {count}', { count: activeFiles.length })
    );

    try {
      // The library is paginated and its in-flight read may predate a recent upload.
      const alreadySaved = ownSeries.some((series) => series.series_slug === finalSlug) ||
        Boolean(await loadOwnComicDetails(userId, finalSlug));
      if (!isCurrentUser()) return;
      const confirmReplacement = !useBackground && alreadySaved && replaceRef.current !== joining;
      const confirmFiles = duplicateFiles && agreedRef.current !== joining;
      if (confirmReplacement || confirmFiles) {
        if (confirmReplacement) replaceRef.current = joining;
        if (confirmFiles) agreedRef.current = joining;
        setError(
          [
            confirmReplacement && (mode === 'cloud-pdf' || groupableComic
              ? t('You already have this comic. This adds chapter {chapterNumber} to it. If it has a chapter {chapterNumber}, that one is replaced. Press the button again to go on, or change the chapter number.', { chapterNumber })
              : t('You already have this comic. This adds the chapters to it, and replaces chapters that have the same number. Press the button again to go on.')),
            confirmFiles && t('Some selected files may be duplicates. Submit again to keep them all.'),
          ].filter(Boolean).join(' ')
        );
        return;
      }
      setStatusMessage(
        useBackground
          ? t('Uploading pages for background conversion…')
          : mode === 'cloud-pdf'
          ? t('Uploading, and reading the pages with AI. This can take a minute. Files: {count}', { count: activeFiles.length })
          : t('Uploading. Files: {count}', { count: activeFiles.length })
      );

      const formData = new FormData();
      formData.append('seriesSlug', finalSlug);
      formData.append('englishTitle', cleanEnglish);
      formData.append('japaneseTitle', japaneseTitle.trim() || cleanEnglish);
      formData.append('titleKana', japaneseTitle.trim() || cleanEnglish);
      formData.append('originalAuthor', cleanAuthor);
      formData.append('sourcePublisher', cleanPublisher);
      formData.append('startUrl', cleanSourceUrl);
      formData.append('language', readerLanguage);
      formData.append('replaceChapters', String(replaceRef.current === joining));

      const safeChNum = validVolume(chapterNumber) ?? 1;
      let useCloudOcr = mode === 'cloud-pdf';
      let usedSelectedAiFallback = false;
      if (isLocalOcrMode(mode)) {
        if (!ocrLanguage) throw new Error(t('Choose the language printed on the pages.'));
        if (mode !== 'offline' && !localUploadConsent) throw new Error(t('Confirm that you want to upload these pages and recognized text to your account.'));
        const pages = cloudFiles.filter((file) => /\.(png|jpe?g|webp)$/i.test(file.name));
        if (pages.length !== cloudFiles.length || pages.length === 0) {
          throw new Error(t('Local OCR works with PNG, JPG or WebP page images. Choose page images or use AI conversion for a PDF.'));
        }
        let recognized: LocalOcrPage[] = [];
        const controller = new AbortController();
        ocrControllerRef.current = controller;
        setOcrPreview([]);
        setOcrPreviewFiles(pages);
        setOcrPreviewIndex(0);
        const useNativeOcr = supportsNativeLocalOcr(ocrLanguage);
        const browserWorker = useNativeOcr ? undefined : await createBrowserOcrWorker(ocrLanguage);
        try {
          if (controller.signal.aborted) throw new DOMException('OCR cancelled.', 'AbortError');
          for (const [index, file] of pages.entries()) {
            if (controller.signal.aborted) throw new DOMException('OCR cancelled.', 'AbortError');
            setStatusMessage(t('Reading page {done} of {total} on this device.', { done: index + 1, total: pages.length }));
            const page = useNativeOcr
              ? await recognizeNativeLocalPage(file, ocrLanguage)
              : (await recognizeBrowserPages([file], ocrLanguage, { signal: controller.signal, worker: browserWorker }))[0];
            if (controller.signal.aborted) throw new DOMException('OCR cancelled.', 'AbortError');
            recognized.push(page);
            setOcrPreview((current) => [...current, page]);
          }
          if (!useNativeOcr) {
            recognized = await retryBrowserLocalRegions(pages, recognized, ocrLanguage, {
              signal: controller.signal,
              worker: browserWorker,
              onProgress: (done, total) => setStatusMessage(t('Checking unclear text {done} of {total}.', { done, total })),
            });
          }
          if (controller.signal.aborted) throw new DOMException('OCR cancelled.', 'AbortError');
        } finally {
          await browserWorker?.terminate();
        }
        const contextualCorrections = allowTextCorrection ? contextualLocalCorrections(recognized) : [];
        const fallbackIndexes = recognized.flatMap((page, index) => {
          const noText = page.boxes.length === 0 && allowCloudFallback;
          const uncertain = allowUncertainAiFallback && uncertainLocalBoxes(page).length > 0;
          return noText || uncertain ? [index] : [];
        });
        if (mode === 'local-ocr' && (fallbackIndexes.length > 0 || contextualCorrections.length > 0)) {
          usedSelectedAiFallback = true;
          setStatusMessage(contextualCorrections.length > 0
            ? t('Sending unclear OCR lines and nearby clear lines as text to Google Gemini, as you allowed. Page images are sent only if you also allowed image fallback. This uses one conversion.')
            : t('Sending only pages with missing or unclear text to AI, as you allowed. Clear local text stays in the comic. This uses one conversion.'));
          const fallbackForm = new FormData();
          fallbackForm.append('language', readerLanguage);
          fallbackForm.append('sourceLanguage', ocrLanguage);
          fallbackForm.append('corrections', JSON.stringify(contextualCorrections));
          fallbackForm.append('pageNumbers', JSON.stringify(fallbackIndexes.map((index) => index + 1)));
          fallbackForm.append('uncertainBoxIndices', JSON.stringify(Object.fromEntries(fallbackIndexes.map((index) => [
            String(index + 1), uncertainLocalBoxes(recognized[index]).map((box) => recognized[index].boxes.indexOf(box)),
          ]))));
          fallbackIndexes.forEach((index) => fallbackForm.append('files', pages[index], pages[index].name));
          const fallbackResponse = await runConversion('/api/upload/cloud-ocr/selected-pages', { body: fallbackForm, signal: controller.signal }, setProgress);
          if (controller.signal.aborted) throw new DOMException('OCR cancelled.', 'AbortError');
          const fallbackPayload = await fallbackResponse.json();
          if (fallbackPayload.quota) setQuota(fallbackPayload.quota as CloudQuotaStatus);
          if (!fallbackResponse.ok) throw new Error(fallbackPayload.error || t('AI could not read the pages with no recognized text.'));
          if (Array.isArray(fallbackPayload.corrections)) {
            recognized = applyContextualCorrections(recognized, fallbackPayload.corrections as Array<{ pageNumber: number; boxIndex: number; text: string }>);
          }
          const fallbackPages = Array.isArray(fallbackPayload.pages) ? fallbackPayload.pages as Array<{ pageNumber: number; dialogues?: Array<{ original_jp?: string; bbox?: [number, number, number, number] }> }> : [];
          for (const fallbackPage of fallbackPages) {
            const index = Number(fallbackPage.pageNumber) - 1;
            if (!Number.isInteger(index) || index < 0 || index >= recognized.length || !fallbackIndexes.includes(index)) continue;
            const boxes = (fallbackPage.dialogues ?? []).flatMap((line) => {
              if (typeof line.original_jp !== 'string' || !line.original_jp.trim()) return [];
              const [y0, x0, y1, x1] = line.bbox ?? [0, 0, 0, 0];
              return [{ text: line.original_jp, x: x0 / 1000, y: y0 / 1000, width: Math.max(0, x1 - x0) / 1000, height: Math.max(0, y1 - y0) / 1000 }];
            });
            if (boxes.length > 0) {
              recognized[index] = mergeAiFallbackPage(recognized[index], boxes);
            }
          }
          setOcrPreview([...recognized]);
        }
        const safeChapterNumber = Number.parseInt(chapterNumber, 10) || 1;
        const { chapter, imagePaths } = buildLocalOcrChapter(pages, recognized, {
          language: ocrLanguage,
          direction: ocrDirection,
          number: safeChapterNumber,
          title: chapterTitle.trim() || `Chapter ${safeChapterNumber}`,
        });
        const chapterId = chapter.chapter_id;
        if (mode === 'offline') {
          const archive = await buildLocalOcrExport({
            slug: finalSlug,
            title: cleanEnglish,
            seriesTitle: japaneseTitle.trim() || cleanEnglish,
            author: cleanAuthor,
            sourceUrl: cleanSourceUrl,
          }, chapter, imagePaths, pages);
          if (controller.signal.aborted) throw new DOMException('OCR cancelled.', 'AbortError');
          const objectUrl = URL.createObjectURL(new Blob([archive], { type: 'application/zip' }));
          const download = document.createElement('a');
          download.href = objectUrl;
          download.download = `${finalSlug}.kanapanel.zip`;
          download.click();
          window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
          setStatusMessage(t('Offline comic exported as a processed ZIP. Nothing was uploaded.'));
          return;
        }
        formData.append('relativePaths', JSON.stringify([`${chapterId}/data.json`, ...imagePaths]));
        formData.append('files', new File([JSON.stringify(chapter)], 'data.json', { type: 'application/json' }), 'data.json');
        pages.forEach((file, index) => formData.append('files', file, imagePaths[index].split('/').pop() || 'page.jpg'));
      } else if (mode === 'cloud-pdf') {
        formData.append('deferTranslation', 'true');
        formData.append('chapterNumber', String(safeChNum));
        if (chapterVolume) formData.append('volume', String(chapterVolume));
        formData.append('chapterTitle', chapterTitle.trim() || `Chapter ${safeChNum}`);
        for (const file of cloudFiles) {
          formData.append('files', file, file.name);
        }
      } else {
        const filesToUpload = groupableComic ? filesForProcessedComic({
          ...groupableComic,
          chapters: [placeUploadedChapter(groupableComic.chapters[0], safeChNum, chapterVolume)],
        }) : pythonFiles;
        formData.append('relativePaths', JSON.stringify(filesToUpload.map((f) => f.path)));
        for (const { file } of filesToUpload) {
          formData.append('files', file, file.name);
        }
      }

      if (useBackground) {
        const input = JSON.stringify([finalSlug, cleanEnglish, chapterNumber, chapterTitle, cloudFiles.map(({ name, size, lastModified }) => [name, size, lastModified])]);
        if (backgroundAttempt.current?.input !== input) backgroundAttempt.current = { input, id: crypto.randomUUID() };
        formData.append('background', 'true');
        formData.append('backgroundId', backgroundAttempt.current.id);
        formData.append('backgroundQuote', String(background?.quote));
      }
      const endpoint = useCloudOcr ? '/api/upload/cloud-ocr' : '/api/upload/processed';
      const localSignal = isLocalOcrMode(mode) ? ocrControllerRef.current?.signal : undefined;
      if (localSignal?.aborted) throw new DOMException('OCR cancelled.', 'AbortError');
      const headers = useCloudOcr ? undefined : await getFirebaseAuthHeaders();
      if (!isCurrentUser()) return;
      const res = useCloudOcr
        ? await runConversion(endpoint, { body: formData, signal: localSignal }, (progress) => {
            if (isCurrentUser()) setProgress(progress);
          })
        : await fetch(resolveApiUrl(endpoint), { method: 'POST', headers, body: formData, signal: localSignal });
      if (!isCurrentUser()) return;
      const payload = await res.json();
      if (!isCurrentUser()) return;
      if (payload.quota) {
        setQuota(payload.quota as CloudQuotaStatus);
      }
      if (!res.ok) {
        if (res.status === 409 && payload.code === 'CHAPTER_EXISTS') {
          replaceRef.current = joining;
          setError(t('You already have this comic. This adds the chapters to it, and replaces chapters that have the same number. Press the button again to go on.'));
          return;
        }
        const backgroundError = useBackground ? ({
          BACKGROUND_QUOTE_CHANGED: t('The background price changed. Check the price and submit again.'),
          BACKGROUND_BUSY: t('Finish your pending background conversion before sending another.'),
          BACKGROUND_IMAGE_LIMIT: t('Choose fewer page images for this background conversion.'),
          BACKGROUND_UNAVAILABLE: t('Background conversion is unavailable right now.'),
        } as Record<string, string>)[payload.code] : undefined;
        if (useBackground) await fetchBackground();
        setError(backgroundError || payload.error || t('Upload failed.'));
        if (!useBackground && useCloudOcr) void notifyInBackground(t('Conversion stopped'), payload.error || t('Upload failed.'));
        return;
      }

      if (useBackground && payload.backgroundId) {
        setCloudFiles([]);
        setSelectedPageFiles([]);
        setUseAiForPageImages(false);
        setBackgroundChoice(false);
        backgroundAttempt.current = null;
        setStatusMessage(t('Queued. Open Add a comic again to check your background conversion.'));
        await Promise.all([fetchBackground(), fetchQuota()]);
        return;
      }

      let sourceSite = cleanPublisher || 'community-upload';
      if (cleanSourceUrl) {
        try {
          sourceSite = new URL(cleanSourceUrl).hostname.toLowerCase();
        } catch {
          // keep fallback
        }
      }

      const attributionParts: string[] = [];
      if (cleanPublisher) {
        attributionParts.push(`Original source: ${cleanPublisher}`);
      } else if (cleanSourceUrl) {
        attributionParts.push(`Original source: ${sourceSite}`);
      } else {
        attributionParts.push(
          useCloudOcr
            ? 'Converted from user-supplied PDF/page scans via Cloud AI OCR'
              : isLocalOcrMode(mode)
              ? 'Converted with local OCR on the reader’s device'
              : 'Uploaded from local Python spaced-kana pipeline'
        );
      }
      if (cleanAuthor) {
        attributionParts.push(`Creator rights belong to ${cleanAuthor}.`);
      }

      const newSeries: SeriesEntry = {
        series_slug: payload.seriesSlug,
        english_title: cleanEnglish,
        series_title: japaneseTitle.trim() || cleanEnglish,
        series_title_kana: japaneseTitle.trim() || cleanEnglish,
        cover_image_url: payload.coverImageUrl || '',
        source_site: sourceSite,
        start_url: cleanSourceUrl,
        manifest_url: payload.manifestUrl,
        chapter_count: payload.chapterCount,
        source_type: 'uploaded',
        language: mainLanguage((payload.chapters as ChapterData[]).flatMap((c) => c.panels)) ?? UNKNOWN_LANGUAGE,
        original_author: cleanAuthor || undefined,
        source_publisher: cleanPublisher || undefined,
        source_attribution: attributionParts.join('. '),
      };

      setStatusMessage(
        shareToCommunity
          ? t('Ready. Sharing with other readers. Chapters: {count}', { count: payload.chapterCount ?? 1 })
          : t('Ready. Saving to your comics. Chapters: {count}', { count: payload.chapterCount ?? 1 })
      );

      await onUploadComplete({
        series: newSeries,
        manifest: payload.manifest as SeriesManifest,
        chapters: payload.chapters,
        uploadedImageCount: payload.uploadedImageCount,
        shareToCommunity,
      });
      if (!isCurrentUser()) return;

      if (useCloudOcr || usedSelectedAiFallback) void notifyInBackground(t('Ready to read'), t('{cleanEnglish} is converted.', { cleanEnglish }));

      setCloudFiles([]);
      setPythonFiles([]);
      setEnglishTitle('');
      setJapaneseTitle('');
      setSeriesSlug('');
      setOriginalAuthor('');
      setSourcePublisher('');
      setStartUrl('');
      setChapterNumber('1');
      setVolume('');
      setChapterTitle('');
      setShareToCommunity(false);
      setLocalUploadConsent(false);
      setAllowCloudFallback(false);
      setAllowUncertainAiFallback(false);
      setAllowTextCorrection(false);
      onClose();
    } catch (err) {
      if (isCurrentUser()) setError(err instanceof Error ? err.message : t('Upload failed.'));
    } finally {
      ocrControllerRef.current = null;
      if (isCurrentUser()) setUploading(false);
    }
  };

  const hasPdfSelected = cloudFiles.some((f) => /\.pdf$/i.test(f.name));

  return (
    <Sheet bar form label={t('Add a comic')} testId="upload-pipeline-modal" busy={uploading} onClose={onClose}>
        <div
          className="rounded-xl border-2 border-dashed p-4 space-y-3 transition-colors"
          style={{
            borderColor: draggingFiles ? 'var(--reader-accent)' : 'var(--reader-border)',
            backgroundColor: 'var(--reader-surface)',
          }}
          onDragOver={(event) => {
            event.preventDefault();
            if (!uploading) setDraggingFiles(true);
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDraggingFiles(false);
          }}
          onDrop={(event) => {
            event.preventDefault();
            setDraggingFiles(false);
            if (!uploading) void handleAutoFilesSelected(event.dataTransfer.files);
          }}
        >
          <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
            {t('Choose a PDF, page images, EPUB, ZIP, CBZ, or Mokuro files. Page images use Smart local recognition by default. You choose whether unclear pages go to AI. PDFs use Enhanced AI when submitted.')}
          </p>
          <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
            {t('Mokuro files reuse their OCR text and positions. Add the .mokuro file with matching page images, or include it with the images in a ZIP or CBZ.')}
          </p>
          <p className="text-sm font-bold" style={{ color: 'var(--reader-text-muted)' }}>{t('Drop files here, or choose comic files.')}</p>
          {mode === 'cloud-pdf' && (
            <p className="text-sm" style={{ color: 'var(--reader-text-muted)' }}>
              {t('Choose a PDF or page images.')} ≤ {MAX_PDF_BYTES / 1048576} MB · {t('Page {pageNumber}', { pageNumber: `1–${MAX_CLOUD_UPLOAD_PAGES}` })}
            </p>
          )}
          <input
            ref={autoInputRef}
            type="file"
            multiple
            accept=".pdf,.png,.jpg,.jpeg,.webp,.epub,.zip,.cbz,.mokuro,application/pdf,image/png,image/jpeg,image/webp,application/epub+zip,application/zip,application/x-zip-compressed,application/octet-stream"
            onChange={(e) => {
              void handleAutoFilesSelected(e.target.files);
              e.target.value = '';
            }}
            className="hidden"
            aria-label={t('Choose comic files')}
            data-testid="upload-auto-file-input"
          />
          <Button
            type="button"
            disabled={uploading}
            onPress={() => autoInputRef.current?.click()}
            variant="primary" className="w-full"
            data-testid="upload-auto-file-btn"
          >
            <Upload aria-hidden="true" />
            <span>{t('Choose comic files')}</span>
          </Button>
          <details className="text-sm">
            <summary className="cursor-pointer font-bold">{t('Add from a link')}</summary>
            <div className="pt-3 space-y-2">
              <label htmlFor="upload-direct-url" className="block text-sm">{t('Direct HTTPS file URL')}</label>
              <div className="flex flex-wrap gap-2">
                <TextField
                  id="upload-direct-url"
                  type="url"
                  dir="ltr"
                  autoComplete="off"
                  value={directUrl}
                  onChange={(event) => setDirectUrl(event.target.value)}
                  placeholder="https://…"
                  disabled={uploading}
                  className="flex-1 min-w-0 min-h-[48px] px-3 rounded-xl border text-sm"
                  style={{ backgroundColor: 'var(--reader-bg)', borderColor: 'var(--reader-text-muted)', color: 'var(--reader-text)' }}
                />
                <Button type="button" disabled={uploading || !directUrl.trim()} onPress={() => void openDirectUrl()}>
                  {t('Open file')}
                </Button>
              </div>
            </div>
          </details>
          {pythonFiles.length > 0 && (
            <p className="text-sm font-bold tabular-nums">
              {t('Files ready to upload: {count} (JSON: {json}, images: {images})', {
                count: pythonFiles.length,
                json: pythonFiles.filter((f) => f.path.endsWith('.json')).length,
                images: pythonFiles.filter((f) => !f.path.endsWith('.json')).length,
              })}
            </p>
          )}
          {selectedPageFiles.length > 0 && (
            <label className="flex items-start gap-3 rounded-xl border p-3.5 cursor-pointer" style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-bg)' }}>
              <input
                type="checkbox"
                checked={useAiForPageImages}
                onChange={(event) => {
                  const enabled = event.target.checked;
                  modeChosenRef.current = true;
                  setUseAiForPageImages(enabled);
                  setMode(enabled ? 'cloud-pdf' : 'local-ocr');
                  if (enabled) {
                    setAllowCloudFallback(false);
                    setAllowUncertainAiFallback(false);
                    handleCloudFilesSelected(selectedPageFiles);
                  }
                  else {
                    setCloudFiles(selectedPageFiles);
                    setAllowCloudFallback(false);
                    setAllowUncertainAiFallback(false);
                  }
                }}
                className="mt-1 w-5 h-5 shrink-0"
              />
              <span>
                <span className="block text-sm font-bold">{t('Use Enhanced AI instead of Smart')}</span>
                <span className="block text-sm" style={{ color: 'var(--reader-text-muted)' }}>{t('Sends the page images for AI reading and uses one conversion.')}</span>
              </span>
            </label>
          )}
        </div>
        {/* Mode Switcher Tabs */}
        <div
          role="tablist"
          aria-label={t('Upload method')}
          className="flex flex-wrap border-b gap-2"
          style={{ borderColor: 'var(--reader-border)' }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'local-ocr'}
            data-testid="upload-tab-local-ocr"
            disabled={uploading}
            onClick={() => { modeChosenRef.current = true; setMode('local-ocr'); setError(null); }}
            className="flex-1 min-h-[48px] px-2 text-sm font-bold border-b-2 inline-flex items-center justify-center gap-1.5 en:whitespace-nowrap"
            style={{
              borderBottomColor: mode === 'local-ocr' ? 'var(--reader-accent)' : 'transparent',
              color: mode === 'local-ocr' ? 'var(--reader-text)' : 'var(--reader-text-muted)',
            }}
          >
            <Images className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{t('Smart')}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={mode === 'offline'}
            data-testid="upload-tab-offline"
            disabled={uploading}
            onClick={() => { modeChosenRef.current = true; setMode('offline'); setLocalUploadConsent(false); setAllowCloudFallback(false); setAllowUncertainAiFallback(false); setAllowTextCorrection(false); setError(null); }}
            className="flex-1 min-h-[48px] px-2 text-sm font-bold border-b-2 inline-flex items-center justify-center gap-1.5 en:whitespace-nowrap"
            style={{
              borderBottomColor: mode === 'offline' ? 'var(--reader-accent)' : 'transparent',
              color: mode === 'offline' ? 'var(--reader-text)' : 'var(--reader-text-muted)',
            }}
          >
            <span>{t('Offline')}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={mode === 'cloud-pdf'}
            data-testid="upload-tab-cloud-pdf"
            disabled={uploading}
            onClick={() => {
              modeChosenRef.current = true;
              setLocalUploadConsent(false);
              setAllowCloudFallback(false);
              setAllowUncertainAiFallback(false);
              setMode('cloud-pdf');
              setError(null);
            }}
            className="flex-1 min-h-[48px] px-2 text-sm font-bold border-b-2 inline-flex items-center justify-center gap-1.5 en:whitespace-nowrap"
            style={{
              borderBottomColor: mode === 'cloud-pdf' ? 'var(--reader-accent)' : 'transparent',
              color: mode === 'cloud-pdf' ? 'var(--reader-text)' : 'var(--reader-text-muted)',
            }}
          >
            <CloudUpload className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{t('Enhanced AI')}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={mode === 'python-folder'}
            data-testid="upload-tab-python-folder"
            disabled={uploading}
            onClick={() => {
              modeChosenRef.current = true;
              setLocalUploadConsent(false);
              setAllowCloudFallback(false);
              setAllowUncertainAiFallback(false);
              setMode('python-folder');
              setError(null);
            }}
            className="flex-1 min-h-[48px] px-2 text-sm font-bold border-b-2 inline-flex items-center justify-center gap-1.5 en:whitespace-nowrap"
            style={{
              borderBottomColor: mode === 'python-folder' ? 'var(--reader-accent)' : 'transparent',
              color: mode === 'python-folder' ? 'var(--reader-text)' : 'var(--reader-text-muted)',
            }}
          >
            <FolderUp className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{t('Processed comic')}</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {!!background?.jobs.length && (
            <section className="space-y-2" aria-label={t('Background conversions')}>
              <h3 className="text-base font-bold">{t('Background conversions')}</h3>
              <ul className="space-y-2">
                {background.jobs.map((job) => <li key={job.id} className="rounded-xl border p-3 space-y-1" style={{ borderColor: 'var(--reader-border)' }}>
                  <p className="break-words font-bold">{job.title}</p>
                  {job.phase === 'ready' ? (
                    <button className="button" type="button" disabled={uploading} onClick={() => void openBackground(job.id, true)}>{t('Save to your comics')}</button>
                  ) : job.phase === 'failed' ? (
                    <>
                      <p>{t('Conversion stopped. Your credit or free conversion was returned.')}</p>
                      <button className="button" type="button" disabled={uploading} onClick={() => void openBackground(job.id, false)}>{t('Dismiss')}</button>
                    </>
                  ) : <p>{t('Conversion pending')}</p>}
                </li>)}
              </ul>
            </section>
          )}
          {backgroundOption && (
            <label className="flex items-start gap-3 rounded-xl border p-3.5 cursor-pointer" style={{ borderColor: 'var(--reader-border)' }}>
              <input type="checkbox" className="mt-1 w-5 h-5 shrink-0" checked={useBackground}
                disabled={uploading} onChange={(event) => setBackgroundChoice(event.target.checked)} />
              <span>
                <span className="block font-bold">{t('Convert in the background')}</span>
                <span className="block">{background?.quote === 0 ? t('Free background conversion') : t('Uses one credit. Your next background conversion is free if this one completes.')}</span>
                <span className="block">{t('Pages wait in a private Gemini batch that can take two days. Open Add a comic again to save the result privately.')}</span>
              </span>
            </label>
          )}
          {/* What an AI conversion costs, and the ways to pay for it */}
          {isLocalOcrMode(mode) ? (
            <section className="rounded-2xl border p-4 space-y-3" data-testid="local-ocr-notice" style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}>
              <h3 className="font-bold">{mode === 'offline' ? t('Recognize page images offline') : t('Smart: recognize page images on this device first')}</h3>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>{t('Recognition runs in your browser and does not use AI credits. The OCR language data downloads the first time you use it. Saving the comic uploads its pages and recognized text to your KanaPanel account.')}</p>
              <label className="block space-y-1.5">
                <span className="block text-sm font-bold">{t('Text language')}</span>
                <select value={ocrLanguage} onChange={(event) => setOcrLanguage(event.target.value)} disabled={uploading} className="w-full min-h-[48px] px-3 rounded-xl border" style={{ backgroundColor: 'var(--reader-bg)', borderColor: 'var(--reader-text-muted)', color: 'var(--reader-text)' }}>
                  <option value="">{t('Choose a language')}</option><option value="ja">{t('Japanese')}</option><option value="en">{t('English')}</option><option value="zh">{t('Chinese')}</option><option value="zh-hant">{t('Traditional Chinese')}</option><option value="ko">{t('Korean')}</option><option value="th">{t('Thai')}</option><option value="ar">{t('Arabic')}</option><option value="es">{t('Spanish')}</option><option value="fr">{t('French')}</option><option value="de">{t('German')}</option><option value="it">{t('Italian')}</option><option value="pt">{t('Portuguese')}</option><option value="ru">{t('Russian')}</option><option value="vi">{t('Vietnamese')}</option><option value="hi">{t('Hindi')}</option>
                </select>
              </label>
              <label className="block space-y-1.5">
                <span className="block text-sm font-bold">{t('Reading direction')}</span>
                <select value={ocrDirection} onChange={(event) => setOcrDirection(event.target.value as typeof ocrDirection)} disabled={uploading} className="w-full min-h-[48px] px-3 rounded-xl border" style={{ backgroundColor: 'var(--reader-bg)', borderColor: 'var(--reader-text-muted)', color: 'var(--reader-text)' }}>
                  <option value="horizontal">{t('Horizontal')}</option><option value="vertical">{t('Vertical, right to left')}</option><option value="rtl">{t('Horizontal, right to left')}</option>
                </select>
              </label>
              {mode !== 'offline' && <label className="flex items-start gap-3 text-sm leading-relaxed">
                <input type="checkbox" data-testid="local-account-save-consent" checked={localUploadConsent} onChange={(event) => setLocalUploadConsent(event.target.checked)} disabled={uploading} className="mt-1 size-5 shrink-0" />
                <span>{t('I want to save this comic to my KanaPanel account. Its page images and recognized text will be uploaded.')}</span>
              </label>}
              {mode === 'local-ocr' && <>
                <label className="flex items-start gap-3 text-sm leading-relaxed">
                  <input type="checkbox" data-testid="smart-fallback-empty-pages" checked={allowCloudFallback} onChange={(event) => setAllowCloudFallback(event.target.checked)} disabled={uploading} className="mt-1 size-5 shrink-0" />
                  <span>{t('If a page has no recognized text, send only those pages to Google Gemini. This uses one conversion.')}</span>
                </label>
                <label className="flex items-start gap-3 text-sm leading-relaxed">
                  <input type="checkbox" data-testid="smart-fallback-uncertain-pages" checked={allowUncertainAiFallback} onChange={(event) => setAllowUncertainAiFallback(event.target.checked)} disabled={uploading} className="mt-1 size-5 shrink-0" />
                  <span>{t('For pages with unclear text, you may also send those page images to Google Gemini. Clear local text stays in the comic. This uses one conversion.')}</span>
                </label>
                <label className="flex items-start gap-3 text-sm leading-relaxed">
                  <input type="checkbox" data-testid="smart-fallback-text-correction" checked={allowTextCorrection} onChange={(event) => setAllowTextCorrection(event.target.checked)} disabled={uploading} className="mt-1 size-5 shrink-0" />
                  <span>{t('For unclear lines with at least two nearby clear lines, send only those lines and their text context to Google Gemini for a cautious OCR correction. No page images are sent by this option. This uses one conversion.')}</span>
                </label>
              </>}
              {mode === 'offline' && <p className="text-sm leading-relaxed">{t('Offline mode never sends page images to AI. Browser language data must be available on this device.')}</p>}
              {ocrPreviewFiles.length > 0 && <section aria-label={t('Local page preview')} className="rounded-xl border p-3 space-y-3" style={{ borderColor: 'var(--reader-border)' }}>
                <div className="flex items-center justify-between gap-2">
                  <button type="button" className="button min-h-[44px]" aria-label={t('Previous page')} disabled={ocrPreviewIndex <= 0} onClick={() => setOcrPreviewIndex((index) => Math.max(0, index - 1))}>{t('Previous page')}</button>
                  <p className="text-sm font-bold tabular-nums" aria-live="polite">{t('Page {pageNumber} of {total}', { pageNumber: ocrPreviewIndex + 1, total: ocrPreviewFiles.length })}</p>
                  <button type="button" className="button min-h-[44px]" aria-label={t('Next page')} disabled={ocrPreviewIndex >= ocrPreviewFiles.length - 1} onClick={() => setOcrPreviewIndex((index) => Math.min(ocrPreviewFiles.length - 1, index + 1))}>{t('Next page')}</button>
                </div>
                <LocalOcrPageImage file={ocrPreviewFiles[ocrPreviewIndex]} pageNumber={ocrPreviewIndex + 1} />
                <div aria-live="polite" aria-label={t('Recognized text')} className="min-h-16 rounded-lg border p-3" style={{ borderColor: 'var(--reader-border)' }}>
                  <p className="text-sm whitespace-pre-wrap">{ocrPreview[ocrPreviewIndex]?.text || (ocrPreviewIndex < ocrPreview.length ? t('No text was recognized on this page.') : t('This page is waiting to be read.'))}</p>
                </div>
              </section>}
            </section>
          ) : mode === 'cloud-pdf' ? (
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
                      <button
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
                      </button>
                    ))}
                  </div>
                  {monthlyPlan?.forSale && !monthlyPlan.current && (
                    <>
                      <button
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
                      </button>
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
                            <button
                              key={dollars}
                              type="button"
                              disabled={uploading || opening !== null}
                              data-testid={`tip-${dollars}`}
                              onClick={() => void pay({ tip: dollars })}
                              className="min-h-[48px] p-2.5 rounded-xl border text-sm font-bold tabular-nums disabled:opacity-55"
                              style={{ borderColor: 'var(--reader-text-muted)', backgroundColor: 'var(--reader-bg)' }}
                            >
                              {opening === `tip-${dollars}` ? t('Opening...') : `$${dollars}`}
                            </button>
                          ))}
                        </div>
                      </div>
                    </details>
                  )}
                  {billingNotice && (
                    <Status as="p" data-testid="billing-notice" className="text-sm font-bold">
                      {t(billingNotice)}
                    </Status>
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
          ) : null}
          {mode === 'python-folder' && (
            <div
              data-testid="unlimited-python-banner"
              className="rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-surface)',
              }}
            >
              <div className="flex items-start gap-2.5">
                <InfinityIcon className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-0.5 text-sm leading-relaxed">
                  <div className="font-bold text-sm">{t('Free')}</div>
                  <p style={{ color: 'var(--reader-text-muted)' }}>
                    {t('A comic you processed on a computer uses no AI conversions. Add as many as you want.')}
                  </p>
                </div>
              </div>
              {onOpenPipelineGuide && (
                <Button
                  type="button"
                  data-testid="upload-open-pipeline-guide-btn"
                  onPress={() => onOpenPipelineGuide()}
                  className="en:whitespace-nowrap shrink-0"
                >
                  <Terminal aria-hidden="true" />
                  <span>{t('How to make one')}</span>
                </Button>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="upload-en-title" className="block text-sm font-bold">
                {t('Title *')}
              </label>
              <TextField
                id="upload-en-title"
                type="text"
                required
                value={englishTitle}
                onChange={(e) => {
                  autoFieldsRef.current.title = false;
                  setEnglishTitle(e.target.value);
                }}
                placeholder={t('e.g. Yotsuba&!')}
                className="w-full min-h-[48px] px-3 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--reader-surface)',
                  borderColor: 'var(--reader-text-muted)',
                  color: 'var(--reader-text)',
                }}
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="upload-jp-title" className="block text-sm font-bold">
                {t('Title in its own language')}
              </label>
              <TextField
                id="upload-jp-title"
                type="text"
                value={japaneseTitle}
                onChange={(e) => setJapaneseTitle(e.target.value)}
                placeholder="e.g. よつばと！"
                className="w-full min-h-[48px] px-3 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--reader-surface)',
                  borderColor: 'var(--reader-text-muted)',
                  color: 'var(--reader-text)',
                }}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="upload-author" className="block text-sm font-bold">
                {t('Original Author / Creator')}
              </label>
              <TextField
                id="upload-author"
                type="text"
                value={originalAuthor}
                onChange={(e) => {
                  autoFieldsRef.current.author = false;
                  setOriginalAuthor(e.target.value);
                }}
                placeholder={t('e.g. Kiyohiko Azuma')}
                className="w-full min-h-[48px] px-3 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--reader-surface)',
                  borderColor: 'var(--reader-text-muted)',
                  color: 'var(--reader-text)',
                }}
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="upload-publisher" className="block text-sm font-bold">
                {t('Publisher / Source Name')}
              </label>
              <TextField
                id="upload-publisher"
                type="text"
                value={sourcePublisher}
                onChange={(e) => setSourcePublisher(e.target.value)}
                placeholder={t('e.g. Shonen Jump+ / Personal Scan')}
                className="w-full min-h-[48px] px-3 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--reader-surface)',
                  borderColor: 'var(--reader-text-muted)',
                  color: 'var(--reader-text)',
                }}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="upload-start-url" className="block text-sm font-bold">
                {t('Official Source URL (optional, https://)')}
              </label>
              <TextField
                id="upload-start-url"
                type="url"
                value={startUrl}
                onChange={(e) => {
                  autoFieldsRef.current.url = false;
                  setStartUrl(e.target.value);
                }}
                placeholder="https://shonenjumpplus.com/..."
                className="w-full min-h-[48px] px-3 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--reader-surface)',
                  borderColor: 'var(--reader-text-muted)',
                  color: 'var(--reader-text)',
                }}
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="upload-slug" className="block text-sm font-bold">
                {t('Short name for the address')}
              </label>
              <TextField
                id="upload-slug"
                type="text"
                value={seriesSlug}
                onChange={(e) => {
                  autoFieldsRef.current.slug = false;
                  setSeriesSlug(e.target.value.toLowerCase());
                }}
                placeholder={englishTitle.trim() ? comicSlug(englishTitle) : 'yotsuba'}
                className="w-full min-h-[48px] px-3 rounded-xl border text-sm font-mono-code"
                style={{
                  backgroundColor: 'var(--reader-surface)',
                  borderColor: 'var(--reader-text-muted)',
                  color: 'var(--reader-text)',
                }}
              />
            </div>
          </div>

          {mode === 'python-folder' && pythonFiles.filter(({ path }) => /(?:^|\/)data\.json$/i.test(path)).length > 1 && (
            <p role="status" className="text-sm">
              {t('To change chapter or volume numbers, choose the pages for one chapter at a time.')}
            </p>
          )}
          {(mode === 'cloud-pdf' || groupableComic) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="upload-chapter-number" className="block text-sm font-bold">
                  {t('Chapter #')}
                </label>
                <TextField
                  id="upload-chapter-number"
                  type="number"
                  min={1}
                  max={9999}
                  value={chapterNumber}
                  onChange={(e) => { groupingEdited.current.chapter = true; setChapterNumber(e.target.value); }}
                  className="w-full min-h-[48px] px-3 rounded-xl border text-sm tabular-nums"
                  style={{
                    backgroundColor: 'var(--reader-surface)',
                    borderColor: 'var(--reader-text-muted)',
                    color: 'var(--reader-text)',
                  }}
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="upload-volume" className="block text-sm font-bold">{t('Volume (optional)')}</label>
                <input id="upload-volume" type="number" min={1} max={9999} value={volume}
                  onChange={(e) => { groupingEdited.current.volume = true; setVolume(e.target.value); }}
                  className="w-full min-h-[48px] px-3 rounded-xl border text-sm tabular-nums"
                  style={{ backgroundColor: 'var(--reader-surface)', borderColor: 'var(--reader-text-muted)', color: 'var(--reader-text)' }} />
              </div>
              {mode === 'cloud-pdf' && <div className="space-y-1 sm:col-span-2">
                <label htmlFor="upload-chapter-title" className="block text-sm font-bold">
                  {t('Chapter Title (optional)')}
                </label>
                <TextField
                  id="upload-chapter-title"
                  type="text"
                  value={chapterTitle}
                  onChange={(e) => setChapterTitle(e.target.value)}
                  placeholder={t('e.g. Chapter {chapterNumber}', { chapterNumber: chapterNumber || '1' })}
                  className="w-full min-h-[48px] px-3 rounded-xl border text-sm"
                  style={{
                    backgroundColor: 'var(--reader-surface)',
                    borderColor: 'var(--reader-text-muted)',
                    color: 'var(--reader-text)',
                  }}
                />
              </div>}
            </div>
          )}

          {mode === 'cloud-pdf' && cloudFiles.length > 0 && (
            <Status className="text-sm font-bold tabular-nums" as="p">
              {hasPdfSelected
                ? t('PDF ready: {name} ({size} MB)', { name: cloudFiles[0].name, size: (cloudFiles[0].size / (1024 * 1024)).toFixed(1) })
                : t('Page images ready, in the order of their names: {count}', { count: cloudFiles.length })}
            </Status>
          )}
          <details className="rounded-xl border p-4 space-y-3" style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}>
            <summary className="cursor-pointer font-bold">{t('Advanced: choose a folder or chapter files')}</summary>
            <div className="pt-2 space-y-3">
              <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                {t('Please select your processed folder or chapter data.json + WebP panel files.')}
              </p>
              <input
                ref={folderInputRef}
                type="file"
                multiple
                {...({ webkitdirectory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
                onChange={(e) => {
                  setSelectedPageFiles([]);
                  setUseAiForPageImages(false);
                  setMode('python-folder');
                  void handlePythonFilesSelected(e.target.files);
                  e.target.value = '';
                }}
                className="hidden"
                aria-label={t('Processed comic folder')}
              />
              <input
                ref={filesInputRef}
                type="file"
                multiple
                accept=".json,.webp,.jpg,.jpeg,.png,application/json,image/webp,image/jpeg,image/png"
                onChange={(e) => {
                  setSelectedPageFiles([]);
                  setUseAiForPageImages(false);
                  setMode('python-folder');
                  void handlePythonFilesSelected(e.target.files);
                  e.target.value = '';
                }}
                className="hidden"
                aria-label={t('Select a comic archive or processed files')}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <Button type="button" onPress={() => folderInputRef.current?.click()}>
                  <FolderUp aria-hidden="true" />
                  <span>{t('Choose a folder')}</span>
                </Button>
                <Button type="button" onPress={() => filesInputRef.current?.click()}>
                  <Upload aria-hidden="true" />
                  <span>{t('Choose an archive or chapter files')}</span>
                </Button>
              </div>
            </div>
          </details>

          {/* Share to Community Gallery Toggle */}
          {mode !== 'offline' && <label
            htmlFor="upload-share-community"
            className="flex items-start gap-3 rounded-xl border p-3.5 cursor-pointer"
            style={{
              borderColor: 'var(--reader-border)',
              backgroundColor: 'var(--reader-surface)',
            }}
          >
            <input
              id="upload-share-community"
              type="checkbox"
              checked={!useBackground && shareToCommunity}
              disabled={useBackground}
              onChange={(e) => setShareToCommunity(e.target.checked)}
              className="mt-0.5 h-5 w-5 shrink-0"
            />
            <div className="space-y-0.5 text-sm">
              <div className="font-bold flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{t('Share with other readers')}</span>
              </div>
              <p className="leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                {t('Shows this comic to every reader (with your display name, original creator credit, and source link — your email is never shown). You can delete your own upload anytime, and community members can report copyright or safety issues.')}
              </p>
            </div>
          </label>}

          {!isSignedIn && mode !== 'offline' && (
            <Status
              data-testid="upload-auth-required"
              className="rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-surface)',
              }}
            >
              <p className="text-sm font-semibold leading-relaxed">
                {t('Sign in with Google to add comics.')}
              </p>
              {onSignIn && (
                <Button
                  type="button"
                  data-testid="upload-signin-btn"
                  onClick={onSignIn}
                  variant="primary" className="shrink-0"
                >
                  <LogIn aria-hidden="true" />
                  <span>{t('Sign in with Google')}</span>
                </Button>
              )}
            </Status>
          )}

          {error && (
            <p key={error} ref={showError} role="alert" className="text-sm font-bold">
              {t(error)}
            </p>
          )}

          {uploading && mode === 'cloud-pdf' && (
            <ConversionProgressBar progress={progress} startingLabel={t('Uploading and preparing pages...')} />
          )}

          {statusMessage && (
            <Status as="p" className="text-sm font-bold">
              {t(statusMessage)}
            </Status>
          )}

          <Button
            type="submit"
            disabled={(mode !== 'offline' && !isSignedIn) || uploading || activeFiles.length === 0 || cloudCreditsExhausted}
            data-testid="upload-submit-btn"
            variant="primary" className="w-full min-h-[52px]"
          >
            <BookOpen aria-hidden="true" />
            <span>
              {uploading
                ? mode === 'cloud-pdf'
                  ? t('Converting...')
                  : t('Uploading...')
                : !isSignedIn && mode !== 'offline'
                ? t('Sign in first')
                : mode === 'offline'
                ? t('Export processed ZIP')
                : cloudCreditsExhausted
                ? t('No AI conversions left')
                : useBackground
                ? t('Queue background conversion')
                : mode === 'cloud-pdf'
                ? ownKey
                  ? t('Convert with my key')
                  : t('Convert (uses 1 conversion)')
                : t('Add comic (free)')}
            </span>
          </Button>
          {uploading && isLocalOcrMode(mode) && <button type="button" className="button w-full min-h-[48px]" onClick={() => ocrControllerRef.current?.abort()}>{t('Cancel local OCR')}</button>}
        </form>
    </Sheet>
  );
};
