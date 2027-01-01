import React, { useMemo, useState } from 'react';
import { ArrowUpRight, Search } from 'lucide-react';
import type { ChapterData, DialogueEntry, PanelData, ReaderSettings } from '../types/reader';
import { lineLanguage, type LineWord } from '../utils/comicLine';
import { chapterWordCounts, searchTranscriptLines, transcriptKey, transcriptLines, transcriptMarks, transcriptText, wordCountsAreReliable, type TranscriptLine } from '../utils/chapterTranscript';
import { readingDirection } from '../utils/languages';
import { ComicLine } from './ComicLine';
import { ReadingText } from './ReadingText';
import { t } from '../i18n/messages';
import { TextField, Button } from '../ui/components';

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
  const [openWord, setOpenWord] = useState<string | null>(null);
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
  const wordCounts = useMemo(() => chapterWordCounts(lines), [lines]);
  const reliableWordCounts = useMemo(
    () => wordCounts.filter(({ language }) => wordCountsAreReliable(language)),
    [wordCounts]
  );
  const unreliableLanguages = useMemo(
    () => [...new Set(lines.map(({ line }) => lineLanguage(line)).filter((language) => !wordCountsAreReliable(language)))],
    [lines]
  );

  return (
    <section className="px-3 sm:px-6 py-5 space-y-5" aria-label={t('Chapter transcript')}>
      <label className="relative block">
        <Search className="absolute start-4 top-1/2 -translate-y-1/2 w-5 h-5" aria-hidden="true" />
        <span className="sr-only">{t('Search this chapter')}</span>
        <TextField
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('Search this chapter')}
          className="w-full min-h-12 rounded-xl border ps-12 pe-4 bg-transparent"
          style={{ borderColor: 'var(--reader-border)', color: 'var(--reader-text)' }}
        />
      </label>
      {lines.length > 0 && (
        <section className="space-y-3" aria-label={t('Most frequent words')}>
          <h2 className="font-semibold">{t('Most frequent words')}</h2>
          {unreliableLanguages.map((language) => (
            <p key={language} role="note" data-testid={`transcript-words-unreliable-${language}`} style={{ color: 'var(--reader-text-muted)' }}>
              {t('Word counts are not reliable for this language')}
            </p>
          ))}
          {reliableWordCounts.length > 0 && (
            <ol className="flex flex-wrap gap-2">
              {reliableWordCounts.map(({ word, language, count, lines: wordLines }, index) => {
                const key = `${language}\u0000${word}`;
                const open = openWord === key;
                return (
                  <li key={key} className="max-w-full">
                    <Button variant="unstyled"
                      type="button"
                      data-testid={`transcript-word-${index}`}
                      lang={language}
                      dir={readingDirection(language, word)}
                      aria-expanded={open}
                      onClick={() => setOpenWord(open ? null : key)}
                      className="min-h-11 px-3 rounded-lg border inline-flex flex-wrap items-center gap-2 font-semibold max-w-full text-start break-words whitespace-normal"
                      style={{ borderColor: 'var(--reader-border)', color: 'var(--reader-text)' }}
                    >
                      <span>{word}</span>
                      <span>{count}</span>
                    </Button>
                    {open && (
                      <ul className="mt-2 space-y-2">
                        {wordLines.map(({ panel, lineNumber, line }) => (
                          <li key={`${panel.panel_id}-${lineNumber}`}>
                            <Button variant="unstyled"
                              type="button"
                              data-testid={`transcript-word-line-${panel.panel_id}-${lineNumber}`}
                              lang={language}
                              dir={readingDirection(language, transcriptText(line, settings))}
                              onClick={() => onJumpToPanel(panel, lineNumber)}
                              className="w-full min-h-11 px-3 py-2 rounded-lg border text-start break-words whitespace-normal"
                              style={{ borderColor: 'var(--reader-border)', color: 'var(--reader-text)' }}
                            >
                              {transcriptText(line, settings)}
                            </Button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      )}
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
                <ReadingText lang={language} settings={settings} className="select-text">
                  {transcriptText(line, settings)}
                </ReadingText>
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
                <Button variant="unstyled"
                  type="button"
                  data-testid={`transcript-jump-${panel.panel_id}`}
                  onClick={() => onJumpToPanel(panel, lineNumber)}
                  className="min-h-11 px-3 rounded-lg border inline-flex items-center gap-2 font-semibold"
                  style={{ borderColor: 'var(--reader-border)', color: 'var(--reader-text)' }}
                >
                  <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
                  {t('Page {pageNumber}, panel {panelNumber}', { pageNumber: panel.page_number ?? panelNumber, panelNumber })}
                </Button>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
};
