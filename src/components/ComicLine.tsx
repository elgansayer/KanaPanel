import React from 'react';
import { Bookmark } from 'lucide-react';
import type { DialogueEntry, ReaderSettings } from '../types/reader';
import {
  kanjiWords,
  lineLanguage,
  linePronunciation,
  lineWords,
  shownTranslation,
  showsKanji,
  type LineWord,
} from '../utils/comicLine';
import { textDirection } from '../utils/languages';
import {
  getFontCssFamily,
  letterSpacingFor,
  LINE_HEIGHT_VALUES,
  makeIslandItemId,
  scalePx,
  translationPx,
} from '../utils/readerState';

interface ComicLineProps {
  line: DialogueEntry;
  settings: ReaderSettings;
  savedItemIds: Set<string>;
  /** The word that is being read aloud. */
  spokenWordIndex: number | null;
  testId: string;
  onInspectWord: (word: LineWord, line: DialogueEntry) => void;
  onInspectSentence: (line: DialogueEntry) => void;
}

/** One line of a comic with words to tap, and under it the pronunciation and the translation if they are on. */
export const ComicLine: React.FC<ComicLineProps> = ({
  line,
  settings,
  savedItemIds,
  spokenWordIndex,
  testId,
  onInspectWord,
  onInspectSentence,
}) => {
  const language = lineLanguage(line);
  // Words with kanji have no reading of their own, so a tap on one opens the sentence
  const withKanji = showsKanji(line, settings);
  const words = withKanji
    ? kanjiWords(line).map((w) => ({ text: w.text, isPunctuation: w.isPunctuation, spaceAfter: false, open: () => onInspectSentence(line) }))
    : lineWords(line).map((w) => ({ text: w.kana, isPunctuation: w.isPunctuation, spaceAfter: w.spaceAfter, open: () => onInspectWord(w, line) }));
  const pronunciation = settings.showRomaji ? linePronunciation(line) : '';
  const translation = settings.showTranslation ? shownTranslation(line, settings.readerLanguage) : null;

  return (
    <>
      <p
        lang={language}
        dir={textDirection(language)}
        data-testid={`${testId}-text`}
        className="reader-dialogue font-normal w-full min-w-0 max-w-full"
        style={{
          fontSize: `${settings.fontSize}px`,
          lineHeight: LINE_HEIGHT_VALUES[settings.lineHeight],
          letterSpacing: letterSpacingFor(settings, language),
          fontFamily: getFontCssFamily(settings.fontFamily, language),
          color: 'var(--reader-text)',
        }}
      >
        {words.map(({ text, isPunctuation, spaceAfter, open }, i) => {
          const spokenNow = !isPunctuation && spokenWordIndex === i;
          const spokenBefore = !isPunctuation && spokenWordIndex !== null && i < spokenWordIndex;
          const saved = !withKanji && !isPunctuation && savedItemIds.has(makeIslandItemId('word', text, language));
          return (
            <React.Fragment key={i}>
              {isPunctuation ? (
                <span>{text}</span>
              ) : (
                <button
                  type="button"
                  onClick={open}
                  data-spoken-active={spokenNow ? 'true' : undefined}
                  className={`reader-word-btn rounded transition-colors duration-100 hover:underline underline-offset-4 decoration-2 cursor-pointer ${
                    withKanji ? '' : 'px-0.5 -mx-0.5'
                  }`}
                  style={{
                    backgroundColor: spokenNow ? 'var(--reader-accent)' : undefined,
                    color: spokenNow ? 'var(--reader-accent-fg)' : undefined,
                    boxShadow: spokenNow ? '0 0 0 3px var(--reader-accent)' : undefined,
                    textDecorationLine: !spokenNow && (spokenBefore || saved) ? 'underline' : undefined,
                    textDecorationStyle: !spokenNow && !spokenBefore && saved ? 'dotted' : undefined,
                    textDecorationColor: !spokenNow && spokenBefore ? 'var(--reader-accent)' : undefined,
                    textUnderlineOffset: '6px',
                  }}
                >
                  {text}
                  {saved && <Bookmark className="inline-block w-3.5 h-3.5 ms-0.5 align-super opacity-80" aria-hidden="true" />}
                </button>
              )}
              {spaceAfter ? ' ' : ''}
            </React.Fragment>
          );
        })}
      </p>

      {pronunciation && (
        <p
          data-testid={`${testId}-romaji`}
          className="reader-dialogue font-medium tracking-wide"
          style={{
            color: 'var(--reader-text-muted)',
            fontSize: `${scalePx(Math.max(15, Math.round(settings.fontSize * 0.56)), settings.translationScale, 13, 44)}px`,
            lineHeight: 1.5,
          }}
        >
          {pronunciation}
        </p>
      )}

      {translation && (
        <p
          lang={translation.lang}
          dir={textDirection(translation.lang)}
          data-testid={`${testId}-translation`}
          className="reader-dialogue font-semibold"
          style={{ color: 'var(--reader-text)', fontSize: `${translationPx(settings)}px`, lineHeight: 1.55 }}
        >
          {translation.text}
        </p>
      )}
    </>
  );
};
