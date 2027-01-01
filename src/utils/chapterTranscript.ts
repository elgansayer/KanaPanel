import type { ChapterData, DialogueEntry, PanelData, ReaderSettings } from '../types/reader';
import { JAPANESE } from './languages';
import { lineLanguage, lineText, shownTranslation } from './comicLine';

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

export function searchTranscriptLines(
  lines: TranscriptLine[],
  query: string,
  settings: Pick<ReaderSettings, 'showOriginalJp' | 'showTranslation' | 'readerLanguage'>
): TranscriptLine[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return lines;
  return lines.filter(({ line }) => {
    const searchable = [lineText(line, settings)];
    if (lineLanguage(line) === JAPANESE && !settings.showOriginalJp) {
      searchable.push(lineText(line, { showOriginalJp: true }));
    }
    if (settings.showTranslation) {
      searchable.push(shownTranslation(line, settings.readerLanguage)?.text ?? '');
    }
    return searchable.some((value) => value.toLocaleLowerCase().includes(needle));
  });
}
