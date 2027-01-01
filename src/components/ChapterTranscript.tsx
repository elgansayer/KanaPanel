import React, { useMemo, useState } from 'react';
import { ArrowUpRight, Search } from 'lucide-react';
import type { ChapterData, DialogueEntry, PanelData, ReaderSettings } from '../types/reader';
import { lineLanguage, type LineWord } from '../utils/comicLine';
import { searchTranscriptLines, transcriptKey, transcriptLines, transcriptMarks, transcriptText, type TranscriptLine } from '../utils/chapterTranscript';
import { textDirection } from '../utils/languages';
import { ComicLine } from './ComicLine';
import { t } from '../i18n/messages';

interface ChapterTranscriptProps {
  chapter: ChapterData;
  settings: ReaderSettings;
  savedItemIds: Set<string>;
  onInspectWord: (word: LineWord, line: DialogueEntry) => void;
  onInspectSentence: (line: DialogueEntry) => void;
  onJumpToPanel: (panel: PanelData, lineNumber: number) => void;
  onRevealTranslation: (panelId: string, lineIndex: number, line: DialogueEntry) => Promise<void>;
}

export const ChapterTranscript: React.FC<ChapterTranscriptProps> = ({
  chapter,
  settings,
  savedItemIds,
  onInspectWord,
  onInspectSentence,
  onJumpToPanel,
  onRevealTranslation,
}) => {
  const [query, setQuery] = useState('');
  const [shownKeys, setShownKeys] = useState<Set<string>>(() => new Set());
  const setTranslationShown = (key: string, visible: boolean) => {
    setShownKeys((current) => {
      if (current.has(key) === visible) return current;
      const next = new Set(current);
      if (visible) next.add(key);
      else next.delete(key);
      return next;
    });
  };
  const lines = useMemo(() => transcriptLines(chapter), [chapter.panels]);
  const visibleLines = useMemo(
    () => searchTranscriptLines(lines, query, settings, shownKeys),
    [lines, query, settings.readerLanguage, settings.showTranslation, settings.showOriginalJp, shownKeys]
  );

  return (
    <section className="px-3 sm:px-6 py-5 space-y-5" aria-label={t('Chapter transcript')}>
      <label className="relative block">
        <Search className="absolute start-4 top-1/2 -translate-y-1/2 w-5 h-5" aria-hidden="true" />
        <span className="sr-only">{t('Search this chapter')}</span>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('Search this chapter')}
          className="w-full min-h-12 rounded-xl border ps-12 pe-4 bg-transparent"
          style={{ borderColor: 'var(--reader-border)', color: 'var(--reader-text)' }}
        />
      </label>
      {visibleLines.length === 0 ? (
        <p role="status" className="py-8 text-center" style={{ color: 'var(--reader-text-muted)' }}>
          {t('No matching lines')}
        </p>
      ) : (
        <ol className="space-y-3">
          {visibleLines.map(({ panel, panelNumber, line, lineNumber }) => {
            const language = lineLanguage(line);
            const key = transcriptKey(panel.panel_id, lineNumber);
            const marks = transcriptMarks(line);
            return (
              <li key={`${panel.panel_id}-${lineNumber}`} className="rounded-2xl border p-4 space-y-3" style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}>
                {marks.edited && !marks.added && (
                  <span data-testid={`transcript-edited-badge-${panel.panel_id}-${lineNumber}`}>{t('Edited')}</span>
                )}
                {marks.added && (
                  <span data-testid={`transcript-edited-badge-${panel.panel_id}-${lineNumber}`}>{t('Added bubble')}</span>
                )}
                {marks.conflict && (
                  <p role="status" data-testid={`transcript-edit-conflict-${panel.panel_id}-${lineNumber}`}>
                    {t('OCR changed this line. Your edit was kept for review.')}
                  </p>
                )}
                <p lang={language} dir={textDirection(language)} className="reader-dialogue select-text" style={{ color: 'var(--reader-text)', fontSize: `${settings.fontSize}px`, lineHeight: 1.5 }}>
                  {transcriptText(line, settings)}
                </p>
                <ComicLine
                  line={line}
                  settings={settings}
                  savedItemIds={savedItemIds}
                  spokenWordIndex={null}
                  testId={`transcript-${panel.panel_id}-${lineNumber}`}
                  onInspectWord={onInspectWord}
                  onInspectSentence={onInspectSentence}
                  onRevealTranslation={(dialogue) => onRevealTranslation(panel.panel_id, lineNumber, dialogue)}
                  onTranslationVisibilityChange={(visible) => setTranslationShown(key, visible)}
                />
                <button
                  type="button"
                  data-testid={`transcript-jump-${panel.panel_id}`}
                  onClick={() => onJumpToPanel(panel, lineNumber)}
                  className="min-h-11 px-3 rounded-lg border inline-flex items-center gap-2 font-semibold"
                  style={{ borderColor: 'var(--reader-border)', color: 'var(--reader-text)' }}
                >
                  <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
                  {t('Page {pageNumber}, panel {panelNumber}', { pageNumber: panel.page_number ?? panelNumber, panelNumber })}
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
};
