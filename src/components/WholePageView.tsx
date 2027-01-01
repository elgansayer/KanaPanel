import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Heart,
  ImageOff,
  Languages,
  Loader2,
  Pencil,
  Square,
  Volume2,
} from 'lucide-react';
import type { ChapterData, DialogueEntry, PanelData, ReaderSettings } from '../types/reader';
import { resolveMediaUrl } from '../native/devicePaths';
import { lineLanguage, lineSyncTokens, lineToSave, type LineWord } from '../utils/comicLine';
import { isReadersLanguage } from '../utils/languages';
import { fitPanel, type Size } from '../utils/panelFit';
import { makeIslandItemId } from '../utils/readerState';
import type { SyncTokenInput } from '../utils/speechSync';
import {
  groupPanelsIntoPages,
  pageIndexOfPanel,
  pagePanelsAt,
  wholePageAt,
  wholePageOwnerPanel,
  type WholePageHotspot,
} from '../utils/wholePage';
import { ComicLine } from './ComicLine';
import { pictureText, t } from '../i18n/messages';
import { Button, IconButton } from '../ui/components';

interface WholePageViewProps {
  chapter: ChapterData;
  settings: ReaderSettings;
  savedItemIds: Set<string>;
  bookmarkedPanelKeys: Set<string>;
  speakingId: string | null;
  speakingWordIndex: number | null;
  loadingSpeechId: string | null;
  /** The panel being read. The page that holds it is the page shown first. */
  initialPanelId?: string;
  direction: 'rtl' | 'ltr';
  onSpeakText: (params: {
    id: string;
    kana: string;
    originalJp?: string;
    lang?: string;
    kind: 'word' | 'sentence';
    syncTokens?: SyncTokenInput[];
  }) => void;
  onToggleBookmark: (panel: PanelData, panelNumber: number) => void;
  onInspectWord: (token: LineWord, dialogue: DialogueEntry) => void;
  onInspectSentence: (dialogue: DialogueEntry) => void;
  onEditDialogue: (panel: PanelData, lineIndex: number) => void;
  onRevealTranslation: (panelId: string, lineIndex: number, dialogue: DialogueEntry) => Promise<void>;
  /** The panel whose text is shown, so the reader's place follows this view. */
  onPanelShown: (panel: PanelData, panelNumber: number) => void;
  /** The page the reader moved to has no uncut page image, so the panel view shows its first panel. */
  onPageUnavailable: (panel: PanelData, panelNumber: number) => void;
}

/** Share of the window's height that the page may take, so the text under it stays in view. */
const PAGE_ROOM_SHARE = 0.62;

/**
 * One uncut page fitted to the space, with every speech bubble as a tap target, and the text of the
 * chosen bubble in a high-contrast area under the picture. The reader's own handlers do the work, so
 * speech, bookmarks, edits and translations behave as they do in the other layouts.
 */
