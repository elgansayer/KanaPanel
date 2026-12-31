import React from 'react';
import { Bookmark } from 'lucide-react';
import type { DialogueEntry, ReaderSettings } from '../types/reader';
import { lineLanguage, linePronunciation, lineText, rubyReading, selectableLine, shownLine, shownTranslation, type ShownWord, type LineWord } from '../utils/comicLine';
import { JAPANESE, inLatinLetters, textDirection } from '../utils/languages';
import {
  getFontCssFamily,
  letterSpacingFor,
  LINE_HEIGHT_VALUES,
  makeIslandItemId,
  translationPx,
} from '../utils/readerState';

/** Keep visual changes inside the original tap targets, with punctuation still counted by speech. */
export function dialogueWords(words: ShownWord[], settings: ReaderSettings, lang: string) {
  let count = 0;
  const gap = settings.wordSpacing === 'wide' ? 0.5 : settings.wordSpacing === 'small' ? 0.2 : 0;
  return words.map(({ text, word, isPunctuation, spaceAfter }, i) => {
    const known = !isPunctuation && word !== null;
    const alternate = known && count % 2 === 1 && settings.wordBoundaries === 'alternate';
    if (known) count++;
    const next = words[i + 1];
    // Keep a comma against its word. If a space follows it, widen that gap instead.
    const spaced = gap && next?.word && !next.isPunctuation && (known || (isPunctuation && spaceAfter && count > 0));
    const ruby = known && lang === JAPANESE && settings.kanaReading === 'above' && rubyReading(text, word.kana);
    const content = ruby ? (
      <>{ruby.before}<ruby>{ruby.base}<rt style={{ fontSize: settings.pronunciationSize, letterSpacing: 'normal' }}>{ruby.sound}</rt></ruby>{ruby.after}</>
    ) : text;
    return {
      content, word, isPunctuation, spaceAfter,
      style: {
        color: alternate ? 'var(--reader-word-alt)' : undefined,
        textDecorationLine: known && settings.wordBoundaries === 'underline' ? 'underline' : undefined,
        marginInlineEnd: spaced ? `${gap}em` : undefined,
      },
    };
  });
}

export function belowKana(line: DialogueEntry, settings: ReaderSettings, lang: string) {
  if (settings.kanaReading !== 'below' || lineLanguage(line) !== JAPANESE) return null;
  // Avoid repeating kana already shown as the main line or as the original under rōmaji.
  if (!settings.showOriginalJp && (lang === JAPANESE || settings.showRomaji)) return null;
  return lineText(line, { showOriginalJp: false });
}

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
  const kana = belowKana(line, settings, lang);
  const translation = settings.showTranslation ? shownTranslation(line, settings.readerLanguage) : null;
  const selectable = settings.selectableText ? selectableLine(line) : null;

  return (
    <>
      {selectable && (
        <p
          lang={selectable.lang}
          dir={selectable.dir}
          data-testid={`${testId}-selectable`}
          className="reader-dialogue font-normal w-full min-w-0 max-w-full"
          style={{
            fontSize: `${settings.fontSize}px`,
            lineHeight: LINE_HEIGHT_VALUES[settings.lineHeight],
            letterSpacing: letterSpacingFor(settings, selectable.lang),
            fontFamily: getFontCssFamily(settings.fontFamily, selectable.lang),
            color: 'var(--reader-text)',
            userSelect: 'text',
          }}
        >
          {selectable.text}
        </p>
      )}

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
        {dialogueWords(words, settings, lang).map(({ content, style, isPunctuation, spaceAfter, word }, i) => {
          const spokenNow = !isPunctuation && spokenWordIndex === i;
          const spokenBefore = !isPunctuation && spokenWordIndex !== null && i < spokenWordIndex;
          const saved = !isPunctuation && word !== null && savedItemIds.has(makeIslandItemId('word', word.kana, language));
          return (
            <React.Fragment key={i}>
              {isPunctuation ? (
                <span style={style}>{content}</span>
              ) : (
                <button
                  type="button"
                  onClick={() => (word ? onInspectWord(word, line) : onInspectSentence(line))}
                  data-spoken-active={spokenNow ? 'true' : undefined}
                  className={`reader-word-btn rounded transition-colors duration-100 hover:underline underline-offset-4 decoration-2 cursor-pointer ${
                    word || spaceAfter ? 'px-0.5 -mx-0.5' : ''
                  }`}
                  style={{
                    marginInlineEnd: style.marginInlineEnd,
                    backgroundColor: spokenNow ? 'var(--reader-accent)' : undefined,
                    color: spokenNow ? 'var(--reader-accent-fg)' : style.color,
                    boxShadow: spokenNow ? '0 0 0 3px var(--reader-accent)' : undefined,
                    textDecorationLine: !spokenNow && (spokenBefore || saved) ? 'underline' : style.textDecorationLine,
                    textDecorationStyle: !spokenNow && !spokenBefore && saved ? 'dotted' : undefined,
                    textDecorationColor: !spokenNow && spokenBefore ? 'var(--reader-accent)' : undefined,
                    textUnderlineOffset: '6px',
                  }}
                >
                  {content}
                  {saved && <Bookmark className="inline-block w-3.5 h-3.5 ms-0.5 align-super opacity-80" aria-hidden="true" />}
                </button>
              )}
              {spaceAfter ? ' ' : ''}
            </React.Fragment>
          );
        })}
      </p>

      {kana && (
        <p lang="ja" data-testid={`${testId}-kana`} className="reader-dialogue font-medium"
          style={{ color: 'var(--reader-text-muted)', fontSize: settings.pronunciationSize, lineHeight: 1.5 }}>
          {kana}
        </p>
      )}

      {small?.text && (
        <p
          lang={small.lang}
          dir={textDirection(small.lang)}
          data-testid={`${testId}-romaji`}
          className="reader-dialogue font-medium tracking-wide"
          style={{
            color: 'var(--reader-text-muted)',
            fontSize: settings.pronunciationSize,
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
