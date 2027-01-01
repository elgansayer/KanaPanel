import React, { useMemo, useState } from 'react';
import type { NormalizedBox2D } from '../types/reader';
import { JAPANESE, MENU_LANGUAGES, textDirection } from '../utils/languages';
import { languageLabel } from '../i18n/languageNames';
import { useMenuLanguage } from '../i18n/menus';
import { normalizeBox2d } from '../utils/panelSplitter';
import { Sheet } from './Sheet';
import { t } from '../i18n/messages';
import { Select, TextField, Button, TextArea } from '../ui/components';

export interface DialogueEditorTarget {
  mode: 'edit' | 'add';
  panelId: string;
  lineIndex?: number;
  initialText: string;
  initialReading: string;
  lang: string;
  speakerId: string;
  bbox?: NormalizedBox2D;
  /** Where the line sits now, or where a new line is inserted, from 1. */
  position: number;
  lineCount: number;
  conflictText?: string;
  wasSaved?: boolean;
}

export interface DialogueEditorValues {
  originalJp: string;
  spacedKana: string;
  lang: string;
  speakerId: string;
  bbox: NormalizedBox2D;
  position: number;
}

interface DialogueEditorDialogProps {
  target: DialogueEditorTarget;
  onSave: (values: DialogueEditorValues) => void;
  onClose: () => void;
}

