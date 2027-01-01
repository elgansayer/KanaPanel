import React, { useState } from 'react';
import { FileUp } from 'lucide-react';
import { PUBLISHER_NAMES } from '../utils/gigaviewer';
import { t } from '../i18n/messages';
import { Button, TextField } from '../ui/components';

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
      setError(err instanceof Error ? err.message : t('This link could not be opened.'));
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
        {t('Add a comic')}
      </h2>
      <form onSubmit={submit} data-testid="read-link-form" className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-2">
          <TextField
            id="gallery-link"
            type="url"
            inputMode="url"
            required
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder={t('Paste a chapter link')}
            aria-label={t('Chapter link')}
            aria-describedby="gallery-link-sites"
            aria-invalid={Boolean(error)}
            className={field}
            style={fieldStyle}
          />
          <Button variant="unstyled"
            type="submit"
            disabled={submitting}
            data-testid="read-link-submit"
            // Stands out once there is a link to read; until then Continue is the main button
            className={`button min-h-[52px] en:whitespace-nowrap ${url ? 'button-main' : ''}`}
          >
            {submitting ? t('Opening link...') : t('Read this link')}
          </Button>
        </div>
        {url && (
          <div className="space-y-1.5">
            <label htmlFor="gallery-en-title" className="block text-base font-bold">
              {t('English name (optional)')}
            </label>
            <TextField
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
            {t(error)}
          </p>
        )}
      </form>
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-start gap-x-5 gap-y-1">
      <Button
        type="button"
        onClick={onOpenUploadModal}
        data-testid="open-upload-pipeline-btn"
        className="w-full sm:w-auto min-h-[52px]"
      >
        <FileUp aria-hidden="true" />
        {t('Upload a PDF or images')}
      </Button>
      <details id="gallery-link-sites" className="text-base leading-relaxed sm:flex-1">
        <summary className="min-h-[48px] inline-flex items-center font-semibold underline underline-offset-4 cursor-pointer">
          {t('Which links work?')}
        </summary>
        <p>{t('Free chapters on {sites}. The author and publisher are credited, with a link to the original page.', { sites: SITES })}</p>
      </details>
      </div>
    </section>
  );
};
