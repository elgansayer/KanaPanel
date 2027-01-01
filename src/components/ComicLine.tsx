import React, { useEffect, useId, useRef, useState } from 'react';
import { Bookmark, Languages, Loader2 } from 'lucide-react';
import type { DialogueEntry, ReaderSettings } from '../types/reader';
import { alternateLineText, lineLanguage, lineText, lineTranslation, lineWordBoundaryParts, rubyReading, selectableLine, shownLine, shownTranslation, type ShownWord, type LineWord } from '../utils/comicLine';
import { hasPronunciationGuide } from '../utils/pronunciation';
import { JAPANESE, isReadersLanguage, textDirection } from '../utils/languages';
import { t } from '../i18n/messages';
import { WORD_TYPES, wordTypeColour, wordTypeOf } from '../utils/wordTypes';
import { GoogleTranslationAttribution } from './GoogleTranslationAttribution';
import { PronunciationGuide } from './PronunciationGuide';
import {
  getFontCssFamily,
  letterSpacingFor,
  LINE_HEIGHT_VALUES,
  makeIslandItemId,
  translationPx,
} from '../utils/readerState';

const WORD_COLOURS = [
  'var(--reader-word-alt)',
  'var(--reader-word-pink)',
  'var(--reader-word-green)',
  'var(--reader-word-orange)',
  'var(--reader-word-purple)',
];

