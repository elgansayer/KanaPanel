import React, { useEffect, useState } from 'react';
import { BookOpen, ExternalLink, Flag, Image, Pencil, RefreshCw, Search, Trash2, type LucideIcon } from 'lucide-react';
import type { SeriesEntry } from '../types/reader';
import { sanitizeAttributionUrl } from '../utils/pdfUploadHelper';
import { comicName, seriesLanguage } from '../utils/gallery';
import { JAPANESE, titleLanguage } from '../utils/languages';
import { collectionName, comicTags, similarComics, tagLabel } from '../utils/comicTags';
import { EditComic } from './EditComic';
import { Sheet } from './Sheet';
import { t } from '../i18n/messages';
import { ComicCoverEditor, existingCoverThumbnail } from './ComicCoverEditor';
import { IdentificationDetails, IdentifyLibraryComic, type EditLibraryComic } from './LibraryIdentification';
import { languageLabel } from '../i18n/languageNames';
import { Button } from '../ui/components';

interface ComicDetailsProps {
  series: SeriesEntry;
  findingChapters: boolean;
  profileId: string;
  onEditSeries: EditLibraryComic;
  onLoadPrivateDetails?: (series: SeriesEntry) => Promise<SeriesEntry>;
  seriesList: SeriesEntry[];
  onClose: () => void;
  onSelectSeries: (series: SeriesEntry) => void;
  onContinue?: () => void;
  /** Absent when the comic does not come from a publisher's site. */
  onFindChapters?: () => void;
  /** Runs the publisher scrape and conversion pipeline again for this comic. */
  onReprocess?: () => void;
  reprocessing?: boolean;
  /** Absent when the comic is not the reader's to delete. */
  onDelete?: () => Promise<void>;
  onReport?: () => void;
}

