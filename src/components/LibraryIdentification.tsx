import { useEffect, useRef, useState } from 'react';
import type { SeriesEntry } from '../types/reader';
import { plural, t } from '../i18n/messages';
import { languageLabel } from '../i18n/languageNames';
import { searchCatalogue } from '../utils/catalogue';
import { identificationFields, manualIdentification, metadataFromSeries, previewLibraryIdentification } from '../utils/libraryIdentification';
import { thumbnailDataUrl } from './ComicCoverEditor';
import { ComicImage } from './ComicImage';
import { IdentificationSearch } from './IdentificationSearch';
import { Sheet } from './Sheet';

export type EditLibraryComic = (series: SeriesEntry, privateOnly?: boolean) => Promise<void>;

function fieldLabel(field: (typeof identificationFields)[number]): string {
  switch (field) {
    case 'title': return t('Title');
    case 'alternativeTitles': return t('Alternative titles');
    case 'author': return t('Author');
    case 'artists': return t('Artists');
    case 'series': return t('Series');
    case 'volume': return t('Volume');
    case 'chapter': return t('Chapter');
    case 'edition': return t('Edition');
    case 'publicationYear': return t('Publication year');
    case 'publicationDate': return t('Publication date');
    case 'publisher': return t('Publisher');
    case 'isbn': return t('ISBN');
    case 'language': return t('Language');
    case 'originalLanguage': return t('Original language');
    case 'region': return t('Region');
    case 'direction': return t('Reading direction');
    case 'pageCount': return t('Page count');
    case 'description': return t('Description');
    case 'genres': return t('Genres');
    case 'tags': return t('Tags');
    case 'identifiers': return t('Identifiers');
  }
}

export function IdentificationDetails({ before, after }: { before?: SeriesEntry; after: SeriesEntry }) {
  const oldMetadata = before && metadataFromSeries(before);
  const metadata = after.identification?.metadata;
  if (!metadata) return null;
  const fields = identificationFields.filter((field) => metadata[field] !== undefined &&
    (!oldMetadata || JSON.stringify(oldMetadata[field]) !== JSON.stringify(metadata[field])));
  if (!fields.length) return null;
  return <dl className="space-y-2 min-w-0">
    {fields.map((field) => {
      const value = metadata[field];
      if (value === '' || value === undefined) return null;
      const source = after.identification?.provenance?.[field];
      const shown = field === 'language' || field === 'originalLanguage' ? languageLabel(String(value))
        : Array.isArray(value) ? value.join(', ') : typeof value === 'object' ? Object.values(value).join(', ')
        : value === 'ltr' && field === 'direction' ? t('Left to right')
        : value === 'rtl' && field === 'direction' ? t('Right to left')
        : value === 'vertical' && field === 'direction' ? t('Vertical scrolling') : value;
      return <div key={field} className="min-w-0">
        <dt className="font-bold">{fieldLabel(field)}</dt>
        <dd dir="auto" className="wrap-anywhere whitespace-pre-line">{shown}</dd>
        {source?.source === 'ai' && <dd className="text-sm">{t('AI suggestion')}</dd>}
        {source?.source === 'catalogue' && <dd className="text-sm">{source.provider || 'Wikidata'}</dd>}
      </div>;
    })}
  </dl>;
}

