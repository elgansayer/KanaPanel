import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  CloudUpload,
  FileText,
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
  SeriesEntry,
  SeriesManifest,
} from '../types/reader';
import { comicSlug } from '../native/comicImport';
import { resolveApiUrl } from '../utils/profileStorage';
import { getFirebaseAuthHeaders } from '../firebase';
import { notifyInBackground, runConversion, type ConversionProgress } from '../utils/conversionClient';
import { useOwnKey } from '../utils/ownKeys';
import { OwnKey } from './OwnKey';
import { ConversionProgressBar } from './ConversionProgressBar';
import { Sheet } from './Sheet';
import { unzipComic, readProcessedComic } from '../utils/processedComic';
import { MAX_CLOUD_UPLOAD_PAGES, sanitizeAttributionUrl } from '../utils/pdfUploadHelper';

export interface UploadedPipelineResult {
  series: SeriesEntry;
  manifest: SeriesManifest;
  chapters: Array<ChapterData & { data_url: string; has_spaced_kana: boolean }>;
  uploadedImageCount: number;
  shareToCommunity: boolean;
}

export type UploadMode = 'cloud-pdf' | 'python-folder';

const DEFAULT_CREDIT_PACKS: CreditPackInfo[] = [
  { id: 'pack_2', credits: 2, label: '+2 Comics', priceCents: 199, priceDisplay: '$1.99', playSku: 'kanapanel_credits_2' },
  { id: 'pack_5', credits: 5, label: '+5 Comics', priceCents: 449, priceDisplay: '$4.49', playSku: 'kanapanel_credits_5', popular: true },
  { id: 'pack_10', credits: 10, label: '+10 Comics', priceCents: 799, priceDisplay: '$7.99', playSku: 'kanapanel_credits_10' },
  { id: 'pack_20', credits: 20, label: '+20 Comics', priceCents: 1499, priceDisplay: '$14.99', playSku: 'kanapanel_credits_20' },
];

interface DigitalGoodsService {
  getDetails: (itemIds: string[]) => Promise<Array<{ itemId: string; price?: { currency: string; value: string } }>>;
  consume?: (purchaseToken: string) => Promise<void>;
}

interface UploadPipelineModalProps {
  initialMode?: UploadMode;
  isSignedIn: boolean;
  /** Slugs of the comics that the reader already has. */
  ownSlugs: string[];
  onSignIn?: () => void;
  onOpenPipelineGuide?: () => void;
  onUploadComplete: (result: UploadedPipelineResult) => Promise<void> | void;
  onClose: () => void;
}

/** The form is taller than a phone screen, so bring a new error to the reader. */
const showError = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'center' });

