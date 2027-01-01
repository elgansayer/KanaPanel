import React, { useId, useState } from 'react';
import type { SeriesEntry } from '../types/reader';
import { cleanTags, COMIC_TAGS, customTag, editTagCorrections, MAX_CUSTOM_COMIC_TAGS, tagLabel } from '../utils/comicTags';
import { t } from '../i18n/messages';
import { Sheet } from './Sheet';
import { manualIdentification, metadataFromSeries } from '../utils/libraryIdentification';
import { savedLanguage } from '../utils/languages';
import { ComicLanguageSelect, ComicMetadataFields } from './ComicMetadataFields';
import type { ComicIdentificationMetadata } from '../utils/identificationModel';
import { hasInvalidPublication, publicationFromDraft, type PublicationDraft } from '../utils/identificationEdits';
import { Button, TextField } from '../ui/components';

interface EditComicProps {
  series: SeriesEntry;
  collections: string[];
  onSave: (series: SeriesEntry) => Promise<void>;
  onClose: () => void;
}

export const EditComic: React.FC<EditComicProps> = ({ series, collections, onSave, onClose }) => {
  const formId = useId();
  const collectionList = useId();
  const [title, setTitle] = useState(series.english_title);
  const [author, setAuthor] = useState(series.original_author ?? '');
  const [publisher, setPublisher] = useState(series.source_publisher ?? '');
  const [description, setDescription] = useState(series.description ?? '');
  const [collection, setCollection] = useState(series.collection ?? '');
  const [position, setPosition] = useState(String(series.collection_order || ''));
  const [seriesName, setSeriesName] = useState(series.identification?.metadata.series ?? '');
  const [volume, setVolume] = useState(series.identification?.metadata.volume ?? '');
  const [chapter, setChapter] = useState(series.identification?.metadata.chapter ?? '');
  const [extraDetails, setExtraDetails] = useState<ComicIdentificationMetadata>({});
  const [publicationDraft, setPublicationDraft] = useState<PublicationDraft>({});
  const invalidDetails = hasInvalidPublication(publicationDraft);
  const [language, setLanguage] = useState(series.identification?.metadata.language ?? series.language ?? '');
  const [direction, setDirection] = useState<'' | 'ltr' | 'rtl' | 'vertical'>(series.identification?.metadata.direction ?? '');
  const [tags, setTags] = useState(() => cleanTags(series.tags));
  const [newTag, setNewTag] = useState('');
  const [renamingTag, setRenamingTag] = useState('');
  const [renamedTag, setRenamedTag] = useState('');
  const customLimitReached = tags.filter((tag) => tag.startsWith('custom:')).length >= MAX_CUSTOM_COMIC_TAGS;
  const customLimitId = useId();
  const suggestions = cleanTags(series.tag_suggestions).filter((code) =>
    !series.tags?.includes(code) && !series.removed_tags?.includes(code));
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const input = 'block mt-1 w-full min-w-0 min-h-12 rounded-xl border-2 px-3 py-2 bg-[var(--reader-surface)] font-normal';

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving || !title.trim() || invalidDetails) return;
    setSaving(true);
    setFailed(false);
    try {
      await onSave({
        ...series,
        english_title: title.trim(),
        original_author: author.trim(),
        source_publisher: publisher.trim(),
        description: description.trim(),
        collection: collection.trim(),
        collection_order: collection.trim() ? Number(position) : 0,
        tags,
        removed_tags: editTagCorrections(series, tags),
        tag_suggestions: [],
        ...(!series.is_community && {
          language: savedLanguage(language) ?? series.language,
          identification: manualIdentification(series, {
            ...extraDetails,
            ...publicationFromDraft(publicationDraft),
            title: title.trim(), author: author.trim(), description: description.trim(), publisher: publisher.trim(),
            series: seriesName.trim(), volume: volume.trim(), chapter: chapter.trim(),
            language: savedLanguage(language), direction: direction || undefined,
          }),
        }),
      });
      onClose();
    } catch {
      setSaving(false);
      setFailed(true);
    }
  };

  const tagOptions = (codes: readonly string[]) => (
    <div className="flex flex-wrap gap-2">
      {codes.map((code) => (
        <div key={code} className="flex flex-wrap gap-1 min-w-0 max-w-full">
          <label className="button min-w-0 max-w-full cursor-pointer text-start wrap-anywhere">
            <input
              type="checkbox"
              value={code}
              checked={tags.includes(code)}
              onChange={(event) => setTags(event.target.checked ? [...tags, code] : tags.filter((tag) => tag !== code))}
              className="size-5 shrink-0 accent-[var(--reader-accent)]"
            />
            {tagLabel(code)}
          </label>
          {code.startsWith('custom:') && tags.includes(code) && (
            <button type="button" className="button min-w-0 max-w-full text-start wrap-anywhere" onClick={() => {
              setRenamingTag(code);
              setRenamedTag(tagLabel(code));
            }}>{t('Rename tag {tag}', { tag: tagLabel(code) })}</button>
          )}
        </div>
      ))}
    </div>
  );

  return (
    <Sheet
      label={t('Edit comic')}
      testId="edit-comic"
      bar
      form
      busy={saving}
      onClose={onClose}
      footer={
        <div className="space-y-2 p-4 border-t" style={{ borderColor: 'var(--reader-border)' }}>
          {failed && <p role="alert">{t('The changes could not be saved. Please try again.')}</p>}
          {invalidDetails && <p>{t('Invalid edition details')}</p>}
          <Button form={formId} type="submit" variant="primary" className="w-full" disabled={saving || !title.trim() || invalidDetails}>
            {saving ? t('Saving...') : t('Save')}
          </Button>
        </div>
      }
    >
      <form id={formId} onSubmit={save}>
        <fieldset className="space-y-4 min-w-0 text-base font-bold" disabled={saving}>
          <label className="block">
            {t('Title')}
            <TextField className={input} required maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} dir="auto" />
          </label>
          <label className="block">
            {t('Author (optional)')}
            <TextField className={input} maxLength={160} value={author} onChange={(e) => setAuthor(e.target.value)} dir="auto" />
          </label>
          <label className="block">
            {t('Publisher / Source Name')}
            <TextField className={input} maxLength={160} value={publisher} onChange={(e) => setPublisher(e.target.value)} dir="auto" />
          </label>
          <label className="block">
            {t('Description')}
            <textarea className={input} rows={3} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} dir="auto" />
          </label>
          {!series.is_community && <details className="space-y-3">
            <summary className="cursor-pointer min-h-12 py-3">{t('Advanced options')}</summary>
            <label className="block">
              {t('Series')}
              <input className={input} maxLength={160} value={seriesName} onChange={(e) => setSeriesName(e.target.value)} dir="auto" />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                {t('Volume')}
                <input className={input} maxLength={50} value={volume} onChange={(e) => setVolume(e.target.value)} dir="auto" />
              </label>
              <label className="block">
                {t('Chapter')}
                <input className={input} maxLength={50} value={chapter} onChange={(e) => setChapter(e.target.value)} dir="auto" />
              </label>
            </div>
            <label className="block">
              {t('Language')}
              <ComicLanguageSelect value={language === 'und' ? '' : language} onChange={setLanguage} />
            </label>
            <ComicMetadataFields metadata={{ ...metadataFromSeries(series), ...extraDetails }} publicationDraft={publicationDraft}
              onPublicationDraft={(field, text) => setPublicationDraft((draft) => ({ ...draft, [field]: text }))}
              onEdit={(field, value) => setExtraDetails((draft) => ({ ...draft, [field]: value }))} />
            <label className="block">
              {t('Reading direction')}
              <select className={input} value={direction} onChange={(e) => setDirection(e.target.value as typeof direction)}>
                <option value="">{t('Automatic')}</option>
                <option value="ltr">{t('Left to right')}</option>
                <option value="rtl">{t('Right to left')}</option>
                <option value="vertical">{t('Vertical scrolling')}</option>
              </select>
            </label>
          </details>}
          {suggestions.length > 0 && (
            <fieldset className="min-w-0">
              <legend>{t('AI suggestions')}</legend>
              <p className="font-normal mb-2">{t('Select the tags to keep. Saving dismisses the other suggestions.')}</p>
              {tagOptions(suggestions)}
            </fieldset>
          )}
          <fieldset className="min-w-0">
            <legend className="mb-2">{t('Tags')}</legend>
            {tagOptions([...new Set([
              ...COMIC_TAGS, ...tags, ...cleanTags(series.removed_tags).filter((code) => code.startsWith('language:')),
            ])].filter((code) => !suggestions.includes(code)))}
            {renamingTag && tags.includes(renamingTag) && (
              <div className="flex flex-wrap items-end gap-2 mt-3">
                <label className="min-w-0 flex-1">
                  {t('New tag name')}
                  <input autoFocus className={input} maxLength={48} value={renamedTag} dir="auto"
                    onChange={(event) => setRenamedTag(event.target.value)} />
                </label>
                <button type="button" className="button" disabled={!customTag(renamedTag)} onClick={() => {
                  const tag = customTag(renamedTag);
                  if (!tag) return;
                  setTags((current) => cleanTags(current.map((code) => code === renamingTag ? tag : code)));
                  setRenamingTag('');
                }}>{t('Done')}</button>
                <button type="button" className="button" onClick={() => setRenamingTag('')}>{t('Cancel')}</button>
              </div>
            )}
            <label className="block mt-3">
              {t('Add a custom tag')}
              <span className="flex gap-2">
                <TextField className={input} maxLength={48} value={newTag} onChange={(event) => setNewTag(event.target.value)} dir="auto"
                  aria-describedby={customLimitId} disabled={customLimitReached} />
                <Button type="button" className="shrink-0" disabled={customLimitReached} onPress={() => {
                  const tag = customTag(newTag);
                  if (tag) setTags((current) => cleanTags([...current, tag]));
                  setNewTag('');
                }}>{t('Add tag')}</Button>
              </span>
            </label>
            <p id={customLimitId} role="status" className="mt-2 text-sm font-normal">
              {customLimitReached ? t('You can add up to {count} custom tags to each comic.', { count: MAX_CUSTOM_COMIC_TAGS }) : ''}
            </p>
          </fieldset>
          <label className="block">
            {t('Collection')}
            <TextField className={input} list={collectionList} maxLength={100} value={collection} onChange={(e) => setCollection(e.target.value)} dir="auto" />
          </label>
          <datalist id={collectionList}>
            {collections.map((name) => <option key={name} value={name} />)}
          </datalist>
          {collection.trim() && (
            <label className="block">
              {t('Position in collection')}
              <TextField className={input} type="number" min={1} max={9999} value={position} onChange={(e) => setPosition(e.target.value)} />
            </label>
          )}
          <p className="font-normal">{t('If this comic is shared, other readers can see these details.')}</p>
        </fieldset>
      </form>
    </Sheet>
  );
};
