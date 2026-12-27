import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  ALargeSmall,
  Bookmark,
  BookmarkCheck,
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  GalleryVertical,
  Hash,
  ImageOff,
  Languages,
  Loader2,
  Maximize,
  Menu,
  MessageSquareText,
  MoveHorizontal,
  MoveVertical,
  Scissors,
  SkipBack,
  SkipForward,
  Square,
  Volume2,
  ZoomIn,
} from 'lucide-react';
import type { ChapterData, DialogueEntry, PanelData, ReaderSettings } from '../types/reader';
import { resolveMediaUrl } from '../native/devicePaths';
import { STORE_BUILD } from '../native/storeBuild';
import {
  formatSpacedKanaTokens,
  resolveDialogueRomaji,
  resolveDialogueTokens,
  resolveDialogueTranslation,
  segmentOriginalJpTokens,
  shouldInsertSpaceBetweenTokens,
  type ResolvedWordToken,
} from '../utils/japaneseLanguage';
import type { ConversionProgress } from '../utils/conversionClient';
import { bubbleZoom, fitPanel, MAX_PINCH_ZOOM, type Size } from '../utils/panelFit';
import { usePinch } from '../utils/usePinch';
import { ConversionProgressBar } from './ConversionProgressBar';
import { lockScroll } from './Sheet';
import { PanelLabMenu, type PanelLabMenuItem } from './PanelLabMenu';
import { findPanelIndex, pendingPanelWork, resolveBubbleHotspots } from '../utils/panelSplitter';
import type { SyncTokenInput } from '../utils/speechSync';
import {
  getFontCssFamily,
  LETTER_SPACING_VALUES,
  LINE_HEIGHT_VALUES,
  makeIslandItemId,
  scalePx,
  pinchTextSize,
  textSizeToSettings,
  translationPx,
  type TextSize,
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
  onSettingsChange: (change: Partial<ReaderSettings>) => void;
  /** Panel Lab covers the whole screen. Kept by the app, so it lasts from one chapter to the next. */
  fullScreen: boolean;
  onFullScreenChange: (fullScreen: boolean) => void;
  onOpenChapters: () => void;
  /** Text size, script, translations and colours. The top bar is out of reach in full screen. */
  onOpenDisplay: () => void;
  onOpenStream: () => void;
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

/** Phones, upright or sideways: there is no room to spare for bars. */
const SMALL_SCREEN = '(max-width: 639px), (max-height: 500px)';
/** A phone held sideways: the text goes beside the panel. */
const SIDEWAYS = '(orientation: landscape) and (max-height: 500px)';
const CONTROLS_SHOWN_MS = 5000;
const DOUBLE_TAP_MS = 300;
const SWIPE_PX = 52;
const HINT_STORAGE_KEY = 'kanapanel.panel_lab_hint.v1';

function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);
  return matches;
}

interface InteractivePanelCanvasProps {
  panel: PanelData;
  panelNumber: number;
  totalPanels: number;
  activeDialogueIndex: number | null;
  showBubbleHints: boolean;
  zoomToBubble: boolean;
  /** Space the panel may use. */
  room: Size;
  zoom: PanelZoom;
  onZoom: (zoom: PanelZoom) => void;
  onPinchEnd: () => void;
  onSelectBubble: (dialogueIndex: number, e: React.MouseEvent) => void;
}

/**
 * How the reader enlarged a panel: null shows it whole, "fill" covers the room, and a number is the
 * size chosen with two fingers, in screen pixels per picture pixel. The reader slides across the rest.
 */
type PanelZoom = 'fill' | number | null;

