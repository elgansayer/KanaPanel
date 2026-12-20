import React, { useRef, useState } from 'react';
import {
  BookOpen,
  CloudUpload,
  FileText,
  FolderUp,
  Globe,
  Images,
  LogIn,
  Terminal,
  Upload,
  X,
} from 'lucide-react';
import type { ChapterData, SeriesEntry, SeriesManifest } from '../types/reader';
import { slugifySeriesName } from '../utils/readerState';
import { resolveApiUrl } from '../utils/profileStorage';
import { getFirebaseAuthHeaders } from '../firebase';
import { MAX_CLOUD_UPLOAD_PAGES, sanitizeAttributionUrl } from '../utils/pdfUploadHelper';

export interface UploadedPipelineResult {
  series: SeriesEntry;
  manifest: SeriesManifest;
  chapters: Array<ChapterData & { data_url: string; has_spaced_kana: boolean }>;
  uploadedImageCount: number;
  shareToCommunity: boolean;
}

type UploadMode = 'cloud-pdf' | 'python-folder';

interface UploadPipelineModalProps {
  isOpen: boolean;
  isSignedIn: boolean;
  onSignIn?: () => void;
  onOpenPipelineGuide?: () => void;
  onUploadComplete: (result: UploadedPipelineResult) => Promise<void> | void;
  onClose: () => void;
}