export function IdentifyLibraryComic({ series, onClose, onSave, cover }: {
  series: SeriesEntry;
  onClose: () => void;
  onSave: EditLibraryComic;
  cover?: string;
}) {
  const [preview, setPreview] = useState<SeriesEntry>();
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [previous, setPrevious] = useState<SeriesEntry>();
  const original = useRef(series);
  const coverAttempt = useRef(0);
  useEffect(() => () => { coverAttempt.current += 1; }, []);
  const apply = async (comic: SeriesEntry, undo = false) => {
    setBusy(true);
    setStatus('');
    try {
      await onSave(comic, true);
      setPrevious(undo ? undefined : original.current);
      setPreview(undefined);
      setStatus(undo ? t('Previous details restored.') : t('Details saved.'));
    } catch {
      setStatus(t('The changes could not be saved. Please try again.'));
    } finally {
      setBusy(false);
    }
  };
  return <Sheet label={t('Find comic information')} onClose={onClose} busy={busy} testId="identify-library-comic">
    <IdentificationSearch details={metadataFromSeries(series)} cover={cover} onApply={(metadata, source, confidence) => {
      const next = previewLibraryIdentification(series, metadata, source, confidence);
      setPreview((current) => {
        const thumbnail = current?.identification?.coverDataUrl;
        return thumbnail ? { ...next, identification: { ...next.identification, metadata: next.identification?.metadata ?? {}, coverDataUrl: thumbnail } }
          : next === series ? undefined : next;
      });
      setStatus(next === series ? t('There are no new details to save.') : '');
    }} onApplyCover={(image) => {
      const attempt = ++coverAttempt.current;
      void thumbnailDataUrl(image).then((thumbnail) => {
        if (attempt !== coverAttempt.current) return;
        if (!thumbnail) return setStatus(t('That cover could not be loaded. Try another image.'));
        setStatus('');
        setPreview((current) => {
          const selected = current ?? series;
          return { ...selected, identification: { ...selected.identification, metadata: selected.identification?.metadata ?? {}, coverDataUrl: thumbnail } };
        });
      }).catch(() => {
        if (attempt === coverAttempt.current) setStatus(t('That cover could not be loaded. Try another image.'));
      });
    }} />
    {preview && <section className="space-y-3 border-t pt-3">
      <h3 className="text-lg font-bold">{t('Review changes')}</h3>
      <IdentificationDetails before={series} after={preview} />
      {preview.identification?.coverDataUrl && preview.identification.coverDataUrl !== series.identification?.coverDataUrl &&
        <ComicImage src={preview.identification.coverDataUrl} alt={t('Comic cover')} className="max-h-48 max-w-full object-contain" />}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="button button-main" disabled={busy} onClick={() => void apply(preview)}>{t('Save details')}</button>
        <button type="button" className="button" disabled={busy} onClick={() => setPreview(undefined)}>{t('Discard suggestion')}</button>
      </div>
    </section>}
    {previous && !preview && <button type="button" className="button" disabled={busy} onClick={() => void apply(previous, true)}>{t('Undo changes')}</button>}
    <p role="status">{status}</p>
  </Sheet>;
}

interface ReviewRow {
  series: SeriesEntry;
  matches: { next: SeriesEntry; title?: string; confidence: number }[];
  selected?: number;
  failed?: boolean;
}