const InteractivePanelCanvas: React.FC<InteractivePanelCanvasProps> = ({
  panel,
  panelNumber,
  totalPanels,
  activeDialogueIndex,
  showBubbleHints,
  zoomToBubble,
  room,
  zoom,
  onZoom,
  onPinchEnd,
  onSelectBubble,
}) => {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<{ url: string; image: Size } | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const slideRef = useRef<HTMLDivElement | null>(null);

  const noteLoaded = useCallback(() => {
    const img = imgRef.current;
    if (img?.complete && img.naturalWidth > 0) {
      setLoaded({ url: panel.image_url, image: { width: img.naturalWidth, height: img.naturalHeight } });
    }
  }, [panel.image_url]);
  // Preloaded pictures are ready at once and would otherwise flash the loading text.
  useLayoutEffect(noteLoaded, [noteLoaded]);

  const image = loaded?.url === panel.image_url ? loaded.image : null;
  // Marks at guessed positions would cover the art and take taps meant for it.
  const hotspots = useMemo(
    () => resolveBubbleHotspots(panel.dialogues).filter((spot) => spot.hasExactBox),
    [panel.dialogues]
  );

  // Bring the open bubble to the middle, as large as fits. A size chosen with the fingers is kept.
  const openSpot = hotspots.find((spot) => spot.dialogueIndex === activeDialogueIndex);
  const pinched = typeof zoom === 'number';
  const zoomSpot = zoomToBubble && !pinched ? openSpot : undefined;
  const sliding = pinched || (zoom === 'fill' && !zoomSpot);
  const whole = image ? fitPanel(image, room, false) : null;
  const wholeScale = image && whole ? whole.width / image.width : 1;
  const size =
    image && pinched
      ? { width: Math.round(image.width * zoom), height: Math.round(image.height * zoom) }
      : image && sliding
        ? fitPanel(image, room, true)
        : whole;
  const zoomScale = size && zoomSpot ? bubbleZoom(zoomSpot, size, room) : 1;
  const zoomTransform =
    zoomSpot && size
      ? `translate(${(50 - zoomSpot.centerXPct) * zoomScale}%, ${(50 - zoomSpot.centerYPct) * zoomScale}%) scale(${zoomScale})`
      : undefined;

  // Japanese pages start at the top right.
  const filling = sliding && !pinched;
  useLayoutEffect(() => {
    if (filling && slideRef.current) slideRef.current.scrollTo(slideRef.current.scrollWidth, 0);
  }, [filling, panel.image_url, size?.width]);

  usePinch(slideRef, {
    onPinch: (factor, x, y) => {
      const slide = slideRef.current;
      const before = imgRef.current?.getBoundingClientRect();
      if (!slide || !image || !before?.width) return;
      const next = Math.min(wholeScale * MAX_PINCH_ZOOM, Math.max(wholeScale, (before.width / image.width) * factor));
      flushSync(() => onZoom(next));
      // Keep the same spot of the picture under the fingers
      const after = imgRef.current!.getBoundingClientRect();
      slide.scrollLeft += after.left + ((x - before.left) / before.width) * after.width - x;
      slide.scrollTop += after.top + ((y - before.top) / before.height) * after.height - y;
    },
    onPinchEnd: () => {
      if (pinched && zoom <= wholeScale * 1.05) onZoom(null);
      onPinchEnd();
    },
  });

  // With a size chosen by hand, slide to the bubble whose text is open if it is out of sight.
  useEffect(() => {
    const slide = slideRef.current;
    if (!pinched || !openSpot || !slide || !size) return;
    const x = (size.width * openSpot.centerXPct) / 100;
    const y = (size.height * openSpot.centerYPct) / 100;
    const inSight =
      x > slide.scrollLeft &&
      x < slide.scrollLeft + room.width &&
      y > slide.scrollTop &&
      y < slide.scrollTop + room.height;
    if (!inSight) slide.scrollTo(x - room.width / 2, y - room.height / 2);
    // Only when another bubble opens or the room changes, not while the reader slides or pinches
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openSpot, room.width, room.height]);

  return (
    <div
      ref={slideRef}
      // "clip", because an enlarged panel makes a "hidden" box scrollable, and it would take swipes for itself.
      className={`flex select-none ${sliding ? 'overflow-auto overscroll-contain [touch-action:pan-x_pan-y]' : 'overflow-clip'}`}
      style={{ width: room.width, height: room.height }}
    >
      {failedUrl === panel.image_url && (
        <div
          className="m-auto flex flex-col items-center gap-3 p-6 text-center"
          style={{ color: 'var(--reader-text-muted)' }}
        >
          <ImageOff className="w-8 h-8" aria-hidden="true" />
          <p className="text-base font-medium">Panel {panelNumber} image could not load.</p>
        </div>
      )}
      {!image && failedUrl !== panel.image_url && (
        <div
          className="m-auto flex flex-col items-center gap-2 text-sm font-semibold"
          style={{ color: 'var(--reader-text-muted)' }}
        >
          <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" />
          <span>Loading panel {panelNumber}...</span>
        </div>
      )}
      <div
        data-testid={`panel-canvas-${panelNumber}`}
        className={`relative shrink-0 m-auto ${pinched ? '' : 'transition-transform duration-200 motion-reduce:transition-none'} ${image ? '' : 'hidden'}`}
        style={{ width: size?.width, height: size?.height, transform: zoomTransform }}
      >
        <img
          ref={imgRef}
          src={resolveMediaUrl(panel.image_url)}
          alt={panel.alt || `Manga panel ${panelNumber} of ${totalPanels}`}
          draggable={false}
          referrerPolicy="no-referrer"
          onLoad={noteLoaded}
          onError={() => setFailedUrl(panel.image_url)}
          className="block w-full h-full"
        />

        {/* Tap zones on the speech bubbles */}
        {hotspots.map((spot) => {
          const isSelected = activeDialogueIndex === spot.dialogueIndex;
          const bubbleNum = spot.dialogueIndex + 1;
          // Enlarged, the marks would grow too and cover the text being read.
          const plain = Boolean(zoomTransform);
          return (
            <button
              key={`${panel.panel_id}-bubble-${spot.dialogueIndex}`}
              type="button"
              data-testid={`panel-bubble-hotspot-${panelNumber}-${bubbleNum}`}
              aria-label={`Show text for speech bubble ${bubbleNum} in panel ${panelNumber}`}
              aria-pressed={isSelected}
              onClick={(e) => {
                e.stopPropagation();
                onSelectBubble(spot.dialogueIndex, e);
              }}
              className="absolute min-h-[44px] min-w-[44px] rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 cursor-pointer"
              style={{
                top: `${spot.topPct}%`,
                left: `${spot.leftPct}%`,
                width: `${spot.widthPct}%`,
                height: `${spot.heightPct}%`,
                border: isSelected
                  ? `${3 / zoomScale}px solid var(--reader-accent)`
                  : showBubbleHints && !plain
                    ? '2px dashed var(--reader-accent)'
                    : '2px solid transparent',
                backgroundColor: plain
                  ? 'transparent'
                  : isSelected
                    ? 'rgba(255, 214, 10, 0.24)'
                    : showBubbleHints
                      ? 'rgba(15, 23, 42, 0.16)'
                      : 'transparent',
                boxShadow: isSelected ? `0 0 0 ${3 / zoomScale}px rgba(0, 0, 0, 0.45)` : undefined,
              }}
            >
              {(showBubbleHints || isSelected) && !plain && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 right-0 -translate-y-1/2 translate-x-1/2 w-[2.8ch] h-[2.8ch] rounded-full text-[11px] font-extrabold tabular-nums flex items-center justify-center shadow-md"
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
  onSettingsChange,
  fullScreen,
  onFullScreenChange,
  onOpenChapters,
  onOpenDisplay,
  onOpenStream,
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
  /** Only for the panel it was made for, so the next panel starts whole. */
  const [zoomed, setZoomed] = useState<{ panelId: string; zoom: PanelZoom } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [controlsShown, setControlsShown] = useState(true);
  /** Counts uses of the controls, so each one gives them their full time again. */
  const [controlsUse, setControlsUse] = useState(0);
  const [room, setRoom] = useState<Size>({ width: 0, height: 0 });
  const smallScreen = useMedia(SMALL_SCREEN);
  const sideways = useMedia(SIDEWAYS);
  const textOpen = selectedDialogueIndex !== null;

  /** The reader left full screen on purpose, so moving on must not bring it back. */
  const leftFullScreenRef = useRef(false);
  /** The reader closed this panel's text, so Next goes to the next panel. */
  const textClosedRef = useRef(false);
  /** Panel that the scroll view is moving to by itself. */
  const scrollingToRef = useRef<number | null>(null);
  const tapTimerRef = useRef<number | null>(null);
  const lastTapAtRef = useRef(-Infinity);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dockRef = useRef<HTMLDivElement | null>(null);

  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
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
    setZoomed(null);
    textClosedRef.current = false;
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
      textClosedRef.current = false;
      setZoomed(null);
      setActiveIndex(index);
      const panel = panels[index];
      if (!panel) return;
      lastPanelIdRef.current = panel.panel_id;
      onPanelShown(panel, index + 1);
    },
    [onPanelShown, panels]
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

  const safeIndex = Math.max(0, Math.min(Math.max(0, totalPanels - 1), activeIndex));
  const activePanel: PanelData | undefined = panels[safeIndex];
  const activeDialogues = activePanel?.dialogues ?? [];
  const activeDialogue: DialogueEntry | null =
    selectedDialogueIndex !== null && activeDialogues[selectedDialogueIndex]
      ? activeDialogues[selectedDialogueIndex]
      : null;

  const zoomOf = (panel: PanelData): PanelZoom => (zoomed?.panelId === panel.panel_id ? zoomed.zoom : null);
  const isZoomed = activePanel ? zoomOf(activePanel) !== null : false;

  const panelWork = useMemo(() => pendingPanelWork(panels, isSignedIn), [panels, isSignedIn]);
  // +1 when swiping left opens the next panel, -1 when swiping right does (Japanese page order).
  const leftStep = settings.panelSwipeNext === 'right' ? -1 : 1;

  const showControls = useCallback(() => {
    setControlsShown(true);
    setControlsUse((n) => n + 1);
  }, []);

  /** Called when the reader starts reading: clears the bars away on a phone. */
  const startReading = useCallback(() => {
    showControls();
    if (fullScreen) return;
    if (smallScreen && !leftFullScreenRef.current) onFullScreenChange(true);
    else makeRoomForPanel();
  }, [fullScreen, makeRoomForPanel, onFullScreenChange, showControls, smallScreen]);

  const setFullScreen = (on: boolean) => {
    leftFullScreenRef.current = !on;
    showControls();
    onFullScreenChange(on);
  };

  const openText = (index: number) => {
    startReading();
    setSelectedDialogueIndex(index);
  };
  const closeText = useCallback(() => {
    textClosedRef.current = true;
    setSelectedDialogueIndex(null);
    showControls();
  }, [showControls]);

  const goToPanel = (nextIndex: number, text: 'first' | 'last' | 'closed') => {
    const index = Math.max(0, Math.min(totalPanels - 1, nextIndex));
    if (index === safeIndex) return;
    startReading();
    moveTo(index);
    const lines = panels[index].dialogues.length;
    setSelectedDialogueIndex(text === 'closed' || lines === 0 ? null : text === 'first' ? 0 : lines - 1);
    const card = scrollCardRefs.current[index];
    if (navMode === 'scroll' && card) {
      scrollingToRef.current = index;
      window.setTimeout(() => {
        if (scrollingToRef.current === index) scrollingToRef.current = null;
      }, 1000);
      card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  // Next reads the whole chapter: each bubble of this panel, then the next panel with its text.
  const nextLine = textOpen ? selectedDialogueIndex + 1 : textClosedRef.current ? activeDialogues.length : 0;
  const nextIsBubble = nextLine < activeDialogues.length;
  const isLastPanel = safeIndex >= totalPanels - 1;
  const stepForward = () => {
    if (nextIsBubble) openText(nextLine);
    else if (!isLastPanel) goToPanel(safeIndex + 1, 'first');
    else if (hasNextChapter) onNextChapter();
  };
  const previousIsBubble = textOpen && selectedDialogueIndex > 0;
  const stepBack = () => {
    if (previousIsBubble) openText(selectedDialogueIndex - 1);
    else if (safeIndex > 0) goToPanel(safeIndex - 1, textOpen ? 'last' : 'closed');
    else if (hasPrevChapter) onPrevChapter();
  };
  /** Swiping looks at the pictures; the text stays open only if it was. */
  const swipeTo = (index: number) => goToPanel(index, textOpen ? 'first' : 'closed');

  const onKeyDownRef = useRef<(e: KeyboardEvent) => void>(() => {});
  onKeyDownRef.current = (e) => {
    // With Alt, Ctrl or Cmd they belong to the browser (Alt+Left is Back) or to a screen reader
    if (menuOpen || e.altKey || e.ctrlKey || e.metaKey) return;
    // Another window is open on top and handles its own keys.
    if (document.querySelector('[role="dialog"]')) return;
    const target = e.target instanceof HTMLElement ? e.target : null;
    if (target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName ?? '')) return;
    if (e.key === 'Escape') {
      if (textOpen) closeText();
      else if (fullScreen) setFullScreen(false);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      swipeTo(safeIndex + leftStep);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      swipeTo(safeIndex - leftStep);
    } else if (e.key === ' ' && target?.tagName !== 'BUTTON' && target?.tagName !== 'A') {
      e.preventDefault();
      stepForward();
    }
  };
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => onKeyDownRef.current(e);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Turning the phone sideways leaves no height for bars.
  useEffect(() => {
    if (sideways && !leftFullScreenRef.current) onFullScreenChange(true);
  }, [onFullScreenChange, sideways]);

  // Nothing behind Panel Lab may scroll while it covers the screen.
  useEffect(() => {
    if (fullScreen) return lockScroll();
  }, [fullScreen]);

  // With the text closed the controls lie over the picture, so they fade away.
  const controlsFloat = fullScreen && !textOpen && !settings.panelKeepControls;
  useEffect(() => {
    if (!controlsFloat || !controlsShown || menuOpen) return;
    const timer = window.setTimeout(() => {
      // Someone moving through the buttons with a keyboard or a switch still needs them.
      if (!dockRef.current?.querySelector(':focus-visible')) setControlsShown(false);
    }, CONTROLS_SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [controlsFloat, controlsShown, controlsUse, menuOpen]);
  const controlsHidden = controlsFloat && !controlsShown;

  // Shown until the reader has pressed Start, or has begun without it
  const [showHint, setShowHint] = useState(() => {
    try {
      return !window.localStorage.getItem(HINT_STORAGE_KEY);
    } catch {
      return false; // Storage is blocked, so it would come back every time
    }
  });
  const closeHint = () => {
    setShowHint(false);
    window.localStorage.setItem(HINT_STORAGE_KEY, '1');
  };
  const begun = fullScreen || textOpen;
  useEffect(() => {
    if (showHint && begun) closeHint();
  }, [showHint, begun]);

  const hasPanels = totalPanels > 0;
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const measure = () => setRoom({ width: stage.clientWidth, height: stage.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    measure();
    return () => observer.disconnect();
  }, [hasPanels]);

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
        if (scrollingToRef.current !== null) {
          if (bestIdx === scrollingToRef.current) scrollingToRef.current = null;
          return;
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

  const handlePointerDown = (e: React.PointerEvent) => {
    if (!e.isPrimary) {
      // A second finger: this is a pinch, not a swipe or a tap
      dragStartRef.current = null;
      draggedRef.current = true;
      setDragOffsetX(0);
      return;
    }
    draggedRef.current = false;
    // An enlarged panel is moved by sliding, so swipes must not change the panel.
    dragStartRef.current = navMode === 'swipe' && !isZoomed ? { x: e.clientX, y: e.clientY } : null;
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const start = dragStartRef.current;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) > 8) draggedRef.current = true;
    setDragOffsetX(Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 8 ? Math.max(-140, Math.min(140, dx)) : 0);
  };

  const handlePointerEnd = (e: React.PointerEvent) => {
    const start = dragStartRef.current;
    dragStartRef.current = null;
    setDragOffsetX(0);
    if (!start || e.type === 'pointercancel') return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) > Math.abs(dy)) {
      if (dx <= -SWIPE_PX) swipeTo(safeIndex + leftStep);
      else if (dx >= SWIPE_PX) swipeTo(safeIndex - leftStep);
    } else if (fullScreen) {
      if (dy <= -SWIPE_PX && !textOpen && activeDialogues.length > 0) openText(0);
      else if (dy >= SWIPE_PX && textOpen) closeText();
    }
  };

  const swipeHandlers = {
    onPointerDown: handlePointerDown,
    onPointerMove: handlePointerMove,
    onPointerUp: handlePointerEnd,
    onPointerCancel: handlePointerEnd,
  };

  // Browsers ignore a tap soon after a swipe that they took for a scroll, so claim the swipe.
  // React listens passively, which does not allow that.
  useEffect(() => {
    const section = labSectionRef.current;
    if (!section) return;
    const onTouchMove = (e: TouchEvent) => {
      const start = dragStartRef.current;
      if (!start || !e.cancelable || e.touches.length !== 1) return;
      const { clientX, clientY } = e.touches[0];
      if (fullScreen || Math.abs(clientX - start.x) > Math.abs(clientY - start.y)) e.preventDefault();
    };
    section.addEventListener('touchmove', onTouchMove, { passive: false });
    return () => section.removeEventListener('touchmove', onTouchMove);
  }, [fullScreen, hasPanels]);

  /**
   * One tap on a bubble shows its text, and elsewhere shows or hides what covers the picture. Two taps
   * anywhere fill the screen with it, or show it whole again.
   */
  const handleArtTap = (e: React.MouseEvent, panel: PanelData, openBubble?: () => void) => {
    // A keyboard or a screen reader does not tap twice
    if (openBubble && e.detail === 0) return openBubble();
    // The time of the touch itself: a busy phone may only get round to handling it later
    const isSecondTap = e.timeStamp - lastTapAtRef.current < DOUBLE_TAP_MS;
    lastTapAtRef.current = isSecondTap ? -Infinity : e.timeStamp;
    if (tapTimerRef.current !== null) window.clearTimeout(tapTimerRef.current);
    tapTimerRef.current = null;
    if (isSecondTap) {
      setZoomed(zoomOf(panel) === null ? { panelId: panel.panel_id, zoom: 'fill' } : null);
      return;
    }
    tapTimerRef.current = window.setTimeout(() => {
      tapTimerRef.current = null;
      if (openBubble) return openBubble();
      const bubblesUnknown = activeDialogues.length > 0 && activeDialogues.every((d) => !d.bbox);
      if (textOpen) closeText();
      else if (bubblesUnknown) openText(0);
      else if (!fullScreen) setFullScreen(true);
      else if (controlsShown) setControlsShown(false);
      else showControls();
    }, DOUBLE_TAP_MS);
  };
  useEffect(
    () => () => {
      if (tapTimerRef.current !== null) window.clearTimeout(tapTimerRef.current);
    },
    []
  );

  // Swiping down on the text closes it, unless there is more text to scroll back to.
  const textDragRef = useRef<number | null>(null);
  const textRef = useRef<HTMLDivElement | null>(null);

  // Two fingers on the text make it larger. Saved when they lift, because saving draws the whole app again.
  const [pinchedText, setPinchedText] = useState<TextSize | null>(null);
  const pinchedTextRef = useRef<TextSize | null>(null);
  const textSettings = pinchedText ? textSizeToSettings(pinchedText) : settings;
  usePinch(
    textRef,
    {
      onPinch: (factor) => {
        const from = pinchedTextRef.current ?? { japanese: settings.fontSize, translation: translationPx(settings) };
        pinchedTextRef.current = pinchTextSize(from, factor);
        setPinchedText(pinchedTextRef.current);
      },
      onPinchEnd: () => {
        if (pinchedTextRef.current) onSettingsChange(textSizeToSettings(pinchedTextRef.current));
        pinchedTextRef.current = null;
        setPinchedText(null);
      },
    },
    hasPanels
  );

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
        This chapter has no panels.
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

  const iconButton =
    'min-h-[48px] min-w-[48px] rounded-xl border inline-flex items-center justify-center shrink-0 disabled:opacity-35';
  const plainStyle = {
    borderColor: 'var(--reader-border)',
    backgroundColor: 'var(--reader-bg)',
    color: 'var(--reader-text)',
  };
  const accentStyle = {
    borderColor: 'var(--reader-accent)',
    backgroundColor: 'var(--reader-accent)',
    color: 'var(--reader-accent-fg)',
  };
  const cutLabel = panelWork === 'read-text' ? 'Read missing text' : 'Cut into panels';
  const nextEnds = !nextIsBubble && isLastPanel;

  const menuItems: PanelLabMenuItem[] = [
    { icon: MoveHorizontal, label: 'Sideways', testId: 'panel-lab-mode-swipe', on: navMode === 'swipe', onSelect: () => setNavMode('swipe') },
    { icon: MoveVertical, label: 'Up and down', testId: 'panel-lab-mode-scroll', on: navMode === 'scroll', onSelect: () => setNavMode('scroll') },
    { icon: Maximize, label: 'Full screen', testId: 'panel-lab-full-screen', on: fullScreen, onSelect: () => setFullScreen(!fullScreen) },
    { icon: Hash, label: 'Number the bubbles', testId: 'panel-lab-hints-toggle', on: showBubbleHints, onSelect: () => setShowBubbleHints((v) => !v) },
    {
      icon: activeIsBookmarked ? BookmarkCheck : Bookmark,
      label: activeIsBookmarked ? 'Remove bookmark' : 'Bookmark',
      testId: 'panel-lab-bookmark-btn',
      onSelect: () => onToggleBookmark(activePanel, safeIndex + 1),
    },
    { icon: ZoomIn, label: 'Zoom', testId: 'panel-lab-zoom-btn', onSelect: () => onZoomPanel(activePanel, safeIndex + 1) },
    { icon: SkipBack, label: 'Previous chapter', testId: 'panel-lab-prev-chapter', disabled: !hasPrevChapter, onSelect: onPrevChapter },
    { icon: SkipForward, label: 'Next chapter', testId: 'panel-lab-next-chapter', disabled: !hasNextChapter, onSelect: onNextChapter },
    { icon: BookOpen, label: 'Chapters and bookmarks', testId: 'panel-lab-chapters', onSelect: onOpenChapters },
    { icon: GalleryVertical, label: 'Scroll', testId: 'panel-lab-stream', onSelect: onOpenStream },
    ...(!STORE_BUILD && panelWork && fullScreen
      ? [{ icon: Scissors, label: cutLabel, testId: 'panel-lab-cut', disabled: splittingPanels, onSelect: onRequestSplitPanels }]
      : []),
  ];

  return (
    <section
      ref={labSectionRef}
      aria-label="Panel Lab"
      data-testid="panel-focus-lab"
      data-full-screen={fullScreen}
      className={`min-w-0 flex ${sideways && textOpen ? 'flex-row' : 'flex-col'} ${
        fullScreen
          ? 'fixed inset-0 z-40'
          : 'relative w-full scroll-mt-[calc(3.5rem+env(safe-area-inset-top,0px))] min-h-[360px] h-[calc(100dvh-3.5rem-env(safe-area-inset-top,0px)-var(--tab-bar-height,56px))]'
      }`}
      style={{
        backgroundColor: 'var(--reader-panel-bg)',
        ...(fullScreen && {
          paddingTop: 'env(safe-area-inset-top, 0px)',
          paddingLeft: 'env(safe-area-inset-left, 0px)',
          paddingRight: 'env(safe-area-inset-right, 0px)',
        }),
      }}
    >
      <div className="flex-1 min-w-0 min-h-0 flex flex-col">
        {!STORE_BUILD && panelWork && !fullScreen && !splittingPanels && (
          <div className="shrink-0 px-3 py-2 border-b" style={{ borderColor: 'var(--reader-border)' }}>
            <button
              type="button"
              onClick={onRequestSplitPanels}
              data-testid="split-chapter-panels-btn"
              className="w-full sm:w-auto min-h-[48px] px-5 rounded-xl text-base font-bold inline-flex items-center justify-center gap-2"
              style={accentStyle}
            >
              <Scissors className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>{cutLabel}</span>
            </button>
          </div>
        )}
        {splittingPanels && (
          <div className="shrink-0 px-4 py-3 border-b" style={{ borderColor: 'var(--reader-border)' }}>
            <ConversionProgressBar progress={splitProgress} />
          </div>
        )}
        {splitError && (
          <p
            role="alert"
            className="shrink-0 px-4 py-2.5 text-sm font-bold border-b"
            style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}
          >
            {splitError}
          </p>
        )}

        <div ref={stageRef} className="flex-1 min-h-0 relative overflow-hidden">
          {navMode === 'swipe' ? (
            <div
              data-testid="panel-lab-swipe-stage"
              {...swipeHandlers}
              onClickCapture={(e) => {
                if (!draggedRef.current) return;
                draggedRef.current = false;
                e.stopPropagation();
              }}
              onClick={(e) => handleArtTap(e, activePanel)}
              className={`absolute inset-0 flex items-center justify-center ${
                isZoomed ? '[touch-action:pan-x_pan-y]' : fullScreen ? 'touch-none' : 'touch-pan-y'
              }`}
            >
              <div
                className="transition-transform duration-150 ease-out motion-reduce:transition-none"
                style={{ transform: dragOffsetX !== 0 ? `translateX(${dragOffsetX}px)` : undefined }}
              >
                <InteractivePanelCanvas
                  panel={activePanel}
                  panelNumber={safeIndex + 1}
                  totalPanels={totalPanels}
                  activeDialogueIndex={selectedDialogueIndex}
                  showBubbleHints={showBubbleHints}
                  zoomToBubble={settings.panelZoomToBubble}
                  room={room}
                  zoom={zoomOf(activePanel)}
                  onZoom={(zoom) => setZoomed(zoom === null ? null : { panelId: activePanel.panel_id, zoom })}
                  onPinchEnd={startReading}
                  onSelectBubble={(dIdx, e) => handleArtTap(e, activePanel, () => openText(dIdx))}
                />
              </div>
            </div>
          ) : (
            <div
              ref={scrollContainerRef}
              data-testid="panel-lab-scroll-stage"
              className="absolute inset-0 overflow-y-auto overscroll-contain snap-y snap-mandatory"
            >
              {panels.map((panel, idx) => (
                <div
                  key={panel.panel_id}
                  ref={(el) => {
                    scrollCardRefs.current[idx] = el;
                  }}
                  data-panel-idx={idx}
                  onClick={(e) => handleArtTap(e, panel)}
                  className="snap-start flex items-center justify-center"
                  style={{ height: room.height }}
                >
                  <InteractivePanelCanvas
                    panel={panel}
                    panelNumber={idx + 1}
                    totalPanels={totalPanels}
                    activeDialogueIndex={idx === safeIndex ? selectedDialogueIndex : null}
                    showBubbleHints={showBubbleHints}
                    zoomToBubble={settings.panelZoomToBubble}
                    room={room}
                    zoom={zoomOf(panel)}
                    onZoom={(zoom) => setZoomed(zoom === null ? null : { panelId: panel.panel_id, zoom })}
                    onPinchEnd={startReading}
                    onSelectBubble={(dIdx, e) =>
                      handleArtTap(e, panel, () => {
                        if (idx !== safeIndex) moveTo(idx);
                        openText(dIdx);
                      })
                    }
                  />
                </div>
              ))}
            </div>
          )}
          {showHint && (
            <div className="absolute inset-0 p-3 flex pointer-events-none">
              <div
                role="group"
                aria-label="How Panel Lab works"
                data-testid="panel-lab-hint"
                className="m-auto max-w-sm max-h-full overflow-y-auto pointer-events-auto rounded-2xl border-2 p-4 space-y-3 text-base font-semibold leading-snug shadow-lg"
                style={{
                  borderColor: 'var(--reader-text)',
                  backgroundColor: 'var(--reader-bg)',
                  color: 'var(--reader-text)',
                }}
              >
                <p>One panel at a time. Next shows each bubble, then the next panel.</p>
                <p>Pinch to zoom.</p>
                <button
                  type="button"
                  onClick={closeHint}
                  className="w-full min-h-[52px] rounded-xl text-base font-bold"
                  style={accentStyle}
                >
                  Start
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Moving on is said once and whole. The text itself holds buttons, which would be read out one by one. */}
      <p role="status" data-testid="panel-lab-status" className="sr-only">
        Panel {safeIndex + 1} of {totalPanels}.{' '}
        {activeDialogue ? (
          <span lang="ja">
            {settings.showOriginalJp ? activeDialogue.original_jp : formatSpacedKanaTokens(activeTokens)}
          </span>
        ) : (
          activeDialogues.length === 0 && 'No text.'
        )}
      </p>

      {/* Text and controls. Over the picture only when they are about to fade. */}
      <div
        ref={dockRef}
        {...(controlsFloat && swipeHandlers)}
        data-testid="panel-lab-bottom-dock"
        data-hidden={controlsHidden}
        onFocusCapture={(e) => {
          if (e.target.matches(':focus-visible')) showControls();
        }}
        className={`border-t z-30 transition-opacity duration-300 motion-reduce:transition-none ${
          controlsFloat ? 'absolute bottom-0 inset-x-0 touch-none' : fullScreen ? 'relative shrink-0' : 'sticky bottom-[var(--tab-bar-height,56px)] shrink-0'
        } ${
          sideways && textOpen ? 'w-[44%] min-w-[360px] border-l flex flex-col' : ''
        } ${controlsHidden ? 'opacity-0 pointer-events-none' : ''}`}
        style={{
          borderColor: 'var(--reader-border)',
          backgroundColor: 'var(--reader-surface)',
          paddingBottom: fullScreen ? 'env(safe-area-inset-bottom, 0px)' : undefined,
        }}
      >
        {/* Outside full screen the same options are in the top bar */}
        {fullScreen && (
          <button
            type="button"
            data-testid="panel-lab-display"
            aria-label="Options"
            aria-haspopup="dialog"
            onClick={onOpenDisplay}
            className={`${iconButton} absolute shadow-lg ${
              sideways && textOpen ? 'right-full bottom-2 mr-2' : 'right-2 bottom-full mb-2'
            }`}
            style={plainStyle}
          >
            <ALargeSmall className="w-6 h-6" aria-hidden="true" />
          </button>
        )}
        <div
          ref={textRef}
          onTouchStart={(e) => {
            const oneFinger = e.touches.length === 1;
            textDragRef.current = oneFinger && textRef.current?.scrollTop === 0 ? e.touches[0].clientY : null;
          }}
          onTouchEnd={(e) => {
            const start = textDragRef.current;
            textDragRef.current = null;
            if (textOpen && start !== null && e.changedTouches[0].clientY - start > SWIPE_PX) closeText();
          }}
          className={`overflow-y-auto overscroll-contain touch-pan-y ${
            sideways && textOpen ? 'flex-1 min-h-0' : fullScreen ? 'max-h-[50dvh]' : 'max-h-[38dvh]'
          }`}
          style={{ backgroundColor: 'var(--reader-bg)' }}
        >
        {activeDialogue && selectedDialogueIndex !== null && (
          <div data-testid="panel-lab-text-sheet" className="px-4 sm:px-6 py-3 space-y-2">
            {(activeDialogues.length > 1 || (settings.showSpeakerLabels && activeDialogue.speaker_id)) && (
              <p className="text-sm font-bold tabular-nums" style={{ color: 'var(--reader-text-muted)' }}>
                {[
                  settings.showSpeakerLabels && activeDialogue.speaker_id,
                  activeDialogues.length > 1 && `${selectedDialogueIndex + 1} of ${activeDialogues.length}`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}

            {/* Interactive Spaced-Kana / Kanji Dialogue Line */}
            {settings.showOriginalJp ? (
              <p
                lang="ja"
                data-testid="panel-lab-dialogue-text"
                className="reader-dialogue font-normal w-full min-w-0 max-w-full"
                style={{
                  fontSize: `${textSettings.fontSize}px`,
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
                  fontSize: `${textSettings.fontSize}px`,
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
                    Math.max(15, Math.round(textSettings.fontSize * 0.56)),
                    textSettings.translationScale,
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
                  fontSize: `${translationPx(textSettings)}px`,
                  lineHeight: 1.55,
                }}
              >
                {activeTranslation}
              </p>
            )}
          </div>
        )}
        </div>

        {/* How far through the chapter */}
        <div aria-hidden="true" className="h-[3px]" style={{ backgroundColor: 'var(--reader-border)' }}>
          <div
            className="h-full"
            style={{ width: `${((safeIndex + 1) / totalPanels) * 100}%`, backgroundColor: 'var(--reader-accent)' }}
          />
        </div>

        <div className={`px-2 py-1.5 flex flex-wrap items-center gap-1 ${sideways ? '' : 'sm:px-6'}`}>
          <button
            type="button"
            data-testid="panel-lab-menu-btn"
            aria-label="Reader menu"
            aria-haspopup="dialog"
            onClick={() => setMenuOpen(true)}
            className={iconButton}
            style={plainStyle}
          >
            <Menu className="w-5 h-5" aria-hidden="true" />
          </button>

          {textOpen && activeDialogue && (
            <>
              <button
                type="button"
                data-testid="panel-lab-listen-btn"
                aria-label={isPlayingHere ? 'Stop' : 'Listen'}
                aria-pressed={isPlayingHere}
                onClick={() =>
                  onSpeakText({
                    id: activeSpeechKey,
                    kana: activeDialogue.spaced_kana,
                    originalJp: activeDialogue.original_jp,
                    kind: 'sentence',
                    syncTokens: activeSyncTokens,
                  })
                }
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
              </button>
              <button
                type="button"
                data-testid="panel-lab-translate-btn"
                aria-label={activeSentenceSaved ? 'Translate (saved)' : 'Translate'}
                onClick={() => onInspectSentence(activeDialogue)}
                className={iconButton}
                style={activeSentenceSaved ? accentStyle : plainStyle}
              >
                <Languages className="w-5 h-5" aria-hidden="true" />
              </button>
              <button
                type="button"
                data-testid="panel-lab-hide-text-btn"
                aria-label="Hide text"
                onClick={closeText}
                className={iconButton}
                style={plainStyle}
              >
                <ChevronDown className="w-5 h-5" aria-hidden="true" />
              </button>
            </>
          )}

          <div
            data-testid="panel-lab-counter"
            // The status below says it in words
            aria-hidden="true"
            className={textOpen ? 'sr-only' : 'text-sm font-bold tabular-nums tracking-tight whitespace-nowrap'}
          >
            {safeIndex + 1}/{totalPanels}
          </div>

          {!textOpen && activeDialogues.length > 0 && (
            <button
              type="button"
              data-testid="panel-lab-text-toggle-btn"
              aria-label={`Show text (${activeDialogues.length})`}
              onClick={() => openText(0)}
              className={`${iconButton} ml-auto`}
              style={plainStyle}
            >
              <MessageSquareText className="w-5 h-5" aria-hidden="true" />
            </button>
          )}

          {/* The pair follows the swipe direction */}
          <div
            className={`flex items-center justify-end gap-1 ${textOpen ? 'flex-1 min-w-[128px]' : activeDialogues.length > 0 ? '' : 'ml-auto'} ${leftStep < 0 ? 'flex-row-reverse' : ''}`}
          >
            <button
              type="button"
              data-testid="panel-lab-prev-btn"
              disabled={!previousIsBubble && safeIndex === 0 && !hasPrevChapter}
              aria-label={previousIsBubble ? 'Previous bubble' : safeIndex > 0 ? 'Previous panel' : 'Previous chapter'}
              onClick={stepBack}
              className={iconButton}
              style={plainStyle}
            >
              {leftStep > 0 ? (
                <ChevronLeft className="w-5 h-5" aria-hidden="true" />
              ) : (
                <ChevronRight className="w-5 h-5" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              data-testid="panel-lab-next-btn"
              disabled={nextEnds && !hasNextChapter}
              aria-label={nextIsBubble ? 'Next bubble' : nextEnds ? 'Next chapter' : 'Next panel'}
              onClick={stepForward}
              className={`min-h-[52px] ${textOpen ? 'flex-1 max-w-[180px] min-w-[76px]' : 'min-w-[104px]'} px-2 rounded-xl border text-base font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap disabled:opacity-35 ${
                leftStep < 0 ? 'flex-row-reverse' : ''
              }`}
              style={accentStyle}
            >
              <span>{nextEnds && hasNextChapter ? 'Next ch.' : 'Next'}</span>
              {leftStep > 0 ? (
                <ChevronRight className="w-5 h-5 shrink-0" aria-hidden="true" />
              ) : (
                <ChevronLeft className="w-5 h-5 shrink-0" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </div>

      {menuOpen && (
        <PanelLabMenu
          items={menuItems}
          onClose={() => setMenuOpen(false)}
        />
      )}
    </section>
  );
};
