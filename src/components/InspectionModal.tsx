import React, { useEffect, useRef } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  Flag,
  Loader2,
  LogIn,
  Minus,
  Plus,
  RefreshCw,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import type { ReaderSettings } from '../types/reader';
import { buildAiReportMailto, STORE_BUILD } from '../native/storeBuild';
import { SLOW_SPEECH_RATE } from '../utils/japaneseAudio';
import { usePinch } from '../utils/usePinch';
import {
  clampTranslationScale,
  getFontCssFamily,
  MAX_TRANSLATION_SCALE,
  MIN_TRANSLATION_SCALE,
  scalePx,
} from '../utils/readerState';
import { useMakers } from '../utils/makers';
import { makerLabel } from './MakerChoice';

export interface InspectionTarget {
  kind: 'word' | 'sentence';
  kana: string;
  originalJp: string;
  romaji: string;
  translation: string;
  seriesTitle: string;
  chapterTitle: string;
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
  settings: ReaderSettings;
  speakingId: string | null;
  loadingSpeechId: string | null;
  speechNotice?: { message: string; requiresAuth?: boolean } | null;
  onSpeakText: (params: {
    id: string;
    kana: string;
    originalJp?: string;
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
  settings,
  speakingId,
  loadingSpeechId,
  speechNotice,
  onSpeakText,
  onRetryTranslation,
  onSignIn,
  onChangeTranslationScale,
  onToggleSave,
  onClose,
}) => {
  const makers = useMakers();
  const voiceName =
    makers.voice === 'device' || makers.voice === 'local' ? makerLabel('voice', makers.voice) : settings.ttsVoice;
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!target) return;
    closeBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [target, onClose]);

  // Two fingers change the text size, as with the buttons at the top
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
    target !== null
  );

  if (!target) return null;

  const headingText = target.kind === 'word' ? 'Word Translation' : 'Sentence Translation';
  const scale = clampTranslationScale(settings.translationScale);
  const scalePercent = Math.round(scale * 100);
  const kanaSize = scalePx(target.kind === 'word' ? 28 : 22, scale, 18, 56);
  const kanjiSize = scalePx(18, scale, 14, 38);
  const romajiSize = scalePx(16, scale, 13, 34);
  const translationSize = scalePx(22, scale, 16, 48);
  const statusSize = scalePx(17, scale, 14, 34);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="inspection-modal-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={sheetRef}
        className="w-full sm:max-w-lg max-h-[90dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl border p-4 sm:p-5 space-y-3.5"
        style={{
          backgroundColor: 'var(--reader-bg)',
          color: 'var(--reader-text)',
          borderColor: 'var(--reader-border)',
          paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="inspection-modal-title" className="text-base font-bold truncate">
            {headingText}
          </h2>

          <div className="flex items-center gap-1.5 shrink-0">
            {onChangeTranslationScale && (
              <div
                className="inline-flex items-center rounded-xl border overflow-hidden"
                style={{
                  borderColor: 'var(--reader-border)',
                  backgroundColor: 'var(--reader-surface)',
                }}
              >
                <button
                  type="button"
                  data-testid="popup-scale-decrease-btn"
                  aria-label="Decrease popup text size"
                  disabled={scale <= MIN_TRANSLATION_SCALE}
                  onClick={() => onChangeTranslationScale(clampTranslationScale(scale - 0.1))}
                  className="min-h-[44px] min-w-[40px] flex items-center justify-center disabled:opacity-35"
                >
                  <Minus className="w-4 h-4" aria-hidden="true" />
                </button>
                <span
                  data-testid="popup-scale-value"
                  className="px-1.5 text-xs font-bold tabular-nums select-none"
                  style={{ color: 'var(--reader-text-muted)' }}
                >
                  {scalePercent}%
                </span>
                <button
                  type="button"
                  data-testid="popup-scale-increase-btn"
                  aria-label="Increase popup text size"
                  disabled={scale >= MAX_TRANSLATION_SCALE}
                  onClick={() => onChangeTranslationScale(clampTranslationScale(scale + 0.1))}
                  className="min-h-[44px] min-w-[40px] flex items-center justify-center disabled:opacity-35"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            )}

            <button
              ref={closeBtnRef}
              type="button"
              onClick={onClose}
              aria-label="Close translation popup"
              className="min-h-[44px] min-w-[44px] rounded-xl border flex items-center justify-center shrink-0"
              style={{ borderColor: 'var(--reader-border)' }}
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Selected Japanese Kana, Kanji, Romaji & Audio */}
        <div
          className="rounded-xl border p-3.5 sm:p-4 space-y-2"
          style={{
            backgroundColor: 'var(--reader-surface)',
            borderColor: 'var(--reader-border)',
          }}
        >
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <p
              lang="ja"
              data-testid="inspect-kana"
              className="reader-dialogue font-bold leading-snug"
              style={{
                fontFamily: getFontCssFamily(settings.fontFamily),
                fontSize: `${kanaSize}px`,
              }}
            >
              {target.kana}
            </p>

            {target.originalJp && target.originalJp !== target.kana && (
              <p
                lang="ja"
                data-testid="inspect-kanji"
                className="reader-dialogue font-semibold leading-snug"
                style={{
                  color: 'var(--reader-text-muted)',
                  fontFamily: getFontCssFamily(settings.fontFamily),
                  fontSize: `${kanjiSize}px`,
                }}
              >
                {target.originalJp}
              </p>
            )}
          </div>

          {target.romaji && (
            <p
              data-testid="inspect-romaji"
              className="reader-dialogue font-semibold tracking-wide leading-snug"
              style={{
                color: 'var(--reader-text-muted)',
                fontSize: `${romajiSize}px`,
              }}
            >
              {target.romaji}
            </p>
          )}

          {/* Pronunciation Playback Controls */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {(() => {
              const normalKey = `inspect-normal-${target.kind}-${target.kana}`;
              const slowKey = `inspect-slow-${target.kind}-${target.kana}`;
              const playingNormal = speakingId === normalKey;
              const loadingNormal = loadingSpeechId === normalKey;
              const playingSlow = speakingId === slowKey;
              const loadingSlow = loadingSpeechId === slowKey;

              return (
                <>
                  <button
                    type="button"
                    data-testid="inspect-listen-btn"
                    onClick={() =>
                      onSpeakText({
                        id: normalKey,
                        kana: target.kana,
                        originalJp: target.originalJp,
                        kind: target.kind,
                      })
                    }
                    className="min-h-[44px] px-3.5 rounded-xl border text-sm font-bold inline-flex items-center gap-2 transition-opacity hover:opacity-90"
                    style={{
                      borderColor:
                        playingNormal || loadingNormal ? 'var(--reader-accent)' : 'var(--reader-border)',
                      backgroundColor:
                        playingNormal || loadingNormal ? 'var(--reader-accent)' : 'var(--reader-bg)',
                      color:
                        playingNormal || loadingNormal ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                    }}
                  >
                    {loadingNormal ? (
                      <>
                        <Loader2 className="w-4 h-4 shrink-0 animate-spin" aria-hidden="true" />
                        <span>Loading...</span>
                      </>
                    ) : playingNormal ? (
                      <>
                        <Square className="w-4 h-4 shrink-0 fill-current" aria-hidden="true" />
                        <span>Stop</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>Listen ({voiceName})</span>
                      </>
                    )}
                  </button>

                  {/* Not slower than the reader's own speed, so it would do nothing. */}
                  {settings.ttsRate > SLOW_SPEECH_RATE && (
                    <button
                      type="button"
                      data-testid="inspect-listen-slow-btn"
                      onClick={() =>
                        onSpeakText({
                          id: slowKey,
                          kana: target.kana,
                          originalJp: target.originalJp,
                          kind: target.kind,
                          rateOverride: SLOW_SPEECH_RATE,
                        })
                      }
                      className="min-h-[44px] px-3.5 rounded-xl border text-sm font-bold inline-flex items-center gap-1.5 transition-opacity hover:opacity-90"
                      style={{
                        borderColor:
                          playingSlow || loadingSlow ? 'var(--reader-accent)' : 'var(--reader-border)',
                        backgroundColor:
                          playingSlow || loadingSlow ? 'var(--reader-accent)' : 'var(--reader-bg)',
                        color:
                          playingSlow || loadingSlow ? 'var(--reader-accent-fg)' : 'var(--reader-text-muted)',
                      }}
                    >
                      {loadingSlow ? (
                        <>
                          <Loader2 className="w-4 h-4 shrink-0 animate-spin" aria-hidden="true" />
                          <span>Loading...</span>
                        </>
                      ) : playingSlow ? (
                        <>
                          <Square className="w-4 h-4 shrink-0 fill-current" aria-hidden="true" />
                          <span>Stop</span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>Slow {SLOW_SPEECH_RATE}×</span>
                        </>
                      )}
                    </button>
                  )}
                </>
              );
            })()}
          </div>
          {speechNotice && (
            <div
              role="status"
              data-testid="inspect-speech-notice"
              className="mt-2 rounded-xl border p-3 flex flex-wrap items-center justify-between gap-2.5"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-bg)',
              }}
            >
              <p className="text-xs sm:text-sm font-semibold leading-snug">
                {speechNotice.message}
              </p>
              {speechNotice.requiresAuth && onSignIn && (
                <button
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
                  <span>Sign in with Google</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Translation (scaled by translationScale, zero redundant labels or instructional filler) */}
        <div className="px-0.5">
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
              <span>Translating...</span>
            </div>
          ) : target.translation ? (
            <p
              data-testid="inspect-translation"
              className="reader-dialogue font-bold leading-snug"
              style={{ fontSize: `${translationSize}px` }}
            >
              {target.translation}
            </p>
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
                {target.translationError || 'Sign in with Google to translate uncached words.'}
              </p>
              {onSignIn && (
                <button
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
                  <span>Sign in with Google</span>
                </button>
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
                {target.translationError}
              </p>
              {onRetryTranslation && (
                <button
                  type="button"
                  onClick={() => onRetryTranslation(target)}
                  className="min-h-[40px] px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
                  style={{ borderColor: 'var(--reader-border)' }}
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Retry</span>
                </button>
              )}
            </div>
          ) : null}
          {target.translation && !target.translating && makers.translation !== 'kanapanel' && onRetryTranslation && (
            <div className="space-y-2 pt-2">
              {target.translationError && (
                <p role="status" className="font-medium" style={{ fontSize: `${statusSize}px` }}>
                  {target.translationError}
                </p>
              )}
              <button
                type="button"
                data-testid="inspect-translate-again"
                onClick={() => onRetryTranslation(target)}
                className="min-h-[44px] px-3.5 rounded-xl border text-sm font-bold inline-flex items-center gap-1.5"
                style={{ borderColor: 'var(--reader-border)' }}
              >
                <RefreshCw className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Translate with {makerLabel('translation', makers.translation)}</span>
              </button>
            </div>
          )}
        </div>

        {STORE_BUILD && target.translation && (
          <a
            href={buildAiReportMailto({
              kana: target.kana,
              original: target.originalJp,
              translation: target.translation,
            })}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[48px] px-4 rounded-xl border text-sm font-bold inline-flex items-center gap-2"
            style={{ borderColor: 'var(--reader-text-muted)' }}
          >
            <Flag className="w-4 h-4 shrink-0" aria-hidden="true" />
            Report this AI result
          </a>
        )}

        {/* Save to Language Island CTA */}
        <div className="pt-1">
          <button
            type="button"
            onClick={() => onToggleSave(target)}
            className="w-full min-h-[50px] px-4 py-3 rounded-xl font-bold text-base flex items-center justify-center gap-2 transition-opacity hover:opacity-90"
            style={{
              backgroundColor: isSaved ? 'var(--reader-surface-elevated)' : 'var(--reader-accent)',
              color: isSaved ? 'var(--reader-text)' : 'var(--reader-accent-fg)',
              border: isSaved ? '1px solid var(--reader-border)' : 'none',
            }}
          >
            {isSaved ? (
              <>
                <BookmarkCheck className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span>Saved in Language Island</span>
              </>
            ) : (
              <>
                <Bookmark className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span>
                  Save {target.kind === 'word' ? 'Word' : 'Sentence'} to Language Island
                </span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
