import React from 'react';
import { Bookmark } from 'lucide-react';
import type { DialogueEntry, ReaderSettings } from '../types/reader';
import { lineLanguage, linePronunciation, lineText, shownLine, shownTranslation, type LineWord } from '../utils/comicLine';
import { inLatinLetters, textDirection } from '../utils/languages';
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

/**
 * One line of a comic with words to tap, and under it the pronunciation and the translation if they are on.
 * When the line is in Latin letters or zhuyin, its own letters are under it instead of the pronunciation.
 */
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
  const { words, lang } = shownLine(line, settings);
  const small = !settings.showRomaji
    ? null
    : lang === language
      ? { text: linePronunciation(line), lang: inLatinLetters(language) }
      : { text: lineText(line, settings), lang: language };
  const translation = settings.showTranslation ? shownTranslation(line, settings.readerLanguage) : null;

  return (
    <>
      <p
        lang={lang}
        dir={textDirection(lang)}
        data-testid={`${testId}-text`}
        className="reader-dialogue font-normal w-full min-w-0 max-w-full"
        style={{
          fontSize: `${settings.fontSize}px`,
          lineHeight: LINE_HEIGHT_VALUES[settings.lineHeight],
          letterSpacing: letterSpacingFor(settings, lang),
          fontFamily: getFontCssFamily(settings.fontFamily, lang),
          color: 'var(--reader-text)',
        }}
      >
        {words.map(({ text, isPunctuation, spaceAfter, word }, i) => {
          const spokenNow = !isPunctuation && spokenWordIndex === i;
          const spokenBefore = !isPunctuation && spokenWordIndex !== null && i < spokenWordIndex;
          const saved = !isPunctuation && word !== null && savedItemIds.has(makeIslandItemId('word', word.kana, language));
          return (
            <React.Fragment key={i}>
              {isPunctuation ? (
                <span>{text}</span>
              ) : (
                <button
                  type="button"
                  onClick={() => (word ? onInspectWord(word, line) : onInspectSentence(line))}
                  data-spoken-active={spokenNow ? 'true' : undefined}
                  className={`reader-word-btn rounded transition-colors duration-100 hover:underline underline-offset-4 decoration-2 cursor-pointer ${
                    word || spaceAfter ? 'px-0.5 -mx-0.5' : ''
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

      {small?.text && (
        <p
          lang={small.lang}
          dir={textDirection(small.lang)}
          data-testid={`${testId}-romaji`}
          className="reader-dialogue font-medium tracking-wide"
          style={{
            color: 'var(--reader-text-muted)',
            fontSize: `${scalePx(Math.max(15, Math.round(settings.fontSize * 0.56)), settings.translationScale, 13, 44)}px`,
            lineHeight: 1.5,
          }}
        >
          {small.text}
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
