import React, { useEffect, useId, useRef, useState } from 'react';
import { Bookmark, Languages, Loader2 } from 'lucide-react';
import type { DialogueEntry, ReaderSettings } from '../types/reader';
import { alternateLineText, belowKana, lineLanguage, lineTranslation, lineWordBoundaryParts, selectableLine, shownLine, shownTranslation, type LineWord } from '../utils/comicLine';
import { hasPronunciationGuide } from '../utils/pronunciation';
import { JAPANESE, isReadersLanguage, readingDirection } from '../utils/languages';
import { t } from '../i18n/messages';
import { WORD_TYPES } from '../utils/wordTypes';
import { GoogleTranslationAttribution } from './GoogleTranslationAttribution';
import { PronunciationGuide } from './PronunciationGuide';
import { ReadingText } from './ReadingText';
import { dialogueWords } from './dialogueWords';
import {
  makeIslandItemId,
  translationPx,
} from '../utils/readerState';
import { Button } from '../ui/components';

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
  const textStyle = { color: 'var(--reader-text-muted)', fontSize: `calc(${settings.pronunciationSize}px * var(--app-furigana-scale, 1))`, lineHeight: 1.5 };
  return (
    <>
      {kana && (
        <p lang="ja" data-testid={`${testId}-kana`} className="reader-dialogue font-medium" style={textStyle}>
          {kana}
        </p>
      )}
      {alternate && alternate.text && (
        <p lang={alternate.lang} dir={readingDirection(alternate.lang, alternate.text)} data-testid={`${testId}-romaji`}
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

/** The selectable copy and tappable words, shared by the reader and saved study cards. */
export function ComicLineText({
  line,
  settings,
  savedItemIds,
  spokenWordIndex,
  testId,
  onInspectWord,
  onInspectSentence,
  showAids = true,
}: Omit<ComicLineProps, 'onRevealTranslation' | 'onTranslationVisibilityChange'> & { showAids?: boolean }) {
  const language = lineLanguage(line);
  const { words, lang } = shownLine(line, settings);
  const selectable = settings.selectableText ? selectableLine(line) : null;
  return (
    <>
      {selectable && (
        <ReadingText
          lang={selectable.lang}
          settings={settings}
          data-testid={`${testId}-selectable`}
          className="w-full min-w-0"
          style={{ userSelect: 'text' }}
        >
          {selectable.text}
        </ReadingText>
      )}

      <ReadingText
        lang={lang}
        directionText={words.map((word) => word.text).join('')}
        settings={settings}
        data-testid={`${testId}-text`}
        className="w-full min-w-0"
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
      </ReadingText>
      {showAids && <ComicLineAids line={line} lang={lang} settings={settings} testId={testId} />}
    </>
  );
}

export function ComicLineTranslation({ text, lang, settings, testId }: {
  text: string;
  lang: string;
  settings: ReaderSettings;
  testId: string;
}) {
  return (
    <p
      lang={lang}
      dir={readingDirection(lang, text)}
      data-testid={`${testId}-translation`}
      className="reader-dialogue font-semibold"
      style={{ color: 'var(--reader-text)', fontSize: `calc(${translationPx(settings)}px * var(--app-translation-scale, 1))`, lineHeight: `calc(1.55 * var(--app-line-spacing, 1))` }}
    >
      {text}
    </p>
  );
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
      <ComicLineText
        line={line}
        settings={settings}
        savedItemIds={savedItemIds}
        spokenWordIndex={spokenWordIndex}
        testId={testId}
        onInspectWord={onInspectWord}
        onInspectSentence={onInspectSentence}
      />

      <div id={translationId} hidden={!translation} aria-live="polite">
        {translation && (
          <ComicLineTranslation text={translation.text} lang={translation.lang} settings={settings} testId={testId} />
        )}
        {translation && line.google_translated_languages?.some((language) => isReadersLanguage(language, translation.lang)) && (
          <GoogleTranslationAttribution />
        )}
      </div>

      {canReveal && (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="unstyled"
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
          </Button>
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
