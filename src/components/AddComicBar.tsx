import React, { useState } from 'react';
import { FileUp } from 'lucide-react';
import { PUBLISHER_NAMES } from '../utils/gigaviewer';

const SITES = Object.values(PUBLISHER_NAMES)
  .map((name) => name.replace(/ \(.*/, ''))
  .join(', ');

interface AddComicBarProps {
  onReadFromLink: (url: string, englishTitle: string) => Promise<void>;
  onOpenUploadModal: () => void;
}

/** The one place to add a comic: from a publisher's link, or from the reader's own files. */
export const AddComicBar: React.FC<AddComicBarProps> = ({ onReadFromLink, onOpenUploadModal }) => {
  const [url, setUrl] = useState('');
  const [englishTitle, setEnglishTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await onReadFromLink(url.trim(), englishTitle.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'This link could not be opened.');
    } finally {
      setSubmitting(false);
    }
  };

  const field = 'w-full min-h-[52px] px-4 rounded-xl border-2 text-base';
  const fieldStyle = {
    backgroundColor: 'var(--reader-bg)',
    borderColor: 'var(--reader-text-muted)',
    color: 'var(--reader-text)',
  };

  return (
    <section
      aria-labelledby="add-comic-heading"
      className="rounded-2xl border p-4 space-y-3"
      style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}
    >
      <h2 id="add-comic-heading" className="text-lg font-bold">
        Add a comic
      </h2>
      <form onSubmit={submit} data-testid="read-link-form" className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            id="gallery-link"
            type="url"
            inputMode="url"
            required
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="Paste an episode link"
            aria-label="Episode link"
            aria-describedby="gallery-link-sites"
            aria-invalid={Boolean(error)}
            className={field}
            style={fieldStyle}
          />
          <button
            type="submit"
            disabled={submitting}
            data-testid="read-link-submit"
            className="min-h-[52px] px-6 rounded-xl font-bold text-base whitespace-nowrap disabled:opacity-50"
            // Stands out once there is a link to read; until then Continue is the main button
            style={
              url
                ? { backgroundColor: 'var(--reader-accent)', color: 'var(--reader-accent-fg)' }
                : { border: '2px solid var(--reader-text-muted)' }
            }
          >
            {submitting ? 'Opening link...' : 'Read this link'}
          </button>
        </div>
        {url && (
          <div className="space-y-1.5">
            <label htmlFor="gallery-en-title" className="block text-base font-bold">
              English name (optional)
            </label>
            <input
              id="gallery-en-title"
              type="text"
              maxLength={160}
              value={englishTitle}
              onChange={(e) => setEnglishTitle(e.target.value)}
              className={field}
              style={fieldStyle}
            />
          </div>
        )}
        {error && (
          <p role="alert" className="text-base font-bold">
            {error}
          </p>
        )}
      </form>
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-start gap-x-5 gap-y-1">
      <button
        type="button"
        onClick={onOpenUploadModal}
        data-testid="open-upload-pipeline-btn"
        className="w-full sm:w-auto min-h-[52px] px-5 rounded-xl border-2 font-bold text-base inline-flex items-center justify-center gap-2.5"
        style={{ borderColor: 'var(--reader-text-muted)', color: 'var(--reader-text)' }}
      >
        <FileUp className="w-5 h-5 shrink-0" aria-hidden="true" />
        Upload a PDF or images
      </button>
      <details id="gallery-link-sites" className="text-base leading-relaxed sm:flex-1">
        <summary className="min-h-[44px] inline-flex items-center font-semibold underline underline-offset-4 cursor-pointer">
          Which links work?
        </summary>
        <p>Free episodes on {SITES}. The author and publisher are credited, with a link to the original page.</p>
      </details>
      </div>
    </section>
  );
};
