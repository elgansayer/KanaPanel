import React, { useState } from 'react';
import { Bookmark, ExternalLink, Flag, RefreshCw, Trash2, type LucideIcon } from 'lucide-react';
import type { MangaBookmark, SeriesEntry } from '../types/reader';
import { sanitizeAttributionUrl } from '../utils/pdfUploadHelper';
import { Sheet } from './Sheet';

interface ComicDetailsProps {
  series: SeriesEntry;
  latestBookmark: MangaBookmark | null;
  findingChapters: boolean;
  onClose: () => void;
  onJumpToBookmark: (bookmark: MangaBookmark) => void;
  /** Absent when the comic does not come from a publisher's site. */
  onFindChapters?: () => void;
  /** Absent when the comic is not the reader's to delete. */
  onDelete?: () => Promise<void>;
  onReport?: () => void;
}

/** Who made a comic, and everything that can be done with it besides reading. */
export const ComicDetails: React.FC<ComicDetailsProps> = ({
  series,
  latestBookmark,
  findingChapters,
  onClose,
  onJumpToBookmark,
  onFindChapters,
  onDelete,
  onReport,
}) => {
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const slug = series.series_slug;
  const originalUrl = sanitizeAttributionUrl(series.start_url);

  const row = 'w-full min-h-[56px] px-4 rounded-xl border text-base font-bold flex items-center gap-3 text-left disabled:opacity-50';
  const rowStyle = { borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' };
  const action = (Icon: LucideIcon, label: string, testId: string, onClick: () => void, disabled = false) => (
    <button type="button" data-testid={testId} disabled={disabled} onClick={onClick} className={row} style={rowStyle}>
      <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
      <span className="min-w-0">{label}</span>
    </button>
  );

  const remove = async () => {
    if (!onDelete) return;
    setDeleting(true);
    setError(null);
    try {
      await onDelete();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The comic could not be deleted. Please try again.');
      setDeleting(false);
    }
  };

  return (
    <Sheet
      label={`About ${series.english_title}`}
      closeLabel="Close"
      testId="comic-details"
      onClose={onClose}
      heading={
        <>
          <h2 className="text-xl font-bold leading-snug break-words">{series.english_title}</h2>
          {series.series_title !== series.english_title && (
            <p lang="ja" className="text-base break-words" style={{ color: 'var(--reader-text-muted)' }}>
              {series.series_title}
            </p>
          )}
        </>
      }
    >
      <div data-testid={`gallery-attribution-${slug}`} className="text-base leading-relaxed">
        {series.original_author && (
          <p>
            <strong>Author:</strong> {series.original_author}
          </p>
        )}
        <p>
          <strong>Source:</strong> {series.source_publisher || series.source_site}
        </p>
        {series.created_by_name && (
          <p>
            <strong>Shared by:</strong> {series.created_by_name}
          </p>
        )}
        {series.source_attribution && (
          <p className="text-sm mt-1" style={{ color: 'var(--reader-text-muted)' }}>
            {series.source_attribution}
          </p>
        )}
      </div>

      <div className="space-y-2">
        {originalUrl && (
          <a
            href={originalUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-testid={`official-source-link-${slug}`}
            className={row}
            style={rowStyle}
          >
            <ExternalLink className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span className="min-w-0">Open the original page</span>
          </a>
        )}
        {latestBookmark &&
          action(
            Bookmark,
            `Go to bookmark: chapter ${latestBookmark.chapterNumber}, panel ${latestBookmark.panelNumber}`,
            `gallery-resume-bookmark-${slug}`,
            () => onJumpToBookmark(latestBookmark)
          )}
        {onFindChapters &&
          action(
            RefreshCw,
            findingChapters ? 'Looking for chapters...' : 'Look for all chapters',
            `auto-scrape-btn-${slug}`,
            () => {
              onFindChapters();
              onClose();
            },
            findingChapters
          )}
        {onReport && action(Flag, 'Report / DMCA', `report-community-btn-${slug}`, onReport)}
        {onDelete && !confirming && action(Trash2, 'Delete comic', `delete-comic-btn-${slug}`, () => setConfirming(true))}
      </div>

      {onDelete && confirming && (
        <div
          role="group"
          aria-label={`Confirm deletion of ${series.english_title}`}
          className="rounded-xl border-2 p-4 space-y-3 text-base"
          style={{ borderColor: 'var(--reader-accent)' }}
        >
          <p className="font-bold">
            {series.is_community
              ? 'Remove this comic for everyone? This cannot be undone.'
              : 'Delete this comic from your library? Pages you uploaded are deleted from our server, along with any shared copy. This cannot be undone.'}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={deleting}
              data-testid={`confirm-delete-comic-btn-${slug}`}
              onClick={() => void remove()}
              className="min-h-[52px] px-3 rounded-xl font-bold disabled:opacity-50"
              style={{ backgroundColor: 'var(--reader-accent)', color: 'var(--reader-accent-fg)' }}
            >
              {deleting ? 'Deleting...' : 'Delete'}
            </button>
            <button
              type="button"
              autoFocus
              disabled={deleting}
              onClick={() => setConfirming(false)}
              className="min-h-[52px] px-3 rounded-xl border font-bold"
              style={rowStyle}
            >
              Keep
            </button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="text-base font-bold">
          {error}
        </p>
      )}
    </Sheet>
  );
};
