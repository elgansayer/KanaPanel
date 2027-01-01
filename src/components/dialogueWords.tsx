import type { ReaderSettings } from '../types/reader';
import { rubyReading, type ShownWord } from '../utils/comicLine';
import { JAPANESE } from '../utils/languages';
import { wordTypeColour, wordTypeOf } from '../utils/wordTypes';

const WORD_COLOURS = [
  'var(--reader-word-alt)',
  'var(--reader-word-pink)',
  'var(--reader-word-green)',
  'var(--reader-word-orange)',
  'var(--reader-word-purple)',
];

/** Keep visual changes inside the original tap targets, with punctuation still counted by speech. */
export function dialogueWords(words: ShownWord[], settings: Pick<ReaderSettings, 'wordSpacing' | 'wordBoundaries' | 'wordTypeColours' | 'kanaReading' | 'pronunciationSize'>, lang: string) {
  let count = 0;
  let colourIndex = 0;
  const gap = settings.wordSpacing === 'wide' ? 0.5 : settings.wordSpacing === 'small' ? 0.2 : 0;
  return words.map(({ text, word, isPunctuation, spaceAfter }, i) => {
    const known = !isPunctuation && word !== null;
    const type = known && settings.wordBoundaries === 'type' ? wordTypeOf(word) : undefined;
    const alternate = known && count % 2 === 1 && settings.wordBoundaries === 'alternate';
    let color = alternate ? WORD_COLOURS[0] : undefined;
    if (!isPunctuation && settings.wordBoundaries === 'colour') {
      color = WORD_COLOURS[colourIndex++ % WORD_COLOURS.length];
    }
    if (type) color = wordTypeColour(type, settings.wordTypeColours);
    if (known) count++;
    const next = words[i + 1];
    // Keep a comma against its word. If a space follows it, widen that gap instead.
    const spaced = gap && next?.word && !next.isPunctuation && (known || (isPunctuation && spaceAfter && count > 0));
    const ruby = known && lang === JAPANESE && settings.kanaReading === 'above' && rubyReading(text, word.kana);
    const content = ruby ? (
      <>{ruby.before}<ruby>{ruby.base}<rt style={{ fontSize: `calc(${settings.pronunciationSize}px * var(--app-furigana-scale, 1))`, letterSpacing: 'normal' }}>{ruby.sound}</rt></ruby>{ruby.after}</>
    ) : text;
    return {
      content, word, isPunctuation, spaceAfter, type,
      style: {
        color,
        textDecorationLine: known && settings.wordBoundaries === 'underline' ? 'underline' : undefined,
        marginInlineEnd: spaced ? `${gap}em` : undefined,
      },
    };
  });
}