export const WholePageView: React.FC<WholePageViewProps> = ({
  chapter,
  settings,
  savedItemIds,
  bookmarkedPanelKeys,
  speakingId,
  speakingWordIndex,
  loadingSpeechId,
  initialPanelId,
  direction,
  onSpeakText,
  onToggleBookmark,
  onInspectWord,
  onInspectSentence,
  onEditDialogue,
  onRevealTranslation,
  onPanelShown,
  onPageUnavailable,
}) => {
  const panels = chapter.panels;
  const pages = useMemo(() => groupPanelsIntoPages(panels), [panels]);
  const [pageIndex, setPageIndex] = useState(() => pageIndexOfPanel(panels, initialPanelId, direction));
  const [selected, setSelected] = useState<{ panelId: string; dialogueIndex: number } | null>(null);
  const [room, setRoom] = useState<Size>({ width: 0, height: 0 });
  const [loaded, setLoaded] = useState<{ url: string; image: Size } | null>(null);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const page = pages[pageIndex];
  const whole = useMemo(() => wholePageAt(panels, pageIndex, direction), [panels, pageIndex, direction]);
  const pagePanels = whole?.panels ?? [];
  const hotspots = whole?.hotspots ?? [];

  // A chapter with fewer pages than the one before it must not leave the reader past its last page.
  useEffect(() => {
    setPageIndex((current) => Math.min(current, Math.max(0, pages.length - 1)));
  }, [pages]);

  // A page without an uncut image cannot be shown whole; the panel view shows its first panel instead.
  const pageUnavailable = Boolean(page) && !whole;
  const unavailablePanel = useMemo(
    () => (pageUnavailable ? pagePanelsAt(panels, pageIndex, direction)[0] : undefined),
    [pageUnavailable, panels, pageIndex, direction]
  );
  const unavailableNumber = unavailablePanel
    ? panels.findIndex((panel) => panel.panel_id === unavailablePanel.panel_id) + 1
    : 0;
  const unavailableRef = useRef(onPageUnavailable);
  unavailableRef.current = onPageUnavailable;
  const unavailablePanelRef = useRef<PanelData | undefined>(undefined);
  unavailablePanelRef.current = unavailablePanel;
  const unavailableNumberRef = useRef(0);
  unavailableNumberRef.current = unavailableNumber;
  const unavailablePanelId = unavailablePanel?.panel_id;
  useEffect(() => {
    if (!pageUnavailable || !unavailablePanelId) return;
    const panel = unavailablePanelRef.current;
    if (panel && unavailableNumberRef.current > 0) unavailableRef.current(panel, unavailableNumberRef.current);
  }, [pageUnavailable, unavailablePanelId, unavailableNumber]);

  useLayoutEffect(() => {
    const element = stageRef.current;
    if (!element) return;
    const measure = () =>
      setRoom({
        width: element.clientWidth,
        height: Math.max(200, Math.round(window.innerHeight * PAGE_ROOM_SHARE)),
      });
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    window.addEventListener('resize', measure);
    measure();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  const imageUrl = whole?.imageUrl;
  const noteLoaded = useCallback(() => {
    const img = imgRef.current;
    if (img?.complete && img.naturalWidth > 0) {
      setLoaded({ url: imageUrl ?? '', image: { width: img.naturalWidth, height: img.naturalHeight } });
    }
  }, [imageUrl]);
  // A picture that is already in memory is ready at once and would otherwise show the loading text.
  useLayoutEffect(noteLoaded, [noteLoaded]);

  const image = loaded && imageUrl && loaded.url === imageUrl ? loaded.image : null;
  const size = image ? fitPanel(image, room, false) : null;

  // The bubble whose text is open: the one chosen, else the first bubble of the panel being read, else the first.
  const selectedSpot: WholePageHotspot | undefined = useMemo(() => {
    if (hotspots.length === 0) return undefined;
    if (selected) {
      const chosen = hotspots.find((spot) => spot.panelId === selected.panelId && spot.dialogueIndex === selected.dialogueIndex);
      if (chosen) return chosen;
    }
    return hotspots.find((spot) => spot.panelId === initialPanelId) ?? hotspots[0];
  }, [hotspots, selected, initialPanelId]);

  // The reader moved on in another layout, or a bookmark opened a panel: follow to that panel's page.
  // Only a new panel is followed, so a picture that changes (a translation arrives) keeps the page.
  const followedRef = useRef<string | undefined>(initialPanelId);
  const reportedRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (initialPanelId === followedRef.current) return;
    followedRef.current = initialPanelId;
    if (!initialPanelId) return;
    const next = pageIndexOfPanel(panels, initialPanelId, direction);
    setPageIndex((current) => (current === next ? current : next));
    // A target from outside (a bookmark or the scrolling pages) replaces the open bubble, even
    // when it is on the same page. Our own report comes back as the same panel and keeps it.
    if (reportedRef.current !== initialPanelId) setSelected(null);
  }, [panels, initialPanelId, direction]);

  // A wordless page has no hotspots, so the page's own first panel is its place to report.
  const selectedPanelId = selectedSpot?.panelId;
  const owner = useMemo(
    () => wholePageOwnerPanel(whole, selectedPanelId),
    [whole, selectedPanelId]
  );
  const ownerNumber = owner ? panels.findIndex((panel) => panel.panel_id === owner.panel_id) + 1 : 0;
  const lineIndex = selectedSpot?.dialogueIndex ?? 0;
  const line = owner?.dialogues[lineIndex];

  // The place follows the panel whose text is open. Reporting through refs keeps the app's own
  // progress writes from starting this again, which would never settle.
  const shownRef = useRef(onPanelShown);
  shownRef.current = onPanelShown;
  const ownerRef = useRef<PanelData | undefined>(undefined);
  ownerRef.current = owner;
  const ownerId = owner?.panel_id;
  useEffect(() => {
    const panel = ownerRef.current;
    if (panel && ownerNumber > 0) {
      reportedRef.current = panel.panel_id;
      shownRef.current(panel, ownerNumber);
    }
    // Only the panel itself starts a report, not a new picture of the same panel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ownerId, ownerNumber]);

  if (!whole || !page) return null;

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
  const pageNumber = whole.pageNumber ?? pageIndex + 1;
  const language = line ? lineLanguage(line) : '';
  const speechKey = owner ? `panel-${owner.panel_id}-d-${lineIndex}` : '';
  const isPlayingHere = Boolean(speechKey) && speakingId === speechKey;
  const isLoadingHere = Boolean(speechKey) && loadingSpeechId === speechKey;
  const sentenceSaved = line ? savedItemIds.has(makeIslandItemId('sentence', lineToSave(line), language)) : false;
  const isBookmarked = owner ? bookmarkedPanelKeys.has(`${chapter.chapter_id}::${owner.panel_id}`) : false;
  const failed = failedUrl === imageUrl;

  return (
    <div className="px-4 sm:px-6 py-4 space-y-4 min-w-0 max-w-full">
      <div ref={stageRef} className="w-full max-w-full flex justify-center" style={{ minHeight: 200 }}>
        {failed ? (
          <div className="m-auto flex flex-col items-center gap-3 p-6 text-center" style={{ color: 'var(--reader-text-muted)' }}>
            <ImageOff className="w-8 h-8" aria-hidden="true" />
            <p className="text-base font-medium">{t('Page {pageNumber} could not load right now.', { pageNumber })}</p>
          </div>
        ) : !image ? (
          <div className="m-auto flex flex-col items-center gap-2 text-sm font-semibold" style={{ color: 'var(--reader-text-muted)' }}>
            <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" />
            <span>{t('Loading page {pageNumber}...', { pageNumber })}</span>
          </div>
        ) : null}
        {/* The places in a picture are counted from the left */}
        <div
          dir="ltr"
          className={`relative shrink-0 m-auto ${image ? '' : 'hidden'}`}
          style={{ width: size?.width, height: size?.height }}
        >
            <img
              ref={imgRef}
              data-testid="whole-page-image"
              src={resolveMediaUrl(whole.imageUrl)}
              alt={(page[0]?.alt && pictureText(page[0].alt)) || t('Page {pageNumber}', { pageNumber })}
              draggable={false}
              referrerPolicy="no-referrer"
              onLoad={noteLoaded}
              onError={() => setFailedUrl(whole.imageUrl)}
              className="block w-full h-full"
            />
            {image && hotspots.map((spot) => {
              const isSelected =
                selectedSpot?.panelId === spot.panelId && selectedSpot.dialogueIndex === spot.dialogueIndex;
              const bubbleNum = spot.readingIndex + 1;
              const spotPanel = pagePanels.find((entry) => entry.panel.panel_id === spot.panelId)?.panel;
              const spotPanelNumber = spotPanel ? panels.findIndex((panel) => panel.panel_id === spotPanel.panel_id) + 1 : 0;
              return (
                <button
                  key={`${spot.panelId}-bubble-${spot.dialogueIndex}`}
                  type="button"
                  data-testid={`whole-page-bubble-${bubbleNum}`}
                  aria-label={t('Show text for speech bubble {bubbleNum} in panel {panelNumber}', {
                    bubbleNum,
                    panelNumber: spotPanelNumber,
                  })}
                  aria-pressed={isSelected}
                  onClick={() => setSelected({ panelId: spot.panelId, dialogueIndex: spot.dialogueIndex })}
                  className="absolute min-h-[44px] min-w-[44px] rounded-xl cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2"
                  style={{
                    top: `${spot.topPct}%`,
                    left: `${spot.leftPct}%`,
                    width: `${spot.widthPct}%`,
                    height: `${spot.heightPct}%`,
                    border: isSelected ? '3px solid var(--reader-accent)' : '2px dashed var(--reader-accent)',
                    backgroundColor: isSelected ? 'rgba(255, 214, 10, 0.24)' : 'rgba(15, 23, 42, 0.16)',
                    boxShadow: isSelected ? '0 0 0 3px rgba(0, 0, 0, 0.45)' : undefined,
                  }}
                />
              );
            })}
        </div>
      </div>

      {/* The text of the chosen bubble, in the reader's own colours */}
      <section
        aria-label={t('Page {pageNumber}', { pageNumber })}
        data-testid="whole-page-text"
        className="rounded-2xl border p-4 sm:p-6 space-y-4 min-w-0 max-w-full"
        style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-bg)', color: 'var(--reader-text)' }}
      >
        <div
          className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold tabular-nums"
          style={{ color: 'var(--reader-text-muted)' }}
        >
          <div className="flex items-center gap-2">
            <span>{t('Page {pageNumber}', { pageNumber })}</span>
            {owner && ownerNumber > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>{t('Panel {panelNumber} / {totalPanels}', { panelNumber: ownerNumber, totalPanels: panels.length })}</span>
              </>
            )}
          </div>
          {owner && (
            <IconButton variant="unstyled"
              type="button"
              onClick={() => onToggleBookmark(owner, ownerNumber)}
              aria-pressed={isBookmarked}
              aria-label={t('Favourites')}
              data-testid="whole-page-bookmark-btn"
              className={iconButton}
              style={isBookmarked ? accentStyle : plainStyle}
            >
              <Heart className="w-5 h-5" fill={isBookmarked ? 'currentColor' : 'none'} aria-hidden="true" />
            </IconButton>
          )}
        </div>

        {!owner || !line ? (
          <p className="text-base" style={{ color: 'var(--reader-text-muted)' }}>
            {t('No text to read for this panel.')}
          </p>
        ) : (
          <div role="group" aria-label={t('Text {index}', { index: lineIndex + 1 })} className="space-y-3 min-w-0 max-w-full">
            <div className="flex items-center gap-2">
              <span className="flex-1 min-w-0 truncate text-sm font-bold" style={{ color: 'var(--reader-text-muted)' }}>
                {settings.showSpeakerLabels && line.speaker_id && t(line.speaker_id)}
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
                data-testid="whole-page-listen-btn"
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
                  data-testid="whole-page-translate-btn"
                  className={iconButton}
                  style={sentenceSaved ? accentStyle : plainStyle}
                >
                  <Languages className="w-5 h-5" aria-hidden="true" />
                </IconButton>
              )}
              <IconButton variant="unstyled"
                type="button"
                onClick={() => onEditDialogue(owner, lineIndex)}
                aria-label={t('Edit text')}
                data-testid="whole-page-edit-btn"
                className={iconButton}
                style={plainStyle}
              >
                <Pencil className="w-5 h-5" aria-hidden="true" />
              </IconButton>
            </div>

            <ComicLine
              line={line}
              settings={settings}
              savedItemIds={savedItemIds}
              spokenWordIndex={isPlayingHere ? speakingWordIndex : null}
              testId="whole-page-dialogue"
              onInspectWord={onInspectWord}
              onInspectSentence={onInspectSentence}
              onRevealTranslation={(dialogue) => onRevealTranslation(owner.panel_id, lineIndex, dialogue)}
            />
          </div>
        )}
      </section>

      <nav aria-label={t('Page {pageNumber}', { pageNumber })} className="flex items-center justify-between gap-3">
        <Button variant="unstyled"
          type="button"
          data-testid="whole-page-prev-btn"
          disabled={pageIndex <= 0}
          onClick={() => {
            setSelected(null);
            setPageIndex((current) => Math.max(0, current - 1));
          }}
          aria-label={t('Previous page')}
          className="min-h-[56px] px-5 py-3 rounded-xl border font-bold text-base inline-flex items-center gap-2 disabled:opacity-35"
          style={plainStyle}
        >
          <ChevronLeft className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span>{t('Previous page')}</span>
        </Button>
        <span className="text-sm font-bold tabular-nums" style={{ color: 'var(--reader-text-muted)' }}>
          {t('Page {pageNumber}', { pageNumber })}
        </span>
        <Button variant="unstyled"
          type="button"
          data-testid="whole-page-next-btn"
          disabled={pageIndex >= pages.length - 1}
          onClick={() => {
            setSelected(null);
            setPageIndex((current) => Math.min(pages.length - 1, current + 1));
          }}
          aria-label={t('Next page')}
          className="min-h-[56px] px-5 py-3 rounded-xl border font-bold text-base inline-flex items-center gap-2 disabled:opacity-35"
          style={plainStyle}
        >
          <span>{t('Next page')}</span>
          <ChevronRight className="w-5 h-5 shrink-0" aria-hidden="true" />
        </Button>
      </nav>
    </div>
  );
};
