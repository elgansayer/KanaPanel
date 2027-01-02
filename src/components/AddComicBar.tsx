import React, { useState } from 'react';
import { FileUp, Plus } from 'lucide-react';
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

  const field = 'min-w-[min(100%,8.5rem)] flex-1 min-h-[48px] px-3 rounded-xl border text-base';
  const fieldStyle = {
    backgroundColor: 'var(--reader-bg)',
    borderColor: 'var(--reader-border)',
    color: 'var(--reader-text)',
  };

  return (
    <section
      aria-labelledby="add-comic-heading"
      className="min-w-0 rounded-2xl border p-4 sm:p-5 flex flex-col justify-between gap-3.5"
      style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}
    >
      <div className="space-y-3">
        <h2 id="add-comic-heading" className="text-lg font-bold flex items-center gap-2">
          <Plus className="size-5 shrink-0" style={{ color: 'var(--reader-text-muted)' }} aria-hidden="true" />
          <span>{t('Add a comic')}</span>
        </h2>
        <form onSubmit={submit} data-testid="read-link-form" className="space-y-3">
          <div className="flex flex-wrap gap-2">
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
            <Button
              variant="primary"
              type="submit"
              disabled={submitting}
              data-testid="read-link-submit"
              className="min-h-[48px] max-w-full px-3.5! sm:px-5! shrink-0 sm:en:whitespace-nowrap"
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
                className="w-full min-h-[48px] px-3.5 rounded-xl border text-base"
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
      </div>
      <div className="space-y-1.5">
        <Button
          variant="unstyled"
          type="button"
          onClick={onOpenUploadModal}
          data-testid="open-upload-pipeline-btn"
          className="button gallery-upload-btn w-full min-h-[48px]"
        >
          <FileUp aria-hidden="true" />
          <span>{t('Upload a PDF or images')}</span>
        </Button>
        <details id="gallery-link-sites" className="text-sm leading-relaxed">
          <summary
            className="disclosure-summary min-h-[48px] text-sm font-semibold cursor-pointer"
            style={{ color: 'var(--reader-text-muted)' }}
          >
            {t('Which links work?')}
          </summary>
          <p className="pb-1" style={{ color: 'var(--reader-text-muted)' }}>
            {t('Free chapters on {sites}. The author and publisher are credited, with a link to the original page.', { sites: SITES })}
          </p>
        </details>
      </div>
    </section>
  );
};
