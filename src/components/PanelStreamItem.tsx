import React, { useEffect, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  ImageOff,
  Languages,
  Loader2,
  RefreshCw,
  Square,
  Volume2,
  ZoomIn,
} from 'lucide-react';
import type { DialogueEntry, PanelData, ReaderSettings } from '../types/reader';
import { resolveMediaUrl } from '../native/devicePaths';
import {
  resolveDialogueRomaji,
  resolveDialogueTokens,
  resolveDialogueTranslation,
  segmentOriginalJpTokens,
  shouldInsertSpaceBetweenTokens,
  type ResolvedWordToken,
} from '../utils/japaneseLanguage';
import type { SyncTokenInput } from '../utils/speechSync';
import {
  getFontCssFamily,
  LETTER_SPACING_VALUES,
  LINE_HEIGHT_VALUES,
  makeIslandItemId,
  scalePx,
} from '../utils/readerState';

interface PanelStreamItemProps {
  panel: PanelData;
  panelNumber: number;
  totalPanels: number;
  settings: ReaderSettings;
  savedItemIds: Set<string>;
  isBookmarked: boolean;
  isHighlighted?: boolean;
  speakingId: string | null;
  activeWordIndex?: number | null;
  loadingSpeechId: string | null;
  onSpeakText: (params: {
    id: string;
    kana: string;
    originalJp?: string;
    kind: 'word' | 'sentence';
    syncTokens?: SyncTokenInput[];
  }) => void;
  onToggleBookmark: (panel: PanelData, panelNumber: number) => void;
  onZoomPanel: (panel: PanelData, panelNumber: number) => void;
  onInspectWord: (token: ResolvedWordToken, dialogue: DialogueEntry) => void;
  onInspectSentence: (dialogue: DialogueEntry) => void;
}