export const UploadPipelineModal: React.FC<UploadPipelineModalProps> = ({
  isOpen,
  isSignedIn,
  onSignIn,
  onOpenPipelineGuide,
  onUploadComplete,
  onClose,
}) => {
  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const imagesInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const filesInputRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<UploadMode>('cloud-pdf');
  const [englishTitle, setEnglishTitle] = useState('');
  const [japaneseTitle, setJapaneseTitle] = useState('');
  const [seriesSlug, setSeriesSlug] = useState('');
  const [originalAuthor, setOriginalAuthor] = useState('');
  const [sourcePublisher, setSourcePublisher] = useState('');
  const [startUrl, setStartUrl] = useState('');
  const [chapterNumber, setChapterNumber] = useState('1');
  const [chapterTitle, setChapterTitle] = useState('');
  const [shareToCommunity, setShareToCommunity] = useState(true);

  const [cloudFiles, setCloudFiles] = useState<File[]>([]);
  const [pythonFiles, setPythonFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  if (!isOpen) return null;

  const activeFiles = mode === 'cloud-pdf' ? cloudFiles : pythonFiles;

  const handleCloudFilesSelected = (fileList: FileList | null) => {
    setError(null);
    setStatusMessage(null);
    if (!fileList || fileList.length === 0) return;
    const picked = Array.from(fileList).filter((f) =>
      /\.(pdf|png|jpg|jpeg|webp)$/i.test(f.name)
    );
    if (picked.length === 0) {
      setError('Please select a .pdf manga file or .png/.jpg/.webp page images.');
      return;
    }
    setCloudFiles(picked);

    if (!englishTitle && picked[0]) {
      const base = picked[0].name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();
      if (base && !/^page\s*\d+$/i.test(base)) {
        const pretty = base.replace(/\b\w/g, (ch) => ch.toUpperCase()).slice(0, 80);
        setEnglishTitle(pretty);
        if (!seriesSlug) setSeriesSlug(slugifySeriesName(pretty));
      }
    }
  };

  const handlePythonFilesSelected = (fileList: FileList | null) => {
    setError(null);
    setStatusMessage(null);
    if (!fileList || fileList.length === 0) return;
    const allowed = Array.from(fileList).filter((f) => /\.(json|webp|jpg|jpeg|png)$/i.test(f.name));
    setPythonFiles(allowed);

    const firstRel = (allowed[0] as File & { webkitRelativePath?: string })?.webkitRelativePath || '';
    if (firstRel && !seriesSlug) {
      const topFolder = firstRel.split('/')[0];
      if (topFolder && !/^chapter_/i.test(topFolder)) {
        const inferredSlug = slugifySeriesName(topFolder);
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

    const cleanEnglish = englishTitle.trim();
    if (!cleanEnglish) {
      setError('Please enter the English manga title.');
      return;
    }
    const finalSlug = slugifySeriesName(seriesSlug.trim() || cleanEnglish);
    if (activeFiles.length === 0) {
      setError(
        mode === 'cloud-pdf'
          ? 'Please select a PDF manga chapter or manga page images.'
          : 'Please select your processed folder or chapter data.json + WebP panel files.'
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
        const relPaths = pythonFiles.map(
          (f) => (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name
        );
        formData.append('relativePaths', JSON.stringify(relPaths));
        for (const file of pythonFiles) {
          formData.append('files', file, file.name);
        }
      }

      const endpoint = mode === 'cloud-pdf' ? '/api/upload/cloud-ocr' : '/api/upload/processed';
      const authHeaders = await getFirebaseAuthHeaders();
      const res = await fetch(resolveApiUrl(endpoint), {
        method: 'POST',
        headers: authHeaders,
        body: formData,
      });
      const payload = await res.json();
      if (!res.ok) {
        setError(payload.error || 'Upload failed.');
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
          ? `Ready! Publishing ${payload.chapterCount} chapter(s) to your profile and the Community Gallery...`
          : `Ready! Saving ${payload.chapterCount} chapter(s) to your private profile...`
      );

      await onUploadComplete({
        series: newSeries,
        manifest: payload.manifest as SeriesManifest,
        chapters: payload.chapters,
        uploadedImageCount: payload.uploadedImageCount,
        shareToCommunity,
      });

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
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-pipeline-title"
      data-testid="upload-pipeline-modal"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !uploading) onClose();
      }}
    >
      <div
        className="w-full sm:max-w-xl max-h-[92vh] rounded-t-3xl sm:rounded-2xl border flex flex-col overflow-hidden"
        style={{
          backgroundColor: 'var(--reader-bg)',
          color: 'var(--reader-text)',
          borderColor: 'var(--reader-border)',
        }}
      >
        <div
          className="flex items-center justify-between gap-4 px-5 py-4 border-b shrink-0"
          style={{ borderColor: 'var(--reader-border)' }}
        >
          <div className="min-w-0">
            <h2 id="upload-pipeline-title" className="text-lg font-bold">
              Upload Manga to KanaPanel
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--reader-text-muted)' }}>
              Upload a PDF or raw manga pages for automatic Cloud AI conversion — or upload local Python output.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={uploading}
            aria-label="Close upload modal"
            className="min-h-[48px] min-w-[48px] rounded-xl border flex items-center justify-center shrink-0"
            style={{ borderColor: 'var(--reader-border)' }}
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Mode Switcher Tabs */}
        <div
          role="tablist"
          aria-label="Upload method"
          className="grid grid-cols-2 border-b px-5 pt-2 gap-2 shrink-0"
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
            className="min-h-[44px] pb-2 text-xs sm:text-sm font-bold border-b-2 inline-flex items-center justify-center gap-1.5"
            style={{
              borderBottomColor: mode === 'cloud-pdf' ? 'var(--reader-accent)' : 'transparent',
              color: mode === 'cloud-pdf' ? 'var(--reader-text)' : 'var(--reader-text-muted)',
            }}
          >
            <CloudUpload className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>PDF / Images (Cloud AI)</span>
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
            className="min-h-[44px] pb-2 text-xs sm:text-sm font-bold border-b-2 inline-flex items-center justify-center gap-1.5"
            style={{
              borderBottomColor: mode === 'python-folder' ? 'var(--reader-accent)' : 'transparent',
              color: mode === 'python-folder' ? 'var(--reader-text)' : 'var(--reader-text-muted)',
            }}
          >
            <FolderUp className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Processed Python Folder</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4">
          {mode === 'python-folder' && onOpenPipelineGuide && (
            <div
              className="rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-surface)',
              }}
            >
              <p className="text-xs leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                Want to run the offline Python OCR pipeline on your computer first? Follow the step-by-step setup guide.
              </p>
              <button
                type="button"
                data-testid="upload-open-pipeline-guide-btn"
                onClick={() => onOpenPipelineGuide()}
                className="min-h-[40px] px-3.5 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                style={{
                  borderColor: 'var(--reader-border)',
                  backgroundColor: 'var(--reader-bg)',
                  color: 'var(--reader-text)',
                }}
              >
                <Terminal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Python Pipeline Instructions</span>
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="upload-en-title" className="block text-xs font-bold">
                English Title *
              </label>
              <input
                id="upload-en-title"
                type="text"
                required
                value={englishTitle}
                onChange={(e) => {
                  setEnglishTitle(e.target.value);
                  if (!seriesSlug) setSeriesSlug(slugifySeriesName(e.target.value));
                }}
                placeholder="e.g. Yotsuba&!"
                className="w-full min-h-[44px] px-3 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--reader-surface)',
                  borderColor: 'var(--reader-border)',
                  color: 'var(--reader-text)',
                }}
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="upload-jp-title" className="block text-xs font-bold">
                Japanese Title (optional)
              </label>
              <input
                id="upload-jp-title"
                type="text"
                value={japaneseTitle}
                onChange={(e) => setJapaneseTitle(e.target.value)}
                placeholder="e.g. よつばと！"
                className="w-full min-h-[44px] px-3 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--reader-surface)',
                  borderColor: 'var(--reader-border)',
                  color: 'var(--reader-text)',
                }}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="upload-author" className="block text-xs font-bold">
                Original Author / Creator
              </label>
              <input
                id="upload-author"
                type="text"
                value={originalAuthor}
                onChange={(e) => setOriginalAuthor(e.target.value)}
                placeholder="e.g. Kiyohiko Azuma"
                className="w-full min-h-[44px] px-3 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--reader-surface)',
                  borderColor: 'var(--reader-border)',
                  color: 'var(--reader-text)',
                }}
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="upload-publisher" className="block text-xs font-bold">
                Publisher / Source Name
              </label>
              <input
                id="upload-publisher"
                type="text"
                value={sourcePublisher}
                onChange={(e) => setSourcePublisher(e.target.value)}
                placeholder="e.g. Shonen Jump+ / Personal Scan"
                className="w-full min-h-[44px] px-3 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--reader-surface)',
                  borderColor: 'var(--reader-border)',
                  color: 'var(--reader-text)',
                }}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="upload-start-url" className="block text-xs font-bold">
                Official Source URL (optional, https://)
              </label>
              <input
                id="upload-start-url"
                type="url"
                value={startUrl}
                onChange={(e) => setStartUrl(e.target.value)}
                placeholder="https://shonenjumpplus.com/..."
                className="w-full min-h-[44px] px-3 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--reader-surface)',
                  borderColor: 'var(--reader-border)',
                  color: 'var(--reader-text)',
                }}
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="upload-slug" className="block text-xs font-bold">
                Series Slug
              </label>
              <input
                id="upload-slug"
                type="text"
                value={seriesSlug}
                onChange={(e) => setSeriesSlug(e.target.value.toLowerCase())}
                placeholder="yotsuba"
                className="w-full min-h-[44px] px-3 rounded-xl border text-sm font-mono-code"
                style={{
                  backgroundColor: 'var(--reader-surface)',
                  borderColor: 'var(--reader-border)',
                  color: 'var(--reader-text)',
                }}
              />
            </div>
          </div>

          {mode === 'cloud-pdf' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label htmlFor="upload-chapter-number" className="block text-xs font-bold">
                  Chapter #
                </label>
                <input
                  id="upload-chapter-number"
                  type="number"
                  min={1}
                  max={10000}
                  value={chapterNumber}
                  onChange={(e) => setChapterNumber(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border text-sm tabular-nums"
                  style={{
                    backgroundColor: 'var(--reader-surface)',
                    borderColor: 'var(--reader-border)',
                    color: 'var(--reader-text)',
                  }}
                />
              </div>

              <div className="space-y-1 sm:col-span-2">
                <label htmlFor="upload-chapter-title" className="block text-xs font-bold">
                  Chapter Title (optional)
                </label>
                <input
                  id="upload-chapter-title"
                  type="text"
                  value={chapterTitle}
                  onChange={(e) => setChapterTitle(e.target.value)}
                  placeholder={`e.g. Chapter ${chapterNumber || '1'}`}
                  className="w-full min-h-[44px] px-3 rounded-xl border text-sm"
                  style={{
                    backgroundColor: 'var(--reader-surface)',
                    borderColor: 'var(--reader-border)',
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
              <p className="text-xs leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                Select a single <strong>.pdf</strong> chapter (max 35 MB, up to {MAX_CLOUD_UPLOAD_PAGES} pages) or up to{' '}
                {MAX_CLOUD_UPLOAD_PAGES} raw manga page images (<strong>.png, .jpg, .webp</strong>). Our Google Cloud
                backend extracts pages and generates spaced-kana dialogue, romaji, and English translations automatically.
              </p>

              <input
                ref={pdfInputRef}
                type="file"
                accept=".pdf,application/pdf"
                onChange={(e) => handleCloudFilesSelected(e.target.files)}
                className="hidden"
                aria-label="Select manga PDF chapter"
              />
              <input
                ref={imagesInputRef}
                type="file"
                multiple
                accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                onChange={(e) => handleCloudFilesSelected(e.target.files)}
                className="hidden"
                aria-label="Select raw manga page images"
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
                  <span>Select PDF Chapter</span>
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
                  <span>Select Page Images</span>
                </button>
              </div>

              {cloudFiles.length > 0 && (
                <p className="text-xs font-bold tabular-nums">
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
              <p className="text-xs leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                Select the processed folder containing <code className="font-mono-code">chapter_XXXX/data.json</code>{' '}
                and <code className="font-mono-code">panel_XXX.webp</code> images (or select multiple files directly).
              </p>

              <input
                ref={folderInputRef}
                type="file"
                multiple
                {...({ webkitdirectory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
                onChange={(e) => handlePythonFilesSelected(e.target.files)}
                className="hidden"
                aria-label="Select processed manga folder"
              />
              <input
                ref={filesInputRef}
                type="file"
                multiple
                accept=".json,.webp,.jpg,.jpeg,.png"
                onChange={(e) => handlePythonFilesSelected(e.target.files)}
                className="hidden"
                aria-label="Select processed JSON and image files"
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
                  <span>Select Folder</span>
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
                  <span>Select Files</span>
                </button>
              </div>

              {pythonFiles.length > 0 && (
                <p className="text-xs font-bold tabular-nums">
                  Ready to upload: {pythonFiles.length} file(s) (
                  {pythonFiles.filter((f) => f.name.endsWith('.json')).length} JSON,{' '}
                  {pythonFiles.filter((f) => !f.name.endsWith('.json')).length} images)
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
            <div className="space-y-0.5 text-xs">
              <div className="font-bold flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Share in Community Gallery</span>
              </div>
              <p className="leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                Shows this upload in the shared Manga Gallery for everyone (with your display name, original creator
                credit, and source link — your email is never shown). Uncheck to keep private to your profile.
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
              <p className="text-xs sm:text-sm font-semibold leading-relaxed">
                Sign in with Google to process PDFs with Cloud AI or share uploads to the gallery.
              </p>
              {onSignIn && (
                <button
                  type="button"
                  data-testid="upload-signin-btn"
                  onClick={onSignIn}
                  className="min-h-[44px] px-4 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0"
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
            <p role="alert" className="text-xs font-bold">
              {error}
            </p>
          )}

          {statusMessage && (
            <p role="status" className="text-xs font-bold">
              {statusMessage}
            </p>
          )}

          <button
            type="submit"
            disabled={!isSignedIn || uploading || activeFiles.length === 0}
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
                  ? 'Processing PDF / Pages in Cloud AI...'
                  : 'Uploading Processed Folder...'
                : !isSignedIn
                ? 'Sign in to Upload'
                : mode === 'cloud-pdf'
                ? 'Convert in Cloud AI & Publish'
                : 'Upload & Publish'}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
};
