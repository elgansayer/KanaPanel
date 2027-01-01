import { GoogleTranslationAttribution } from './GoogleTranslationAttribution';
import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpenText,
  Bookmark,
  BookmarkCheck,
  Eye,
  Flag,
  Loader2,
  LogIn,
  RefreshCw,
  Settings,
  Sparkles,
  Square,
  TriangleAlert,
  Turtle,
  Volume2,
} from 'lucide-react';
import type { DialogueEntry, ReaderSettings } from '../types/reader';
import { STORE_BUILD } from '../native/storeBuild';
import { inLatinLetters, readingDirection, usesLatinLetters } from '../utils/languages';
import { menuLanguageName } from '../i18n/languageNames';
import { usePinch } from '../utils/usePinch';
import {
  clampTranslationScale,
  getFontCssFamily,
  MAX_TRANSLATION_SCALE,
  MIN_TRANSLATION_SCALE,
  scalePx,
} from '../utils/readerState';
import { useMakers } from '../utils/makers';
import { makerLabel, usesKanaPanelVoices } from './MakerChoice';
import { ReportTranslation } from './ReportTranslation';
import { Sheet } from './Sheet';
import { DictionaryPackControl, DictionarySource } from './DictionaryDetails';
import { canUseDictionary, DICTIONARY_GLOSS_SEPARATOR, type DictionaryAttribution } from '../utils/dictionary';
import { InspectionStudyGuide, InspectionWordForms } from './InspectionStudyGuide';
import { t } from '../i18n/messages';
import type { StudyGuide } from '../utils/studyGuide';
import { Button, IconButton } from '../ui/components';
import './InspectionModal.css';

export interface InspectionTarget extends StudyGuide {
  kind: 'word' | 'sentence';
  kana: string;
  originalJp: string;
  romaji: string;
  /** Exact text to study, even if the translation suggests another way of writing the word. */
  studyText: string;
  dialogue?: DialogueEntry;
  translation: string;
  /** Language of the word or sentence. */
  lang: string;
  /** Language of the translation. */
  translationLang: string;
  seriesTitle: string;
  chapterTitle: string;
  sourceSeriesSlug?: string;
  sourceChapterId?: string;
  sourcePanelId?: string;
  sourcePageNumber?: number;
  sourceBubbleIndex?: number;
  googleTranslate?: boolean;
  dictionary?: DictionaryAttribution;
  translating?: boolean;
  translationError?: string;
  translationRequiresAuth?: boolean;
  retryContextAfterSignIn?: boolean;
  contextSentenceKana?: string;
  contextSentenceJp?: string;
  contextSentenceTranslation?: string;
}

interface InspectionModalProps {
  target: InspectionTarget | null;
  isSaved: boolean;
  uid: string | null;
  settings: ReaderSettings;
  speakingId: string | null;
  loadingSpeechId: string | null;
  speechNotice?: { message: string; requiresAuth?: boolean } | null;
  wordBoundaryEditor?: React.ReactNode;
  onSpeakText: (params: {
    id: string;
    kana: string;
    originalJp?: string;
    lang?: string;
    kind: 'word' | 'sentence';
    rateOverride?: number;
  }) => void;
  onRetryTranslation?: (target: InspectionTarget) => void;
  onSignIn?: () => void;
  onOpenOptions?: () => void;
  onChangeTranslationScale?: (nextScale: number) => void;
  onToggleSave: (target: InspectionTarget) => void;
  onClose: () => void;
}