/** Keep visual changes inside the original tap targets, with punctuation still counted by speech. */
export function dialogueWords(words: ShownWord[], settings: ReaderSettings, lang: string) {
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
      <>{ruby.before}<ruby>{ruby.base}<rt style={{ fontSize: settings.pronunciationSize, letterSpacing: 'normal' }}>{ruby.sound}</rt></ruby>{ruby.after}</>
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

export function belowKana(line: DialogueEntry, settings: ReaderSettings, lang: string) {
  if (settings.kanaReading !== 'below' || lineLanguage(line) !== JAPANESE) return null;
  // Avoid repeating kana already shown as the main line or as the original under rōmaji.
  if (!settings.showOriginalJp && (lang === JAPANESE || settings.showRomaji)) return null;
  return lineText(line, { showOriginalJp: false });
}

export function IpaTranscription({ lang, ipa, size, testId }: { lang: string; ipa: string; size: number; testId: string }) {
  return (
    <p data-testid={testId} className="break-words" style={{ color: 'var(--reader-text-muted)', fontSize: size }}>
      <span className="sr-only">{t('International Phonetic Alphabet (IPA)')} </span>
      <bdi lang={`${lang}-fonipa`} dir="ltr">/{ipa.replace(/^\/+|\/+$/g, '')}/</bdi>
    </p>
  );
}

/** The comic's word boundaries keep the charts for individual words separate. */
export function LinePronunciationGuides({ line, size, stroke }: { line: DialogueEntry; size: number; stroke: number }) {
  const lang = lineLanguage(line);
  if (!hasPronunciationGuide(lang)) return null;
  return (
    <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
      {lineWordBoundaryParts(line).map(({ word, text, start, isPunctuation }) => !isPunctuation && word && (
        <PronunciationGuide key={start} lang={lang} text={text}
          reading={lang === JAPANESE ? word.kana : undefined} romanization={word.romaji}
          ipa={word.pronunciation} size={size} stroke={stroke} compact />
      ))}
    </div>
  );
}

export function ComicLineAids({ line, lang, settings, testId }: {
  line: DialogueEntry;
  lang: string;
  settings: ReaderSettings;
  testId: string;
}) {
  const language = lineLanguage(line);
  const alternate = settings.showRomaji && alternateLineText(line, lang, settings);
  const kana = belowKana(line, settings, lang);
  const textStyle = { color: 'var(--reader-text-muted)', fontSize: settings.pronunciationSize, lineHeight: 1.5 };
  return (
    <>
      {kana && (
        <p lang="ja" data-testid={`${testId}-kana`} className="reader-dialogue font-medium" style={textStyle}>
          {kana}
        </p>
      )}
      {alternate && alternate.text && (
        <p lang={alternate.lang} dir={textDirection(alternate.lang)} data-testid={`${testId}-romaji`}
          className="reader-dialogue font-medium tracking-wide" style={textStyle}>
          {alternate.text}
        </p>
      )}
      {settings.showPronunciationGuide && (
        <LinePronunciationGuides line={line} size={settings.pronunciationSize} stroke={settings.pronunciationStroke} />
      )}
      {settings.showIpa && line.pronunciation && (
        <IpaTranscription lang={language} ipa={line.pronunciation} size={settings.pronunciationSize} testId={`${testId}-ipa`} />
      )}
    </>
  );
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
  onRevealTranslation?: (line: DialogueEntry) => Promise<void>;
  onTranslationVisibilityChange?: (visible: boolean) => void;
}

/** One line of a comic with words to tap, with optional reading aids and translation underneath. */
export const ComicLine: React.FC<ComicLineProps> = ({
  line,
  settings,
  savedItemIds,
  spokenWordIndex,
  testId,
  onInspectWord,
  onInspectSentence,
  onRevealTranslation,
  onTranslationVisibilityChange,
}) => {
  const translationId = useId();
  const [visibilityOverride, setVisibilityOverride] = useState<boolean | null>(null);
  const [translating, setTranslating] = useState(false);
  const [translationError, setTranslationError] = useState('');
  const language = lineLanguage(line);
  const { words, lang } = shownLine(line, settings);
  const revealedTranslation = lineTranslation(line, settings.readerLanguage);
  const translation = visibilityOverride === false
    ? null
    : visibilityOverride === true
      ? (revealedTranslation ? { text: revealedTranslation, lang: settings.readerLanguage } : null)
      : settings.showTranslation ? shownTranslation(line, settings.readerLanguage) : null;
  const translationVisible = Boolean(translation);
  const visibilityChangeRef = useRef(onTranslationVisibilityChange);
  visibilityChangeRef.current = onTranslationVisibilityChange;
  useEffect(() => {
    visibilityChangeRef.current?.(translationVisible);
  }, [translationVisible]);
  const canReveal = Boolean(onRevealTranslation) && !isReadersLanguage(language, settings.readerLanguage);
  const selectable = settings.selectableText ? selectableLine(line) : null;

  const toggleTranslation = async () => {
    if (translating) return;
    if (translationVisible) {
      setVisibilityOverride(false);
      return;
    }
    if (!revealedTranslation) {
      setTranslating(true);
      try {
        await onRevealTranslation?.(line);
      } catch {
        setTranslationError(t('Translation unavailable right now.'));
        setTranslating(false);
        return;
      }
      setTranslating(false);
    }
    setTranslationError('');
    setVisibilityOverride(true);
  };

  return (
    <>
      {selectable && (
        <p
          lang={selectable.lang}
          dir={selectable.dir}
          data-testid={`${testId}-selectable`}
          className="reader-dialogue w-full min-w-0 max-w-full"
          style={{
            fontSize: `${settings.fontSize}px`,
            fontWeight: settings.fontWeight,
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
        className="reader-dialogue w-full min-w-0 max-w-full"
        style={{
          fontSize: `${settings.fontSize}px`,
          fontWeight: settings.fontWeight,
          lineHeight: LINE_HEIGHT_VALUES[settings.lineHeight],
          letterSpacing: letterSpacingFor(settings, lang),
          fontFamily: getFontCssFamily(settings.fontFamily, lang),
          color: 'var(--reader-text)',
        }}
      >
        {dialogueWords(words, settings, lang).map(({ content, style, isPunctuation, spaceAfter, type, word }, i) => {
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
                  aria-description={type ? t(WORD_TYPES[type].label) : undefined}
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

      <ComicLineAids line={line} lang={lang} settings={settings} testId={testId} />

      <div id={translationId} hidden={!translation} aria-live="polite">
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
        {translation && line.google_translated_languages?.some((language) => isReadersLanguage(language, translation.lang)) && (
          <GoogleTranslationAttribution />
        )}
      </div>

      {canReveal && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-expanded={translationVisible}
            aria-controls={translationId}
            aria-disabled={translating}
            aria-busy={translating}
            aria-label={translationVisible ? t('Hide translation') : t('Reveal translation')}
            onClick={() => void toggleTranslation()}
            data-testid={`${testId}-reveal-translation`}
            className="min-h-[44px] px-3 rounded-lg border inline-flex items-center gap-2 text-sm font-semibold"
            style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)', color: 'var(--reader-text)' }}
          >
            {translating ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Languages className="w-4 h-4" aria-hidden="true" />}
            {translationVisible ? t('Hide translation') : translating ? t('Loading translation') : t('Reveal translation')}
          </button>
          {translationError && (
            <span role="alert" className="text-sm" style={{ color: 'var(--reader-text-muted)' }}>
              {translationError}
            </span>
          )}
        </div>
      )}
    </>
  );
};
