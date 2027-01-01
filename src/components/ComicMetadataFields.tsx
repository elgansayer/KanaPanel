import { useId, useState, type ReactNode } from 'react';
import { t } from '../i18n/messages';
import { menuLanguageName } from '../i18n/languageNames';
import { cleanLanguage, MENU_LANGUAGES } from '../utils/languages';
import type { ComicIdentificationMetadata } from '../utils/identificationModel';
import { hasInvalidPublication, identifiersFromLines, valuesFromLines, numberField, publicationDate, publicationYear, type PublicationDraft } from '../utils/identificationEdits';
import { Select, Status, TextArea, TextField } from '../ui/components';

export interface ComicMetadataFieldsProps {
  metadata: ComicIdentificationMetadata;
  onEdit: <K extends keyof ComicIdentificationMetadata>(key: K, value: ComicIdentificationMetadata[K]) => void;
  publicationDraft?: PublicationDraft;
  onPublicationDraft?: (key: keyof PublicationDraft, text: string | undefined) => void;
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

function PublicationField<T extends string | number>({ label, value, help, example, parse, onEdit, numeric, draft, onDraft }: {
  label: string;
  value: T | undefined;
  help?: ReactNode;
  example: string;
  parse: (text: string) => T | undefined;
  onEdit: (value: T | undefined) => void;
  numeric?: boolean;
  draft?: string;
  onDraft?: (text: string | undefined) => void;
}) {
  const id = useId();
  const invalidDraft = Boolean(draft?.trim() && parse(draft) === undefined);
  const [invalid, setInvalid] = useState(invalidDraft);
  const error = t('Invalid edition details');
  const validityMessage = `${error} (${example})`;
  const helpId = `${id}-help`;
  const errorId = `${id}-error`;

  function validate(field: HTMLInputElement) {
    const text = field.value.trim();
    const parsed = parse(text);
    const invalid = text !== '' && parsed === undefined;
    field.setCustomValidity(invalid ? validityMessage : '');
    return { invalid, parsed };
  }

  return <div className="min-w-0">
    <label htmlFor={id}>{label}</label>
    <TextField id={id} dir="ltr" className={input} style={inputStyle} inputMode={numeric ? 'numeric' : undefined}
      ref={(field) => { if (field && invalidDraft) field.setCustomValidity(validityMessage); }}
      defaultValue={draft ?? value ?? ''} maxLength={32} aria-invalid={invalid || undefined}
      aria-describedby={invalid ? `${helpId} ${errorId}` : helpId}
      onChange={(event) => {
        const result = validate(event.currentTarget);
        const next = event.currentTarget.value === String(value ?? '') ? undefined : event.currentTarget.value;
        if (next !== draft) onDraft?.(next);
        if (invalid && !result.invalid) setInvalid(false);
      }} onBlur={(event) => {
        const result = validate(event.currentTarget);
        setInvalid(result.invalid);
        if (!result.invalid) {
          if (result.parsed !== value) onEdit(result.parsed);
          if (draft !== undefined) onDraft?.(undefined);
        }
      }} />
    <small id={helpId} className="block">{help} <bdi>{example}</bdi></small>
    {invalid && <Status as="p" tone="error" id={errorId} className="break-words text-sm">{error}</Status>}
  </div>;
}

/** The less-common bibliographic fields shared by import review and library editing. */
export function ComicMetadataFields({ metadata, onEdit, publicationDraft, onPublicationDraft }: ComicMetadataFieldsProps) {
  const id = useId();
  return <details className="col-span-full group/publication">
    <summary className="min-h-[44px] cursor-pointer font-bold">
      <span>{t('More comic details')}</span>
      {hasInvalidPublication(publicationDraft) && <span className="ms-2 text-sm group-open/publication:hidden">{t('Invalid edition details')}</span>}
    </summary>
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
      <PublicationField key={`year-${metadata.publicationYear ?? ''}`} label={t('Publication year')} value={metadata.publicationYear}
        example="1400–2299" numeric parse={publicationYear}
        draft={publicationDraft?.publicationYear} onDraft={(text) => onPublicationDraft?.('publicationYear', text)}
        onEdit={(year) => onEdit('publicationYear', year)} />
      <PublicationField key={`date-${metadata.publicationDate ?? ''}`} label={t('Publication date')} value={metadata.publicationDate}
        help={t('You can enter just the year or include the month and day.')} example="2025, 2025-07, 2025-07-28"
        draft={publicationDraft?.publicationDate} onDraft={(text) => onPublicationDraft?.('publicationDate', text)}
        parse={publicationDate} onEdit={(date) => onEdit('publicationDate', date)} />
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
