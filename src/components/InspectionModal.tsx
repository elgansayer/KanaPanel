import { GoogleTranslationAttribution } from './GoogleTranslationAttribution';
import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  Eye,
  Flag,
  Loader2,
  LogIn,
  RefreshCw,
  Square,
  Turtle,
  Volume2,
} from 'lucide-react';
import type { DialogueEntry, ReaderSettings } from '../types/reader';
import { STORE_BUILD } from '../native/storeBuild';
import { readingDirection } from '../utils/languages';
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
import { canUseDictionary, type DictionaryAttribution } from '../utils/dictionary';
import { InspectionStudyGuide } from './InspectionStudyGuide';
import { t } from '../i18n/messages';
import type { StudyGuide } from '../utils/studyGuide';
import { Button, IconButton } from '../ui/components';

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
  const kanaSize = scalePx(target.kind === 'word' ? 28 : 22, scale, 18, 56);
  const kanjiSize = scalePx(18, scale, 14, 38);
  const romajiSize = scalePx(16, scale, 13, 34);
  const translationSize = scalePx(22, scale, 16, 48);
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

  const meaning = showEnglish && !target.translating ? target.translation : '';

  const iconButton = 'min-h-[52px] min-w-[52px] rounded-xl border flex items-center justify-center shrink-0';
  const plain = {
    borderColor: 'var(--reader-border)',
    backgroundColor: 'var(--reader-surface)',
    color: 'var(--reader-text)',
  };
  const accent = {
    borderColor: 'var(--reader-accent)',
    backgroundColor: 'var(--reader-accent)',
    color: 'var(--reader-accent-fg)',
  };

  return (
    <Sheet
      label={target.kind === 'word' ? t('Word translation') : t('Sentence translation')}
      closeLabel={t('Close')}
      testId="inspection-window"
      panelRef={sheetRef}
      onClose={onClose}
      footer={
        <div className="relative shrink-0 border-t px-4 py-2 space-y-2" style={{ borderColor: 'var(--reader-border)' }}>
          <div role="status" className="absolute bottom-full inset-x-4 mb-2 flex justify-center pointer-events-none">
            {savedNote && (
              <p data-testid="inspect-saved-note" className="px-4 py-2.5 rounded-xl text-base font-bold shadow-lg" style={accent}>
                {savedNote}
              </p>
            )}
          </div>
          {speechNotice && (
            <div
              role="status"
              data-testid="inspect-speech-notice"
              className="rounded-xl border p-3 flex flex-wrap items-center justify-between gap-2.5"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-bg)',
              }}
            >
              <p className="text-xs sm:text-sm font-semibold leading-snug">
                {t(speechNotice.message)}
              </p>
              {speechNotice.requiresAuth && onSignIn && (
                <Button variant="unstyled"
                  type="button"
                  data-testid="inspect-speech-signin-btn"
                  onClick={onSignIn}
                  className="min-h-[40px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
                  style={{
                    backgroundColor: 'var(--reader-accent)',
                    color: 'var(--reader-accent-fg)',
                  }}
                >
                  <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('Sign in with Google')}</span>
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
          <div data-testid="inspection-actions" className="flex flex-wrap items-center gap-2">
            {[false, true].map((slow) => {
              const id = slow ? `${speechId}:slow` : speechId;
              const playing = speakingId === id;
              const loading = loadingSpeechId === id;
              const label = slow ? t('Listen slowly') : t('Listen ({voice})', { voice: voiceName });
              const Icon = loading ? Loader2 : playing ? Square : slow ? Turtle : Volume2;
              return (
                <IconButton variant="unstyled"
                  key={id}
                  type="button"
                  data-testid={slow ? 'inspect-listen-slow-btn' : 'inspect-listen-btn'}
                  aria-label={loading ? t('Loading the voice') : playing ? t('Stop') : label}
                  onClick={() =>
                    onSpeakText({
                      id,
                      kana: target.kana,
                      originalJp: target.studyText,
                      lang: target.lang,
                      kind: target.kind,
                      rateOverride: slow ? Math.min(settings.ttsRate, 1) * 0.75 : undefined,
                    })
                  }
                  className={iconButton}
                  style={playing || loading ? accent : plain}
                >
                  <Icon className={`w-6 h-6 ${loading ? 'animate-spin' : playing ? 'fill-current' : ''}`} aria-hidden="true" />
                </IconButton>
              );
            })}
            {canTranslateAgain && (
              <IconButton variant="unstyled"
                type="button"
                data-testid="inspect-translate-again"
                aria-label={t('Translate again ({maker})', { maker: makerLabel('translation', makers) })}
                onClick={() => {
                  setEnglishAsked(true);
                  onRetryTranslation(target);
                }}
                className={iconButton}
                style={plain}
              >
                <RefreshCw className="w-6 h-6" aria-hidden="true" />
              </IconButton>
            )}
            {canReport && (
              <IconButton variant="unstyled"
                type="button"
                data-testid="inspect-report"
                aria-label={t('Report this translation')}
                aria-expanded={reporting}
                onClick={() => setReporting(!reporting)}
                className={iconButton}
                style={plain}
              >
                <Flag className="w-6 h-6" aria-hidden="true" />
              </IconButton>
            )}
            <Button variant="unstyled"
              type="button"
              data-testid="inspect-save-btn"
              onClick={() => {
                onToggleSave(target);
                setSavedNote(isSaved ? t('Removed from island') : t('Saved to island'));
              }}
              className="ms-auto min-h-[52px] px-4 rounded-xl border text-base font-bold inline-flex items-center gap-2"
              style={isSaved ? plain : accent}
            >
              {isSaved ? (
                <BookmarkCheck className="w-6 h-6 shrink-0" aria-hidden="true" />
              ) : (
                <Bookmark className="w-6 h-6 shrink-0" aria-hidden="true" />
              )}
              {isSaved ? t('Saved') : t('Save')}
            </Button>
          </div>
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
      <div className="space-y-1.5">
        <p
          lang={target.lang}
          dir={readingDirection(target.lang, target.kana)}
          data-testid="inspect-kana"
          className="reader-dialogue font-bold leading-snug"
          style={{
            fontFamily: getFontCssFamily(settings.fontFamily, target.lang),
            fontSize: `${kanaSize}px`,
          }}
        >
          {target.kana}
        </p>
        {target.originalJp && target.originalJp !== target.kana && (
          <p
            lang={target.lang}
            dir={readingDirection(target.lang, target.originalJp)}
            data-testid="inspect-kanji"
            className="reader-dialogue font-semibold leading-snug"
            style={{
              color: 'var(--reader-text-muted)',
              fontFamily: getFontCssFamily(settings.fontFamily, target.lang),
              fontSize: `${kanjiSize}px`,
            }}
          >
            {target.originalJp}
          </p>
        )}
      </div>
      <div>
        {target.translating ? (
          <div
            role="status"
            data-testid="inspect-translation-loading"
            className="flex items-center gap-2 py-1 font-semibold"
            style={{
              color: 'var(--reader-text-muted)',
              fontSize: `${statusSize}px`,
            }}
          >
            <Loader2 className="w-4 h-4 shrink-0 animate-spin" aria-hidden="true" />
            <span>{t('Translating...')}</span>
          </div>
        ) : target.translation && !showEnglish ? (
          <Button variant="unstyled"
            type="button"
            data-testid="inspect-show-english"
            onClick={() => setEnglishAsked(true)}
            className="min-h-[52px] px-4 rounded-xl border text-base font-bold inline-flex items-center gap-2"
            style={plain}
          >
            <Eye className="w-6 h-6 shrink-0" aria-hidden="true" />
            {menuLanguageName(target.translationLang)}
          </Button>
        ) : target.translation ? (
          <>
            <p
              lang={target.translationLang}
              dir={readingDirection(target.translationLang, target.translation)}
              data-testid="inspect-translation"
              className="reader-dialogue font-bold leading-snug"
              style={{ fontSize: `${translationSize}px` }}
            >
              {target.translation}
            </p>
            {target.dictionary && (
              <div className="space-y-2 pt-2">
                <DictionarySource attribution={target.dictionary} />
                {onRetryTranslation && (
                  <Button variant="unstyled"
                    type="button"
                    className="min-h-[44px] rounded-xl border px-3 text-sm font-semibold text-start"
                    style={plain}
                    onClick={() => onRetryTranslation(target)}
                  >
                    {t('Explain in this panel')}
                  </Button>
                )}
              </div>
            )}
            {target.googleTranslate && <GoogleTranslationAttribution />}
          </>
        ) : target.translationRequiresAuth ? (
          <div
            role="status"
            data-testid="inspect-auth-required"
            className="rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            style={{
              borderColor: 'var(--reader-border)',
              backgroundColor: 'var(--reader-surface)',
            }}
          >
            <p
              className="font-semibold leading-snug"
              style={{ fontSize: `${statusSize}px` }}
            >
              {(target.translationError && t(target.translationError)) || t('Sign in with Google to translate uncached words.')}
            </p>
            {onSignIn && (
              <Button variant="unstyled"
                type="button"
                data-testid="inspect-signin-btn"
                onClick={onSignIn}
                className="min-h-[44px] px-4 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 shrink-0"
                style={{
                  backgroundColor: 'var(--reader-accent)',
                  color: 'var(--reader-accent-fg)',
                }}
              >
                <LogIn className="w-4 h-4" aria-hidden="true" />
                <span>{t('Sign in with Google')}</span>
              </Button>
            )}
          </div>
        ) : target.translationError ? (
          <div className="flex items-center justify-between gap-3 py-1">
            <p
              className="font-medium"
              style={{
                color: 'var(--reader-text-muted)',
                fontSize: `${statusSize}px`,
              }}
            >
              {t(target.translationError)}
            </p>
            {onRetryTranslation && (
              <Button variant="unstyled"
                type="button"
                onClick={() => onRetryTranslation(target)}
                className="min-h-[40px] px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
                style={{ borderColor: 'var(--reader-border)' }}
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('Retry')}</span>
              </Button>
            )}
          </div>
        ) : null}
        {target.translation && !target.translating && target.translationError && (
          <p role="status" className="pt-2 font-medium" style={{ fontSize: `${statusSize}px` }}>
            {t(target.translationError)}
          </p>
        )}
      </div>
      {isWord && canUseDictionary(target.lang, target.translationLang) && (
        <DictionaryPackControl
          key={JSON.stringify([target.lang, target.translationLang])}
          source={target.lang}
          target={target.translationLang}
          signedIn={Boolean(uid)}
        />
      )}
      <InspectionStudyGuide
        key={JSON.stringify([target.kind, target.lang, target.translationLang, target.studyText, target.contextSentenceJp, makers])}
        target={target}
        showRomanization={showRomaji}
        showPronunciationGuide={showPronunciationGuide}
        showIpa={showIpa}
        showMeaning={showEnglish}
        size={romajiSize}
        stroke={settings.pronunciationStroke}
        uid={uid}
        onSignIn={onSignIn}
      />
      {wordBoundaryEditor}
    </Sheet>
  );
};