export const UploadPipelineModal: React.FC<UploadPipelineModalProps> = ({
  initialMode = 'cloud-pdf',
  isSignedIn,
  ownSlugs,
  onSignIn,
  onOpenPipelineGuide,
  onUploadComplete,
  onClose,
}) => {
  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const imagesInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const filesInputRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<UploadMode>(initialMode);
  const [englishTitle, setEnglishTitle] = useState('');
  const [japaneseTitle, setJapaneseTitle] = useState('');
  const [seriesSlug, setSeriesSlug] = useState('');
  const [originalAuthor, setOriginalAuthor] = useState('');
  const [sourcePublisher, setSourcePublisher] = useState('');
  const [startUrl, setStartUrl] = useState('');
  const [chapterNumber, setChapterNumber] = useState('1');
  /** The comic and chapter that the reader agreed to add to a comic they already have. */
  const agreedRef = useRef('');
  const [chapterTitle, setChapterTitle] = useState('');
  const [shareToCommunity, setShareToCommunity] = useState(true);

  const [cloudFiles, setCloudFiles] = useState<File[]>([]);
  const [pythonFiles, setPythonFiles] = useState<Array<{ file: File; path: string }>>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Server-authoritative Cloud AI upload quota & top-up packs
  const [quota, setQuota] = useState<CloudQuotaStatus | null>(null);
  const [packs, setPacks] = useState<CreditPackInfo[]>(DEFAULT_CREDIT_PACKS);
  const [billingProviders, setBillingProviders] = useState<{
    stripeEnabled: boolean;
    playBillingEnabled: boolean;
  }>({ stripeEnabled: false, playBillingEnabled: false });
  const [progress, setProgress] = useState<ConversionProgress>({ done: 0, total: 0 });
  const ownKey = useOwnKey('gemini');
  const [loadingQuota, setLoadingQuota] = useState(false);
  const [purchasingPackId, setPurchasingPackId] = useState<string | null>(null);
  const [billingNotice, setBillingNotice] = useState<string | null>(null);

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
          billingProviders?: { stripeEnabled: boolean; playBillingEnabled: boolean };
        };
        if (data.quota) setQuota(data.quota);
        if (Array.isArray(data.packs) && data.packs.length > 0) setPacks(data.packs);
        if (data.billingProviders) setBillingProviders(data.billingProviders);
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

  const activeFiles = mode === 'cloud-pdf' ? cloudFiles : pythonFiles;
  const cloudCreditsExhausted =
    mode === 'cloud-pdf' &&
    isSignedIn &&
    !ownKey &&
    quota !== null &&
    !quota.isUnlimitedAdmin &&
    quota.totalRemaining <= 0;

  const handlePurchasePack = async (pack: CreditPackInfo) => {
    setError(null);
    setBillingNotice(null);

    if (!isSignedIn) {
      onSignIn?.();
      return;
    }

    setPurchasingPackId(pack.id);
    try {
      const authHeaders = await getFirebaseAuthHeaders();

      // 1. Android Google Play Store TWA path (Digital Goods API required by Google Play policy)
      const getDgs = (
        window as unknown as {
          getDigitalGoodsService?: (url: string) => Promise<DigitalGoodsService>;
        }
      ).getDigitalGoodsService;

      if (typeof getDgs === 'function' && typeof PaymentRequest !== 'undefined') {
        try {
          const service = await getDgs('https://play.google.com/billing');
          const details = await service.getDetails([pack.playSku]);
          if (details.length > 0) {
            const paymentReq = new PaymentRequest(
              [
                {
                  supportedMethods: 'https://play.google.com/billing',
                  data: { sku: pack.playSku },
                },
              ],
              {
                total: {
                  label: `KanaPanel ${pack.label}`,
                  amount: {
                    currency: details[0].price?.currency || 'USD',
                    value: details[0].price?.value || (pack.priceCents / 100).toFixed(2),
                  },
                },
              }
            );
            const paymentRes = await paymentReq.show();
            const token = (paymentRes.details as { purchaseToken?: string })?.purchaseToken || '';
            await paymentRes.complete('success');

            if (token) {
              const verifyRes = await fetch(resolveApiUrl('/api/billing/play-verify'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...authHeaders },
                body: JSON.stringify({ sku: pack.playSku, purchaseToken: token }),
              });
              const verifyData = (await verifyRes.json()) as {
                ok?: boolean;
                creditsAdded?: number;
                quota?: CloudQuotaStatus;
                error?: string;
              };
              if (!verifyRes.ok) {
                setBillingNotice(verifyData.error || 'Could not verify Google Play purchase.');
                return;
              }
              if (verifyData.quota) setQuota(verifyData.quota);
              if (service.consume) {
                await service.consume(token).catch(() => {});
              }
              setBillingNotice(
                `Thank you for helping cover server costs! Added ${pack.credits} Cloud AI uploads to your account.`
              );
              return;
            }
          }
        } catch {
          // Fall through to web checkout when not launched inside a Play-installed TWA
        }
      }

      // 2. Web Stripe Checkout path
      const res = await fetch(resolveApiUrl('/api/billing/create-checkout-session'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ packId: pack.id }),
      });
      const payload = (await res.json()) as { checkoutUrl?: string; error?: string; code?: string };
      if (!res.ok || !payload.checkoutUrl) {
        setBillingNotice(
          payload.error ||
            'Checkout is not configured on this server yet. You can upload unlimited pre-processed Python comics for free!'
        );
        return;
      }

      // Same-tab navigation (avoids window.open popup blocks inside mobile browsers & PWAs)
      window.location.assign(payload.checkoutUrl);
    } catch (err) {
      setBillingNotice(
        err instanceof Error ? err.message : 'Unable to start checkout right now. Please try again.'
      );
    } finally {
      setPurchasingPackId(null);
    }
  };

  const handleCloudFilesSelected = (fileList: FileList | null) => {
    setError(null);
    setStatusMessage(null);
    if (!fileList || fileList.length === 0) return;
    const picked = Array.from(fileList).filter((f) =>
      /\.(pdf|png|jpg|jpeg|webp)$/i.test(f.name)
    );
    if (picked.length === 0) {
      setError('Choose a PDF, or PNG, JPG or WebP page images.');
      return;
    }
    setCloudFiles(picked);

    if (!englishTitle && picked[0]) {
      const base = picked[0].name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();
      if (base && !/^page\s*\d+$/i.test(base)) {
        const pretty = base.replace(/\b\w/g, (ch) => ch.toUpperCase()).slice(0, 80);
        setEnglishTitle(pretty);
      }
    }
  };

  const handlePythonFilesSelected = async (fileList: FileList | null) => {
    setError(null);
    setStatusMessage(null);
    if (!fileList || fileList.length === 0) return;
    const picked = Array.from(fileList);
    const zip = picked.find((f) => /\.zip$/i.test(f.name));
    if (zip) {
      setPythonFiles([]);
      try {
        const entries = await unzipComic(zip);
        const comic = readProcessedComic(entries);
        setPythonFiles(
          entries.map(({ path, bytes }) => ({ file: new File([bytes], path.split('/').pop() ?? path), path }))
        );
        setEnglishTitle((prev) => prev || comic.title);
        setSeriesSlug((prev) => prev || comic.slug);
        setOriginalAuthor((prev) => prev || comic.author);
        setStartUrl((prev) => prev || comic.sourceUrl);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'The comic file could not be opened.');
      }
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
        const inferredSlug = comicSlug(topFolder);
        setSeriesSlug(inferredSlug);
        if (!englishTitle) {
          setEnglishTitle(
            topFolder
              .replace(/[-_]+/g, ' ')
              .replace(/\b\w/g, (ch) => ch.toUpperCase())
          );
        }
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMessage(null);

    if (cloudCreditsExhausted) {
      setError(
        'You have used your free AI conversion. Add credits or your own Gemini key above, or upload a comic you processed yourself.'
      );
      return;
    }

    const cleanEnglish = englishTitle.trim();
    if (!cleanEnglish) {
      setError('Enter the English title.');
      return;
    }
    const finalSlug = comicSlug(seriesSlug.trim() || cleanEnglish);
    if (activeFiles.length === 0) {
      setError(
        mode === 'cloud-pdf'
          ? 'Choose a PDF or page images.'
          : 'Please select your processed folder or chapter data.json + WebP panel files.'
      );
      return;
    }

    const joining = `${finalSlug}|${chapterNumber}`;
    if (ownSlugs.includes(finalSlug) && agreedRef.current !== joining) {
      agreedRef.current = joining;
      setError(
        mode === 'cloud-pdf'
          ? `You already have this comic. This adds chapter ${chapterNumber} to it. If it has a chapter ${chapterNumber}, that one is replaced. Press the button again to go on, or change the chapter number.`
          : 'You already have this comic. This adds the chapters to it, and replaces chapters that have the same number. Press the button again to go on.'
      );
      return;
    }

    const cleanAuthor = originalAuthor.trim().slice(0, 160);
    const cleanPublisher = sourcePublisher.trim().slice(0, 160);
    const cleanSourceUrl = sanitizeAttributionUrl(startUrl, 500);

    setUploading(true);
    setStatusMessage(
      mode === 'cloud-pdf'
        ? `Uploading & running Google Cloud AI spaced-kana OCR on ${activeFiles.length} file(s)... This may take 15–60 seconds.`
        : `Uploading ${activeFiles.length} processed file(s)...`
    );

    try {
      const formData = new FormData();
      formData.append('seriesSlug', finalSlug);
      formData.append('englishTitle', cleanEnglish);
      formData.append('japaneseTitle', japaneseTitle.trim() || cleanEnglish);
      formData.append('titleKana', japaneseTitle.trim() || cleanEnglish);
      formData.append('originalAuthor', cleanAuthor);
      formData.append('sourcePublisher', cleanPublisher);
      formData.append('startUrl', cleanSourceUrl);

      if (mode === 'cloud-pdf') {
        const parsedChNum = Number.parseInt(chapterNumber, 10);
        const safeChNum = Number.isFinite(parsedChNum) && parsedChNum >= 1 ? parsedChNum : 1;
        formData.append('chapterNumber', String(safeChNum));
        formData.append('chapterTitle', chapterTitle.trim() || `Chapter ${safeChNum}`);
        for (const file of cloudFiles) {
          formData.append('files', file, file.name);
        }
      } else {
        formData.append('relativePaths', JSON.stringify(pythonFiles.map((f) => f.path)));
        for (const { file } of pythonFiles) {
          formData.append('files', file, file.name);
        }
      }

      const endpoint = mode === 'cloud-pdf' ? '/api/upload/cloud-ocr' : '/api/upload/processed';
      const res =
        mode === 'cloud-pdf'
          ? await runConversion(endpoint, { body: formData }, setProgress)
          : await fetch(resolveApiUrl(endpoint), {
              method: 'POST',
              headers: await getFirebaseAuthHeaders(),
              body: formData,
            });
      const payload = await res.json();
      if (payload.quota) {
        setQuota(payload.quota as CloudQuotaStatus);
      }
      if (!res.ok) {
        setError(payload.error || 'Upload failed.');
        if (mode === 'cloud-pdf') void notifyInBackground('Conversion stopped', payload.error || 'Upload failed.');
        setUploading(false);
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
          mode === 'cloud-pdf'
            ? 'Converted from user-supplied PDF/page scans via Cloud AI OCR'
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
        original_author: cleanAuthor || undefined,
        source_publisher: cleanPublisher || undefined,
        source_attribution: attributionParts.join('. '),
      };

      setStatusMessage(
        shareToCommunity
          ? `Ready! Publishing ${payload.chapterCount} chapter(s) to your comics and to other readers...`
          : `Ready! Saving ${payload.chapterCount} chapter(s) to your private profile...`
      );

      await onUploadComplete({
        series: newSeries,
        manifest: payload.manifest as SeriesManifest,
        chapters: payload.chapters,
        uploadedImageCount: payload.uploadedImageCount,
        shareToCommunity,
      });

      if (mode === 'cloud-pdf') void notifyInBackground('Ready to read', `${cleanEnglish} is converted.`);

      setCloudFiles([]);
      setPythonFiles([]);
      setEnglishTitle('');
      setJapaneseTitle('');
      setSeriesSlug('');
      setOriginalAuthor('');
      setSourcePublisher('');
      setStartUrl('');
      setChapterNumber('1');
      setChapterTitle('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const hasPdfSelected = cloudFiles.some((f) => /\.pdf$/i.test(f.name));

  return (
    <Sheet bar form label="Add a comic" testId="upload-pipeline-modal" busy={uploading} onClose={onClose}>
        {/* Mode Switcher Tabs */}
        <div
          role="tablist"
          aria-label="Upload method"
          className="flex flex-wrap border-b gap-2"
          style={{ borderColor: 'var(--reader-border)' }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'cloud-pdf'}
            data-testid="upload-tab-cloud-pdf"
            disabled={uploading}
            onClick={() => {
              setMode('cloud-pdf');
              setError(null);
            }}
            className="flex-1 min-h-[48px] px-2 text-sm font-bold border-b-2 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            style={{
              borderBottomColor: mode === 'cloud-pdf' ? 'var(--reader-accent)' : 'transparent',
              color: mode === 'cloud-pdf' ? 'var(--reader-text)' : 'var(--reader-text-muted)',
            }}
          >
            <CloudUpload className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>PDF or images</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={mode === 'python-folder'}
            data-testid="upload-tab-python-folder"
            disabled={uploading}
            onClick={() => {
              setMode('python-folder');
              setError(null);
            }}
            className="flex-1 min-h-[48px] px-2 text-sm font-bold border-b-2 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            style={{
              borderBottomColor: mode === 'python-folder' ? 'var(--reader-accent)' : 'transparent',
              color: mode === 'python-folder' ? 'var(--reader-text)' : 'var(--reader-text-muted)',
            }}
          >
            <FolderUp className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Processed comic</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* What an AI conversion costs, and the ways to pay for it */}
          {mode === 'cloud-pdf' ? (
            <section
              aria-label="AI conversions"
              data-testid="cloud-ai-cost-notice"
              className="rounded-2xl border p-4 space-y-4"
              style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}
            >
              <div data-testid="cloud-quota-summary" className="space-y-1">
                <h3 className="text-base font-bold tabular-nums">
                  {ownKey
                    ? 'Using your own Gemini key'
                    : quota?.isUnlimitedAdmin
                      ? 'Administrator: unlimited AI conversions'
                      : quota
                        ? `${quota.totalRemaining} AI conversion${quota.totalRemaining === 1 ? '' : 's'} left`
                        : loadingQuota
                          ? 'Checking your AI conversions...'
                          : 'Your first AI conversion is free'}
                </h3>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                  {ownKey
                    ? 'Google bills your key directly. KanaPanel credits are not used.'
                    : 'One conversion is one chapter of up to 40 pages. The first is free. If it fails, you get it back.'}
                </p>
              </div>

              {!ownKey && (billingProviders.stripeEnabled || billingProviders.playBillingEnabled) && (
                <div className="space-y-2">
                  <h4 className="text-sm font-bold">Add conversions</h4>
                  <div data-testid="credit-packs-grid" className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {packs.map((pack) => (
                      <button
                        key={pack.id}
                        type="button"
                        disabled={uploading || purchasingPackId !== null}
                        data-testid={`buy-credit-pack-${pack.credits}`}
                        onClick={() => void handlePurchasePack(pack)}
                        className="min-h-[64px] p-2.5 rounded-xl border text-left disabled:opacity-55"
                        style={{ borderColor: 'var(--reader-text-muted)', backgroundColor: 'var(--reader-bg)' }}
                      >
                        <span className="block text-sm font-bold tabular-nums">+{pack.credits} chapters</span>
                        <span className="block text-sm tabular-nums" style={{ color: 'var(--reader-text-muted)' }}>
                          {purchasingPackId === pack.id ? 'Opening...' : pack.priceDisplay}
                        </span>
                      </button>
                    ))}
                  </div>
                  {billingNotice && (
                    <p role="status" data-testid="billing-notice" className="text-sm font-bold">
                      {billingNotice}
                    </p>
                  )}
                </div>
              )}

              {ownKey ? (
                <OwnKey id="gemini" disabled={uploading} />
              ) : (
                <details data-testid="own-key-section">
                  <summary className="min-h-[48px] flex items-center text-sm font-bold underline underline-offset-4 cursor-pointer">
                    Use my own Gemini key
                  </summary>
                  <div className="pt-1">
                    <OwnKey id="gemini" />
                  </div>
                </details>
              )}
            </section>
          ) : (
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
                  <div className="font-bold text-sm">Free</div>
                  <p style={{ color: 'var(--reader-text-muted)' }}>
                    A comic you processed on a computer uses no AI conversions. Add as many as you want.
                  </p>
                </div>
              </div>
              {onOpenPipelineGuide && (
                <button
                  type="button"
                  data-testid="upload-open-pipeline-guide-btn"
                  onClick={() => onOpenPipelineGuide()}
                  className="min-h-[48px] px-3.5 rounded-xl border text-sm font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                  style={{
                    borderColor: 'var(--reader-border)',
                    backgroundColor: 'var(--reader-bg)',
                    color: 'var(--reader-text)',
                  }}
                >
                  <Terminal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>How to make one</span>
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="upload-en-title" className="block text-sm font-bold">
                English Title *
              </label>
              <input
                id="upload-en-title"
                type="text"
                required
                value={englishTitle}
                onChange={(e) => setEnglishTitle(e.target.value)}
                placeholder="e.g. Yotsuba&!"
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
                Japanese Title (optional)
              </label>
              <input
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
                Original Author / Creator
              </label>
              <input
                id="upload-author"
                type="text"
                value={originalAuthor}
                onChange={(e) => setOriginalAuthor(e.target.value)}
                placeholder="e.g. Kiyohiko Azuma"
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
                Publisher / Source Name
              </label>
              <input
                id="upload-publisher"
                type="text"
                value={sourcePublisher}
                onChange={(e) => setSourcePublisher(e.target.value)}
                placeholder="e.g. Shonen Jump+ / Personal Scan"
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
                Official Source URL (optional, https://)
              </label>
              <input
                id="upload-start-url"
                type="url"
                value={startUrl}
                onChange={(e) => setStartUrl(e.target.value)}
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
                Series Slug
              </label>
              <input
                id="upload-slug"
                type="text"
                value={seriesSlug}
                onChange={(e) => setSeriesSlug(e.target.value.toLowerCase())}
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

          {mode === 'cloud-pdf' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label htmlFor="upload-chapter-number" className="block text-sm font-bold">
                  Chapter #
                </label>
                <input
                  id="upload-chapter-number"
                  type="number"
                  min={1}
                  max={10000}
                  value={chapterNumber}
                  onChange={(e) => setChapterNumber(e.target.value)}
                  className="w-full min-h-[48px] px-3 rounded-xl border text-sm tabular-nums"
                  style={{
                    backgroundColor: 'var(--reader-surface)',
                    borderColor: 'var(--reader-text-muted)',
                    color: 'var(--reader-text)',
                  }}
                />
              </div>

              <div className="space-y-1 sm:col-span-2">
                <label htmlFor="upload-chapter-title" className="block text-sm font-bold">
                  Chapter Title (optional)
                </label>
                <input
                  id="upload-chapter-title"
                  type="text"
                  value={chapterTitle}
                  onChange={(e) => setChapterTitle(e.target.value)}
                  placeholder={`e.g. Chapter ${chapterNumber || '1'}`}
                  className="w-full min-h-[48px] px-3 rounded-xl border text-sm"
                  style={{
                    backgroundColor: 'var(--reader-surface)',
                    borderColor: 'var(--reader-text-muted)',
                    color: 'var(--reader-text)',
                  }}
                />
              </div>
            </div>
          )}

          {/* File Selector Box */}
          {mode === 'cloud-pdf' ? (
            <div
              className="rounded-xl border p-4 space-y-3"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-surface)',
              }}
            >
              <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                Select a single <strong>.pdf</strong> chapter (max 35 MB, up to {MAX_CLOUD_UPLOAD_PAGES} pages) or up to{' '}
                {MAX_CLOUD_UPLOAD_PAGES} page images (<strong>.png, .jpg, .webp</strong>). Uses 1 AI
                conversion. If it fails, you get it back.
              </p>

              <input
                ref={pdfInputRef}
                type="file"
                accept=".pdf,application/pdf"
                onChange={(e) => handleCloudFilesSelected(e.target.files)}
                className="hidden"
                aria-label="PDF file"
              />
              <input
                ref={imagesInputRef}
                type="file"
                multiple
                accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                onChange={(e) => handleCloudFilesSelected(e.target.files)}
                className="hidden"
                aria-label="Select page images"
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  data-testid="select-pdf-btn"
                  onClick={() => pdfInputRef.current?.click()}
                  className="min-h-[48px] px-4 rounded-xl border text-sm font-bold flex items-center justify-center gap-2"
                  style={{
                    borderColor: 'var(--reader-border)',
                    backgroundColor: 'var(--reader-bg)',
                    color: 'var(--reader-text)',
                  }}
                >
                  <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Choose a PDF</span>
                </button>

                <button
                  type="button"
                  data-testid="select-raw-images-btn"
                  onClick={() => imagesInputRef.current?.click()}
                  className="min-h-[48px] px-4 rounded-xl border text-sm font-bold flex items-center justify-center gap-2"
                  style={{
                    borderColor: 'var(--reader-border)',
                    backgroundColor: 'var(--reader-bg)',
                    color: 'var(--reader-text)',
                  }}
                >
                  <Images className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Choose images</span>
                </button>
              </div>

              {cloudFiles.length > 0 && (
                <p className="text-sm font-bold tabular-nums">
                  {hasPdfSelected
                    ? `PDF ready: ${cloudFiles[0].name} (${(cloudFiles[0].size / (1024 * 1024)).toFixed(1)} MB)`
                    : `Images ready: ${cloudFiles.length} page image(s) (sorted naturally by filename)`}
                </p>
              )}
            </div>
          ) : (
            <div
              className="rounded-xl border p-4 space-y-3"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-surface)',
              }}
            >
              <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                Select the <code className="font-mono-code">.kanapanel.zip</code> file made by the pipeline, or the
                processed folder containing <code className="font-mono-code">chapter_XXXX/data.json</code>{' '}
                and <code className="font-mono-code">panel_XXX.webp</code> images (or select multiple files directly).
              </p>

              <input
                ref={folderInputRef}
                type="file"
                multiple
                {...({ webkitdirectory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
                onChange={(e) => void handlePythonFilesSelected(e.target.files)}
                className="hidden"
                aria-label="Processed comic folder"
              />
              <input
                ref={filesInputRef}
                type="file"
                multiple
                accept=".zip,.json,.webp,.jpg,.jpeg,.png"
                onChange={(e) => void handlePythonFilesSelected(e.target.files)}
                className="hidden"
                aria-label="Select a comic .zip, or processed JSON and image files"
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => folderInputRef.current?.click()}
                  className="min-h-[48px] px-4 rounded-xl border text-sm font-bold flex items-center justify-center gap-2"
                  style={{
                    borderColor: 'var(--reader-border)',
                    backgroundColor: 'var(--reader-bg)',
                    color: 'var(--reader-text)',
                  }}
                >
                  <FolderUp className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Choose a folder</span>
                </button>

                <button
                  type="button"
                  onClick={() => filesInputRef.current?.click()}
                  className="min-h-[48px] px-4 rounded-xl border text-sm font-bold flex items-center justify-center gap-2"
                  style={{
                    borderColor: 'var(--reader-border)',
                    backgroundColor: 'var(--reader-bg)',
                    color: 'var(--reader-text)',
                  }}
                >
                  <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Choose a .zip or files</span>
                </button>
              </div>

              {pythonFiles.length > 0 && (
                <p className="text-sm font-bold tabular-nums">
                  Ready to upload: {pythonFiles.length} file(s) (
                  {pythonFiles.filter((f) => f.path.endsWith('.json')).length} JSON,{' '}
                  {pythonFiles.filter((f) => !f.path.endsWith('.json')).length} images)
                </p>
              )}
            </div>
          )}

          {/* Share to Community Gallery Toggle */}
          <label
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
              checked={shareToCommunity}
              onChange={(e) => setShareToCommunity(e.target.checked)}
              className="mt-0.5 h-5 w-5 shrink-0"
            />
            <div className="space-y-0.5 text-sm">
              <div className="font-bold flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Share with other readers</span>
              </div>
              <p className="leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                Shows this comic to every reader (with your display name, original creator
                credit, and source link — your email is never shown). You can delete your own upload anytime, and
                community members can report copyright or safety issues.
              </p>
            </div>
          </label>

          {!isSignedIn && (
            <div
              role="status"
              data-testid="upload-auth-required"
              className="rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-surface)',
              }}
            >
              <p className="text-sm font-semibold leading-relaxed">
                Sign in with Google to add comics.
              </p>
              {onSignIn && (
                <button
                  type="button"
                  data-testid="upload-signin-btn"
                  onClick={onSignIn}
                  className="min-h-[48px] px-4 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-1.5 shrink-0"
                  style={{
                    backgroundColor: 'var(--reader-accent)',
                    color: 'var(--reader-accent-fg)',
                  }}
                >
                  <LogIn className="w-4 h-4" aria-hidden="true" />
                  <span>Sign in with Google</span>
                </button>
              )}
            </div>
          )}

          {error && (
            <p key={error} ref={showError} role="alert" className="text-sm font-bold">
              {error}
            </p>
          )}

          {uploading && mode === 'cloud-pdf' && (
            <ConversionProgressBar progress={progress} startingLabel="Uploading and preparing pages..." />
          )}

          {statusMessage && (
            <p role="status" className="text-sm font-bold">
              {statusMessage}
            </p>
          )}

          <button
            type="submit"
            disabled={!isSignedIn || uploading || activeFiles.length === 0 || cloudCreditsExhausted}
            data-testid="upload-submit-btn"
            className="w-full min-h-[52px] rounded-xl font-bold text-base inline-flex items-center justify-center gap-2 disabled:opacity-45"
            style={{
              backgroundColor: 'var(--reader-accent)',
              color: 'var(--reader-accent-fg)',
            }}
          >
            <BookOpen className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              {uploading
                ? mode === 'cloud-pdf'
                  ? 'Converting...'
                  : 'Uploading...'
                : !isSignedIn
                ? 'Sign in first'
                : cloudCreditsExhausted
                ? 'No AI conversions left'
                : mode === 'cloud-pdf'
                ? ownKey
                  ? 'Convert with my key'
                  : 'Convert (uses 1 conversion)'
                : 'Add comic (free)'}
            </span>
          </button>
        </form>
    </Sheet>
  );
};
