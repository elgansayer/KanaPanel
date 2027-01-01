import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Copy,
  Heart,
  ImageOff,
  Languages,
  Loader2,
  Pencil,
  RefreshCw,
  Square,
  Volume2,
  ZoomIn,
} from 'lucide-react';
import type { DialogueEntry, PanelData, ReaderSettings } from '../types/reader';
import { ComicImage } from './ComicImage';
import { useStudyImageUrl } from './OfflineStudy';
import { lineLanguage, lineSyncTokens, lineToCopy, lineToSave, pageSide, type LineWord } from '../utils/comicLine';
import { isReadersLanguage } from '../utils/languages';
import type { SyncTokenInput } from '../utils/speechSync';
import { makeIslandItemId } from '../utils/readerState';
import { ComicLine } from './ComicLine';
import { pictureText, t } from '../i18n/messages';
import { Button, IconButton } from '../ui/components';

interface PanelStreamItemProps {
  panel: PanelData;
  panelNumber: number;
  totalPanels: number;
  settings: ReaderSettings;
  savedItemIds: Set<string>;
  isBookmarked: boolean;
  isHighlighted?: boolean;
  highlightedDialogueIndex?: number | null;
  speakingId: string | null;
  activeWordIndex?: number | null;
  loadingSpeechId: string | null;
  onSpeakText: (params: {
    id: string;
    kana: string;
    originalJp?: string;
    lang?: string;
    kind: 'word' | 'sentence';
    syncTokens?: SyncTokenInput[];
  }) => void;
  onToggleBookmark: (panel: PanelData, panelNumber: number) => void;
  onZoomPanel: (panel: PanelData, panelNumber: number) => void;
  onInspectWord: (token: LineWord, dialogue: DialogueEntry) => void;
  onInspectSentence: (dialogue: DialogueEntry) => void;
  onEditDialogue: (panel: PanelData, lineIndex: number) => void;
  onRevealTranslation: (panelId: string, lineIndex: number, dialogue: DialogueEntry) => Promise<boolean>;
}

