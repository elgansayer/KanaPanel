import type { ChapterData, DialogueEntry, PanelData, ReaderSettings } from '../types/reader';
import { JAPANESE } from './languages';
import { lineLanguage, lineText, lineTranslation, lineWords, shownTranslation } from './comicLine';

export interface TranscriptLine {
  panel: PanelData;
  panelNumber: number;
  line: DialogueEntry;
  lineNumber: number;
}

export function transcriptLines(chapter: ChapterData): TranscriptLine[] {
  return chapter.panels.flatMap((panel, index) => panel.dialogues.map((line, lineNumber) => ({
    panel,
    panelNumber: index + 1,
    line,
    lineNumber,
  })));
}

export interface TranscriptWordCount {
  word: string;
  language: string;
  count: number;
  lines: TranscriptLine[];
}

/** Counts the words of a chapter, most frequent first, skipping punctuation. */
export function chapterWordCounts(lines: TranscriptLine[]): TranscriptWordCount[] {
  const counts = new Map<string, TranscriptWordCount>();
  for (const entry of lines) {
    const language = lineLanguage(entry.line);
    for (const word of lineWords(entry.line)) {
      if (word.isPunctuation) continue;
      const text = word.kana || word.surface;
      const key = `${language}\u0000${text}`;
      const found = counts.get(key);
      if (found) {
        found.count += 1;
        if (!found.lines.includes(entry)) found.lines.push(entry);
      } else {
        counts.set(key, { word: text, language, count: 1, lines: [entry] });
      }
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.word.localeCompare(b.word));
}

/** Whether `lineWords()` splits this language reliably enough to count its words; see docs/segmentation-quality.md. */
export function wordCountsAreReliable(language: string): boolean {
  return language !== 'ar';
}

/** Line key shared with the transcript view: panel id and line number, as the view reveals a line's translation. */
export function transcriptKey(panelId: string, lineNumber: number): string {
  return `${panelId}-${lineNumber}`;
}

export function transcriptText(line: DialogueEntry, settings: Pick<ReaderSettings, 'showOriginalJp'>): string {
  return line.original_jp || lineText(line, settings);
}

export function transcriptMarks(line: DialogueEntry): { edited: boolean; added: boolean; conflict: boolean } {
  return {
    edited: line.reader_edited === true,
    added: line.reader_added === true,
    conflict: line.edit_conflict === true,
  };
}

export function searchTranscriptLines(
  lines: TranscriptLine[],
  query: string,
  settings: Pick<ReaderSettings, 'showOriginalJp' | 'showTranslation' | 'readerLanguage'>,
  revealedKeys: Set<string> = new Set()
): TranscriptLine[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return lines;
  return lines.filter(({ panel, line, lineNumber }) => {
    const searchable = [lineText(line, settings), transcriptText(line, settings)];
    if (lineLanguage(line) === JAPANESE && !settings.showOriginalJp) {
      searchable.push(lineText(line, { showOriginalJp: true }));
    }
    if (settings.showTranslation) {
      searchable.push(shownTranslation(line, settings.readerLanguage)?.text ?? '');
    } else if (revealedKeys.has(transcriptKey(panel.panel_id, lineNumber))) {
      searchable.push(lineTranslation(line, settings.readerLanguage));
    }
    return searchable.some((value) => value.toLocaleLowerCase().includes(needle));
  });
}
