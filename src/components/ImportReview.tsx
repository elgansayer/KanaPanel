import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { BookOpen, FolderUp } from 'lucide-react';
import { menuLanguageName } from '../i18n/languageNames';
import { plural, t } from '../i18n/messages';
import {
  findComicDuplicates,
  mergeComicIdentification,
  parseComicFilename,
  resizeComicCover,
  setEvidence,
  type ComicIdentificationMetadata,
  type LibraryIdentificationEntry,
  type StoredComicIdentification,
} from '../utils/identification';
import { editImportMetadata, editImportMetadataText, readDroppedComics, type DuplicateDecision, type ImportLibraryEntry } from '../utils/importQueue';
import { ImportDuplicateTracker } from '../utils/identificationDuplicates';
import type { ComicDuplicate } from '../utils/identificationLibrary';
import { hasInvalidPublication } from '../utils/identificationEdits';
import { cleanLanguage } from '../utils/languages';
import { ComicLanguageSelect, ComicMetadataFields } from './ComicMetadataFields';
import { IdentificationSearch } from './IdentificationSearch';
import { coverDataUrl, type ImportItem, type ImportQueue } from './useImportQueue';

const field = 'w-full min-h-[48px] rounded-xl border px-3';
const fieldStyle = { color: 'var(--reader-text)', backgroundColor: 'var(--reader-bg)', borderColor: 'var(--reader-text-muted)' };

