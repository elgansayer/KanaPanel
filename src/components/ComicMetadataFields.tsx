import { useId } from 'react';
import { t } from '../i18n/messages';
import { menuLanguageName } from '../i18n/languageNames';
import { cleanLanguage, MENU_LANGUAGES } from '../utils/languages';
import type { ComicIdentificationMetadata } from '../utils/identificationModel';
import { identifiersFromLines, valuesFromLines, numberField, publicationDate } from '../utils/identificationEdits';
import { Select, TextArea, TextField } from '../ui/components';

export interface ComicMetadataFieldsProps {
  metadata: ComicIdentificationMetadata;
  onEdit: <K extends keyof ComicIdentificationMetadata>(key: K, value: ComicIdentificationMetadata[K]) => void;
}

const input = 'block w-full min-h-[44px] rounded-lg border px-3 py-2';
const inputStyle = { color: 'var(--reader-text)', backgroundColor: 'var(--reader-bg)', borderColor: 'var(--reader-border)' };
const listFields = ['alternativeTitles', 'artists', 'genres', 'tags'] as const;

function listLabel(key: typeof listFields[number]) {
  switch (key) {
    case 'alternativeTitles': return t('Alternative titles');
    case 'artists': return t('Artists');
    case 'genres': return t('Genres');
    case 'tags': return t('Tags');
  }
}

export function ComicLanguageSelect({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const languages = [...new Set([...MENU_LANGUAGES, ...(value ? [value] : [])])]
    .map((code) => ({ code, label: menuLanguageName(code) }))
    .sort((a, b) => a.label.localeCompare(b.label));
  return <Select value={value} className={input} style={inputStyle} onChange={(event) => onChange(event.target.value)}>
    <option value="">{t('Unknown')}</option>
    {languages.map(({ code, label }) => <option key={code} value={code}>{label}</option>)}
  </Select>;
}

/** The less-common bibliographic fields shared by import review and library editing. */
export function ComicMetadataFields({ metadata, onEdit }: ComicMetadataFieldsProps) {
  const id = useId();
  return <details className="col-span-full">
    <summary className="min-h-[44px] cursor-pointer font-bold">{t('More comic details')}</summary>
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,14ch),1fr))] gap-3">
      <p id={id + '-lines'} className="col-span-full text-sm">{t('Use one item per line.')}</p>
      {listFields.map((field) => {
        const value = metadata[field]?.join('\n') ?? '';
        return <label key={field} className="min-w-0">
          {listLabel(field)}
          <TextArea key={value} defaultValue={value} aria-describedby={id + '-lines'} dir="auto"
            rows={2} maxLength={2000} className={input} style={inputStyle}
            onBlur={(event) => {
              if (event.target.value !== value) onEdit(field, valuesFromLines(event.target.value));
            }} />
        </label>;
      })}
      <label>{t('Edition')}
        <TextField dir="auto" maxLength={160} className={input} style={inputStyle} value={metadata.edition ?? ''}
          onChange={(event) => onEdit('edition', event.target.value || undefined)} />
      </label>
      <label>{t('Publication year')}
        <TextField dir="ltr" inputMode="numeric" maxLength={4} className={input} style={inputStyle}
          defaultValue={metadata.publicationYear ?? ''} key={metadata.publicationYear ?? ''}
          onBlur={(event) => {
            const value = event.target.value.trim();
            if (value === String(metadata.publicationYear ?? '')) return;
            const year = numberField(value, 1400, 2299);
            if (!value || year !== undefined) onEdit('publicationYear', year);
            else event.target.value = String(metadata.publicationYear ?? '');
          }} />
      </label>
      <label>{t('Publication date')}
        <TextField dir="ltr" className={input} style={inputStyle} defaultValue={metadata.publicationDate ?? ''}
          key={metadata.publicationDate ?? ''} maxLength={10} placeholder="2025-07-28"
          aria-describedby={id + '-date'} onBlur={(event) => {
            const value = event.target.value.trim();
            if (value === (metadata.publicationDate ?? '')) return;
            const date = publicationDate(value);
            if (!value || date) onEdit('publicationDate', date);
            else event.target.value = metadata.publicationDate ?? '';
          }} />
        <small id={id + '-date'}>{t('You can enter just the year or include the month and day.')}</small>
      </label>
      <label>{t('Original language')}
        <ComicLanguageSelect value={metadata.originalLanguage ?? ''} onChange={(value) => onEdit('originalLanguage', cleanLanguage(value) ?? undefined)} />
      </label>
      <label>{t('Region')}
        <TextField dir="auto" maxLength={160} className={input} style={inputStyle} value={metadata.region ?? ''}
          onChange={(event) => onEdit('region', event.target.value || undefined)} />
      </label>
      <label>{t('Pages')}
        <TextField dir="ltr" inputMode="numeric" maxLength={6} className={input} style={inputStyle} defaultValue={metadata.pageCount ?? ''}
          key={metadata.pageCount ?? ''}
          onBlur={(event) => {
            const value = event.target.value.trim();
            if (value === String(metadata.pageCount ?? '')) return;
            const count = numberField(value, 1, 100000);
            if (!value || count !== undefined) onEdit('pageCount', count);
            else event.target.value = String(metadata.pageCount ?? '');
          }} />
      </label>
      <label className="col-span-full">{t('Other identifiers')}
        <TextArea dir="auto" rows={3} maxLength={2000} className={input} style={inputStyle}
          defaultValue={Object.entries(metadata.identifiers ?? {}).map(([kind, value]) => kind + ': ' + value).join('\n')}
          key={JSON.stringify(metadata.identifiers ?? {})} aria-describedby={id + '-identifiers'}
          onBlur={(event) => {
            const previous = Object.entries(metadata.identifiers ?? {}).map(([kind, value]) => kind + ': ' + value).join('\n');
            if (event.target.value !== previous) onEdit('identifiers', identifiersFromLines(event.target.value));
          }} />
        <small id={id + '-identifiers'}>{t('Use one line per identifier, with its name followed by a colon and its value.')}</small>
      </label>
    </div>
  </details>;
}