export const PanelStreamItem: React.FC<PanelStreamItemProps> = ({
  panel,
  panelNumber,
  totalPanels,
  settings,
  savedItemIds,
  isBookmarked,
  isHighlighted = false,
  speakingId,
  activeWordIndex = null,
  loadingSpeechId,
  onSpeakText,
  onToggleBookmark,
  onZoomPanel,
  onInspectWord,
  onInspectSentence,
}) => {
  const [imageError, setImageError] = useState(false);
  const [imageLoaded, setImageLoaded] = useState(false);
  const [retryToken, setRetryToken] = useState(0);

  useEffect(() => {
    setImageError(false);
    setImageLoaded(false);
    setRetryToken(0);
  }, [panel.image_url]);

  const fontFamily = getFontCssFamily(settings.fontFamily);
  const lineHeight = LINE_HEIGHT_VALUES[settings.lineHeight];
  const letterSpacing = LETTER_SPACING_VALUES[settings.letterSpacing];

  const effectiveImageSrc =
    retryToken > 0
      ? `${panel.image_url}${panel.image_url.includes('?') ? '&' : '?'}retry=${retryToken}`
      : panel.image_url;

  return (
    <article
      data-panel-id={panel.panel_id}
      aria-label={`Panel ${panelNumber} of ${totalPanels}`}
      className="w-full max-w-full min-w-0 overflow-x-clip border-b pb-10 sm:pb-12 scroll-mt-20 transition-shadow duration-300"
      style={{
        borderColor: 'var(--reader-border)',
        boxShadow: isHighlighted ? 'inset 0 0 0 3px var(--reader-accent)' : undefined,
      }}
    >
      {/* Full-width tappable panel image with stable placeholder & retry */}
      <div className="w-full max-w-full" style={{ backgroundColor: 'var(--reader-panel-bg)' }}>
        {imageError ? (
          <div
            className="w-full min-h-[240px] sm:min-h-[320px] flex flex-col items-center justify-center gap-3 p-6 text-center border-y"
            style={{
              backgroundColor: 'var(--reader-surface)',
              borderColor: 'var(--reader-border)',
              color: 'var(--reader-text-muted)',
            }}
          >
            <ImageOff className="w-8 h-8" aria-hidden="true" />
            <p className="text-sm sm:text-base font-medium max-w-sm">
              Page {panel.page_number ?? panelNumber} could not load right now.
            </p>
            <button
              type="button"
              onClick={() => {
                setImageError(false);
                setImageLoaded(false);
                setRetryToken((prev) => prev + 1);
              }}
              className="min-h-[44px] px-4 rounded-xl border text-xs font-bold inline-flex items-center gap-2"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-bg)',
                color: 'var(--reader-text)',
              }}
            >
              <RefreshCw className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Retry Image</span>
            </button>
          </div>
        ) : (
          // Right to left, so an enlarged page starts at its right side like the comic does
          <div data-page-slide dir="rtl" className="overflow-x-auto [touch-action:pan-x_pan-y]">
            <button
              type="button"
              dir="ltr"
              onClick={() => onZoomPanel(panel, panelNumber)}
              aria-label={`Zoom panel ${panelNumber} of ${totalPanels}`}
              style={{ width: 'calc(var(--page-zoom, 1) * 100%)' }}
              className={`group relative block text-left cursor-zoom-in focus-visible:outline-offset-[-3px] ${
                !imageLoaded ? 'min-h-[260px] sm:min-h-[380px]' : ''
              }`}
            >
              {!imageLoaded && (
                <div
                  aria-hidden="true"
                  className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center"
                  style={{
                    backgroundColor: 'var(--reader-panel-bg)',
                    color: 'var(--reader-text-muted)',
                  }}
                >
                  <Loader2 className="w-6 h-6 animate-spin opacity-80" />
                  <span className="text-xs font-semibold tabular-nums">
                    Loading Page {panel.page_number ?? panelNumber}...
                  </span>
                </div>
              )}

              <img
                src={resolveMediaUrl(effectiveImageSrc)}
                alt={panel.alt || `Manga panel ${panelNumber}`}
                loading={panelNumber <= 4 ? 'eager' : 'lazy'}
                decoding="async"
                referrerPolicy="no-referrer"
                onLoad={() => setImageLoaded(true)}
                onError={() => {
                  setImageLoaded(false);
                  setImageError(true);
                }}
                className={`w-full max-w-full h-auto block select-none transition-opacity duration-200 ${
                  imageLoaded ? 'opacity-100' : 'opacity-0'
                }`}
              />

              {imageLoaded && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold opacity-90 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-visible:opacity-100 transition-opacity shadow-sm"
                  style={{
                    backgroundColor: 'var(--reader-accent)',
                    color: 'var(--reader-accent-fg)',
                  }}
                >
                  <ZoomIn className="w-4 h-4 shrink-0" />
                  <span>Zoom</span>
                </span>
              )}
            </button>
          </div>
        )}
      </div>

      {/* Reflowable accessible dialogue stream immediately below the panel */}
      <div className="px-4 sm:px-6 pt-5 sm:pt-6 min-w-0 max-w-full">
        <div
          className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold tabular-nums mb-4"
          style={{ color: 'var(--reader-text-muted)' }}
        >
          <div className="flex items-center gap-2">
            <span>
              Panel {panelNumber} / {totalPanels}
            </span>
            {panel.page_number !== undefined && (
              <>
                <span aria-hidden="true">·</span>
                <span>Page {panel.page_number}</span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => onToggleBookmark(panel, panelNumber)}
            aria-pressed={isBookmarked}
            aria-label={
              isBookmarked
                ? `Remove bookmark on panel ${panelNumber}`
                : `Bookmark panel ${panelNumber}`
            }
            data-testid={`bookmark-panel-btn-${panelNumber}`}
            className="min-h-[44px] px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-opacity hover:opacity-90"
            style={{
              borderColor: isBookmarked ? 'var(--reader-accent)' : 'var(--reader-border)',
              backgroundColor: isBookmarked ? 'var(--reader-accent)' : 'var(--reader-surface)',
              color: isBookmarked ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
            }}
          >
            {isBookmarked ? (
              <>
                <BookmarkCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Bookmarked</span>
              </>
            ) : (
              <>
                <Bookmark className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Bookmark</span>
              </>
            )}
          </button>
        </div>

        {panel.dialogues.length === 0 ? (
          <p className="text-base" style={{ color: 'var(--reader-text-muted)' }}>
            No text to read for this panel.
          </p>
        ) : (
          <div className="space-y-7 min-w-0">
            {panel.dialogues.map((line, index) => {
              const tokens = resolveDialogueTokens(line);
              const originalJpTokens = settings.showOriginalJp
                ? segmentOriginalJpTokens(line.original_jp)
                : [];
              const syncTokens: SyncTokenInput[] = settings.showOriginalJp
                ? originalJpTokens
                : tokens.map((t) => ({ text: t.kana, isPunctuation: t.isPunctuation }));
              const romajiText = resolveDialogueRomaji(line);
              const translationText = resolveDialogueTranslation(line);
              const sentenceSaved = savedItemIds.has(makeIslandItemId('sentence', line.spaced_kana));
              const speechKey = `panel-${panel.panel_id}-d-${index}`;
              const isPlayingHere = speakingId === speechKey;
              const isLoadingHere = loadingSpeechId === speechKey;
              const spokenWordIdx = isPlayingHere ? activeWordIndex : null;

              return (
                <div key={`${panel.panel_id}-d-${index}`} className="space-y-3 min-w-0 max-w-full">
                  <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                    {settings.showSpeakerLabels && line.speaker_id ? (
                      <div
                        className="text-sm font-bold tracking-wide truncate max-w-full"
                        style={{ color: 'var(--reader-text-muted)' }}
                      >
                        {line.speaker_id}
                      </div>
                    ) : (
                      <span />
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onSpeakText({
                            id: speechKey,
                            kana: line.spaced_kana,
                            originalJp: line.original_jp,
                            kind: 'sentence',
                            syncTokens,
                          })
                        }
                        aria-label={
                          isPlayingHere
                            ? `Stop Japanese audio for sentence ${index + 1}`
                            : `Listen to Japanese pronunciation for sentence ${index + 1} in panel ${panelNumber}`
                        }
                        aria-pressed={isPlayingHere}
                        data-testid={`listen-sentence-btn-${panelNumber}-${index + 1}`}
                        className="min-h-[44px] px-3.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-opacity hover:opacity-90"
                        style={{
                          borderColor:
                            isPlayingHere || isLoadingHere ? 'var(--reader-accent)' : 'var(--reader-border)',
                          backgroundColor:
                            isPlayingHere || isLoadingHere ? 'var(--reader-accent)' : 'var(--reader-surface)',
                          color:
                            isPlayingHere || isLoadingHere
                              ? 'var(--reader-accent-fg)'
                              : 'var(--reader-text)',
                        }}
                      >
                        {isLoadingHere ? (
                          <>
                            <Loader2 className="w-4 h-4 shrink-0 animate-spin" aria-hidden="true" />
                            <span>Loading...</span>
                          </>
                        ) : isPlayingHere ? (
                          <>
                            <Square className="w-4 h-4 shrink-0 fill-current" aria-hidden="true" />
                            <span>Stop</span>
                          </>
                        ) : (
                          <>
                            <Volume2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>Listen</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => onInspectSentence(line)}
                        aria-label={`Translate or save sentence ${index + 1} in panel ${panelNumber}`}
                        className="min-h-[44px] px-3.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-opacity hover:opacity-90"
                        style={{
                          borderColor: sentenceSaved ? 'var(--reader-accent)' : 'var(--reader-border)',
                          backgroundColor: sentenceSaved
                            ? 'var(--reader-accent)'
                            : 'var(--reader-surface)',
                          color: sentenceSaved
                            ? 'var(--reader-accent-fg)'
                            : 'var(--reader-text-muted)',
                        }}
                      >
                        {sentenceSaved ? (
                          <>
                            <BookmarkCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>Saved</span>
                          </>
                        ) : (
                          <>
                            <Languages className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>Translate / Save</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Interactive Japanese line: safely wraps even 30-char screams on 360px phones */}
                  {settings.showOriginalJp ? (
                    <p
                      lang="ja"
                      data-testid="dialogue-text"
                      className="reader-dialogue font-normal w-full min-w-0 max-w-full"
                      style={{
                        fontSize: `${settings.fontSize}px`,
                        lineHeight,
                        letterSpacing,
                        fontFamily,
                        color: 'var(--reader-text)',
                      }}
                    >
                      {originalJpTokens.length > 0 ? (
                        originalJpTokens.map((seg, segIdx) => {
                          const isActiveWord = !seg.isPunctuation && spokenWordIdx === segIdx;
                          const isSpokenPast =
                            !seg.isPunctuation &&
                            spokenWordIdx !== null &&
                            segIdx < spokenWordIdx;
                          return seg.isPunctuation ? (
                            <span key={`${panel.panel_id}-d-${index}-orig-${segIdx}`}>
                              {seg.text}
                            </span>
                          ) : (
                            <button
                              key={`${panel.panel_id}-d-${index}-orig-${segIdx}`}
                              type="button"
                              onClick={() => onInspectSentence(line)}
                              data-spoken-active={isActiveWord ? 'true' : undefined}
                              className="reader-word-btn rounded transition-colors duration-100 hover:underline underline-offset-4 decoration-2 cursor-pointer"
                              style={{
                                backgroundColor: isActiveWord ? 'var(--reader-accent)' : undefined,
                                color: isActiveWord ? 'var(--reader-accent-fg)' : undefined,
                                boxShadow: isActiveWord
                                  ? '0 0 0 3px var(--reader-accent)'
                                  : undefined,
                                textDecorationLine:
                                  !isActiveWord && isSpokenPast ? 'underline' : undefined,
                                textDecorationColor:
                                  !isActiveWord && isSpokenPast ? 'var(--reader-accent)' : undefined,
                                textUnderlineOffset: '6px',
                              }}
                            >
                              {seg.text}
                            </button>
                          );
                        })
                      ) : (
                        <button
                          type="button"
                          onClick={() => onInspectSentence(line)}
                          className="reader-word-btn hover:underline underline-offset-4 decoration-2 cursor-pointer"
                        >
                          {line.original_jp}
                        </button>
                      )}
                    </p>
                  ) : (
                    <p
                      lang="ja"
                      data-testid="dialogue-text"
                      className="reader-dialogue font-normal w-full min-w-0 max-w-full"
                      style={{
                        fontSize: `${settings.fontSize}px`,
                        lineHeight,
                        letterSpacing,
                        fontFamily,
                        color: 'var(--reader-text)',
                      }}
                    >
                      {tokens.map((tok, tokIdx) => {
                        const wordSaved =
                          !tok.isPunctuation &&
                          savedItemIds.has(makeIslandItemId('word', tok.kana));
                        const isActiveWord = !tok.isPunctuation && spokenWordIdx === tokIdx;
                        const isSpokenPast =
                          !tok.isPunctuation &&
                          spokenWordIdx !== null &&
                          tokIdx < spokenWordIdx;
                        const nextTok = tokens[tokIdx + 1];
                        const addSpaceAfter =
                          Boolean(nextTok) &&
                          shouldInsertSpaceBetweenTokens(tok.kana, nextTok.kana);

                        return (
                          <React.Fragment key={`${panel.panel_id}-d-${index}-t-${tokIdx}`}>
                            {tok.isPunctuation ? (
                              <span>{tok.kana}</span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onInspectWord(tok, line)}
                                aria-label={`Translate word ${tok.kana}`}
                                data-spoken-active={isActiveWord ? 'true' : undefined}
                                className="reader-word-btn rounded px-0.5 -mx-0.5 transition-colors duration-100 hover:underline underline-offset-4 decoration-2 cursor-pointer"
                                style={{
                                  backgroundColor: isActiveWord
                                    ? 'var(--reader-accent)'
                                    : undefined,
                                  color: isActiveWord ? 'var(--reader-accent-fg)' : undefined,
                                  boxShadow: isActiveWord
                                    ? '0 0 0 3px var(--reader-accent)'
                                    : undefined,
                                  textDecorationLine: isActiveWord
                                    ? undefined
                                    : isSpokenPast || wordSaved
                                      ? 'underline'
                                      : undefined,
                                  textDecorationStyle:
                                    !isActiveWord && !isSpokenPast && wordSaved
                                      ? 'dotted'
                                      : undefined,
                                  textDecorationColor:
                                    !isActiveWord && isSpokenPast
                                      ? 'var(--reader-accent)'
                                      : undefined,
                                  textUnderlineOffset: '6px',
                                }}
                              >
                                {tok.kana}
                                {wordSaved && (
                                  <Bookmark
                                    className="inline-block w-3.5 h-3.5 ml-0.5 align-super opacity-80"
                                    aria-hidden="true"
                                  />
                                )}
                              </button>
                            )}
                            {addSpaceAfter ? ' ' : ''}
                          </React.Fragment>
                        );
                      })}
                    </p>
                  )}

                  {/* Optional Global Romaji (hidden by default) */}
                  {settings.showRomaji && (
                    <p
                      data-testid="dialogue-romaji"
                      className="reader-dialogue font-medium tracking-wide"
                      style={{
                        color: 'var(--reader-text-muted)',
                        fontSize: `${scalePx(
                          Math.max(15, Math.round(settings.fontSize * 0.56)),
                          settings.translationScale,
                          13,
                          44
                        )}px`,
                        lineHeight: 1.5,
                      }}
                    >
                      {romajiText}
                    </p>
                  )}

                  {/* Optional Global English Translation (hidden by default) */}
                  {settings.showTranslation && (
                    <p
                      data-testid="dialogue-translation"
                      className="reader-dialogue font-semibold"
                      style={{
                        color: 'var(--reader-text)',
                        fontSize: `${scalePx(
                          Math.max(17, Math.round(settings.fontSize * 0.64)),
                          settings.translationScale,
                          14,
                          52
                        )}px`,
                        lineHeight: 1.55,
                      }}
                    >
                      {translationText}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </article>
  );
};
