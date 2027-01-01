import React, { useState } from 'react';
import { Bookmark, EyeOff, Loader2 } from 'lucide-react';
import type { DialogueEntry, ReaderSettings } from '../types/reader';
import { alternateLineText, belowKana, lineLanguage, lineWordBoundaryParts, needsTranslation, selectableLine, shownLine, shownTranslation, type LineWord } from '../utils/comicLine';
import { MakerError } from '../utils/makerClient';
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
import { transcriptKey } from '../utils/chapterTranscript';
import { useReaderTranslationVisibility } from './ReaderTranslationVisibility';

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
}: ComicLineProps & { showAids?: boolean }) {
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

export function ComicLineTranslation({ text, lang, settings, testId, as: Text = 'p' }: {
  text: string;
  lang: string;
  settings: ReaderSettings;
  testId: string;
  as?: 'p' | 'span';
}) {
  return (
    <Text
      lang={lang}
      dir={readingDirection(lang, text)}
      data-testid={`${testId}-translation`}
      className="reader-dialogue font-semibold"
      style={{ color: 'var(--reader-text)', fontSize: `calc(${translationPx(settings)}px * var(--app-translation-scale, 1))`, lineHeight: `calc(1.55 * var(--app-line-spacing, 1))` }}
    >
      {text}
    </Text>
  );
}

interface ReaderComicLineProps extends ComicLineProps {
  panelId: string;
  lineIndex: number;
  onRevealTranslation: (line: DialogueEntry) => Promise<boolean>;
}

/** One line of a comic with words to tap, with optional reading aids and translation underneath. */
export function ComicLine({ panelId, lineIndex, onRevealTranslation, ...textProps }: ReaderComicLineProps) {
  const { line, settings, testId } = textProps;
  return (
    <>
      <ComicLineText {...textProps} />
      {settings.showTranslation && !isReadersLanguage(lineLanguage(line), settings.readerLanguage) && (
        <ReaderLineTranslation
          key={settings.readerLanguage}
          line={line}
          settings={settings}
          testId={testId}
          lineKey={transcriptKey(panelId, lineIndex)}
          onRevealTranslation={onRevealTranslation}
        />
      )}
    </>
  );
}

function ReaderLineTranslation({ line, settings, testId, lineKey, onRevealTranslation }: {
  line: DialogueEntry;
  settings: ReaderSettings;
  testId: string;
  lineKey: string;
  onRevealTranslation: (line: DialogueEntry) => Promise<boolean>;
}) {
  const { revealedKeys, setRevealed } = useReaderTranslationVisibility();
  const [translating, setTranslating] = useState(false);
  const [translationError, setTranslationError] = useState('');
  const canToggle = settings.hideTranslationUntilTapped;
  const visible = !canToggle || revealedKeys.has(lineKey);
  const available = shownTranslation(line, settings.readerLanguage);
  const translation = visible ? available : null;
  const attributed = translation && line.google_translated_languages?.some((language) => isReadersLanguage(language, translation.lang));

  const toggleTranslation = async () => {
    if (translating) return;
    if (visible) {
      setRevealed(lineKey, false);
      return;
    }
    setTranslationError('');
    if (needsTranslation(line, settings.readerLanguage)) {
      setTranslating(true);
      try {
        if (!(await onRevealTranslation(line))) return;
      } catch (error) {
        if (!available) {
          setTranslationError(error instanceof MakerError ? error.message : 'Translation unavailable right now.');
          return;
        }
      } finally {
        setTranslating(false);
      }
    }
    setRevealed(lineKey, true);
  };

  return (
    <>
      {canToggle ? (
        <Button
          variant="unstyled"
          aria-expanded={visible}
          aria-busy={translating}
          aria-label={visible ? undefined : translating ? t('Loading translation') : t('Reveal translation')}
          onPress={() => void toggleTranslation()}
          data-testid={`${testId}-translation-toggle`}
          className="min-h-[var(--ui-control-min-size)] max-w-full rounded inline-flex items-center gap-2 text-start underline-offset-4"
          style={{ color: 'var(--reader-text)' }}
        >
          {translation ? (
            <span className="underline decoration-dotted">
              <ComicLineTranslation as="span" text={translation.text} lang={translation.lang} settings={settings} testId={testId} />
              <span className="sr-only"> {t('Hide translation')}</span>
            </span>
          ) : (
            <>
              {translating ? <Loader2 className="size-5 shrink-0 animate-spin" aria-hidden="true" /> : <EyeOff className="size-5 shrink-0" aria-hidden="true" />}
              <span className="text-sm font-semibold">{translating ? t('Loading translation') : t('Reveal translation')}</span>
            </>
          )}
        </Button>
      ) : translation && <ComicLineTranslation text={translation.text} lang={translation.lang} settings={settings} testId={testId} />}
      {attributed && <GoogleTranslationAttribution />}
      {canToggle && translationError && (
        <span role="alert" className="block text-sm" style={{ color: 'var(--reader-text-muted)' }}>
          {t(translationError)}
        </span>
      )}
    </>
  );
}
