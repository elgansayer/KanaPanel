import React, { useEffect, useRef } from 'react';
import { Bookmark, BookmarkCheck, Loader2, Square, Volume2, X } from 'lucide-react';
import type { ReaderSettings } from '../types/reader';
import { getFontCssFamily } from '../utils/readerState';

export interface InspectionTarget {
  kind: 'word' | 'sentence';
  kana: string;
  originalJp: string;
  romaji: string;
  translation: string;
  seriesTitle: string;
  chapterTitle: string;
}

interface InspectionModalProps {
  target: InspectionTarget | null;
  isSaved: boolean;
  settings: ReaderSettings;
  speakingId: string | null;
  loadingSpeechId: string | null;
  onSpeakText: (params: {
    id: string;
    kana: string;
    originalJp?: string;
    kind: 'word' | 'sentence';
    rateOverride?: number;
  }) => void;
  onToggleSave: (target: InspectionTarget) => void;
  onClose: () => void;
}

export const InspectionModal: React.FC<InspectionModalProps> = ({
  target,
  isSaved,
  settings,
  speakingId,
  loadingSpeechId,
  onSpeakText,
  onToggleSave,
  onClose,
}) => {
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

  if (!target) return null;

  const headingText = target.kind === 'word' ? 'Word Translation' : 'Sentence Translation';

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
        className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl border p-5 sm:p-6 space-y-5"
        style={{
          backgroundColor: 'var(--reader-bg)',
          color: 'var(--reader-text)',
          borderColor: 'var(--reader-border)',
        }}
      >
        <div className="flex items-center justify-between gap-4">
          <h2 id="inspection-modal-title" className="text-base font-bold">
            {headingText}
          </h2>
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

        {/* Selected Japanese Kana & Original Kanji */}
        <div
          className="rounded-xl border p-4 space-y-2"
          style={{
            backgroundColor: 'var(--reader-surface)',
            borderColor: 'var(--reader-border)',
          }}
        >
          <p
            lang="ja"
            data-testid="inspect-kana"
            className="reader-dialogue font-bold leading-snug"
            style={{
              fontFamily: getFontCssFamily(settings.fontFamily),
              fontSize: target.kind === 'word' ? '30px' : '22px',
            }}
          >
            {target.kana}
          </p>

          {target.originalJp && target.originalJp !== target.kana && (
            <p
              lang="ja"
              className="text-base font-medium"
              style={{
                color: 'var(--reader-text-muted)',
                fontFamily: getFontCssFamily(settings.fontFamily),
              }}
            >
              Kanji: {target.originalJp}
            </p>
          )}

          {target.romaji && (
            <p
              data-testid="inspect-romaji"
              className="text-base font-semibold tracking-wide"
              style={{ color: 'var(--reader-text-muted)' }}
            >
              {target.romaji}
            </p>
          )}

          {/* Pronunciation Playback Controls */}
          <div className="flex flex-wrap items-center gap-2 pt-2">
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
                    className="min-h-[44px] px-4 rounded-xl border text-sm font-bold inline-flex items-center gap-2 transition-opacity hover:opacity-90"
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
                        <span>Listen ({settings.ttsVoice})</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    data-testid="inspect-listen-slow-btn"
                    onClick={() =>
                      onSpeakText({
                        id: slowKey,
                        kana: target.kana,
                        originalJp: target.originalJp,
                        kind: target.kind,
                        rateOverride: 0.72,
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
                        <span>Slow 0.7×</span>
                      </>
                    )}
                  </button>
                </>
              );
            })()}
          </div>
        </div>

        {/* Translation */}
        <div className="space-y-1.5">
          <div className="text-xs font-bold" style={{ color: 'var(--reader-text-muted)' }}>
            English Meaning
          </div>
          <p
            data-testid="inspect-translation"
            className="text-xl font-bold leading-relaxed"
          >
            {target.translation}
          </p>
        </div>

        {/* Save to Language Island CTA */}
        <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
          <button
            type="button"
            onClick={() => onToggleSave(target)}
            className="flex-1 min-h-[52px] px-4 py-3 rounded-xl font-bold text-base flex items-center justify-center gap-2 transition-opacity hover:opacity-90"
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