export function FolderImport({ onFiles, disabled }: { onFiles: (files: File[]) => void; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  return <>
    <input
      ref={input}
      type="file"
      multiple
      {...({ webkitdirectory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
      className="hidden"
      aria-label={t('Choose a folder')}
      onChange={(event) => {
        if (event.target.files?.length) onFiles(Array.from(event.target.files));
        event.target.value = '';
      }}
    />
    <button type="button" className="button" disabled={disabled} onClick={() => input.current?.click()}>
      <FolderUp aria-hidden="true" />
      {t('Choose a folder')}
    </button>
  </>;
}

export function useImportDrop(onFiles: (files: File[]) => void, disabled: boolean) {
  const [dragging, setDragging] = useState(false);
  const [dropError, setDropError] = useState('');
  const selection = useRef(0);
  function choose(files: File[]) {
    selection.current += 1;
    setDropError('');
    onFiles(files);
  }
  return {
    choose, dragging, dropError,
    dropProps: {
      onDragOver(event: React.DragEvent) {
        event.preventDefault();
        if (!disabled) setDragging(true);
      },
      onDragLeave(event: React.DragEvent) {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      },
      onDrop(event: React.DragEvent) {
        event.preventDefault();
        setDragging(false);
        if (disabled) return;
        const id = ++selection.current;
        setDropError('');
        void readDroppedComics(event.dataTransfer).then((files) => {
          if (id === selection.current) onFiles(files);
        }).catch(() => {
          if (id === selection.current) setDropError(t('The dropped folder could not be opened.'));
        });
      },
    },
  };
}

function status(item: ImportItem) {
  if (item.state === 'queued') return t('Waiting to identify');
  if (item.state === 'identifying') return t('Checking for comic details…');
  if (item.state === 'ready') return t('Ready to add');
  if (item.state === 'saving') return t('Saving...');
  if (item.state === 'saved') return t('Added');
  if (item.state === 'skipped') return t('Skipped');
  return t('Failed');
}

export function useImportDuplicateReview(items: readonly ImportItem[], library: readonly LibraryIdentificationEntry[]) {
  const index = useMemo(() => new ImportDuplicateTracker(library), [library]);
  const warnings = useMemo(() => index.update(items), [index, items]);
  return { index, warnings };
}

export function ImportRecoveryNotice({ queue }: { queue: ImportQueue }) {
  return <>
    {queue.loading && <p role="status">{t('Checking for unfinished imports…')}</p>}
    {queue.resumed > 0 && <p role="status" className="font-bold">{t('Unfinished imports are ready for review.')}</p>}
    {queue.storageLimited && <p role="status">{t('Some files could not be kept for restart. Finish importing them in this window.')}</p>}
  </>;
}

export function ImportQueueList({ queue, duplicateWarnings, onSave, canSave, consentScope }: {
  queue: ImportQueue;
  duplicateWarnings: ReadonlySet<number>;
  onSave: (ids: number[], approvedAi: readonly number[]) => void;
  consentScope: string;
  canSave: boolean;
}) {
  const [bulkSeries, setBulkSeries] = useState('');
  const [bulkLanguage, setBulkLanguage] = useState('');
  const [bulkAuthor, setBulkAuthor] = useState('');
  const [undoId, setUndoId] = useState<number>();
  const [queuePage, setQueuePage] = useState(0);
  const pageSize = 20;
  const queueId = useId();
  const [consented, setConsented] = useState('');
  const pending = queue.items.filter((item) => item.state === 'queued' || item.state === 'identifying');
  const ready = queue.items.filter((item) => item.selected && item.state === 'ready' && item.backgroundQuote === undefined);
  const saved = queue.items.filter((item) => item.state === 'saved').length;
  const failed = queue.items.filter((item) => item.state === 'failed').length;
  const skipped = queue.items.filter((item) => item.state === 'skipped').length;
  const total = queue.items.length;
  const selectable = pending.length > 0 || queue.items.some((item) => item.state === 'ready' && item.backgroundQuote === undefined);
  const aiItems = ready.filter((item) => item.ai);
  const newConversions = aiItems.filter((item) => !item.attempted?.includes('ai')).length;
  const aiSelection = aiItems.map((item) => `${item.id}:${Boolean(item.attempted?.includes('ai'))}`).join(',');
  const reviewedSelection = `${consentScope}:${ready.map((item) => item.id).join(',')}:${aiSelection}`;
  useEffect(() => setConsented(''), [reviewedSelection]);
  const finished = saved + skipped + failed;
  const needsReview = ready.some((item) => duplicateWarnings.has(item.id) || !item.details?.metadata.title?.trim());
  const hasInvalidDates = ready.some((item) => hasInvalidPublication(item.publicationDraft));
  if (!total || (total === 1 && ready.length === 1 && !queue.saving)) return null;

  const livePage = Math.min(queuePage, Math.max(0, Math.ceil(total / pageSize) - 1));
  const pageItems = queue.items.slice(livePage * pageSize, (livePage + 1) * pageSize);
  async function undo(item: ImportItem) {
    setUndoId(item.id);
    try {
      await item.undo?.();
      queue.patch(item.id, { undo: undefined, resultNote: t('Restored previous pages'), error: undefined });
    } catch (error) {
      queue.patch(item.id, { error: error instanceof Error ? error.message : t('This comic is no longer available.') });
    } finally {
      setUndoId(undefined);
    }
  }

  return <section aria-label={t('Import queue')} className="space-y-3 rounded-xl border p-4" style={{ borderColor: 'var(--reader-border)' }}>
    <h3 className="text-lg font-bold">{t('Import queue')}</h3>
    <p role="status">{t('{finished} of {total} comics processed', { finished, total })}</p>
    <progress className="w-full" max={total} value={finished} aria-label={t('Overall import progress')} />
    <span id={`${queueId}-progress`} hidden>{t('Comic import progress')}</span>
    {total > 1 && selectable && <div className="flex flex-wrap gap-2">
      <button type="button" className="button" disabled={queue.saving} onClick={() => queue.selectAll(true)}>{t('Select all')}</button>
      <button type="button" className="button" disabled={queue.saving} onClick={() => queue.selectAll(false)}>{t('Deselect all')}</button>
    </div>}
    <ul className="max-h-60 overflow-auto space-y-2">
      {pageItems.map((item, index) => <li key={item.id} className="flex flex-wrap items-start gap-2 border-b py-2" style={{ borderColor: 'var(--reader-border)' }}>
        <input type="checkbox" checked={item.selected && item.backgroundQuote === undefined} className="mt-3 h-5 w-5 shrink-0"
          disabled={queue.saving || item.backgroundQuote !== undefined || !['ready', 'queued', 'identifying'].includes(item.state)}
          aria-label={t('Select {title}', { title: item.details?.metadata.title || item.name })}
          onChange={(event) => queue.patch(item.id, { selected: event.target.checked })} />
        <div className="min-w-0 flex-1 break-words">
          <button id={`${queueId}-title-${item.id}`} type="button" className="min-h-[44px] block text-start font-bold underline decoration-dotted"
            onClick={() => queue.setActiveId(item.id)} aria-current={queue.activeId === item.id}>
            <bdi>{item.details?.metadata.title || item.name}</bdi>
          </button>
          <p className="text-sm">
            {item.resultNote || status(item)}{duplicateWarnings.has(item.id) && <> · {t('Possible duplicate')}</>}
            {hasInvalidPublication(item.publicationDraft) && <> · {t('Invalid edition details')}</>}
          </p>
          {item.progress && item.progress.total > 0 && (
            <>
              <span id={`${queueId}-position-${item.id}`} hidden>{livePage * pageSize + index + 1}</span>
              <progress className="w-full" max={item.progress.total} value={item.progress.done}
                aria-labelledby={`${queueId}-progress ${queueId}-title-${item.id} ${queueId}-position-${item.id}`} />
            </>
          )}
          {item.error && <p role="alert" className="text-sm font-semibold">{t(item.error)}</p>}
        </div>
        {item.state === 'failed' && item.kind !== 'unsupported' && (!item.sourceMissing || Boolean(item.attempted?.length)) && <button type="button" className="button" disabled={queue.saving}
          onClick={() => queue.retry(item.id)}>{t('Retry')}</button>}
        {item.state === 'failed' && !item.attempted?.includes('ai') && <button type="button" className="button"
          onClick={() => queue.skip(item.id)}>{t('Skip')}</button>}
        {item.undo && <button type="button" className="button" disabled={queue.saving || undoId !== undefined}
          onClick={() => void undo(item)}>{t('Undo replacement')}</button>}
      </li>)}
    </ul>
    {total > pageSize && <div className="flex flex-wrap gap-2 items-center">
      <button type="button" className="button" disabled={livePage === 0} onClick={() => setQueuePage(livePage - 1)}>{t('Previous page')}</button>
      <p>{t('Page {pageNumber}', { pageNumber: livePage + 1 })}</p>
      <button type="button" className="button" disabled={(livePage + 1) * pageSize >= total} onClick={() => setQueuePage(livePage + 1)}>{t('Next page')}</button>
    </div>}
    <div className="flex flex-wrap gap-2">
      {queue.paused ? <button type="button" className="button" onClick={queue.resume}>{t('Resume')}</button>
        : Boolean(pending.length || queue.saving) && <button type="button" className="button" onClick={queue.pause}>{t('Pause')}</button>}
      {finished < total && <button type="button" className="button" onClick={queue.cancel}>{t('Cancel remaining imports')}</button>}
    </div>
    {total > 1 && ready.length > 0 && <>
      <details>
        <summary className="min-h-[44px] cursor-pointer font-bold">{t('Edit selected comics')}</summary>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,14ch),1fr))] gap-3">
          <label>{t('Series')}<input className={field} style={fieldStyle} value={bulkSeries} onChange={(event) => setBulkSeries(event.target.value)} /></label>
          <label>{t('Author (optional)')}<input className={field} style={fieldStyle} value={bulkAuthor} onChange={(event) => setBulkAuthor(event.target.value)} /></label>
          <label>{t('Source language')}<ComicLanguageSelect value={bulkLanguage} onChange={setBulkLanguage} /></label>
        </div>
        <button type="button" className="button mt-3" disabled={queue.saving || (!bulkSeries.trim() && !bulkAuthor.trim() && !bulkLanguage)}
          onClick={() => {
            const changes = { series: bulkSeries.trim(), author: bulkAuthor.trim(), language: cleanLanguage(bulkLanguage) };
            for (const item of ready) {
              if (!item.details) continue;
              let details = item.details;
              if (changes.series) details = editImportMetadata(details, 'series', changes.series);
              if (changes.author) details = editImportMetadata(details, 'author', changes.author);
              if (changes.language) details = editImportMetadata(details, 'language', changes.language);
              queue.patch(item.id, { details, duplicate: undefined });
            }
          }}>{t('Apply to selected comics')}</button>
      </details>
      {aiSelection && <label className="flex gap-3 items-start">
        <input type="checkbox" className="h-5 w-5 mt-1 shrink-0" checked={consented === reviewedSelection}
          onChange={(event) => setConsented(event.target.checked ? reviewedSelection : '')} />
        {newConversions > 0
          ? t('Send the selected pages to KanaPanel and Google Gemini for AI reading. This can use up to {count} conversions.', { count: newConversions })
          : t('Check for the finished conversion')}
      </label>}
      {needsReview && <p>{t('Review missing titles and possible duplicates before adding the selected comics.')}</p>}
      <button type="button" className="button button-main w-full" data-testid="import-save-selected"
        disabled={!canSave || queue.saving || queue.paused || Boolean(pending.length) || needsReview || hasInvalidDates || Boolean(aiSelection && consented !== reviewedSelection)}
        onClick={() => {
          const approved = consented === reviewedSelection ? aiItems.map((item) => item.id) : [];
          setConsented('');
          onSave(ready.map((item) => item.id), approved);
        }}>
        {plural(ready.length, 'Add {count} selected comic', 'Add {count} selected comics')}
      </button>
    </>}
    {finished === total && !queue.saving && <p role="status" className="font-bold">
      {t('Import finished. Added {saved}, skipped {skipped}, failed {failed}.', { saved, skipped, failed })}
    </p>}
  </section>;
}

