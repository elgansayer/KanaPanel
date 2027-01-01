import type { DialogueEntry, NormalizedBox2D, PanelData } from '../types/reader';
import { isWordType } from './wordTypes';

/** Checks of comic data that came from a file or from this device, which can be damaged or made by hand. */
type Raw = Record<string, unknown>;

const isObject = (value: unknown): value is Raw => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string';
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
export const isBox = (value: unknown): value is NormalizedBox2D =>
  Array.isArray(value) && value.length === 4 && value.every(isNumber);
/** A missing field is fine, a field of another type is not. */
const absentOr = (value: unknown, check: (value: unknown) => boolean) => value == null || check(value);

function isSoundToken(token: unknown): boolean {
  return (
    isObject(token) &&
    [token.surface, token.kana, token.romaji, token.gloss, token.pronunciation, token.dictionaryForm, token.partOfSpeech].every((v) => absentOr(v, isText)) &&
    absentOr(token.wordType, isWordType) &&
    Boolean(token.surface || token.kana || (isText(token.surface) && isText(token.kana)))
  );
}

const isTranslations = (value: unknown): value is Record<string, string> =>
  isObject(value) && Object.values(value).every(isText);
const isWordBoundaries = (value: unknown): value is number[] =>
  Array.isArray(value) && value.every((offset, i) => Number.isSafeInteger(offset) && offset > (value[i - 1] ?? 0));
const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean';

export function isSoundDialogue(line: unknown): line is DialogueEntry {
  return (
    isObject(line) &&
    isText(line.spaced_kana) &&
    isText(line.original_jp) &&
    [line.speaker_id, line.romaji, line.pronunciation, line.translation_en, line.lang, line.ocr_lang, line.ocr_original_jp, line.ocr_spaced_kana, line.conflict_original_jp, line.conflict_spaced_kana].every((v) => absentOr(v, isText)) &&
    [line.reader_edited, line.reader_added, line.edit_conflict].every((v) => absentOr(v, isBoolean)) &&
    absentOr(line.translations, isTranslations) &&
    absentOr(line.word_boundaries, isWordBoundaries) &&
    absentOr(line.tokens, (tokens) => Array.isArray(tokens) && tokens.every(isSoundToken)) &&
    absentOr(line.bbox, isBox) &&
    absentOr(line.page_bbox, isBox)
  );
}

/** Everything of a panel except its picture and its lines. */
export function hasSoundPanelFields(panel: Raw): boolean {
  return (
    [panel.panel_id, panel.alt, panel.uncut_image_url, panel.page_image_url].every((v) => absentOr(v, isText)) &&
    [panel.page_number, panel.panel_index].every((v) => absentOr(v, isNumber)) &&
    absentOr(panel.panel_bbox, isBox) &&
    absentOr(panel.is_panel_cut, (v) => typeof v === 'boolean')
  );
}

function repairDialogue(line: unknown): DialogueEntry | null {
  if (isSoundDialogue(line)) return line;
  if (!isObject(line) || !(isText(line.spaced_kana) || isText(line.original_jp))) return null;
  const text = (value: unknown) => (isText(value) ? value : undefined);
  const flag = (value: unknown) => (isBoolean(value) ? value : undefined);
  return {
    speaker_id: text(line.speaker_id) ?? '',
    lang: text(line.lang),
    ocr_lang: text(line.ocr_lang),
    spaced_kana: text(line.spaced_kana) ?? text(line.original_jp) ?? '',
    original_jp: text(line.original_jp) ?? text(line.spaced_kana) ?? '',
    romaji: text(line.romaji),
    pronunciation: text(line.pronunciation),
    translation_en: text(line.translation_en),
    translations: isTranslations(line.translations) ? line.translations : undefined,
    word_boundaries: isWordBoundaries(line.word_boundaries) ? line.word_boundaries : undefined,
    tokens: Array.isArray(line.tokens) && line.tokens.every(isSoundToken) ? line.tokens : undefined,
    bbox: isBox(line.bbox) ? line.bbox : undefined,
    page_bbox: isBox(line.page_bbox) ? line.page_bbox : undefined,
    reader_edited: flag(line.reader_edited),
    reader_added: flag(line.reader_added),
    ocr_original_jp: text(line.ocr_original_jp),
    ocr_spaced_kana: text(line.ocr_spaced_kana),
    edit_conflict: flag(line.edit_conflict),
    conflict_original_jp: text(line.conflict_original_jp),
    conflict_spaced_kana: text(line.conflict_spaced_kana),
  };
}

/**
 * Panels that can be shown without an error. One damaged line in a stored chapter must not keep the
 * reader out of the whole app, so what is damaged is left out.
 */
export function repairPanels(panels: unknown, chapterId: string): PanelData[] {
  if (!Array.isArray(panels)) return [];
  return panels.flatMap((panel: unknown, i) => {
    if (!isObject(panel) || !isText(panel.image_url)) return [];
    const lines = Array.isArray(panel.dialogues) ? panel.dialogues : [];
    const sound = hasSoundPanelFields(panel);
    return [
      {
        ...(sound ? panel : { is_panel_cut: panel.is_panel_cut === true || undefined, page_image_url: isText(panel.page_image_url) ? panel.page_image_url : undefined }),
        image_url: panel.image_url,
        panel_id: isText(panel.panel_id) && panel.panel_id ? panel.panel_id : `${chapterId}_p${String(i + 1).padStart(3, '0')}`,
        dialogues: lines.map(repairDialogue).filter((line) => line !== null),
      },
    ];
  });
}