export const DialogueEditorDialog: React.FC<DialogueEditorDialogProps> = ({ target, onSave, onClose }) => {
  const defaultBox: NormalizedBox2D = target.bbox ?? [300, 250, 500, 750];
  const [text, setText] = useState(target.initialText);
  const [reading, setReading] = useState(target.initialReading);
  const [lang, setLang] = useState(target.lang);
  const [speaker, setSpeaker] = useState(target.speakerId);
  const [position, setPosition] = useState(target.position);
  const [box, setBox] = useState({
    top: defaultBox[0],
    left: defaultBox[1],
    bottom: defaultBox[2],
    right: defaultBox[3],
  });
  const [error, setError] = useState<string | null>(null);
  const maxPosition = target.mode === 'add' ? target.lineCount + 1 : Math.max(1, target.lineCount);
  const menu = useMenuLanguage();

  const languages = useMemo(() => {
    const codes = [...new Set([lang, ...MENU_LANGUAGES])];
    return codes
      .map((code) => ({ code, name: languageLabel(code) }))
      .sort((a, b) => a.name.localeCompare(b.name, menu));
  }, [lang, menu]);

  const title = target.mode === 'add' ? t('Add speech bubble') : t('Edit text');
  const boxField = (
    label: string,
    key: keyof typeof box,
    testId: string
  ) => (
    <label className="block text-sm font-bold">
      <span className="block mb-1">{label}</span>
      <TextField
        type="number"
        min={0}
        max={1000}
        step={1}
        value={box[key]}
        data-testid={testId}
        onChange={(e) => setBox((prev) => ({ ...prev, [key]: Number(e.target.value) }))}
        className="w-full min-h-[48px] px-3 rounded-xl border text-base"
        style={{
          borderColor: 'var(--reader-border)',
          backgroundColor: 'var(--reader-surface)',
          color: 'var(--reader-text)',
        }}
      />
    </label>
  );

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const original = text.trim();
    if (!original) {
      setError(t('Type the text for the speech bubble.'));
      return;
    }
    const normalizedBox = normalizeBox2d([box.top, box.left, box.bottom, box.right]);
    if (!normalizedBox) {
      setError(t('The speech bubble box is too small.'));
      return;
    }
    onSave({
      originalJp: original,
      spacedKana: reading.trim() || original,
      lang,
      speakerId: speaker.trim(),
      bbox: normalizedBox,
      position: Math.max(1, Math.min(maxPosition, Math.round(position) || 1)),
    });
  };

  return (
    <Sheet
      bar
      form
      label={title}
      testId="dialogue-editor"
      onClose={onClose}
      footer={
        <div
          className="shrink-0 p-4 border-t flex flex-wrap justify-end gap-2"
          style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}
        >
          <Button variant="unstyled"
            type="button"
            onClick={onClose}
            data-testid="dialogue-editor-cancel"
            className="min-h-[48px] px-4 rounded-xl border text-base font-bold"
            style={{
              borderColor: 'var(--reader-border)',
              backgroundColor: 'var(--reader-bg)',
              color: 'var(--reader-text)',
            }}
          >
            {t('Cancel')}
          </Button>
          <Button variant="unstyled"
            type="submit"
            form="dialogue-editor-form"
            data-testid="dialogue-editor-save"
            className="min-h-[48px] px-4 rounded-xl border text-base font-bold"
            style={{
              borderColor: 'var(--reader-accent)',
              backgroundColor: 'var(--reader-accent)',
              color: 'var(--reader-accent-fg)',
            }}
          >
            {t('Save')}
          </Button>
        </div>
      }
    >
      <form id="dialogue-editor-form" onSubmit={submit} className="space-y-4">
        {target.conflictText !== undefined && (
          <p
            role="status"
            data-testid="dialogue-editor-conflict"
            className="rounded-xl border p-3 text-sm font-semibold"
            style={{ borderColor: 'var(--reader-accent)', backgroundColor: 'var(--reader-surface)' }}
          >
            {t('OCR now reads: {text}', { text: target.conflictText || '—' })}
          </p>
        )}
        {target.wasSaved && (
          <p data-testid="dialogue-editor-saved-note" className="text-sm font-semibold" style={{ color: 'var(--reader-text-muted)' }}>
            {t('Its saved study item stays under the old text.')}
          </p>
        )}

        <label className="block text-sm font-bold">
          <span className="block mb-1">{t('Text')}</span>
          <TextArea
            value={text}
            onChange={(e) => setText(e.target.value)}
            data-testid="dialogue-editor-text"
            dir={textDirection(lang)}
            lang={lang}
            rows={3}
            required
            className="w-full min-h-[88px] p-3 rounded-xl border text-base"
            style={{
              borderColor: 'var(--reader-border)',
              backgroundColor: 'var(--reader-surface)',
              color: 'var(--reader-text)',
            }}
          />
        </label>

        {lang === JAPANESE && (
          <label className="block text-sm font-bold">
            <span className="block mb-1">{t('Reading in kana')}</span>
            <TextField
              value={reading}
              onChange={(e) => setReading(e.target.value)}
              data-testid="dialogue-editor-reading"
              dir={textDirection(JAPANESE)}
              className="w-full min-h-[48px] px-3 rounded-xl border text-base"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-surface)',
                color: 'var(--reader-text)',
              }}
            />
          </label>
        )}

        {target.mode === 'add' && (
          <label className="block text-sm font-bold">
            <span className="block mb-1">{t('Language')}</span>
            <Select
              value={lang}
              onChange={(e) => setLang(e.target.value)}
              data-testid="dialogue-editor-language"
              className="w-full min-h-[48px] px-3 rounded-xl border text-base"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-surface)',
                color: 'var(--reader-text)',
              }}
            >
              {languages.map((option) => (
                <option key={option.code} value={option.code} lang={option.code}>
                  {option.name}
                </option>
              ))}
            </Select>
          </label>
        )}

        <label className="block text-sm font-bold">
          <span className="block mb-1">{t('Speaker')}</span>
          <TextField
            value={speaker}
            onChange={(e) => setSpeaker(e.target.value)}
            data-testid="dialogue-editor-speaker"
            className="w-full min-h-[48px] px-3 rounded-xl border text-base"
            style={{
              borderColor: 'var(--reader-border)',
              backgroundColor: 'var(--reader-surface)',
              color: 'var(--reader-text)',
            }}
          />
        </label>

        <label className="block text-sm font-bold">
          <span className="block mb-1">{t('Position in reading order')}</span>
          <TextField
            type="number"
            min={1}
            max={maxPosition}
            step={1}
            value={position}
            onChange={(e) => setPosition(Number(e.target.value))}
            data-testid="dialogue-editor-position"
            className="w-full min-h-[48px] px-3 rounded-xl border text-base"
            style={{
              borderColor: 'var(--reader-border)',
              backgroundColor: 'var(--reader-surface)',
              color: 'var(--reader-text)',
            }}
          />
        </label>

        <fieldset className="space-y-2">
          <legend className="text-sm font-bold mb-1">{t('Speech bubble box')}</legend>
          <p className="text-sm" style={{ color: 'var(--reader-text-muted)' }}>
            {t('Numbers run from 0 to 1000. Arrow keys move each edge.')}
          </p>
          <div className="grid grid-cols-2 gap-3">
            {boxField(t('Box top'), 'top', 'dialogue-editor-box-top')}
            {boxField(t('Box left'), 'left', 'dialogue-editor-box-left')}
            {boxField(t('Box bottom'), 'bottom', 'dialogue-editor-box-bottom')}
            {boxField(t('Box right'), 'right', 'dialogue-editor-box-right')}
          </div>
        </fieldset>

        {error && (
          <p role="alert" data-testid="dialogue-editor-error" className="text-sm font-bold">
            {error}
          </p>
        )}
      </form>
    </Sheet>
  );
};