function directionLabel(direction: ComicIdentificationMetadata['direction']) {
  return direction === 'ltr' ? t('Left to right') : direction === 'rtl' ? t('Right to left')
    : direction === 'vertical' ? t('Vertical scrolling') : t('Unknown');
}

export function ImportPreview({ item, onChange, onSkip, duplicates, disabled, onPrepareCover, profileUid }: {
  item: ImportItem;
  profileUid: string | null;
  onChange: (change: Partial<ImportItem> | ((item: ImportItem) => Partial<ImportItem>)) => void;
  onSkip: () => void;
  duplicates: ComicDuplicate[];
  disabled?: boolean;
  onPrepareCover?: (page: number) => Promise<Blob | undefined>;
}) {
  const [coverWaiting, setCoverWaiting] = useState(false);
  const [coverError, setCoverError] = useState(false);
  const [confirming, setConfirming] = useState('');
  const [coverPage, setCoverPage] = useState('1');
  const descriptionId = useId();
  if (!item.details || item.state !== 'ready') return null;
  const details = item.details;
  const info = details.metadata;
  const candidate = duplicates[0];
  const selected = confirming || (item.duplicate && 'slug' in item.duplicate ? item.duplicate.slug : '');
  const duplicateTarget = duplicates.find(({ entry }) => entry.id === selected) ?? candidate;
  const anotherQueuedComic = duplicateTarget?.entry.id.startsWith('queue:');
  const canReplace = duplicateTarget?.exact || (duplicateTarget?.entry as ImportLibraryEntry | undefined)?.canReplace;
  const method = (choice: DuplicateDecision) => {
    onChange({ duplicate: choice, ...('slug' in choice && { ai: false }) });
    setConfirming('');
  };

  async function changeCover(cover: Promise<Blob | undefined>) {
    setCoverWaiting(true);
    setCoverError(false);
    try {
      const blob = await cover;
      const resized = blob && await resizeComicCover(blob);
      if (!resized) throw new Error();
      const url = await coverDataUrl(resized);
      onChange((previous) => previous.details ? { details: { ...previous.details, coverDataUrl: url } } : {});
    } catch {
      setCoverError(true);
    } finally {
      setCoverWaiting(false);
    }
  }

  const catalogueApply = (metadata: ComicIdentificationMetadata, source: 'catalogue' | 'ai' = 'catalogue', confidence = 0.65) => onChange((previous) => {
    const base = previous.details ?? details;
    const incoming: Pick<StoredComicIdentification, 'metadata'> & { provenance: NonNullable<StoredComicIdentification['provenance']> } = { metadata: {}, provenance: {} };
    setEvidence(incoming, metadata, source, confidence);
    const selected: ComicIdentificationMetadata = {};
    const provenance = { ...base.provenance };
    for (const field of Object.keys(incoming.metadata) as (keyof ComicIdentificationMetadata)[]) {
      if (base.manual?.includes(field) || base.provenance?.[field]?.source === 'manual') continue;
      Object.assign(selected, { [field]: incoming.metadata[field] });
      provenance[field] = incoming.provenance[field];
    }
    const next = { ...base, metadata: { ...base.metadata, ...selected }, provenance };
    return { details: next, duplicate: undefined };
  });

  function updateText(fieldName: Parameters<typeof editImportMetadataText>[1], value: string) {
    onChange((previous) => ({ details: editImportMetadataText(previous.details ?? details, fieldName, value), duplicate: undefined }));
  }

  return <section className="rounded-xl border p-4 space-y-4" aria-label={t('Comic import preview')}
    style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}>
    <div className="flex flex-wrap items-start gap-4">
      <div className="w-24 min-h-28 max-w-full shrink-0 flex items-center justify-center overflow-hidden rounded-lg"
        style={{ backgroundColor: 'var(--reader-bg)' }}>
        {details.coverDataUrl
          ? <img src={details.coverDataUrl} className="w-full h-auto object-contain" alt={t('Comic cover')} />
          : <BookOpen className="h-8 w-8" aria-hidden="true" />}
      </div>
      <div className="basis-44 flex-1 min-w-0 break-words">
        <h3 className="text-xl font-bold"><bdi>{info.title || item.name}</bdi></h3>
        {info.author && <p><bdi>{info.author}</bdi></p>}
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          {info.series && <><dt>{t('Series')}</dt><dd dir="auto">{info.series}</dd></>}
          {info.volume && <><dt>{t('Volume')}</dt><dd dir="auto">{info.volume}</dd></>}
          {info.chapter && <><dt>{t('Chapter')}</dt><dd dir="auto">{info.chapter}</dd></>}
          {info.language && <><dt>{t('Source language')}</dt><dd>{menuLanguageName(info.language)}</dd></>}
          {info.direction && <><dt>{t('Reading direction')}</dt><dd>{directionLabel(info.direction)}</dd></>}
          {info.pageCount !== undefined && <><dt>{t('Pages')}</dt><dd>{info.pageCount}</dd></>}
        </dl>
      </div>
    </div>
    {info.description && <p dir="auto">{info.description}</p>}
    {candidate && <div className="border rounded-lg p-3 space-y-2" style={{ borderColor: 'var(--reader-text-muted)' }}>
      <p className="font-bold">{candidate.exact ? t('This file is already in your library.') : t('Possible duplicate')}</p>
      {duplicates.length > 1
        ? <label className="block">{t('Comic in your library')}<select className={field} style={fieldStyle}
            value={duplicateTarget?.entry.id} onChange={(event) => {
              setConfirming(event.target.value);
              onChange({ duplicate: undefined });
            }}>
            {duplicates.map(({ entry }) => <option key={entry.id} value={entry.id}>{entry.metadata.title || entry.id}</option>)}
          </select></label>
        : <bdi>{candidate.entry.metadata.title}</bdi>}
      <div className="flex flex-wrap gap-2">
        {!item.attempted?.includes('ai') && <button type="button" className="button" disabled={disabled} onClick={onSkip}>{t('Skip')}</button>}
        <button type="button" className="button" disabled={disabled} aria-pressed={item.duplicate?.kind === 'keep'} onClick={() => method({ kind: 'keep' })}>{t('Keep both')}</button>
        <button type="button" className="button" disabled={disabled} aria-pressed={item.duplicate?.kind === 'edition'} onClick={() => method({ kind: 'edition' })}>{t('Add as another edition')}</button>
        {!anotherQueuedComic && <button type="button" className="button" disabled={disabled} aria-pressed={item.duplicate?.kind === 'metadata'} onClick={() => method({ kind: 'metadata', slug: duplicateTarget?.entry.id ?? candidate.entry.id })}>{t('Update metadata only')}</button>}
        {!anotherQueuedComic && canReplace && <label className="flex items-center gap-2 min-h-[44px] border rounded-xl px-3" style={{ borderColor: 'var(--reader-border)' }}>
          <input type="checkbox" className="w-5 h-5" disabled={disabled} checked={item.duplicate?.kind === 'replace'}
            onChange={(event) => event.target.checked ? method({ kind: 'replace', slug: duplicateTarget?.entry.id ?? candidate.entry.id }) : onChange({ duplicate: undefined })} />
          {duplicateTarget?.exact ? t('Use these details and keep the existing pages') : t('Replace comic and keep the earlier version')}
        </label>}
      </div>
      {!anotherQueuedComic && !duplicateTarget?.exact && canReplace && <p className="text-sm">
        {t('With a different page layout or a comic stored only in your account, your progress, bookmarks, notes, vocabulary, translations and AI work stay with the earlier version. You can still read or restore it.')}
      </p>}
    </div>}
    <div className="flex flex-wrap gap-2">
      {item.suggested && <button type="button" className="button" disabled={disabled} onClick={() => {
        onChange((previous) => ({
          details: mergeComicIdentification(previous.details ?? details, item.suggested!),
          duplicate: undefined,
        }));
      }}>{t('Use suggested details')}</button>}
      <button type="button" className="button" disabled={disabled} onClick={() => {
        const fallback = parseComicFilename(item.name).title || item.name;
        const manual = details.manual ?? [];
        const metadata = Object.fromEntries(manual.map((key) => [key, info[key]]));
        const provenance = Object.fromEntries(manual.map((key) => [key, details.provenance?.[key]]));
        onChange({ details: {
          ...details, metadata: { title: fallback, ...metadata }, provenance,
        }, duplicate: undefined });
      }}>{t('Skip identification')}</button>
    </div>
    <details className="group/edit-details">
      <summary className="min-h-[44px] cursor-pointer font-bold">
        <span>{t('Edit details')}</span>
        {hasInvalidPublication(item.publicationDraft) && <span className="ms-2 text-sm group-open/edit-details:hidden">{t('Invalid edition details')}</span>}
      </summary>
      <fieldset disabled={disabled} className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,14ch),1fr))] gap-3">
        <label>{t('Title')}<input dir="auto" maxLength={160} className={field} style={fieldStyle} value={info.title ?? ''} onChange={(event) => updateText('title', event.target.value)} /></label>
        <label>{t('Author (optional)')}<input dir="auto" maxLength={160} className={field} style={fieldStyle} value={info.author ?? ''} onChange={(event) => updateText('author', event.target.value)} /></label>
        <label>{t('Series')}<input dir="auto" maxLength={160} className={field} style={fieldStyle} value={info.series ?? ''} onChange={(event) => updateText('series', event.target.value)} /></label>
        <label>{t('Volume')}<input dir="auto" maxLength={40} className={field} style={fieldStyle} value={info.volume ?? ''} onChange={(event) => updateText('volume', event.target.value)} /></label>
        <label>{t('Chapter')}<input dir="auto" maxLength={40} className={field} style={fieldStyle} value={info.chapter ?? ''} onChange={(event) => updateText('chapter', event.target.value)} /></label>
        <label>{t('Source language')}<ComicLanguageSelect value={info.language ?? ''} onChange={(language) =>
          onChange((previous) => ({ details: editImportMetadata(previous.details ?? details, 'language', cleanLanguage(language) ?? undefined), duplicate: undefined }))} /></label>
        <label>{t('Reading direction')}<select value={info.direction ?? ''} className={field} style={fieldStyle}
          onChange={(event) => onChange((previous) => ({
            details: editImportMetadata(previous.details ?? details, 'direction', (event.target.value || undefined) as ComicIdentificationMetadata['direction']),
          }))}>
          <option value="">{directionLabel(undefined)}</option>
          {(['ltr', 'rtl', 'vertical'] as const).map((option) => <option key={option} value={option}>{directionLabel(option)}</option>)}
        </select></label>
        <label>{t('Publisher (optional)')}<input dir="auto" maxLength={160} className={field} style={fieldStyle} value={info.publisher ?? ''} onChange={(event) => updateText('publisher', event.target.value)} /></label>
        <label>{t('ISBN')}<input dir="ltr" maxLength={32} className={field} style={fieldStyle} value={info.isbn ?? ''} onChange={(event) => updateText('isbn', event.target.value)} /></label>
        <label className="col-span-full">{t('Description')}<textarea dir="auto" maxLength={2500} className={field} style={fieldStyle} rows={3}
          value={info.description ?? ''} onChange={(event) => updateText('description', event.target.value)} /></label>
        <ComicMetadataFields metadata={info} publicationDraft={item.publicationDraft}
          onPublicationDraft={(field, text) => onChange((previous) => ({
            publicationDraft: { ...previous.publicationDraft, [field]: text },
          }))}
          onEdit={(field, value) => onChange((previous) => ({
            details: editImportMetadata(previous.details ?? details, field, value), duplicate: undefined,
          }))} />
      </fieldset>
    </details>
    <details>
      <summary className="min-h-[44px] cursor-pointer font-bold">{t('Change cover')}</summary>
      <fieldset disabled={disabled || coverWaiting} aria-describedby={descriptionId} className="space-y-3">
        <label className="block">{t('Choose a cover image')}
          <input className="block w-full min-h-[44px]" type="file" accept="image/png,image/jpeg,image/webp"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void changeCover(Promise.resolve(file));
              event.target.value = '';
            }} />
        </label>
        {onPrepareCover && <div className="flex flex-wrap gap-2 items-end">
          <label>{t('Page number')}<input className={field} style={fieldStyle} type="number" min={1} max={info.pageCount || undefined}
            value={coverPage} onChange={(event) => setCoverPage(event.target.value)} /></label>
          <button className="button" type="button" disabled={!Number.isInteger(Number(coverPage)) || Number(coverPage) < 1}
            onClick={() => void changeCover(onPrepareCover(Number(coverPage)))}>{t('Use this page')}</button>
        </div>}
        <p id={descriptionId} className="text-sm">{t('Your cover is saved with the comic.')}</p>
        {coverError && <p role="alert">{t('This cover image could not be opened.')}</p>}
      </fieldset>
    </details>
    {!disabled && <details>
      <summary className="min-h-[44px] cursor-pointer font-bold">{t('Other matches')}</summary>
      <IdentificationSearch profileUid={profileUid} details={info} onApply={catalogueApply} cover={details.coverDataUrl}
        onApplyCover={(cover) => void changeCover(Promise.resolve(cover))} />
    </details>}
  </section>;
}
