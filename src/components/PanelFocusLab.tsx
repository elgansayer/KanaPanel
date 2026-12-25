import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Eye,
  EyeOff,
  ImageOff,
  Languages,
  Loader2,
  MessageSquareText,
  Rows3,
  ScanSearch,
  Scissors,
  Square,
  Volume2,
  ZoomIn,
} from 'lucide-react';
import type { ChapterData, DialogueEntry, PanelData, ReaderSettings } from '../types/reader';
import { resolveMediaUrl } from '../native/devicePaths';
import { STORE_BUILD } from '../native/storeBuild';
import {
  resolveDialogueRomaji,
  resolveDialogueTokens,
  resolveDialogueTranslation,
  segmentOriginalJpTokens,
  shouldInsertSpaceBetweenTokens,
  type ResolvedWordToken,
} from '../utils/japaneseLanguage';
import type { ConversionProgress } from '../utils/conversionClient';
import { ConversionProgressBar } from './ConversionProgressBar';
import { findPanelIndex, pendingPanelWork, resolveBubbleHotspots } from '../utils/panelSplitter';
import type { SyncTokenInput } from '../utils/speechSync';
import {
  getFontCssFamily,
  LETTER_SPACING_VALUES,
  LINE_HEIGHT_VALUES,
  makeIslandItemId,
  scalePx,
} from '../utils/readerState';

export type PanelLabNavigationMode = 'swipe' | 'scroll';

interface PanelFocusLabProps {
  chapter: ChapterData;
  settings: ReaderSettings;
  savedItemIds: Set<string>;
  bookmarkedPanelKeys: Set<string>;
  speakingId: string | null;
  speakingWordIndex: number | null;
  loadingSpeechId: string | null;
  splittingPanels: boolean;
  splitProgress: ConversionProgress;
  splitError: string | null;
  isSignedIn: boolean;
  /** Where reading stopped in this chapter. Followed until the reader moves. */
  savedPanelId?: string;
  /** A bookmark to open now. `onJumped` clears it, so opening Panel Lab again does not repeat it. */
  jumpTo: { panelId: string } | null;
  onJumped: () => void;
  onPanelShown: (panel: PanelData, panelNumber: number) => void;
  onToggleBubbleZoom: () => void;
  onRequestSplitPanels: () => void;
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
  hasPrevChapter: boolean;
  hasNextChapter: boolean;
  onPrevChapter: () => void;
  onNextChapter: () => void;
}

interface InteractivePanelCanvasProps {
  panel: PanelData;
  panelNumber: number;
  totalPanels: number;
  activeDialogueIndex: number | null;
  showBubbleHints: boolean;
  compactStage?: boolean;
  zoomToBubble: boolean;
  onSelectBubble: (dialogueIndex: number) => void;
  onToggleFirstBubble: () => void;
}