export function IdentifyLibrarySelection({ comics, onSave, onClose }: {
  comics: readonly SeriesEntry[];
  onSave: EditLibraryComic;
  onClose: () => void;
}) {
  const request = useRef<AbortController | null>(null);
  const [selected, setSelected] = useState(() => new Set(comics.map((comic) => comic.series_slug)));
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number }>();
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const [previous, setPrevious] = useState<SeriesEntry[]>([]);
  const [newSeries, setNewSeries] = useState('');
  useEffect(() => () => request.current?.abort(), []);

  async function search() {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    const targets = comics.filter((comic) => selected.has(comic.series_slug));
    const results: ReviewRow[] = [];
    setPrevious([]);
    setStatus('');
    setRows([]);
    setProgress({ done: 0, total: targets.length });
    for (const series of targets) {
      if (signal.aborted) break;
      try {
        const matches = (await searchCatalogue(metadataFromSeries(series), signal)).flatMap((match) => {
          const next = previewLibraryIdentification(series, match, 'catalogue', match.matchConfidence);
          return next === series ? [] : [{ next, title: match.title, confidence: match.matchConfidence }];
        });
        if (signal.aborted) break;
        results.push({ series, matches });
      } catch {
        if (signal.aborted) break;
        results.push({ series, matches: [], failed: true });
      }
      setProgress({ done: results.length, total: targets.length });
    }
    if (request.current !== controller) return;
    setProgress(undefined);
    setRows(results);
    setStatus(signal.aborted ? t('Search cancelled. Results received so far can still be reviewed.') : '');
  }

  async function save(undo = false) {
    const choices = undo ? previous.map((series) => ({ series, updated: series })) : rows.flatMap((row) => {
      const match = row.selected !== undefined && row.matches[row.selected];
      return match ? [{ series: row.series, updated: match.next }] : [];
    });
    setSaving(true);
    const saved: SeriesEntry[] = [];
    for (const { series, updated } of choices) {
      try {
        await onSave(updated, true);
        saved.push(series);
      } catch { /* Continue with the rest of the selection. */ }
    }
    const savedSlugs = new Set(saved.map((series) => series.series_slug));
    setRows((list) => list.filter(({ series }) => !savedSlugs.has(series.series_slug)));
    setPrevious(undo ? previous.filter((series) => !savedSlugs.has(series.series_slug)) : [...previous, ...saved]);
    setStatus(saved.length === choices.length
      ? undo ? t('Previous details restored.') : t('Details saved.')
      : t('Saved {saved} of {total} comics. Try the remaining comics again.', { saved: saved.length, total: choices.length }));
    setSaving(false);
  }

  function previewSeries() {
    const seriesName = newSeries.trim();
    setStatus('');
    setRows(comics.filter((comic) => selected.has(comic.series_slug)).map((series) => {
      const identification = manualIdentification(series, { series: seriesName });
      if (identification === series.identification) return { series, matches: [] };
      return { series, matches: [{ next: { ...series, identification }, title: seriesName, confidence: 1 }], selected: 0 };
    }));
  }

  return <Sheet label={t('Find information for several comics')} onClose={onClose} busy={saving} testId="identify-library-selection">
    <p>{t('Wikidata receives the title of each selected comic and can see your IP address. The pages stay on this device.')}</p>
    <fieldset className="space-y-2" disabled={Boolean(progress) || saving}>
      <legend>{t('Select comics')}</legend>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="button" onClick={() => setSelected(new Set(comics.map((comic) => comic.series_slug)))}>{t('Select all')}</button>
        <button type="button" className="button" onClick={() => setSelected(new Set())}>{t('Deselect all')}</button>
      </div>
      <div className="max-h-64 overflow-auto space-y-1">
        {comics.map((comic) => <label key={comic.series_slug} className="flex items-center gap-3 min-h-12 wrap-anywhere">
          <input type="checkbox" className="size-5 shrink-0" checked={selected.has(comic.series_slug)} onChange={(e) => setSelected((current) => {
            const next = new Set(current);
            if (e.target.checked) next.add(comic.series_slug);
            else next.delete(comic.series_slug);
            return next;
          })} />
          <bdi>{comic.english_title}</bdi>
        </label>)}
      </div>
      <button type="button" className="button" disabled={!selected.size} onClick={() => void search()}>{t('Send titles to Wikidata and search')}</button>
      <details className="space-y-2">
        <summary className="min-h-12 cursor-pointer py-3">{t('Change series for selected comics')}</summary>
        <label className="block">
          {t('Series')}
          <input className="block w-full min-h-12 border rounded-lg px-3" dir="auto" maxLength={160}
            value={newSeries} onChange={(event) => setNewSeries(event.target.value)} />
        </label>
        <button type="button" className="button" disabled={!selected.size || !newSeries.trim()} onClick={previewSeries}>
          {t('Preview series changes')}
        </button>
      </details>
    </fieldset>
    {progress && <div className="space-y-2">
      <p role="status">{t('Searched {done} of {total}', progress)}</p>
      <progress className="w-full" value={progress.done} max={progress.total} aria-label={t('Search progress')} />
      <button type="button" className="button" onClick={() => request.current?.abort()}>{t('Cancel search')}</button>
    </div>}
    {rows.length > 0 && <section className="space-y-3 border-t pt-3">
      <h3 className="text-lg font-bold">{t('Review changes')}</h3>
      {rows.map((row, index) => <section key={row.series.series_slug} className="space-y-2 min-w-0 border-b pb-3">
        <h4 dir="auto" className="font-bold wrap-anywhere">{row.series.english_title}</h4>
        {row.matches.length > 0 ? <label className="block">
          {t('Suggested details')}
          <select className="block w-full min-h-12 border rounded-lg" disabled={saving} value={row.selected ?? ''} onChange={(e) => {
            const value = e.target.value;
            setRows((list) => list.map((item, i) => i === index ? { ...item, selected: value ? Number(value) : undefined } : item));
          }}>
            <option value="">{t('Keep existing details')}</option>
            {row.matches.map((match, i) => <option key={i} value={i} dir="auto">{match.title} · {Math.round(match.confidence * 100)}%</option>)}
          </select>
        </label> : <p>{row.failed ? t('Search failed. Try again.') : t('There are no new details to save.')}</p>}
        {row.selected !== undefined && <IdentificationDetails before={row.series} after={row.matches[row.selected].next} />}
      </section>)}
      <button type="button" className="button button-main" disabled={saving || !rows.some((row) => row.selected !== undefined)} onClick={() => void save()}>{t('Save selected changes')}</button>
    </section>}
    {!!previous.length && <button type="button" className="button" disabled={saving || Boolean(progress)} onClick={() => void save(true)}>
      {plural(previous.length, 'Undo changes to {count} comic', 'Undo changes to {count} comics')}
    </button>}
    <p role="status">{status}</p>
  </Sheet>;
}
