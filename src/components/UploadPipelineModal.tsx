import React, { useRef, useState } from 'react';
import { FolderUp, Upload, X } from 'lucide-react';
import type { ChapterData, SeriesEntry, SeriesManifest } from '../types/reader';
import { slugifySeriesName } from '../utils/readerState';

export interface UploadedPipelineResult {
  series: SeriesEntry;
  manifest: SeriesManifest;
  chapters: Array<ChapterData & { data_url: string; has_spaced_kana: boolean }>;
  uploadedImageCount: number;
}

interface UploadPipelineModalProps {
  isOpen: boolean;
  isSignedIn: boolean;
  onUploadComplete: (result: UploadedPipelineResult) => Promise<void> | void;
  onClose: () => void;
}

export const UploadPipelineModal: React.FC<UploadPipelineModalProps> = ({
  isOpen,
  isSignedIn,
  onUploadComplete,
  onClose,
}) => {
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const filesInputRef = useRef<HTMLInputElement | null>(null);

  const [englishTitle, setEnglishTitle] = useState('');
  const [japaneseTitle, setJapaneseTitle] = useState('');
  const [seriesSlug, setSeriesSlug] = useState('');
  const [startUrl, setStartUrl] = useState('https://tonarinoyj.jp/episode/13932016480028985383');
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleFilesSelected = (fileList: FileList | null) => {
    setError(null);
    setStatusMessage(null);
    if (!fileList || fileList.length === 0) return;
    const allowed = Array.from(fileList).filter((f) => /\.(json|webp|jpg|jpeg|png)$/i.test(f.name));
    setSelectedFiles(allowed);

    // Auto-fill slug from top-level folder name if empty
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
    if (selectedFiles.length === 0) {
      setError('Please select your processed folder or chapter data.json + WebP panel files.');
      return;
    }

    setUploading(true);
    setStatusMessage(`Uploading ${selectedFiles.length} file(s)...`);

    try {
      const formData = new FormData();
      formData.append('seriesSlug', finalSlug);
      formData.append('englishTitle', cleanEnglish);
      formData.append('japaneseTitle', japaneseTitle.trim() || cleanEnglish);
      formData.append('titleKana', japaneseTitle.trim() || cleanEnglish);
      formData.append('startUrl', startUrl.trim() || 'https://tonarinoyj.jp/');

      const relPaths = selectedFiles.map(
        (f) => (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name
      );
      formData.append('relativePaths', JSON.stringify(relPaths));
      for (const file of selectedFiles) {
        formData.append('files', file, file.name);
      }

      const res = await fetch('/api/upload/processed', {
        method: 'POST',
        body: formData,
      });
      const payload = await res.json();
      if (!res.ok) {
        setError(payload.error || 'Upload failed.');
        setUploading(false);
        return;
      }

      let sourceSite = 'tonarinoyj.jp';
      try {
        sourceSite = new URL(startUrl.trim()).hostname.toLowerCase();
      } catch {
        // default
      }

      const newSeries: SeriesEntry = {
        series_slug: payload.seriesSlug,
        english_title: cleanEnglish,
        series_title: japaneseTitle.trim() || cleanEnglish,
        series_title_kana: japaneseTitle.trim() || cleanEnglish,
        cover_image_url: payload.coverImageUrl || '',
        source_site: sourceSite,
        start_url: startUrl.trim().startsWith('https://')
          ? startUrl.trim()
          : 'https://tonarinoyj.jp/',
        manifest_url: payload.manifestUrl,
        chapter_count: payload.chapterCount,
        source_type: 'uploaded',
      };

      setStatusMessage(
        isSignedIn
          ? `Uploaded ${payload.chapterCount} chapter(s). Publishing to shared gallery...`
          : `Uploaded ${payload.chapterCount} chapter(s) to reader.`
      );

      await onUploadComplete({
        series: newSeries,
        manifest: payload.manifest as SeriesManifest,
        chapters: payload.chapters,
        uploadedImageCount: payload.uploadedImageCount,
      });

      setSelectedFiles([]);
      setEnglishTitle('');
      setJapaneseTitle('');
      setSeriesSlug('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-pipeline-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !uploading) onClose();
      }}
    >
      <div
        className="w-full sm:max-w-xl max-h-[90vh] rounded-t-3xl sm:rounded-2xl border flex flex-col overflow-hidden"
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
              Upload Python Pipeline Results
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--reader-text-muted)' }}>
              Upload your local <code className="font-mono-code">data/processed/&lt;slug&gt;/</code> folder from{' '}
              <code className="font-mono-code">process.py</code>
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

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="upload-en-title" className="block text-xs font-bold">
                English Name *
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
                placeholder="e.g. One-Punch Man"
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
                placeholder="e.g. ワンパンマン"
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
              <label htmlFor="upload-slug" className="block text-xs font-bold">
                Series Slug
              </label>
              <input
                id="upload-slug"
                type="text"
                value={seriesSlug}
                onChange={(e) => setSeriesSlug(e.target.value.toLowerCase())}
                placeholder="one-punch-man"
                className="w-full min-h-[44px] px-3 rounded-xl border text-sm font-mono-code"
                style={{
                  backgroundColor: 'var(--reader-surface)',
                  borderColor: 'var(--reader-border)',
                  color: 'var(--reader-text)',
                }}
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="upload-start-url" className="block text-xs font-bold">
                Episode 1 URL (optional)
              </label>
              <input
                id="upload-start-url"
                type="url"
                value={startUrl}
                onChange={(e) => setStartUrl(e.target.value)}
                placeholder="https://tonarinoyj.jp/episode/..."
                className="w-full min-h-[44px] px-3 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--reader-surface)',
                  borderColor: 'var(--reader-border)',
                  color: 'var(--reader-text)',
                }}
              />
            </div>
          </div>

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

            {/* Hidden directory + multi-file inputs */}
            <input
              ref={folderInputRef}
              type="file"
              multiple
              {...({ webkitdirectory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
              onChange={(e) => handleFilesSelected(e.target.files)}
              className="hidden"
              aria-label="Select processed manga folder"
            />
            <input
              ref={filesInputRef}
              type="file"
              multiple
              accept=".json,.webp,.jpg,.jpeg,.png"
              onChange={(e) => handleFilesSelected(e.target.files)}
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

            {selectedFiles.length > 0 && (
              <p className="text-xs font-bold tabular-nums">
                Ready to upload: {selectedFiles.length} file(s) (
                {selectedFiles.filter((f) => f.name.endsWith('.json')).length} JSON,{' '}
                {selectedFiles.filter((f) => !f.name.endsWith('.json')).length} images)
              </p>
            )}
          </div>

          {!isSignedIn && (
            <p className="text-xs leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
              Tip: Sign in with Google to publish uploaded manga to the shared multi-user gallery so everyone can read
              it.
            </p>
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
            disabled={uploading || selectedFiles.length === 0}
            className="w-full min-h-[52px] rounded-xl font-bold text-base disabled:opacity-45"
            style={{
              backgroundColor: 'var(--reader-accent)',
              color: 'var(--reader-accent-fg)',
            }}
          >
            {uploading
              ? 'Uploading & Processing...'
              : isSignedIn
              ? 'Upload & Publish to Shared Gallery'
              : 'Upload to Reader'}
          </button>
        </form>
      </div>
    </div>
  );
};