export const InspectionModal: React.FC<InspectionModalProps> = ({
  target,
  isSaved,
  uid,
  settings,
  speakingId,
  loadingSpeechId,
  speechNotice,
  wordBoundaryEditor,
  onSpeakText,
  onRetryTranslation,
  onSignIn,
  onOpenOptions,
  onChangeTranslationScale,
  onToggleSave,
  onClose,
}) => {
  const makers = useMakers();
  const voiceName = usesKanaPanelVoices(makers) ? settings.ttsVoice : makerLabel('voice', makers);
  const [savedNote, setSavedNote] = useState('');
  const [englishAsked, setEnglishAsked] = useState(false);
  const [reporting, setReporting] = useState(false);
  useEffect(() => {
    setEnglishAsked(false);
    setReporting(false);
  }, [target?.kind, target?.kana, target?.lang]);

  useEffect(() => {
    if (!savedNote) return;
    const timer = window.setTimeout(() => setSavedNote(''), 2500);
    return () => window.clearTimeout(timer);
  }, [savedNote]);
  useEffect(() => setSavedNote(''), [target?.kind, target?.kana, speechNotice]);

  // The window opens on its Close button, so a screen reader must be told the word and its meaning. It
  // only speaks what changes after the window is there, so the text comes a moment later.
  const open = target !== null;
  const [spoken, setSpoken] = useState(false);
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => setSpoken(true), 300);
    return () => {
      window.clearTimeout(timer);
      setSpoken(false);
    };
  }, [open]);

  // Two fingers change the text size, as in Options
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const pinchedScaleRef = useRef<number | null>(null);
  usePinch(
    sheetRef,
    {
      onPinch: (factor) => {
        const scale = (pinchedScaleRef.current ?? settings.translationScale) * factor;
        pinchedScaleRef.current = Math.min(MAX_TRANSLATION_SCALE, Math.max(MIN_TRANSLATION_SCALE, scale));
        const next = clampTranslationScale(pinchedScaleRef.current);
        if (next !== settings.translationScale) onChangeTranslationScale?.(next);
      },
      onPinchEnd: () => {
        pinchedScaleRef.current = null;
      },
    },
    open
  );

  if (!target) return null;

  const scale = clampTranslationScale(settings.translationScale);
  const kanaSize = scalePx(target.kind === 'word' ? 34 : 26, scale, 18, 64);
  const kanjiSize = scalePx(18, scale, 14, 38);
  const romajiSize = scalePx(16, scale, 13, 34);
  const translationSize = scalePx(target.dictionary ? 17 : 21, scale, 16, 48);
  const statusSize = scalePx(17, scale, 14, 34);

  const isWord = target.kind === 'word';
  const showRomaji = isWord ? settings.wordRomaji : settings.sentenceRomaji;
  const showPronunciationGuide = isWord ? settings.wordPronunciationGuide : settings.sentencePronunciationGuide;
  const showIpa = isWord ? settings.wordIpa : settings.sentenceIpa;
  const showEnglish = englishAsked || (isWord ? settings.wordEnglish : settings.sentenceEnglish);

  const speechId = `inspect-${target.lang}-${target.kind}-${target.kana}`;
  // Google Play asks that whatever AI wrote can be reported inside the app, whoever's AI it was
  const canReport = STORE_BUILD && Boolean(target.translation) && showEnglish && !target.translating && !target.dictionary;
  const canTranslateAgain =
    Boolean(target.translation) && !target.translating && !target.dictionary && makers.translation !== 'kanapanel' && onRetryTranslation;

  const meaning = showEnglish && (!target.translating || target.dictionary) ? target.translation : '';

  const label = isWord ? t('Word translation') : t('Sentence translation');
  const excerpt = isWord ? (target.contextSentenceJp?.trim() || target.contextSentenceKana?.trim()) : undefined;
  const dictionaryAvailable = isWord && canUseDictionary(target.lang, target.translationLang);
  const canExplainInPanel = Boolean(meaning && excerpt && target.dictionary && onRetryTranslation);
  const contextualSignIn = target.translationRequiresAuth ? onSignIn : undefined;
  const ContextActionIcon = target.translating ? Loader2 : contextualSignIn ? LogIn : Sparkles;

  function listen({ id, kana, originalJp, kind, slow = false, context = false }: {
    id: string;
    kana: string;
    originalJp?: string;
    kind: InspectionTarget['kind'];
    slow?: boolean;
    context?: boolean;
  }) {
    const playing = speakingId === id;
    const loading = loadingSpeechId === id;
    const Icon = loading ? Loader2 : playing ? Square : slow ? Turtle : Volume2;
    const action = loading ? t('Loading the voice') : playing ? t('Stop') : t('Listen');
    const name = playing || loading || context ? action : slow ? t('Listen slowly') : t('Listen ({voice})', { voice: voiceName });
    const ButtonType = slow || context ? IconButton : Button;
    return (
      <ButtonType
        key={id}
        type="button"
        variant={playing || loading ? 'primary' : 'default'}
        className="inspection-control"
        data-testid={context ? 'inspect-context-listen-btn' : slow ? 'inspect-listen-slow-btn' : 'inspect-listen-btn'}
        aria-label={name}
        onClick={() =>
          onSpeakText({
            id, kana, originalJp, lang: target?.lang, kind,
            rateOverride: slow ? Math.min(settings.ttsRate, 1) * 0.75 : undefined,
          })
        }
      >
        <Icon className={loading ? 'animate-spin' : playing ? 'fill-current' : undefined} aria-hidden="true" />
        {!slow && !context && <span className="inspection-listen-label">{action}</span>}
      </ButtonType>
    );
  }

  return (
    <Sheet
      label={label}
      closeLabel={t('Close')}
      testId="inspection-window"
      panelRef={sheetRef}
      onClose={onClose}
      wide
      header={
        <>
          <div className="inspection-header">
            <BookOpenText aria-hidden="true" className="size-5 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base font-bold leading-tight">{label}</h2>
              <p className="text-sm leading-snug">{menuLanguageName(target.lang)}</p>
            </div>
          </div>
          {onOpenOptions && (
            <IconButton
              type="button"
              aria-label={t('Options')}
              onClick={onOpenOptions}
              className="inspection-control"
              data-testid="inspect-options-btn"
            >
              <Settings aria-hidden="true" />
            </IconButton>
          )}
        </>
      }
      footer={
        <div role="status" className="relative shrink-0">
          {savedNote && (
            <p data-testid="inspect-saved-note" className="inspection-saved-note">
              {savedNote}
            </p>
          )}
        </div>
      }
    >
      <p role="status" className="sr-only">
        {spoken && (
          <>
            <span lang={target.lang}>{target.kana}</span>. <span lang={target.translationLang}>{meaning}</span>
          </>
        )}
      </p>
      <InspectionStudyGuide
        key={JSON.stringify([target.kind, target.lang, target.translationLang, target.studyText, target.contextSentenceJp, makers])}
        target={target}
        showPronunciationGuide={showPronunciationGuide}
        showIpa={showIpa}
        showMeaning={showEnglish}
        size={romajiSize}
        stroke={settings.pronunciationStroke}
        uid={uid}
        onSignIn={onSignIn}
        contextSpeech={excerpt && listen({
          id: `${speechId}:context`,
          kana: target.contextSentenceKana || excerpt,
          originalJp: target.contextSentenceJp,
          kind: 'sentence',
          context: true,
        })}
        contextAction={canExplainInPanel && (
          <>
            <Button
              type="button"
              data-testid="inspect-explain-in-panel"
              className="inspection-control inspection-explain w-full"
              aria-busy={target.translating}
              aria-disabled={target.translating}
              onClick={target.translating ? undefined : contextualSignIn ?? (() => onRetryTranslation?.(target))}
            >
              <ContextActionIcon className={target.translating ? 'animate-spin' : undefined} aria-hidden="true" />
              {target.translating ? t('Translating...') : contextualSignIn ? t('Sign in with Google') : t('Explain in this panel')}
            </Button>
            {target.translationError && (
              <p role="status" data-testid="inspect-context-error" className="inspection-warning">
                <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />
                {t(target.translationError)}
              </p>
            )}
          </>
        )}
        renderMain={({ button, panel }) => (
          <>
            <div className="inspection-source">
              <div className="min-w-0 space-y-1">
                <h3
                  lang={target.lang}
                  dir={readingDirection(target.lang, target.kana)}
                  data-testid="inspect-kana"
                  className="reader-dialogue font-bold leading-tight"
                  style={{
                    fontFamily: getFontCssFamily(settings.fontFamily, target.lang),
                    fontSize: kanaSize,
                  }}
                >
                  {target.kana}
                </h3>
                {target.originalJp && target.originalJp !== target.kana && (
                  <p
                    lang={target.lang}
                    dir={readingDirection(target.lang, target.originalJp)}
                    data-testid="inspect-kanji"
                    className="reader-dialogue leading-snug text-(--reader-text-muted)"
                    style={{
                      fontFamily: getFontCssFamily(settings.fontFamily, target.lang),
                      fontSize: kanjiSize,
                    }}
                  >
                    {target.originalJp}
                  </p>
                )}
                {showRomaji && target.romaji && !usesLatinLetters(target.lang) && (
                  <p lang={inLatinLetters(target.lang)} dir="ltr" data-testid="inspect-romaji"
                    className="reader-dialogue leading-snug text-(--reader-text-muted)" style={{ fontSize: romajiSize }}
                  >
                    {target.romaji}
                  </p>
                )}
              </div>
              {isWord && (
                <InspectionWordForms
                  lang={target.lang}
                  tagLanguage={target.lang}
                  dictionaryForm={target.dictionaryForm}
                  partOfSpeech={target.partOfSpeech}
                  size={romajiSize}
                />
              )}
            </div>
            <div data-testid="inspection-actions" className="inspection-actions">
              {[false, true].map((slow) => listen({
                id: slow ? `${speechId}:slow` : speechId,
                kana: target.kana,
                originalJp: target.studyText,
                kind: target.kind,
                slow,
              }))}
              {button}
              {canTranslateAgain && (
                <IconButton
                  type="button"
                  data-testid="inspect-translate-again"
                  aria-label={t('Translate again ({maker})', { maker: makerLabel('translation', makers) })}
                  onClick={() => {
                    setEnglishAsked(true);
                    onRetryTranslation(target);
                  }}
                  className="inspection-control"
                >
                  <RefreshCw aria-hidden="true" />
                </IconButton>
              )}
              {canReport && (
                <IconButton
                  type="button"
                  data-testid="inspect-report"
                  aria-label={t('Report this translation')}
                  aria-expanded={reporting}
                  onClick={() => setReporting(!reporting)}
                  className="inspection-control"
                >
                  <Flag aria-hidden="true" />
                </IconButton>
              )}
              <Button
                type="button"
                variant={isSaved ? 'default' : 'primary'}
                data-testid="inspect-save-btn"
                onClick={() => {
                  onToggleSave(target);
                  setSavedNote(isSaved ? t('Removed from island') : t('Saved to island'));
                }}
                className="inspection-control ms-auto"
              >
                {isSaved ? <BookmarkCheck aria-hidden="true" /> : <Bookmark aria-hidden="true" />}
                {isSaved ? t('Saved') : t('Save')}
              </Button>
            </div>
            {panel}
            {speechNotice && (
              <div role="status" data-testid="inspect-speech-notice" className="inspection-card inspection-status">
                <p>{t(speechNotice.message)}</p>
                {speechNotice.requiresAuth && onSignIn && (
                  <Button variant="primary" type="button" data-testid="inspect-speech-signin-btn" onClick={onSignIn}>
                    <LogIn aria-hidden="true" />
                    {t('Sign in with Google')}
                  </Button>
                )}
              </div>
            )}
            {reporting && canReport && (
              <ReportTranslation
                uid={uid}
                report={{
                  kana: target.kana,
                  original: target.originalJp,
                  translation: target.translation,
                  maker: makers.translation,
                }}
                onSignIn={onSignIn}
                onDone={(note) => {
                  setReporting(false);
                  setSavedNote(note);
                }}
              />
            )}
            <InspectionMeaning
              target={target}
              showMeaning={showEnglish}
              size={translationSize}
              statusSize={statusSize}
              onShowMeaning={() => setEnglishAsked(true)}
              onSignIn={onSignIn}
              onRetry={onRetryTranslation && (() => onRetryTranslation(target))}
            />
          </>
        )}
      />
      <div className="inspection-utilities">
        {wordBoundaryEditor}
        {dictionaryAvailable && (
          <DictionaryPackControl
            key={JSON.stringify([target.lang, target.translationLang])}
            source={target.lang}
            target={target.translationLang}
            signedIn={Boolean(uid)}
          />
        )}
        {!canExplainInPanel && target.translation && !target.translating && target.translationError && (
          <p role="status" className="inspection-warning">
            <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />
            {t(target.translationError)}
          </p>
        )}
      </div>
    </Sheet>
  );
};

