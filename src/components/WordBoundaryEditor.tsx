import { useState } from 'react';
import { Scissors } from 'lucide-react';
import type { DialogueEntry } from '../types/reader';
import { t } from '../i18n/messages';
import { automaticWordBoundaries, lineLanguage, lineWordBoundaryParts, splitWordAt } from '../utils/comicLine';
import { textDirection } from '../utils/languages';
import { Button, Select } from '../ui/components';

interface WordBoundaryEditorProps {
  line: DialogueEntry;
  onSave: (boundaries: readonly number[] | undefined) => void;
}

export function WordBoundaryEditor({ line, onSave }: WordBoundaryEditorProps) {
  const [draft, setDraft] = useState(line.word_boundaries);
  const [selectedStart, setSelectedStart] = useState<number>();
  const lang = lineLanguage(line);
  const dir = textDirection(lang);
  const parts = lineWordBoundaryParts({ ...line, word_boundaries: draft });
  const selectedIndex = parts.findIndex((part) => !part.isPunctuation && part.start === selectedStart);
  const selected = parts[selectedIndex];
  const previous = selected && parts[selectedIndex - 1];
  const next = selected && parts[selectedIndex + 1];
  const cuts = draft ?? automaticWordBoundaries(line);
  const changed = JSON.stringify(draft) !== JSON.stringify(line.word_boundaries);

  const join = (boundary: number, selection: number) => {
    setDraft(cuts.filter((offset) => offset !== boundary));
    setSelectedStart(selection);
  };

  const split = (offset: number) => {
    if (!selected || !offset) return;
    setDraft([...cuts, selected.start + offset].sort((a, b) => a - b));
  };
  if (!parts.some((part) => !part.isPunctuation)) return null;
  const options = selected ? splitWordAt(selected.text) : [];

  return (
    <details className="space-y-3">
      <summary
        className="flex min-h-[var(--ui-control-min-size)] cursor-pointer items-center gap-2 rounded-lg py-2 text-sm font-semibold underline underline-offset-4"
        data-testid="word-boundary-editor"
      >
        <Scissors className="size-4 shrink-0" aria-hidden="true" />
        {t('Fix word boundaries')}
      </summary>
      <div className="space-y-3" role="group" aria-label={t('Fix word boundaries')}>
        <div className="flex flex-wrap items-center gap-1" lang={lang} dir={dir}>
          {parts.map((part) => part.isPunctuation
            ? <span key={part.start}>{part.text}</span>
            : (
              <Button variant="unstyled"
                key={part.start}
                type="button"
                aria-pressed={part.start === selectedStart}
                className={`button min-h-[44px] min-w-[44px] max-w-full rounded-lg px-2 [overflow-wrap:anywhere] ${part.start === selectedStart ? 'button-main' : ''}`}
                onClick={() => setSelectedStart(part.start)}
                data-testid="word-boundary-word"
              >
                {part.text}
              </Button>
            ))}
        </div>
        {selected && (
          <div className="flex flex-wrap items-end gap-2">
            {previous && !previous.isPunctuation && (
              <Button type="button" className="min-h-[44px]" onPress={() => join(selected.start, previous.start)}>
                {t('Join with previous word')}
              </Button>
            )}
            {next && !next.isPunctuation && (
              <Button type="button" className="min-h-[44px]" onPress={() => join(next.start, selected.start)}>
                {t('Join with next word')}
              </Button>
            )}
            {options.length > 0 && (
              <label className="flex min-w-0 max-w-full flex-col gap-1">
                <span>{t('Split word')}</span>
                <Select className="button min-h-[44px] max-w-full" value="" onChange={(event) => split(Number(event.target.value))} data-testid="word-boundary-split">
                  <option value="" disabled>{t('Choose where to split')}</option>
                  {options.map((offset) => (
                    <option key={offset} lang={lang} dir={dir} value={offset}>
                      {selected.text.slice(0, offset).trimEnd()} | {selected.text.slice(offset)}
                    </option>
                  ))}
                </Select>
              </label>
            )}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            className="min-h-[44px]"
            disabled={draft === undefined}
            onPress={() => { setDraft(undefined); setSelectedStart(undefined); }}
          >
            {t('Use automatic word boundaries')}
          </Button>
          <Button type="button" variant="primary" className="min-h-[44px]" disabled={!changed} onPress={() => onSave(draft)}>
            {t('Save')}
          </Button>
        </div>
      </div>
    </details>
  );
}