const InteractivePanelCanvas: React.FC<InteractivePanelCanvasProps> = ({
  panel,
  panelNumber,
  totalPanels,
  activeDialogueIndex,
  showBubbleHints,
  compactStage = false,
  zoomToBubble,
  onSelectBubble,
  onToggleFirstBubble,
}) => {
  const [imageError, setImageError] = useState(false);
  const [imageLoaded, setImageLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setImageError(false);
    const imgEl = imgRef.current;
    if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
      setImageLoaded(true);
    } else {
      setImageLoaded(false);
    }
  }, [panel.image_url]);

  const hotspots = useMemo(() => resolveBubbleHotspots(panel.dialogues), [panel.dialogues]);

  // Bring the open bubble to the middle, as large as fits. Guessed positions are not worth enlarging.
  const zoomSpot =
    zoomToBubble && imageLoaded && activeDialogueIndex !== null ? hotspots[activeDialogueIndex] : undefined;
  const zoomScale = zoomSpot?.hasExactBox
    ? Math.min(4, Math.max(1.5, Math.min(85 / zoomSpot.widthPct, 85 / zoomSpot.heightPct)))
    : 1;
  const zoomTransform =
    zoomSpot && zoomScale > 1
      ? `translate(${(50 - zoomSpot.centerXPct) * zoomScale}%, ${(50 - zoomSpot.centerYPct) * zoomScale}%) scale(${zoomScale})`
      : undefined;

  if (imageError) {
    return (
      <div
        className="w-full min-h-[260px] rounded-2xl border flex flex-col items-center justify-center gap-3 p-6 text-center"
        style={{
          backgroundColor: 'var(--reader-surface)',
          borderColor: 'var(--reader-border)',
          color: 'var(--reader-text-muted)',
        }}
      >
        <ImageOff className="w-8 h-8" aria-hidden="true" />
        <p className="text-sm font-medium">Panel {panelNumber} image could not load.</p>
      </div>
    );
  }

  return (
    <div
      className={`relative flex items-center justify-center w-full select-none ${zoomTransform ? 'overflow-hidden rounded-lg' : ''}`}
      style={{ backgroundColor: 'var(--reader-panel-bg)' }}
    >
      {/* Shrink-wrapped container so percentage bubble boxes align pixel-perfectly with the image */}
      <div
        data-testid={`panel-canvas-${panelNumber}`}
        className="relative inline-block max-w-full leading-none transition-transform duration-200 motion-reduce:transition-none"
        style={{ transform: zoomTransform }}
      >
        {!imageLoaded && (
          <div
            aria-hidden="true"
            className="w-[300px] sm:w-[480px] h-[280px] sm:h-[380px] flex flex-col items-center justify-center gap-2 rounded-xl"
            style={{ color: 'var(--reader-text-muted)' }}
          >
            <Loader2 className="w-6 h-6 animate-spin" />
            <span className="text-xs font-semibold tabular-nums">
              Loading Panel {panelNumber}...
            </span>
          </div>
        )}

        <img
          ref={imgRef}
          src={resolveMediaUrl(panel.image_url)}
          alt={panel.alt || `Manga panel ${panelNumber} of ${totalPanels}`}
          draggable={false}
          referrerPolicy="no-referrer"
          onLoad={() => setImageLoaded(true)}
          onError={() => {
            setImageLoaded(false);
            setImageError(true);
          }}
          onClick={() => {
            if (panel.dialogues.length > 0 && hotspots.every((h) => !h.hasExactBox)) {
              onToggleFirstBubble();
            }
          }}
          className={`block max-w-full w-auto h-auto rounded-lg transition-opacity duration-200 ${
            compactStage ? 'max-h-[40vh] sm:max-h-[56vh]' : 'max-h-[54vh] sm:max-h-[66vh]'
          } ${imageLoaded ? 'opacity-100' : 'opacity-0 absolute inset-0'}`}
        />

        {/* Interactive speech-bubble tap zones directly on the panel artwork */}
        {imageLoaded &&
          hotspots.map((spot) => {
            const isSelected = activeDialogueIndex === spot.dialogueIndex;
            const bubbleNum = spot.dialogueIndex + 1;
            return (
              <button
                key={`${panel.panel_id}-bubble-${spot.dialogueIndex}`}
                type="button"
                data-testid={`panel-bubble-hotspot-${panelNumber}-${bubbleNum}`}
                aria-label={`Show text for speech bubble ${bubbleNum} in panel ${panelNumber}`}
                aria-pressed={isSelected}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectBubble(spot.dialogueIndex);
                }}
                className="absolute min-h-[44px] min-w-[44px] rounded-xl transition-transform duration-150 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 cursor-pointer"
                style={{
                  top: `${spot.topPct}%`,
                  left: `${spot.leftPct}%`,
                  width: `${spot.widthPct}%`,
                  height: `${spot.heightPct}%`,
                  // Enlarged, the marks would grow too and cover the text being read
                  border: zoomTransform
                    ? `${isSelected ? 3 / zoomScale : 0}px solid var(--reader-accent)`
                    : isSelected
                    ? '3px solid var(--reader-accent)'
                    : showBubbleHints
                      ? '2px dashed var(--reader-accent)'
                      : '2px solid transparent',
                  backgroundColor: zoomTransform
                    ? 'transparent'
                    : isSelected
                    ? 'rgba(255, 214, 10, 0.24)'
                    : showBubbleHints
                      ? 'rgba(15, 23, 42, 0.16)'
                      : 'transparent',
                  boxShadow: isSelected && !zoomTransform ? '0 0 0 3px rgba(0, 0, 0, 0.45)' : undefined,
                }}
              >
                {(showBubbleHints || isSelected) && !zoomTransform && (
                  <span
                    aria-hidden="true"
                    className="absolute -top-2.5 -right-2.5 w-6 h-6 rounded-full text-[11px] font-extrabold tabular-nums flex items-center justify-center shadow-md"
                    style={{
                      backgroundColor: isSelected ? 'var(--reader-accent)' : 'var(--reader-surface)',
                      color: isSelected ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                      border: '1.5px solid var(--reader-accent)',
                    }}
                  >
                    {bubbleNum}
                  </span>
                )}
              </button>
            );
          })}
      </div>
    </div>
  );
};