function InspectionMeaning({ target, showMeaning, size, statusSize, onShowMeaning, onSignIn, onRetry }: {
  target: InspectionTarget;
  showMeaning: boolean;
  size: number;
  statusSize: number;
  onShowMeaning: () => void;
  onSignIn?: () => void;
  onRetry?: () => void;
}) {
  if (target.translating && !target.dictionary) {
    return (
      <div role="status" data-testid="inspect-translation-loading" className="inspection-card inspection-status" style={{ fontSize: statusSize }}>
        <span className="flex items-center gap-2">
          <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" />
          {t('Translating...')}
        </span>
      </div>
    );
  }

  if (target.translation && !showMeaning) {
    return (
      <Button type="button" data-testid="inspect-show-english" onClick={onShowMeaning} className="inspection-control">
        <Eye aria-hidden="true" />
        {menuLanguageName(target.translationLang)}
      </Button>
    );
  }

  if (target.translation) {
    const senses = target.dictionary ? target.translation.split(DICTIONARY_GLOSS_SEPARATOR) : [];
    return (
      <section className="inspection-card space-y-2">
        <h3 className="inspection-section-title">{menuLanguageName(target.translationLang)}</h3>
        {senses.length > 1 ? (
          <ol data-testid="inspect-translation" className="inspection-senses" lang={target.translationLang}
            dir={readingDirection(target.translationLang, target.translation)} style={{ fontSize: size }}
          >
            {senses.map((sense, index) => (
              <li key={index}><bdi dir={readingDirection(target.translationLang, sense)}>{sense}</bdi></li>
            ))}
          </ol>
        ) : (
          <p
            lang={target.translationLang}
            dir={readingDirection(target.translationLang, target.translation)}
            data-testid="inspect-translation"
            className="reader-dialogue font-semibold leading-snug"
            style={{ fontSize: size }}
          >
            {target.translation}
          </p>
        )}
        {target.dictionary && <DictionarySource attribution={target.dictionary} />}
        {target.googleTranslate && <GoogleTranslationAttribution />}
      </section>
    );
  }

  if (target.translationRequiresAuth) {
    return (
      <div role="status" data-testid="inspect-auth-required" className="inspection-card inspection-status">
        <p style={{ fontSize: statusSize }}>
          {(target.translationError && t(target.translationError)) || t('Sign in with Google to translate uncached words.')}
        </p>
        {onSignIn && (
          <Button variant="primary" type="button" data-testid="inspect-signin-btn" onClick={onSignIn}>
            <LogIn aria-hidden="true" />
            {t('Sign in with Google')}
          </Button>
        )}
      </div>
    );
  }

  if (target.translationError) {
    return (
      <div role="status" className="inspection-card inspection-status">
        <p style={{ fontSize: statusSize }}>{t(target.translationError)}</p>
        {onRetry && (
          <Button type="button" onClick={onRetry} className="inspection-control">
            <RefreshCw aria-hidden="true" />
            {t('Retry')}
          </Button>
        )}
      </div>
    );
  }

  return null;
}