export const PanelStreamItem: React.FC<PanelStreamItemProps> = ({
  panel,
  panelNumber,
  totalPanels,
  settings,
  savedItemIds,
  isBookmarked,
  isHighlighted = false,
  highlightedDialogueIndex = null,
  speakingId,
  activeWordIndex = null,
  loadingSpeechId,
  onSpeakText,
  onToggleBookmark,
  onZoomPanel,
  onInspectWord,
  onInspectSentence,
  onEditDialogue,
  onRevealTranslation,
}) => {
  const studyImageUrl = useStudyImageUrl();
  const [retry, setRetry] = useState({ url: '', count: 0 });
  const retryToken = retry.url === panel.image_url ? retry.count : 0;
  const effectiveImageSrc =
    retryToken > 0
      ? `${panel.image_url}${panel.image_url.includes('?') ? '&' : '?'}retry=${retryToken}`
      : panel.image_url;
  const imageSrc = studyImageUrl(panel.image_url, effectiveImageSrc);
  // Which address loaded or failed, so a new one starts anew. An effect that resets this would run after a
  // picture that is on the phone has already loaded, and hide it for good.
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [copyErrorKey, setCopyErrorKey] = useState<string | null>(null);
  const imageLoaded = loadedSrc === imageSrc;
  const imageError = failedSrc === imageSrc;
  const highlightedDialogueRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (highlightedDialogueIndex !== null) highlightedDialogueRef.current?.focus({ preventScroll: true });
  }, [highlightedDialogueIndex]);

  const iconButton = 'min-h-[48px] min-w-[48px] rounded-xl border inline-flex items-center justify-center shrink-0';
  const plainStyle = {
    borderColor: 'var(--reader-border)',
    backgroundColor: 'var(--reader-surface)',
    color: 'var(--reader-text)',
  };
  const accentStyle = {
    borderColor: 'var(--reader-accent)',
    backgroundColor: 'var(--reader-accent)',
    color: 'var(--reader-accent-fg)',
  };

  return (
    <article
      data-panel-id={panel.panel_id}
      aria-label={t('Panel {panelNumber} of {totalPanels}', { panelNumber, totalPanels })}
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
            <p className="text-sm sm:text-base font-medium max-w-sm">{t('Page {pageNumber} could not load right now.', { pageNumber: panel.page_number ?? panelNumber })}</p>
            <Button variant="unstyled"
              type="button"
              onClick={() => setRetry({ url: panel.image_url, count: retryToken + 1 })}
              className="min-h-[48px] px-4 rounded-xl border text-sm font-bold inline-flex items-center gap-2"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-bg)',
                color: 'var(--reader-text)',
              }}
            >
              <RefreshCw className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{t('Try again')}</span>
            </Button>
          </div>
        ) : (
          // An enlarged page starts at the side where reading starts
          <div data-page-slide dir={pageSide(panel)} className="overflow-x-auto [touch-action:pan-x_pan-y]">
            <Button variant="unstyled"
              type="button"
              dir="ltr"
              onClick={() => onZoomPanel(panel, panelNumber)}
              aria-label={t('Zoom panel {panelNumber} of {totalPanels}', { panelNumber, totalPanels })}
              style={{ width: 'calc(var(--page-zoom, 1) * 100%)' }}
              className={`group relative block text-start cursor-zoom-in focus-visible:outline-offset-[-3px] ${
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
                  <span className="text-sm font-semibold tabular-nums">
                    {t('Loading page {pageNumber}...', { pageNumber: panel.page_number ?? panelNumber })}
                  </span>
                </div>
              )}

              <ComicImage
                src={imageSrc}
                alt={(panel.alt && pictureText(panel.alt)) || t('Comic panel {panelNumber}', { panelNumber })}
                loading={panelNumber <= 4 ? 'eager' : 'lazy'}
                decoding="async"
                referrerPolicy="no-referrer"
                onLoad={() => setLoadedSrc(imageSrc)}
                onError={() => setFailedSrc(imageSrc)}
                className={`w-full max-w-full h-auto block select-none transition-opacity duration-200 ${
                  imageLoaded ? 'opacity-100' : 'opacity-0'
                }`}
              />

              {imageLoaded && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-3 end-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold opacity-90 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-visible:opacity-100 transition-opacity shadow-sm"
                  style={{
                    backgroundColor: 'var(--reader-accent)',
                    color: 'var(--reader-accent-fg)',
                  }}
                >
                  <ZoomIn className="w-4 h-4 shrink-0" />
                  <span>{t('Zoom')}</span>
                </span>
              )}
            </Button>
          </div>
        )}
      </div>

      {/* Reflowable accessible dialogue stream immediately below the panel */}
      <div className="px-4 sm:px-6 pt-5 sm:pt-6 min-w-0 max-w-full">
        <div
          className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold tabular-nums mb-4"
          style={{ color: 'var(--reader-text-muted)' }}
        >
          <div className="flex items-center gap-2">
            <span>{t('Panel {panelNumber} / {totalPanels}', { panelNumber, totalPanels })}
            </span>
            {panel.page_number !== undefined && (
              <>
                <span aria-hidden="true">·</span>
                <span>{t('Page {pageNumber}', { pageNumber: panel.page_number })}</span>
              </>
            )}
          </div>

          <IconButton variant="unstyled"
            type="button"
            onClick={() => onToggleBookmark(panel, panelNumber)}
            aria-pressed={isBookmarked}
            aria-label={t('Favourites')}
            data-testid={`bookmark-panel-btn-${panelNumber}`}
            className={iconButton}
            style={isBookmarked ? accentStyle : plainStyle}
          >
            <Heart className="w-5 h-5" fill={isBookmarked ? 'currentColor' : 'none'} aria-hidden="true" />
          </IconButton>
        </div>

        {panel.dialogues.length === 0 ? (
          <p className="text-base" style={{ color: 'var(--reader-text-muted)' }}>
            {t('No text to read for this panel.')}
          </p>
        ) : (
          <div className="space-y-7 min-w-0">
            {panel.dialogues.map((line, index) => {
              const language = lineLanguage(line);
              const sentenceSaved = savedItemIds.has(makeIslandItemId('sentence', lineToSave(line), language));
              const speechKey = `panel-${panel.panel_id}-d-${index}`;
              const isPlayingHere = speakingId === speechKey;
              const isLoadingHere = loadingSpeechId === speechKey;

              return (
                <div
                  key={`${panel.panel_id}-d-${index}`}
                  role="group"
                  aria-label={t('Text {index}', { index: index + 1 })}
                  className="space-y-3 min-w-0 max-w-full rounded-lg transition-shadow duration-300"
                  style={{ boxShadow: highlightedDialogueIndex === index ? '0 0 0 3px var(--reader-accent)' : undefined }}
                  tabIndex={highlightedDialogueIndex === index ? -1 : undefined}
                  ref={highlightedDialogueIndex === index ? highlightedDialogueRef : undefined}
                >
                  <div className="flex items-center gap-2">
                    <span className="flex-1 min-w-0 truncate text-sm font-bold" style={{ color: 'var(--reader-text-muted)' }}>
                      {settings.showSpeakerLabels && line.speaker_id && t(line.speaker_id)}
                      {line.reader_edited && (
                        <>
                          {settings.showSpeakerLabels && line.speaker_id ? ' · ' : ''}
                          <span data-testid={`edited-line-badge-${panelNumber}-${index + 1}`}>
                            {line.reader_added ? t('Added bubble') : t('Edited')}
                          </span>
                        </>
                      )}
                    </span>
                    <Button variant="unstyled"
                      type="button"
                      onClick={() =>
                        onSpeakText({
                          id: speechKey,
                          kana: line.spaced_kana,
                          originalJp: line.original_jp,
                          lang: language,
                          kind: 'sentence',
                          syncTokens: lineSyncTokens(line, settings),
                        })
                      }
                      aria-label={isPlayingHere ? t('Stop') : t('Listen')}
                      data-testid={`listen-sentence-btn-${panelNumber}-${index + 1}`}
                      className={iconButton}
                      style={isPlayingHere || isLoadingHere ? accentStyle : plainStyle}
                    >
                      {isLoadingHere ? (
                        <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                      ) : isPlayingHere ? (
                        <Square className="w-5 h-5 fill-current" aria-hidden="true" />
                      ) : (
                        <Volume2 className="w-5 h-5" aria-hidden="true" />
                      )}
                    </Button>
                    {!isReadersLanguage(language, settings.readerLanguage) && (
                      <IconButton variant="unstyled"
                        type="button"
                        onClick={() => onInspectSentence(line)}
                        aria-label={sentenceSaved ? t('Translate (saved)') : t('Translate')}
                        data-testid={`translate-sentence-btn-${panelNumber}-${index + 1}`}
                        className={iconButton}
                        style={sentenceSaved ? accentStyle : plainStyle}
                      >
                        <Languages className="w-5 h-5" aria-hidden="true" />
                      </IconButton>
                    )}
                    <IconButton variant="unstyled"
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(lineToCopy(line).text);
                          setCopyErrorKey((current) => (current === speechKey ? null : current));
                        } catch {
                          setCopyErrorKey(speechKey);
                        }
                      }}
                      aria-label={t('Copy')}
                      data-testid={`copy-sentence-btn-${panelNumber}-${index + 1}`}
                      className={iconButton}
                      style={plainStyle}
                    >
                      <Copy className="w-5 h-5" aria-hidden="true" />
                    </IconButton>
                    <IconButton variant="unstyled"
                      type="button"
                      onClick={() => onInspectSentence(line)}
                      aria-label={t('Save')}
                      data-testid={`save-sentence-btn-${panelNumber}-${index + 1}`}
                      className={iconButton}
                      style={plainStyle}
                    >
                      <Bookmark className="w-5 h-5" aria-hidden="true" />
                    </IconButton>
                    <IconButton variant="unstyled"
                      type="button"
                      onClick={() => onEditDialogue(panel, index)}
                      aria-label={t('Edit text')}
                      data-testid={`edit-sentence-btn-${panelNumber}-${index + 1}`}
                      className={iconButton}
                      style={plainStyle}
                    >
                      <Pencil className="w-5 h-5" aria-hidden="true" />
                    </IconButton>
                  </div>

                  {copyErrorKey === speechKey && (
                    <p
                      role="alert"
                      data-testid={`copy-sentence-error-${panelNumber}-${index + 1}`}
                      className="text-sm font-bold"
                      style={{ color: 'var(--reader-accent)' }}
                    >
                      {t('Something went wrong')}
                    </p>
                  )}

                  {line.edit_conflict && (
                    <p
                      role="status"
                      data-testid={`edit-conflict-note-${panelNumber}-${index + 1}`}
                      className="text-sm font-bold"
                      style={{ color: 'var(--reader-accent)' }}
                    >
                      {t('OCR changed this line. Your edit was kept for review.')}
                    </p>
                  )}

                  <ComicLine
                    panelId={panel.panel_id}
                    lineIndex={index}
                    line={line}
                    settings={settings}
                    savedItemIds={savedItemIds}
                    spokenWordIndex={isPlayingHere ? activeWordIndex : null}
                    testId="dialogue"
                    onInspectWord={onInspectWord}
                    onInspectSentence={onInspectSentence}
                    onRevealTranslation={(dialogue) => onRevealTranslation(panel.panel_id, index, dialogue)}
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </article>
  );
};
