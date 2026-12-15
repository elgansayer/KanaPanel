import React, { useState } from 'react';
import { Bookmark, BookmarkCheck, ImageOff, Languages, Loader2, Square, Volume2, ZoomIn } from 'lucide-react';
import type { DialogueEntry, PanelData, ReaderSettings } from '../types/reader';
import {
  resolveDialogueRomaji,
  resolveDialogueTokens,
  resolveDialogueTranslation,
  type ResolvedWordToken,
} from '../utils/japaneseLanguage';
import {
  getFontCssFamily,
  LETTER_SPACING_VALUES,
  LINE_HEIGHT_VALUES,
  makeIslandItemId,
} from '../utils/readerState';

interface PanelStreamItemProps {
  panel: PanelData;
  panelNumber: number;
  totalPanels: number;
  settings: ReaderSettings;
  savedItemIds: Set<string>;
  speakingId: string | null;
  loadingSpeechId: string | null;
  onSpeakText: (params: {
    id: string;
    kana: string;
    originalJp?: string;
    kind: 'word' | 'sentence';
  }) => void;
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
  speakingId,
  loadingSpeechId,
  onSpeakText,
  onZoomPanel,
  onInspectWord,
  onInspectSentence,
}) => {
  const [imageError, setImageError] = useState(false);

  const fontFamily = getFontCssFamily(settings.fontFamily);
  const lineHeight = LINE_HEIGHT_VALUES[settings.lineHeight];
  const letterSpacing = LETTER_SPACING_VALUES[settings.letterSpacing];

  return (
    <article
      aria-label={`Panel ${panelNumber} of ${totalPanels}`}
      className="w-full border-b pb-10 sm:pb-12"
      style={{ borderColor: 'var(--reader-border)' }}
    >
      {/* Full-width tappable panel image */}
      <div className="w-full" style={{ backgroundColor: 'var(--reader-panel-bg)' }}>
        <button
          type="button"
          onClick={() => onZoomPanel(panel, panelNumber)}
          aria-label={`Zoom panel ${panelNumber} of ${totalPanels}`}
          className="group relative block w-full text-left cursor-zoom-in focus-visible:outline-offset-[-3px]"
        >
          {imageError ? (
            <div
              className="w-full aspect-video flex flex-col items-center justify-center gap-3 p-8 text-center border-y"
              style={{
                backgroundColor: 'var(--reader-surface)',
                borderColor: 'var(--reader-border)',
                color: 'var(--reader-text-muted)',
              }}
            >
              <ImageOff className="w-8 h-8" aria-hidden="true" />
              <p className="text-base font-medium">
                Panel {panelNumber} image unavailable ({panel.image_url})
              </p>
            </div>
          ) : (
            <img
              src={panel.image_url}
              alt={panel.alt || `Manga panel ${panelNumber}`}
              loading={panelNumber <= 2 ? 'eager' : 'lazy'}
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setImageError(true)}
              className="w-full h-auto block select-none"
            />
          )}

          <span
            aria-hidden="true"
            className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold opacity-90 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-visible:opacity-100 transition-opacity"
            style={{
              backgroundColor: 'var(--reader-accent)',
              color: 'var(--reader-accent-fg)',
            }}
          >
            <ZoomIn className="w-4 h-4 shrink-0" />
            <span>Zoom</span>
          </span>
        </button>
      </div>

      {/* Reflowable accessible dialogue stream immediately below the panel */}
      <div className="px-4 sm:px-6 pt-5 sm:pt-6">
        <div
          className="flex items-center justify-between text-xs font-medium tabular-nums mb-4"
          style={{ color: 'var(--reader-text-muted)' }}
        >
          <span>
            Panel {panelNumber} / {totalPanels}
          </span>
          {panel.page_number !== undefined && <span>Page {panel.page_number}</span>}
        </div>

        {panel.dialogues.length === 0 ? (
          <p className="text-base italic" style={{ color: 'var(--reader-text-muted)' }}>
            (Silent panel — no spoken dialogue)
          </p>
        ) : (
          <div className="space-y-7">
            {panel.dialogues.map((line, index) => {
              const tokens = resolveDialogueTokens(line);
              const romajiText = resolveDialogueRomaji(line);
              const translationText = resolveDialogueTranslation(line);
              const sentenceSaved = savedItemIds.has(makeIslandItemId('sentence', line.spaced_kana));
              const speechKey = `panel-${panel.panel_id}-d-${index}`;
              const isPlayingHere = speakingId === speechKey;
              const isLoadingHere = loadingSpeechId === speechKey;

              return (
                <div key={`${panel.panel_id}-d-${index}`} className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {settings.showSpeakerLabels && line.speaker_id ? (
                      <div
                        className="text-sm font-bold tracking-wide"
                        style={{ color: 'var(--reader-text-muted)' }}
                      >
                        {line.speaker_id}
                      </div>
                    ) : (
                      <span />
                    )}

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onSpeakText({
                            id: speechKey,
                            kana: line.spaced_kana,
                            originalJp: line.original_jp,
                            kind: 'sentence',
                          })
                        }
                        aria-label={
                          isPlayingHere
                            ? `Stop Japanese audio for sentence ${index + 1}`
                            : `Listen to Japanese pronunciation for sentence ${index + 1} in panel ${panelNumber}`
                        }
                        aria-pressed={isPlayingHere}
                        data-testid={`listen-sentence-btn-${panelNumber}-${index + 1}`}
                        className="min-h-[40px] px-3 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-opacity hover:opacity-90"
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
                            <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" aria-hidden="true" />
                            <span>Loading...</span>
                          </>
                        ) : isPlayingHere ? (
                          <>
                            <Square className="w-3.5 h-3.5 shrink-0 fill-current" aria-hidden="true" />
                            <span>Stop</span>
                          </>
                        ) : (
                          <>
                            <Volume2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>Listen</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => onInspectSentence(line)}
                        aria-label={`Translate or save sentence ${index + 1} in panel ${panelNumber}`}
                        className="min-h-[40px] px-3 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-opacity hover:opacity-90"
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
                            <BookmarkCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>Saved Sentence</span>
                          </>
                        ) : (
                          <>
                            <Languages className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>Translate / Save</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Interactive Japanese line: tap any word in Spaced Kana for word translation & Language Island */}
                  {settings.showOriginalJp ? (
                    <p
                      lang="ja"
                      data-testid="dialogue-text"
                      className="reader-dialogue font-normal"
                      style={{
                        fontSize: `${settings.fontSize}px`,
                        lineHeight,
                        letterSpacing,
                        fontFamily,
                        color: 'var(--reader-text)',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => onInspectSentence(line)}
                        className="text-left inline hover:underline underline-offset-4 decoration-2 cursor-pointer"
                      >
                        {line.original_jp}
                      </button>
                    </p>
                  ) : (
                    <p
                      lang="ja"
                      data-testid="dialogue-text"
                      className="reader-dialogue font-normal"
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
                        return (
                          <React.Fragment key={`${panel.panel_id}-d-${index}-t-${tokIdx}`}>
                            {tok.isPunctuation ? (
                              <span>{tok.kana}</span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onInspectWord(tok, line)}
                                aria-label={`Translate word ${tok.kana}`}
                                className="inline rounded px-0.5 -mx-0.5 transition-colors hover:underline underline-offset-4 decoration-2 cursor-pointer"
                                style={{
                                  textDecorationLine: wordSaved ? 'underline' : undefined,
                                  textDecorationStyle: wordSaved ? 'dotted' : undefined,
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
                            {tokIdx < tokens.length - 1 ? ' ' : ''}
                          </React.Fragment>
                        );
                      })}
                    </p>
                  )}

                  {/* Optional Global Romaji (hidden by default) */}
                  {settings.showRomaji && (
                    <p
                      data-testid="dialogue-romaji"
                      className="text-base sm:text-lg font-medium tracking-wide"
                      style={{
                        color: 'var(--reader-text-muted)',
                        fontSize: `${Math.max(16, Math.round(settings.fontSize * 0.62))}px`,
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
                      className="font-semibold"
                      style={{
                        color: 'var(--reader-text)',
                        fontSize: `${Math.max(17, Math.round(settings.fontSize * 0.68))}px`,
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