export const PanelFocusLab: React.FC<PanelFocusLabProps> = ({
  chapter,
  settings,
  savedItemIds,
  bookmarkedPanelKeys,
  speakingId,
  speakingWordIndex,
  loadingSpeechId,
  splittingPanels,
  splitProgress,
  splitError,
  isSignedIn,
  savedPanelId,
  jumpTo,
  onJumped,
  onPanelShown,
  onToggleBubbleZoom,
  onRequestSplitPanels,
  onSpeakText,
  onToggleBookmark,
  onZoomPanel,
  onInspectWord,
  onInspectSentence,
  hasPrevChapter,
  hasNextChapter,
  onPrevChapter,
  onNextChapter,
}) => {
  const panels = chapter.panels;
  const totalPanels = panels.length;

  const [navMode, setNavMode] = useState<PanelLabNavigationMode>('swipe');
  const [activeIndex, setActiveIndex] = useState(0);
  const [selectedDialogueIndex, setSelectedDialogueIndex] = useState<number | null>(null);
  const [showBubbleHints, setShowBubbleHints] = useState(true);
  const [dragOffsetX, setDragOffsetX] = useState(0);

  const dragStartRef = useRef<{ x: number; y: number; active: boolean } | null>(null);
  // A swipe may start on a bubble; its release must not also count as a tap.
  const draggedRef = useRef(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const scrollCardRefs = useRef<Array<HTMLDivElement | null>>([]);

  // The saved place may arrive from the account after the chapter opens. It is followed only until
  // the reader moves, because after that the reader's own movement is the saved place.
  const movedRef = useRef(false);
  const lastPanelIdRef = useRef<string | undefined>(undefined);
  const openedRef = useRef<{ chapterId: string; total: number } | null>(null);

  const showScrollCard = useCallback((index: number) => {
    const root = scrollContainerRef.current;
    const card = scrollCardRefs.current[index];
    if (root && card) root.scrollTop += card.getBoundingClientRect().top - root.getBoundingClientRect().top;
  }, []);

  useEffect(() => {
    const opened = openedRef.current;
    const sameChapter = opened?.chapterId === chapter.chapter_id;
    if (sameChapter && opened.total === totalPanels && (movedRef.current || !savedPanelId)) return;
    openedRef.current = { chapterId: chapter.chapter_id, total: totalPanels };
    if (!sameChapter) movedRef.current = false;
    const index = Math.max(0, findPanelIndex(panels, movedRef.current ? lastPanelIdRef.current : savedPanelId));
    setActiveIndex(index);
    setSelectedDialogueIndex(null);
    setDragOffsetX(0);
    showScrollCard(index);
  }, [chapter.chapter_id, panels, savedPanelId, showScrollCard, totalPanels]);

  const labSectionRef = useRef<HTMLElement | null>(null);

  /** Moves the chapter heading out of the way once the reader starts using the panels. */
  const makeRoomForPanel = useCallback(() => {
    const lab = labSectionRef.current;
    if (lab && lab.getBoundingClientRect().top > 80) lab.scrollIntoView({ behavior: 'auto', block: 'start' });
  }, []);

  /** Every move by the reader goes through here, so the place is always saved. */
  const moveTo = useCallback(
    (index: number) => {
      movedRef.current = true;
      makeRoomForPanel();
      setActiveIndex(index);
      const panel = panels[index];
      if (!panel) return;
      lastPanelIdRef.current = panel.panel_id;
      onPanelShown(panel, index + 1);
    },
    [makeRoomForPanel, onPanelShown, panels]
  );

  useEffect(() => {
    if (!jumpTo) return;
    onJumped();
    const index = findPanelIndex(panels, jumpTo.panelId);
    if (index < 0) return;
    moveTo(index);
    setSelectedDialogueIndex(null);
    showScrollCard(index);
  }, [jumpTo, moveTo, onJumped, panels, showScrollCard]);

  useEffect(() => {
    if (navMode === 'scroll') showScrollCard(activeIndex);
    // Opens the scroll view at the current panel; later scrolling is the reader's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navMode]);

  // Have the next panels ready before the reader gets to them.
  useEffect(() => {
    for (const panel of panels.slice(activeIndex + 1, activeIndex + 3)) {
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.src = resolveMediaUrl(panel.image_url);
    }
  }, [activeIndex, panels]);

  useEffect(() => {
    if (selectedDialogueIndex !== null) makeRoomForPanel();
  }, [makeRoomForPanel, selectedDialogueIndex]);

  const safeIndex = Math.max(0, Math.min(Math.max(0, totalPanels - 1), activeIndex));
  const activePanel: PanelData | undefined = panels[safeIndex];
  const activeDialogues = activePanel?.dialogues ?? [];
  const activeDialogue: DialogueEntry | null =
    selectedDialogueIndex !== null && activeDialogues[selectedDialogueIndex]
      ? activeDialogues[selectedDialogueIndex]
      : null;

  const panelWork = useMemo(() => pendingPanelWork(panels, isSignedIn), [panels, isSignedIn]);
  // +1 when swiping left opens the next panel, -1 when swiping right does (Japanese page order).
  const leftStep = settings.panelSwipeNext === 'right' ? -1 : 1;

  const goToPanel = useCallback(
    (nextIndex: number) => {
      const clamped = Math.max(0, Math.min(totalPanels - 1, nextIndex));
      if (clamped !== safeIndex) {
        moveTo(clamped);
        // Hide bottom text dock on panel change (spoiler-free until tapped)
        setSelectedDialogueIndex(null);
      }
      if (navMode === 'scroll' && scrollCardRefs.current[clamped]) {
        scrollCardRefs.current[clamped]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    },
    [moveTo, navMode, safeIndex, totalPanels]
  );

  // Keyboard shortcuts for desktop swipe navigation + Escape to close bottom dock
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'Escape' && selectedDialogueIndex !== null) {
        setSelectedDialogueIndex(null);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goToPanel(safeIndex + leftStep);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goToPanel(safeIndex - leftStep);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goToPanel, leftStep, safeIndex, selectedDialogueIndex]);

  // Track active panel automatically while vertical snap-scrolling
  useEffect(() => {
    if (navMode !== 'scroll') return;
    const root = scrollContainerRef.current;
    if (!root) return;

    const observer = new IntersectionObserver(
      (entries) => {
        let bestIdx = -1;
        let bestRatio = 0;
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio > bestRatio) {
            const idxAttr = entry.target.getAttribute('data-panel-idx');
            const parsed = idxAttr ? Number.parseInt(idxAttr, 10) : -1;
            if (Number.isFinite(parsed) && parsed >= 0) {
              bestRatio = entry.intersectionRatio;
              bestIdx = parsed;
            }
          }
        }
        if (bestIdx >= 0 && bestIdx !== safeIndex) {
          moveTo(bestIdx);
          setSelectedDialogueIndex(null);
        }
      },
      { root, threshold: [0.55, 0.75] }
    );

    scrollCardRefs.current.forEach((node) => {
      if (node) observer.observe(node);
    });
    return () => observer.disconnect();
  }, [moveTo, navMode, safeIndex, totalPanels]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (navMode !== 'swipe') return;
    draggedRef.current = false;
    dragStartRef.current = { x: e.clientX, y: e.clientY, active: true };
    setDragOffsetX(0);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current?.active || navMode !== 'swipe') return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 8) {
      draggedRef.current = true;
      setDragOffsetX(Math.max(-140, Math.min(140, dx)));
    }
  };

  const handlePointerEnd = () => {
    if (!dragStartRef.current?.active) return;
    const finalDx = dragOffsetX;
    dragStartRef.current = null;
    setDragOffsetX(0);
    if (finalDx <= -52) goToPanel(safeIndex + leftStep);
    else if (finalDx >= 52) goToPanel(safeIndex - leftStep);
  };

  const handleToggleTextDock = () => {
    if (activeDialogues.length === 0) return;
    if (selectedDialogueIndex !== null) {
      setSelectedDialogueIndex(null);
    } else {
      setSelectedDialogueIndex(0);
    }
  };

  useEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 640 && labSectionRef.current) {
      labSectionRef.current.scrollIntoView({ behavior: 'auto', block: 'start' });
    }
  }, []);

  const fontFamily = getFontCssFamily(settings.fontFamily);
  const lineHeight = LINE_HEIGHT_VALUES[settings.lineHeight];
  const letterSpacing = LETTER_SPACING_VALUES[settings.letterSpacing];

  if (!activePanel) {
    return (
      <div className="px-6 py-12 text-center text-sm" style={{ color: 'var(--reader-text-muted)' }}>
        No panels available in this chapter.
      </div>
    );
  }

  const activeIsBookmarked = bookmarkedPanelKeys.has(`${chapter.chapter_id}::${activePanel.panel_id}`);

  // Precompute active dialogue tokens & speech state when bottom dock is open
  const activeTokens = activeDialogue ? resolveDialogueTokens(activeDialogue) : [];
  const activeOriginalTokens =
    activeDialogue && settings.showOriginalJp
      ? segmentOriginalJpTokens(activeDialogue.original_jp)
      : [];
  const activeSyncTokens: SyncTokenInput[] = settings.showOriginalJp
    ? activeOriginalTokens
    : activeTokens.map((t) => ({ text: t.kana, isPunctuation: t.isPunctuation }));
  const activeSpeechKey =
    selectedDialogueIndex !== null ? `panel-${activePanel.panel_id}-d-${selectedDialogueIndex}` : '';
  const isPlayingHere = Boolean(activeSpeechKey) && speakingId === activeSpeechKey;
  const isLoadingHere = Boolean(activeSpeechKey) && loadingSpeechId === activeSpeechKey;
  const spokenWordIdx = isPlayingHere ? speakingWordIndex : null;
  const activeSentenceSaved = activeDialogue
    ? savedItemIds.has(makeIslandItemId('sentence', activeDialogue.spaced_kana))
    : false;
  const activeRomaji = activeDialogue ? resolveDialogueRomaji(activeDialogue) : '';
  const activeTranslation = activeDialogue ? resolveDialogueTranslation(activeDialogue) : '';

  return (
    <section
      ref={labSectionRef}
      aria-label="Panel Focus Lab"
      data-testid="panel-focus-lab"
      className="w-full min-w-0 flex flex-col scroll-mt-16 pb-16 sm:pb-0"
    >
      {/* Compact Panel Lab Mode Toolbar */}
      <div
        className="px-3 sm:px-6 py-2 sm:py-3 border-b flex flex-wrap items-center justify-between gap-2"
        style={{
          borderColor: 'var(--reader-border)',
          backgroundColor: 'var(--reader-surface)',
        }}
      >
        {/* Swipe / Scroll segmented control + Bubble Hints toggle */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Panel navigation style"
            className="inline-flex items-center p-1 rounded-xl border"
            style={{
              borderColor: 'var(--reader-border)',
              backgroundColor: 'var(--reader-bg)',
            }}
          >
            <button
              type="button"
              data-testid="panel-lab-mode-swipe"
              aria-pressed={navMode === 'swipe'}
              onClick={() => setNavMode('swipe')}
              className="min-h-[40px] px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
              style={{
                backgroundColor: navMode === 'swipe' ? 'var(--reader-accent)' : 'transparent',
                color: navMode === 'swipe' ? 'var(--reader-accent-fg)' : 'var(--reader-text-muted)',
              }}
            >
              <Columns2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Swipe</span>
            </button>
            <button
              type="button"
              data-testid="panel-lab-mode-scroll"
              aria-pressed={navMode === 'scroll'}
              onClick={() => setNavMode('scroll')}
              className="min-h-[40px] px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
              style={{
                backgroundColor: navMode === 'scroll' ? 'var(--reader-accent)' : 'transparent',
                color: navMode === 'scroll' ? 'var(--reader-accent-fg)' : 'var(--reader-text-muted)',
              }}
            >
              <Rows3 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Scroll</span>
            </button>
          </div>

          <button
            type="button"
            data-testid="panel-lab-hints-toggle"
            aria-pressed={showBubbleHints}
            onClick={() => setShowBubbleHints((prev) => !prev)}
            className="min-h-[44px] px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
            style={{
              borderColor: showBubbleHints ? 'var(--reader-accent)' : 'var(--reader-border)',
              backgroundColor: 'var(--reader-bg)',
              color: 'var(--reader-text)',
            }}
          >
            {showBubbleHints ? (
              <Eye className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <EyeOff className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span className="sr-only sm:not-sr-only">Bubble Hints</span>
          </button>

          <button
            type="button"
            data-testid="panel-lab-bubble-zoom-toggle"
            aria-pressed={settings.panelZoomToBubble}
            onClick={onToggleBubbleZoom}
            className="min-h-[44px] px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
            style={{
              borderColor: settings.panelZoomToBubble ? 'var(--reader-accent)' : 'var(--reader-border)',
              backgroundColor: settings.panelZoomToBubble ? 'var(--reader-accent)' : 'var(--reader-bg)',
              color: settings.panelZoomToBubble ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
            }}
          >
            <ScanSearch className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="sr-only sm:not-sr-only">Enlarge Bubble</span>
          </button>
        </div>

        {/* Backend Panel Splitter button when pages haven't been cut yet */}
        <div className="flex items-center gap-2">
          {STORE_BUILD ? null : panelWork ? (
            <button
              type="button"
              disabled={splittingPanels}
              onClick={onRequestSplitPanels}
              data-testid="split-chapter-panels-btn"
              className="min-h-[44px] px-3.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-55"
              style={{
                borderColor: 'var(--reader-accent)',
                backgroundColor: 'var(--reader-bg)',
                color: 'var(--reader-text)',
              }}
            >
              {splittingPanels ? (
                <Loader2 className="w-4 h-4 shrink-0 animate-spin" aria-hidden="true" />
              ) : (
                <Scissors className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
              <span>
                {splittingPanels
                  ? 'Working...'
                  : panelWork === 'read-text'
                    ? 'Read Missing Text'
                    : 'Cut Panels'}
              </span>
            </button>
          ) : (
            <span
              className="hidden sm:inline text-xs font-semibold tabular-nums"
              style={{ color: 'var(--reader-text-muted)' }}
            >
              {chapter.panel_split_mode === 'ai'
                ? 'AI Panel Cut'
                : chapter.panel_split_mode === 'python'
                  ? 'Magi Panel Cut'
                  : 'Panel Cut Ready'}
            </span>
          )}
        </div>
      </div>

      {splittingPanels && (
        <div className="px-4 sm:px-6 py-3 border-b" style={{ borderColor: 'var(--reader-border)' }}>
          <ConversionProgressBar progress={splitProgress} />
        </div>
      )}

      {splitError && (
        <div
          role="alert"
          className="px-4 sm:px-6 py-2.5 text-xs font-bold border-b"
          style={{
            borderColor: 'var(--reader-border)',
            backgroundColor: 'var(--reader-surface)',
            color: 'var(--reader-text)',
          }}
        >
          {splitError}
        </div>
      )}

      {/* Main Panel Stage: Swipe Mode OR Vertical Snap Scroll Mode */}
      {navMode === 'swipe' ? (
        <div
          data-testid="panel-lab-swipe-stage"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          onClickCapture={(e) => {
            if (!draggedRef.current) return;
            draggedRef.current = false;
            e.stopPropagation();
          }}
          className="relative w-full px-2 sm:px-6 py-2 sm:py-6 flex flex-col items-center justify-center min-h-[46vh] touch-pan-y overflow-hidden"
          style={{ backgroundColor: 'var(--reader-panel-bg)' }}
        >
          <div
            className="w-full flex justify-center transition-transform duration-150 ease-out"
            style={{
              transform: dragOffsetX !== 0 ? `translateX(${dragOffsetX}px)` : undefined,
            }}
          >
            <InteractivePanelCanvas
              panel={activePanel}
              panelNumber={safeIndex + 1}
              totalPanels={totalPanels}
              activeDialogueIndex={selectedDialogueIndex}
              showBubbleHints={showBubbleHints}
              compactStage={selectedDialogueIndex !== null}
              zoomToBubble={settings.panelZoomToBubble}
              onSelectBubble={(idx) => setSelectedDialogueIndex(idx)}
              onToggleFirstBubble={handleToggleTextDock}
            />
          </div>

          {/* Quiet hint underneath panel artwork when text dock is collapsed */}
          {selectedDialogueIndex === null && (
            <p
              className="mt-3 text-xs font-medium text-center"
              style={{ color: 'var(--reader-text-muted)' }}
            >
              {activeDialogues.length > 0
                ? 'Swipe or use arrows to move between panels · Tap any numbered bubble or the Text button below to read'
                : 'No text to read for this panel · Swipe or use arrows for the next panel'}
            </p>
          )}
        </div>
      ) : (
        <div
          ref={scrollContainerRef}
          data-testid="panel-lab-scroll-stage"
          className="w-full h-[64vh] overflow-y-auto snap-y snap-mandatory divide-y"
          style={{
            backgroundColor: 'var(--reader-panel-bg)',
            borderColor: 'var(--reader-border)',
          }}
        >
          {panels.map((panel, idx) => {
            const isCurrent = idx === safeIndex;
            return (
              <div
                key={panel.panel_id}
                ref={(el) => {
                  scrollCardRefs.current[idx] = el;
                }}
                data-panel-idx={idx}
                className="snap-start min-h-[60vh] px-3 sm:px-6 py-5 flex flex-col items-center justify-center gap-3"
              >
                <div
                  className="w-full max-w-3xl flex items-center justify-between text-xs font-semibold tabular-nums"
                  style={{ color: 'var(--reader-text-muted)' }}
                >
                  <span>
                    Panel {idx + 1} / {totalPanels}
                    {panel.page_number !== undefined ? ` · Page ${panel.page_number}` : ''}
                  </span>
                  {panel.dialogues.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        moveTo(idx);
                        setSelectedDialogueIndex(0);
                      }}
                      className="min-h-[36px] px-2.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5"
                      style={{
                        borderColor: 'var(--reader-border)',
                        backgroundColor: 'var(--reader-surface)',
                        color: 'var(--reader-text)',
                      }}
                    >
                      <MessageSquareText className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Text ({panel.dialogues.length})</span>
                    </button>
                  )}
                </div>

                <InteractivePanelCanvas
                  panel={panel}
                  panelNumber={idx + 1}
                  totalPanels={totalPanels}
                  activeDialogueIndex={isCurrent ? selectedDialogueIndex : null}
                  showBubbleHints={showBubbleHints}
                  compactStage={selectedDialogueIndex !== null}
                  zoomToBubble={settings.panelZoomToBubble}
                  onSelectBubble={(dIdx) => {
                    moveTo(idx);
                    setSelectedDialogueIndex(dIdx);
                  }}
                  onToggleFirstBubble={() => {
                    moveTo(idx);
                    setSelectedDialogueIndex((prev) =>
                      idx === safeIndex && prev !== null ? null : 0
                    );
                  }}
                />
              </div>
            );
          })}
        </div>
      )}

      {/* Sticky Bottom Text Dock & Panel Controls */}
      <div
        data-testid="panel-lab-bottom-dock"
        className="sticky bottom-[var(--tab-bar-height,56px)] sm:bottom-0 z-30 border-t shadow-lg"
        style={{
          borderColor: 'var(--reader-border)',
          backgroundColor: 'var(--reader-surface)',
        }}
      >
        {/* Expanded Dialogue Text Drawer (only visible after tapping a bubble or Text button) */}
        {activeDialogue && selectedDialogueIndex !== null && (
          <div
            data-testid="panel-lab-text-sheet"
            className="px-3.5 sm:px-6 pt-2.5 sm:pt-3.5 pb-3 sm:pb-4 border-b space-y-2.5 sm:space-y-3 max-h-[28vh] sm:max-h-[38vh] overflow-y-auto"
            style={{
              borderColor: 'var(--reader-border)',
              backgroundColor: 'var(--reader-bg)',
            }}
          >
            {/* Top Row: Bubble Switcher + Speaker + Listen / Translate / Hide */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                {activeDialogues.length > 1 && (
                  <div
                    role="tablist"
                    aria-label="Speech bubbles in this panel"
                    className="inline-flex items-center gap-1"
                  >
                    {activeDialogues.map((_, dIdx) => {
                      const selected = dIdx === selectedDialogueIndex;
                      return (
                        <button
                          key={`dock-tab-${dIdx}`}
                          type="button"
                          role="tab"
                          aria-selected={selected}
                          data-testid={`panel-lab-bubble-tab-${dIdx + 1}`}
                          onClick={() => setSelectedDialogueIndex(dIdx)}
                          className="min-h-[40px] min-w-[40px] px-2.5 rounded-lg border text-xs font-extrabold tabular-nums transition-colors"
                          style={{
                            borderColor: selected ? 'var(--reader-accent)' : 'var(--reader-border)',
                            backgroundColor: selected ? 'var(--reader-accent)' : 'var(--reader-surface)',
                            color: selected ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                          }}
                        >
                          {dIdx + 1}
                        </button>
                      );
                    })}
                  </div>
                )}

                {settings.showSpeakerLabels && activeDialogue.speaker_id && (
                  <span
                    className="text-xs font-bold tracking-wide px-1.5 truncate"
                    style={{ color: 'var(--reader-text-muted)' }}
                  >
                    {activeDialogue.speaker_id}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  data-testid="panel-lab-listen-btn"
                  onClick={() =>
                    onSpeakText({
                      id: activeSpeechKey,
                      kana: activeDialogue.spaced_kana,
                      originalJp: activeDialogue.original_jp,
                      kind: 'sentence',
                      syncTokens: activeSyncTokens,
                    })
                  }
                  aria-pressed={isPlayingHere}
                  className="min-h-[44px] px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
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
                    <Loader2 className="w-4 h-4 shrink-0 animate-spin" aria-hidden="true" />
                  ) : isPlayingHere ? (
                    <Square className="w-4 h-4 shrink-0 fill-current" aria-hidden="true" />
                  ) : (
                    <Volume2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>{isPlayingHere ? 'Stop' : 'Listen'}</span>
                </button>

                <button
                  type="button"
                  data-testid="panel-lab-translate-btn"
                  onClick={() => onInspectSentence(activeDialogue)}
                  className="min-h-[44px] px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
                  style={{
                    borderColor: activeSentenceSaved ? 'var(--reader-accent)' : 'var(--reader-border)',
                    backgroundColor: activeSentenceSaved
                      ? 'var(--reader-accent)'
                      : 'var(--reader-surface)',
                    color: activeSentenceSaved ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                  }}
                >
                  {activeSentenceSaved ? (
                    <BookmarkCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <Languages className="w-4 h-4 shrink-0" aria-hidden="true" />
                  )}
                  <span className="hidden sm:inline">
                    {activeSentenceSaved ? 'Saved' : 'Translate / Save'}
                  </span>
                </button>

                <button
                  type="button"
                  data-testid="panel-lab-hide-text-btn"
                  onClick={() => setSelectedDialogueIndex(null)}
                  aria-label="Hide panel text"
                  className="min-h-[44px] px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap"
                  style={{
                    borderColor: 'var(--reader-border)',
                    backgroundColor: 'var(--reader-surface)',
                    color: 'var(--reader-text-muted)',
                  }}
                >
                  <ChevronDown className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Hide</span>
                </button>
              </div>
            </div>

            {/* Interactive Spaced-Kana / Kanji Dialogue Line */}
            {settings.showOriginalJp ? (
              <p
                lang="ja"
                data-testid="panel-lab-dialogue-text"
                className="reader-dialogue font-normal w-full min-w-0 max-w-full"
                style={{
                  fontSize: `${settings.fontSize}px`,
                  lineHeight,
                  letterSpacing,
                  fontFamily,
                  color: 'var(--reader-text)',
                }}
              >
                {activeOriginalTokens.length > 0 ? (
                  activeOriginalTokens.map((seg, segIdx) => {
                    const isActiveWord = !seg.isPunctuation && spokenWordIdx === segIdx;
                    const isSpokenPast =
                      !seg.isPunctuation && spokenWordIdx !== null && segIdx < spokenWordIdx;
                    return seg.isPunctuation ? (
                      <span key={`lab-orig-${segIdx}`}>{seg.text}</span>
                    ) : (
                      <button
                        key={`lab-orig-${segIdx}`}
                        type="button"
                        onClick={() => onInspectSentence(activeDialogue)}
                        data-spoken-active={isActiveWord ? 'true' : undefined}
                        className="reader-word-btn rounded transition-colors duration-100 hover:underline underline-offset-4 decoration-2 cursor-pointer"
                        style={{
                          backgroundColor: isActiveWord ? 'var(--reader-accent)' : undefined,
                          color: isActiveWord ? 'var(--reader-accent-fg)' : undefined,
                          boxShadow: isActiveWord ? '0 0 0 3px var(--reader-accent)' : undefined,
                          textDecorationLine: !isActiveWord && isSpokenPast ? 'underline' : undefined,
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
                  activeDialogue.original_jp
                )}
              </p>
            ) : (
              <p
                lang="ja"
                data-testid="panel-lab-dialogue-text"
                className="reader-dialogue font-normal w-full min-w-0 max-w-full"
                style={{
                  fontSize: `${settings.fontSize}px`,
                  lineHeight,
                  letterSpacing,
                  fontFamily,
                  color: 'var(--reader-text)',
                }}
              >
                {activeTokens.map((tok, tokIdx) => {
                  const wordSaved =
                    !tok.isPunctuation && savedItemIds.has(makeIslandItemId('word', tok.kana));
                  const isActiveWord = !tok.isPunctuation && spokenWordIdx === tokIdx;
                  const isSpokenPast =
                    !tok.isPunctuation && spokenWordIdx !== null && tokIdx < spokenWordIdx;
                  const nextTok = activeTokens[tokIdx + 1];
                  const addSpaceAfter =
                    Boolean(nextTok) && shouldInsertSpaceBetweenTokens(tok.kana, nextTok.kana);

                  return (
                    <React.Fragment key={`lab-tok-${tokIdx}`}>
                      {tok.isPunctuation ? (
                        <span>{tok.kana}</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onInspectWord(tok, activeDialogue)}
                          aria-label={`Translate word ${tok.kana}`}
                          data-spoken-active={isActiveWord ? 'true' : undefined}
                          className="reader-word-btn rounded px-0.5 -mx-0.5 transition-colors duration-100 hover:underline underline-offset-4 decoration-2 cursor-pointer"
                          style={{
                            backgroundColor: isActiveWord ? 'var(--reader-accent)' : undefined,
                            color: isActiveWord ? 'var(--reader-accent-fg)' : undefined,
                            boxShadow: isActiveWord ? '0 0 0 3px var(--reader-accent)' : undefined,
                            textDecorationLine: isActiveWord
                              ? undefined
                              : isSpokenPast || wordSaved
                                ? 'underline'
                                : undefined,
                            textDecorationStyle:
                              !isActiveWord && !isSpokenPast && wordSaved ? 'dotted' : undefined,
                            textDecorationColor:
                              !isActiveWord && isSpokenPast ? 'var(--reader-accent)' : undefined,
                            textUnderlineOffset: '6px',
                          }}
                        >
                          {tok.kana}
                        </button>
                      )}
                      {addSpaceAfter ? ' ' : ''}
                    </React.Fragment>
                  );
                })}
              </p>
            )}

            {settings.showRomaji && activeRomaji && (
              <p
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
                {activeRomaji}
              </p>
            )}

            {settings.showTranslation && activeTranslation && (
              <p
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
                {activeTranslation}
              </p>
            )}
          </div>
        )}

        {/* Compact Always-Available Bottom Bar: Prev / Progress / Text Button / Next */}
        <div className="px-3 sm:px-6 py-2.5 flex items-center justify-between gap-2">
          <div className={`flex items-center gap-1.5 ${leftStep < 0 ? 'flex-row-reverse' : ''}`}>
            <button
              type="button"
              data-testid="panel-lab-prev-btn"
              disabled={safeIndex === 0 && !hasPrevChapter}
              onClick={() => {
                if (safeIndex > 0) goToPanel(safeIndex - 1);
                else if (hasPrevChapter) onPrevChapter();
              }}
              aria-label={safeIndex > 0 ? 'Previous panel' : 'Previous chapter'}
              className="min-h-[44px] min-w-[44px] px-3 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap disabled:opacity-35"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-bg)',
                color: 'var(--reader-text)',
              }}
            >
              {leftStep > 0 && <ChevronLeft className="w-4 h-4 shrink-0" aria-hidden="true" />}
              <span className="hidden sm:inline">{safeIndex > 0 ? 'Prev' : 'Prev Ch.'}</span>
              {leftStep < 0 && <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />}
            </button>

            <button
              type="button"
              data-testid="panel-lab-next-btn"
              disabled={safeIndex >= totalPanels - 1 && !hasNextChapter}
              onClick={() => {
                if (safeIndex < totalPanels - 1) goToPanel(safeIndex + 1);
                else if (hasNextChapter) onNextChapter();
              }}
              aria-label={safeIndex < totalPanels - 1 ? 'Next panel' : 'Next chapter'}
              className="min-h-[44px] min-w-[44px] px-3 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap disabled:opacity-35"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-bg)',
                color: 'var(--reader-text)',
              }}
            >
              {leftStep < 0 && <ChevronLeft className="w-4 h-4 shrink-0" aria-hidden="true" />}
              <span className="hidden sm:inline">
                {safeIndex < totalPanels - 1 ? 'Next' : 'Next Ch.'}
              </span>
              {leftStep > 0 && <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />}
            </button>
          </div>

          {/* Center quiet tabular progress */}
          <div
            data-testid="panel-lab-counter"
            className="text-xs font-semibold tabular-nums truncate"
            style={{ color: 'var(--reader-text-muted)' }}
          >
            <span>
              {safeIndex + 1} / {totalPanels}
            </span>
            {activePanel.page_number !== undefined && (
              <span className="hidden sm:inline"> · P.{activePanel.page_number}</span>
            )}
          </div>

          {/* Right: Primary Text Trigger Button + Bookmark */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="panel-lab-text-toggle-btn"
              disabled={activeDialogues.length === 0}
              aria-expanded={selectedDialogueIndex !== null}
              onClick={handleToggleTextDock}
              className="min-h-[44px] px-3.5 rounded-xl font-bold text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-45 transition-transform active:scale-[0.98]"
              style={{
                backgroundColor:
                  activeDialogues.length > 0 ? 'var(--reader-accent)' : 'var(--reader-bg)',
                color:
                  activeDialogues.length > 0 ? 'var(--reader-accent-fg)' : 'var(--reader-text-muted)',
                border:
                  activeDialogues.length === 0 ? '1px solid var(--reader-border)' : undefined,
              }}
            >
              <MessageSquareText className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                {activeDialogues.length === 0
                  ? 'No Text'
                  : selectedDialogueIndex !== null
                    ? `Text ${selectedDialogueIndex + 1}/${activeDialogues.length}`
                    : `Text (${activeDialogues.length})`}
              </span>
            </button>

            <button
              type="button"
              data-testid="panel-lab-zoom-btn"
              onClick={() => onZoomPanel(activePanel, safeIndex + 1)}
              aria-label={`Zoom panel ${safeIndex + 1}`}
              className="min-h-[44px] min-w-[44px] rounded-xl border inline-flex items-center justify-center"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-bg)',
                color: 'var(--reader-text)',
              }}
            >
              <ZoomIn className="w-4 h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => onToggleBookmark(activePanel, safeIndex + 1)}
              aria-pressed={activeIsBookmarked}
              aria-label={activeIsBookmarked ? 'Remove panel bookmark' : 'Bookmark this panel'}
              className="min-h-[44px] min-w-[44px] rounded-xl border inline-flex items-center justify-center"
              style={{
                borderColor: activeIsBookmarked ? 'var(--reader-accent)' : 'var(--reader-border)',
                backgroundColor: activeIsBookmarked ? 'var(--reader-accent)' : 'var(--reader-bg)',
                color: activeIsBookmarked ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
              }}
            >
              {activeIsBookmarked ? (
                <BookmarkCheck className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Bookmark className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