/** Who made a comic, and everything that can be done with it besides reading. */
export const ComicDetails: React.FC<ComicDetailsProps> = ({
  series,
  findingChapters,
  onEditSeries,
  onLoadPrivateDetails,
  seriesList,
  profileId,
  onClose,
  onSelectSeries,
  onContinue,
  onFindChapters,
  onReprocess,
  reprocessing = false,
  onDelete,
  onReport,
}) => {
  const [editing, setEditing] = useState<SeriesEntry | null>(null);
  const [loadingEdit, setLoadingEdit] = useState(false);
  const [identifying, setIdentifying] = useState(false);
  const [editingCover, setEditingCover] = useState(false);
  const [coverSample, setCoverSample] = useState<string>();
  const canEdit = (comic: SeriesEntry) =>
    !comic.is_gallery && comic.source_type !== 'bundled' && (!comic.is_community || comic.created_by_uid === profileId);
  const editable = canEdit(series);
  const privateEditable = editable && !series.is_community;
  const pendingOwnerTags = editable && series.is_community && onLoadPrivateDetails && series.tag_suggestions === undefined;
  const tags = pendingOwnerTags ? [] : comicTags(series);
  const similar = pendingOwnerTags ? [] : similarComics(series, seriesList);
  const collection = collectionName(series);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const slug = series.series_slug;
  const originalUrl = sanitizeAttributionUrl(series.start_url);
  useEffect(() => {
    setCoverSample(undefined);
    if (!identifying || !privateEditable) return;
    const request = new AbortController();
    void existingCoverThumbnail(series, request.signal).then((data) => {
      if (!request.signal.aborted) setCoverSample(data);
    }).catch(() => undefined);
    return () => request.abort();
  }, [identifying, privateEditable, slug, series.cover_image_url, series.identification?.coverDataUrl]);

  const row = 'w-full min-h-[56px] px-4 rounded-xl border text-base font-bold flex items-center gap-3 text-start disabled:opacity-50';
  const rowStyle = { borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' };
  const action = (Icon: LucideIcon, label: string, testId: string, onClick: () => void, disabled = false) => (
    <Button variant="unstyled" type="button" data-testid={testId} disabled={disabled} onClick={onClick} className={row} style={rowStyle}>
      <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
      <span className="min-w-0">{label}</span>
    </Button>
  );

  const edit = async () => {
    if (loadingEdit) return;
    setLoadingEdit(true);
    setError(null);
    try {
      setEditing(onLoadPrivateDetails ? await onLoadPrivateDetails(series) : series);
    } catch {
      setError(t('Please try again later.'));
    } finally {
      setLoadingEdit(false);
    }
  };

  const remove = async () => {
    if (!onDelete) return;
    setDeleting(true);
    setError(null);
    try {
      await onDelete();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('The comic could not be deleted. Please try again.'));
      setDeleting(false);
    }
  };

  return (
    <Sheet
      label={t('About {englishTitle}', { englishTitle: comicName(series.english_title) })}
      closeLabel={t('Close')}
      testId="comic-details"
      onClose={onClose}
      heading={
        <>
          <h2 className="text-xl font-bold leading-snug break-words">{comicName(series.english_title)}</h2>
          {series.series_title !== comicName(series.english_title) && (
            <p lang={titleLanguage(series.series_title, series.language ?? JAPANESE)} className="text-base break-words" style={{ color: 'var(--reader-text-muted)' }}>
              <bdi>{series.series_title}</bdi>
            </p>
          )}
        </>
      }
    >
      <div data-testid={`gallery-attribution-${slug}`} className="text-base leading-relaxed">
        {series.original_author && (
          <p>
            <strong>{t('Author:')}</strong> {series.original_author}
          </p>
        )}
        <p>
          <strong>{t('Source:')}</strong> {t(series.source_publisher || series.source_site)}
        </p>
        {series.created_by_name && series.created_by_uid !== profileId && (
          <p>
            <strong>{t('Shared by:')}</strong> {t(series.created_by_name)}
          </p>
        )}
        {series.source_attribution && (
          <p className="text-sm mt-1" style={{ color: 'var(--reader-text-muted)' }}>
            {series.source_attribution}
          </p>
        )}
      </div>

      {series.description && <p dir="auto" className="text-base whitespace-pre-line wrap-anywhere">{series.description}</p>}
      {collection && (
        <p className="text-base wrap-anywhere">
          <strong>{t('Collection')}</strong> · <bdi>{collection}</bdi>
          {Boolean(series.collection_order) && <> · {series.collection_order}</>}
        </p>
      )}
      {tags.length > 0 && (
        <ul aria-label={t('Tags')} className="flex flex-wrap gap-2">
          {tags.map((tag) => (
            <li key={tag} className="text-base rounded-full border px-3 py-1 wrap-anywhere">{tagLabel(tag)}</li>
          ))}
        </ul>
      )}
      {series.identification && <details className="space-y-3">
        <summary className="cursor-pointer min-h-12 py-3 font-bold">{t('Comic information')}</summary>
        <IdentificationDetails after={series} />
      </details>}
      <div className="space-y-2">
        {editable && !confirming && action(Pencil, loadingEdit ? t('Loading...') : t('Edit comic'), 'edit-comic-btn', () => void edit(), loadingEdit)}
        {privateEditable && !confirming && action(Search, t('Find comic information'), 'identify-comic-btn', () => setIdentifying(true))}
        {privateEditable && !confirming && action(Image, t('Choose a cover'), 'edit-comic-cover-btn', () => setEditingCover(true))}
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
            <span className="min-w-0">{t('Open the original page')}</span>
          </a>
        )}
        {onContinue && action(BookOpen, t('Continue reading'), `gallery-continue-${slug}`, onContinue)}
        {onFindChapters &&
          action(
            RefreshCw,
            findingChapters ? t('Looking for chapters...') : t('Look for chapters'),
            `auto-scrape-btn-${slug}`,
            () => {
              onFindChapters();
              onClose();
            },
            findingChapters
          )}
        {onReprocess &&
          action(
            RefreshCw,
            reprocessing ? t('Reprocessing...') : t('Reprocess'),
            `reprocess-comic-btn-${slug}`,
            () => {
              onReprocess();
              onClose();
            },
            reprocessing
          )}
        {onReport && action(Flag, t('Report'), `report-community-btn-${slug}`, onReport)}
        {onDelete && !confirming && action(Trash2, t('Delete comic'), `delete-comic-btn-${slug}`, () => setConfirming(true))}
      </div>

      {onDelete && confirming && (
        <div
          role="group"
          aria-label={t('Confirm deletion of {englishTitle}', { englishTitle: series.english_title })}
          className="rounded-xl border-2 p-4 space-y-3 text-base"
          style={{ borderColor: 'var(--reader-accent)' }}
        >
          <p className="font-bold">
            {series.is_community
              ? t('Remove this comic for everyone? This cannot be undone.')
              : t('Delete this comic from your library? Pages you uploaded are deleted from our server, along with any shared copy. This cannot be undone.')}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              disabled={deleting}
              data-testid={`confirm-delete-comic-btn-${slug}`}
              onPress={() => void remove()}
              variant="primary" className="min-h-[52px]"
            >
              {deleting ? t('Deleting...') : t('Delete')}
            </Button>
            <Button variant="unstyled"
              type="button"
              autoFocus
              disabled={deleting}
              onClick={() => setConfirming(false)}
              className="min-h-[52px] px-3 rounded-xl border font-bold"
              style={rowStyle}
            >
              {t('Keep')}
            </Button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="text-base font-bold">
          {t(error)}
        </p>
      )}
      {similar.length > 0 && (
        <details>
          <summary className="min-h-[48px] py-3 text-base font-bold underline underline-offset-4 cursor-pointer">
            {t('Similar comics')}
          </summary>
          <ol role="list" className="space-y-2">
            {similar.map((comic) => {
              const language = seriesLanguage(comic);
              const title = comicName(comic.english_title);
              return (
                <li key={comic.series_slug}>
                  <Button variant="unstyled" type="button" aria-haspopup={comic.is_gallery ? 'dialog' : undefined} className={row} style={rowStyle} onClick={() => {
                    onClose();
                    onSelectSeries(comic);
                  }}>
                    <BookOpen className="w-5 h-5 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 wrap-anywhere">
                      <bdi lang={title ? undefined : titleLanguage(comic.series_title, comic.language ?? JAPANESE)}>
                        {title || comic.series_title}
                      </bdi>
                      {language && <span className="block font-normal">{languageLabel(language)}</span>}
                    </span>
                  </Button>
                </li>
              );
            })}
          </ol>
        </details>
      )}
      {editing && editable && (
        <EditComic
          series={editing}
          onClose={() => setEditing(null)}
          onSave={onEditSeries}
          collections={[...new Set(seriesList.flatMap((s) => s.collection && canEdit(s) ? [s.collection] : []))]}
        />
      )}
      {identifying && privateEditable && <IdentifyLibraryComic series={series} cover={coverSample}
        onSave={onEditSeries} onClose={() => setIdentifying(false)} />}
      {editingCover && privateEditable && <ComicCoverEditor series={series}
        onSave={onEditSeries} onClose={() => setEditingCover(false)} />}
    </Sheet>
  );
};
