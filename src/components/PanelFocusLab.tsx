import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  ALargeSmall,
  Heart,
  HeartOff,
  BookOpen,
  Bookmark,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  GalleryVertical,
  Hash,
  Image as ImageIcon,
  ImageOff,
  Languages,
  Loader2,
  Maximize,
  Menu,
  MessageSquareText,
  Minimize2,
  Copy,
  Pencil,
  Plus,
  MoveHorizontal,
  MoveVertical,
  Scissors,
  SkipBack,
  SkipForward,
  Square,
  Volume2,
  ZoomIn,
} from 'lucide-react';
import type { ChapterData, DialogueEntry, NormalizedBox2D, PanelData, ReaderSettings } from '../types/reader';
import { isBrowserComicFile } from '../native/browserComicFiles';
import { ComicImage } from './ComicImage';
import { useStudyImageUrl } from './OfflineStudy';
import { STORE_BUILD } from '../native/storeBuild';
import { lineLanguage, lineSyncTokens, lineText, lineToCopy, lineToSave, pageSide, type LineWord } from '../utils/comicLine';
import type { ConversionProgress } from '../utils/conversionClient';
import { pagePreloadConfig } from '../utils/pagePreload';
import { bubbleZoom, fitPanel, MAX_PINCH_ZOOM, type Size } from '../utils/panelFit';
import {
  bubbleBadgePlacement,
  bubbleBorderPx,
  isDoubleTapHit,
  isVerticalSheetDismiss,
  landscapeStudyPaneWidth,
  resolvePanelLabLayout,
  type TapPoint,
} from '../utils/panelLabLayout';
import type { ComicFit } from '../utils/comicPreferences';
import { usePinch } from '../utils/usePinch';
import { isReadersLanguage, JAPANESE, textDirection } from '../utils/languages';
import { ComicLine } from './ComicLine';
import { ConversionProgressBar } from './ConversionProgressBar';
import { lockScroll } from './Sheet';
import { PanelLabMenu, type PanelLabMenuItem } from './PanelLabMenu';
import { findPanelIndex, normalizeBox2d, pendingPanelWork, resolveBubbleHotspots } from '../utils/panelSplitter';
import type { SyncTokenInput } from '../utils/speechSync';
import {
  makeIslandItemId,
  pinchTextSize,
  textSizeToSettings,
  translationPx,
  type TextSize,
} from '../utils/readerState';
import { menuLanguage, pictureText, t } from '../i18n/messages';
import { Switch, Button, IconButton } from '../ui/components';
import { bubbleCrop } from '../utils/bubbleCrop';
import { readingScrollBehavior } from '../utils/readerMotion';
import { BubbleCropPreview, type SavedBubbleCrop } from './BubbleCropPreview';

export type PanelLabNavigationMode = 'swipe' | 'scroll';

interface PanelFocusLabProps {
  chapter: ChapterData;
  verticalReading?: boolean;
  seriesSlug: string;
  settings: ReaderSettings;
  bubbleCropEnabled: boolean;
  savedBubbleCrop?: SavedBubbleCrop;
  onBubbleCropEnabledChange: (enabled: boolean) => void;
  onSaveBubbleCrop: (crop: SavedBubbleCrop) => void;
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
  jumpTo: { panelId: string; bubbleIndex?: number } | null;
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
  onRetryOcr?: (scope: 'page' | 'chapter', index: number) => void;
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
  onRevealTranslation: (panelId: string, lineIndex: number, line: DialogueEntry) => Promise<boolean>;
  onEditDialogue: (panel: PanelData, lineIndex: number) => void;
  onAddDialogue: (panel: PanelData, bbox?: NormalizedBox2D) => void;
  hasPrevChapter: boolean;
  hasNextChapter: boolean;
  onPrevChapter: () => void;
  onNextChapter: () => void;
  /** The comic's remembered fit, used as the starting zoom for panels without their own zoom. */
  rememberedFit?: ComicFit;
  /** Reports the active panel's effective fit, so Remember saves what is shown. */
  onFitChange?: (fit: ComicFit) => void;
}

const CONTROLS_SHOWN_MS = 5000;
const DOUBLE_TAP_MS = 300;
const SWIPE_PX = 52;
const HINT_STORAGE_KEY = 'kanapanel.panel_lab_hint.v1';

function useViewportSize(): Size {
  const [size, setSize] = useState<Size>(() =>
    typeof window === 'undefined' ? { width: 1280, height: 800 } : { width: window.innerWidth, height: window.innerHeight }
  );
  useEffect(() => {
    const update = () => setSize({ width: window.innerWidth, height: window.innerHeight });
    update();
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);
  return size;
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
  drawingBubble: boolean;
  onBubbleBox: (box: NormalizedBox2D) => void;
  lazy?: boolean;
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
  drawingBubble,
  onBubbleBox,
  lazy = false,
}) => {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [loaded, setLoaded] = useState<{ url: string; image: Size } | null>(null);
  const studyImageUrl = useStudyImageUrl();
  const imageSrc = studyImageUrl(panel.image_url);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const slideRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const drawStartRef = useRef<{ pointerId: number; x: number; y: number; rect: DOMRect } | null>(null);
  const [drawnBox, setDrawnBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);

  useEffect(() => {
    if (!drawingBubble) {
      drawStartRef.current = null;
      setDrawnBox(null);
    }
  }, [drawingBubble]);

  const onDrawStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    drawStartRef.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, rect };
    setDrawnBox({ left: e.clientX - rect.left, top: e.clientY - rect.top, width: 0, height: 0 });
  };

  const onDrawMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = drawStartRef.current;
    if (!start || start.pointerId !== e.pointerId) return;
    const x = Math.max(0, Math.min(start.rect.width, e.clientX - start.rect.left));
    const y = Math.max(0, Math.min(start.rect.height, e.clientY - start.rect.top));
    const x0 = Math.max(0, Math.min(start.rect.width, start.x - start.rect.left));
    const y0 = Math.max(0, Math.min(start.rect.height, start.y - start.rect.top));
    setDrawnBox({ left: Math.min(x0, x), top: Math.min(y0, y), width: Math.abs(x - x0), height: Math.abs(y - y0) });
  };

  const onDrawEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = drawStartRef.current;
    if (!start || start.pointerId !== e.pointerId) return;
    drawStartRef.current = null;
    const endX = Math.max(0, Math.min(start.rect.width, e.clientX - start.rect.left));
    const endY = Math.max(0, Math.min(start.rect.height, e.clientY - start.rect.top));
    const startX = Math.max(0, Math.min(start.rect.width, start.x - start.rect.left));
    const startY = Math.max(0, Math.min(start.rect.height, start.y - start.rect.top));
    const box = normalizeBox2d([
      (Math.min(startY, endY) / start.rect.height) * 1000,
      (Math.min(startX, endX) / start.rect.width) * 1000,
      (Math.max(startY, endY) / start.rect.height) * 1000,
      (Math.max(startX, endX) / start.rect.width) * 1000,
    ]);
    setDrawnBox(null);
    if (box) onBubbleBox(box);
  };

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
    () => resolveBubbleHotspots(panel.dialogues, image ?? undefined).filter((spot) => spot.hasExactBox),
    [panel.dialogues, image]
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

  // The first words are at the top right in Japanese and Arabic, and at the top left in most others
  const filling = sliding && !pinched;
  const side = pageSide(panel);
  useLayoutEffect(() => {
    if (filling && slideRef.current) slideRef.current.scrollTo(side === 'rtl' ? slideRef.current.scrollWidth : 0, 0);
  }, [filling, side, panel.image_url, size?.width]);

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
    const canvas = canvasRef.current;
    if (!pinched || !openSpot || !slide || !size || !canvas) return;
    const x = canvas.offsetLeft + (size.width * openSpot.centerXPct) / 100;
    const y = canvas.offsetTop + (size.height * openSpot.centerYPct) / 100;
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
      // The places in a picture are counted from the left
      dir="ltr"
      // "clip", because an enlarged panel makes a "hidden" box scrollable, and it would take swipes for itself.
      className={`w-full h-full flex select-none ${sliding ? 'overflow-auto overscroll-contain [touch-action:pan-x_pan-y]' : 'overflow-clip'}`}
    >
      {failedUrl === imageSrc && (
        <div
          className="m-auto flex flex-col items-center gap-3 p-6 text-center"
          style={{ color: 'var(--reader-text-muted)' }}
        >
          <ImageOff className="w-8 h-8" aria-hidden="true" />
          <p className="text-base font-medium">{t('Panel {panelNumber} image could not load.', { panelNumber })}</p>
          <Button
            variant="unstyled"
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setFailedUrl(null);
              setLoaded(null);
              setRetryCount((n) => n + 1);
            }}
            className="min-h-[48px] px-4 rounded-xl border text-sm font-bold"
            style={{
              borderColor: 'var(--reader-border)',
              backgroundColor: 'var(--reader-surface)',
              color: 'var(--reader-text)',
            }}
          >
            {t('Retry')}
          </Button>
        </div>
      )}
      {!image && failedUrl !== imageSrc && (
        <div
          className="m-auto flex flex-col items-center gap-2 text-sm font-semibold"
          style={{ color: 'var(--reader-text-muted)' }}
        >
          <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" />
          <span>{t('Loading panel {panelNumber}...', { panelNumber })}</span>
        </div>
      )}
      <div
        ref={canvasRef}
        data-testid={`panel-canvas-${panelNumber}`}
        className={`relative shrink-0 m-auto ${pinched ? '' : 'transition-transform duration-200 motion-reduce:transition-none'} ${image ? '' : 'hidden'}`}
        style={{ width: size?.width, height: size?.height, transform: zoomTransform }}
      >
        {drawingBubble && (
          <div
            data-testid={`panel-draw-layer-${panelNumber}`}
            className="absolute inset-0 z-20 cursor-crosshair touch-none"
            onPointerDown={onDrawStart}
            onPointerMove={onDrawMove}
            onPointerUp={onDrawEnd}
            onPointerCancel={onDrawEnd}
            onClick={(e) => e.stopPropagation()}
          >
            {drawnBox && (
              <div
                aria-hidden="true"
                className="absolute rounded-lg pointer-events-none"
                style={{
                  left: drawnBox.left,
                  top: drawnBox.top,
                  width: drawnBox.width,
                  height: drawnBox.height,
                  border: '2px dashed var(--reader-accent)',
                  backgroundColor: 'color-mix(in srgb, var(--reader-accent) 20%, transparent)',
                }}
              />
            )}
          </div>
        )}
        <ComicImage
          key={`${imageSrc}-${retryCount}`}
          ref={imgRef}
          src={imageSrc}
          loading={lazy ? 'lazy' : undefined}
          alt={(panel.alt && pictureText(panel.alt)) || t('Panel {panelNumber} of {totalPanels}', { panelNumber, totalPanels })}
          draggable={false}
          referrerPolicy="no-referrer"
          onLoad={noteLoaded}
          onError={() => setFailedUrl(imageSrc)}
          className="block w-full h-full"
        />

        {/* Tap zones on the speech bubbles */}
        {hotspots.map((spot) => {
          const isSelected = activeDialogueIndex === spot.dialogueIndex;
          const bubbleNum = spot.dialogueIndex + 1;
          // Enlarged, the marks would grow too and cover the text being read.
          const plain = Boolean(zoomTransform);
          const badgePos = bubbleBadgePlacement(spot);
          const borderWidth = bubbleBorderPx(zoomScale);
          return (
            <React.Fragment key={`${panel.panel_id}-bubble-${spot.dialogueIndex}`}>
              <button
                type="button"
                data-testid={`panel-bubble-hotspot-${panelNumber}-${bubbleNum}`}
                aria-label={t('Show text for speech bubble {bubbleNum} in panel {panelNumber}', { bubbleNum, panelNumber })}
                aria-pressed={isSelected}
                onClick={(e) => {
                  e.stopPropagation();
                  if (e.detail > 0) e.currentTarget.blur();
                  onSelectBubble(spot.dialogueIndex, e);
                }}
                className="absolute rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 cursor-pointer"
                style={{
                  // Center the minimum touch target on the highlight and keep it inside the image.
                  top: `max(0px, min(${spot.topPct}%, ${spot.centerYPct}% - 22px, 100% - 44px))`,
                  left: `max(0px, min(${spot.leftPct}%, ${spot.centerXPct}% - 22px, 100% - 44px))`,
                  width: `min(100%, max(44px, ${spot.widthPct}%))`,
                  height: `min(100%, max(44px, ${spot.heightPct}%))`,
                }}
              />
              {(isSelected || (showBubbleHints && !plain)) && (
                <span
                  aria-hidden="true"
                  className="absolute pointer-events-none rounded-xl"
                  style={{
                    top: `${spot.topPct}%`,
                    left: `${spot.leftPct}%`,
                    width: `${spot.widthPct}%`,
                    height: `${spot.heightPct}%`,
                    border: isSelected ? `${borderWidth}px solid var(--reader-accent)` : '2px dashed var(--reader-accent)',
                    backgroundColor: plain
                      ? 'transparent'
                      : isSelected
                        ? 'color-mix(in srgb, var(--reader-accent) 24%, transparent)'
                        : 'color-mix(in srgb, var(--reader-bg) 28%, transparent)',
                    boxShadow: isSelected
                      ? `0 0 0 ${borderWidth}px color-mix(in srgb, var(--reader-bg) 65%, transparent)`
                      : '0 0 0 1px color-mix(in srgb, var(--reader-bg) 55%, transparent)',
                  }}
                >
                  {!plain && (
                    <span
                      className={`absolute ${badgePos.insetTop ? 'top-1' : 'top-0 -translate-y-1/2'} ${badgePos.insetRight ? 'right-1' : 'right-0 translate-x-1/2'} w-[2.8ch] h-[2.8ch] rounded-full text-[11px] font-extrabold tabular-nums flex items-center justify-center shadow-md`}
                      style={{
                        backgroundColor: isSelected ? 'var(--reader-accent)' : 'var(--reader-surface)',
                        color: isSelected ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                        border: '1.5px solid var(--reader-accent)',
                      }}
                    >
                      {bubbleNum}
                    </span>
                  )}
                </span>
              )}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};

export const PanelFocusLab: React.FC<PanelFocusLabProps> = ({
  chapter,
  verticalReading,
  seriesSlug,
  settings,
  bubbleCropEnabled,
  savedBubbleCrop,
  onBubbleCropEnabledChange,
  onSaveBubbleCrop,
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
  onRetryOcr,
  onSpeakText,
  onToggleBookmark,
  onZoomPanel,
  onInspectWord,
  onInspectSentence,
  onRevealTranslation,
  onEditDialogue,
  onAddDialogue,
  hasPrevChapter,
  hasNextChapter,
  onPrevChapter,
  onNextChapter,
  rememberedFit = 'whole',
  onFitChange,
}) => {
  const panels = chapter.panels;
  const totalPanels = panels.length;

  const [navMode, setNavMode] = useState<PanelLabNavigationMode>(verticalReading ? 'scroll' : 'swipe');
  useEffect(() => {
    setNavMode(verticalReading ? 'scroll' : 'swipe');
  }, [verticalReading]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [selectedDialogueIndex, setSelectedDialogueIndex] = useState<number | null>(null);
  const [copyErrorKey, setCopyErrorKey] = useState<string | null>(null);
  const [showBubbleHints, setShowBubbleHints] = useState(true);
  const [drawingBubble, setDrawingBubble] = useState(false);
  const [dragOffsetX, setDragOffsetX] = useState(0);
  /** Only for the panel it was made for, so the next panel starts whole. */
  const [zoomed, setZoomed] = useState<{ panelId: string; zoom: PanelZoom } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [controlsShown, setControlsShown] = useState(true);
  /** Counts uses of the controls, so each one gives them their full time again. */
  const [controlsUse, setControlsUse] = useState(0);
  const [room, setRoom] = useState<Size>({ width: 0, height: 0 });
  const viewport = useViewportSize();
  const layoutMode = resolvePanelLabLayout(viewport);
  const isTwoPane = layoutMode !== 'portrait';
  const isWideLandscape = layoutMode === 'landscape-wide';
  const isCompactLandscape = layoutMode === 'landscape-compact';
  const paneWidth = isTwoPane ? landscapeStudyPaneWidth(viewport.width, layoutMode) : undefined;
  const textOpen = selectedDialogueIndex !== null;

  /** The reader closed this panel's text, so Next goes to the next panel. */
  const textClosedRef = useRef(false);
  /** Panel that the scroll view is moving to by itself. */
  const scrollingToRef = useRef<number | null>(null);
  const tapTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<TapPoint | null>(null);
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
  const openedRef = useRef<{ chapterId: string; total: number; savedPanelId?: string } | null>(null);

  const showScrollCard = useCallback((index: number) => {
    const root = scrollContainerRef.current;
    const card = scrollCardRefs.current[index];
    if (root && card) root.scrollTop += card.getBoundingClientRect().top - root.getBoundingClientRect().top;
  }, []);

  useEffect(() => {
    const opened = openedRef.current;
    const sameChapter = opened?.chapterId === chapter.chapter_id;
    // The panels also change when a translation arrives, which must not close the text that is open
    const nothingNew = movedRef.current || !savedPanelId || opened?.savedPanelId === savedPanelId;
    if (sameChapter && opened.total === totalPanels && nothingNew) return;
    openedRef.current = { chapterId: chapter.chapter_id, total: totalPanels, savedPanelId };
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

  /** Every move by the reader goes through here, so the place is always saved. */
  const moveTo = useCallback(
    (index: number) => {
      movedRef.current = true;
      textClosedRef.current = false;
      setDrawingBubble(false);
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
    const bubbleIndex = jumpTo.bubbleIndex;
    const lines = panels[index]?.dialogues.length ?? 0;
    setSelectedDialogueIndex(
      typeof bubbleIndex === 'number' && bubbleIndex >= 0 && bubbleIndex < lines ? bubbleIndex : null
    );
    showScrollCard(index);
  }, [jumpTo, moveTo, onJumped, panels, showScrollCard]);

  useEffect(() => {
    if (navMode === 'scroll') showScrollCard(activeIndex);
    // Opens the scroll view at the current panel; later scrolling is the reader's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navMode]);

  const studyImageUrl = useStudyImageUrl();
  // Have the next panels ready before the reader gets to them.
  const preloadConfig = useMemo(() => pagePreloadConfig(), []);
  useEffect(() => {
    if (preloadConfig) {
      const urls: string[] = [];
      for (let step = 1; step <= preloadConfig.depth; step += 1) {
        const before = panels[activeIndex - step];
        const after = panels[activeIndex + step];
        if (before) urls.push(studyImageUrl(before.image_url));
        if (after) urls.push(studyImageUrl(after.image_url));
      }
      const preloaded = urls.map((url) => {
        const img = new Image();
        img.referrerPolicy = 'no-referrer';
        img.decoding = 'async';
        img.src = url;
        return img;
      });
      return () => {
        if (!preloadConfig.cancel) return;
        for (const img of preloaded) {
          img.onload = null;
          img.onerror = null;
          img.src = '';
        }
      };
    }
    for (const panel of panels.slice(activeIndex + 1, activeIndex + 3)) {
      if (isBrowserComicFile(panel.image_url)) continue;
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.src = studyImageUrl(panel.image_url);
    }
  }, [activeIndex, panels, preloadConfig, studyImageUrl]);

  const safeIndex = Math.max(0, Math.min(Math.max(0, totalPanels - 1), activeIndex));
  const activePanel: PanelData | undefined = panels[safeIndex];
  const activeDialogues = activePanel?.dialogues ?? [];
  const activeDialogue: DialogueEntry | null =
    selectedDialogueIndex !== null && activeDialogues[selectedDialogueIndex]
      ? activeDialogues[selectedDialogueIndex]
      : null;

  const zoomOf = (panel: PanelData): PanelZoom =>
    zoomed?.panelId === panel.panel_id ? zoomed.zoom : rememberedFit === 'fill' ? 'fill' : null;
  const isZoomed = activePanel ? zoomOf(activePanel) !== null : false;
  useEffect(() => {
    if (!activePanel) return;
    onFitChange?.(zoomOf(activePanel) === null ? 'whole' : 'fill');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePanel?.panel_id, zoomed, rememberedFit, onFitChange]);

  const panelWork = useMemo(() => pendingPanelWork(panels, isSignedIn), [panels, isSignedIn]);
  // +1 when swiping left opens the next panel, -1 when swiping right does (Japanese page order).
  const leftStep = settings.panelSwipeNext === 'right' ? -1 : 1;
  // Next stays on the side of the swipe when the menus run from right to left
  const nextFirst = (leftStep < 0) !== (textDirection(menuLanguage()) === 'rtl');
  const nextArrow = 'w-5 h-5 shrink-0';

  const showControls = useCallback(() => {
    setControlsShown(true);
    setControlsUse((n) => n + 1);
  }, []);

  /** Called when the reader interacts: keeps controls visible without forcing fullscreen. */
  const startReading = useCallback(() => {
    showControls();
  }, [showControls]);

  const setFullScreen = (on: boolean) => {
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
      card.scrollIntoView({ behavior: readingScrollBehavior(), block: 'start' });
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
      if (drawingBubble) setDrawingBubble(false);
      else if (textOpen) closeText();
      else if (fullScreen) setFullScreen(false);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      swipeTo(safeIndex + leftStep);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      swipeTo(safeIndex - leftStep);
    } else if (e.key === 'ArrowDown' && navMode === 'swipe' && textOpen) {
      e.preventDefault();
      stepForward();
    } else if (e.key === 'ArrowUp' && navMode === 'swipe' && textOpen) {
      e.preventDefault();
      stepBack();
    } else if (e.key === ' ' && target?.tagName !== 'BUTTON' && target?.tagName !== 'A') {
      e.preventDefault();
      if (e.shiftKey) stepBack();
      else stepForward();
    }
  };
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => onKeyDownRef.current(e);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Nothing behind Panel Lab may scroll while it covers the screen.
  useEffect(() => {
    if (fullScreen) return lockScroll();
  }, [fullScreen]);

  // In portrait fullscreen with text closed, controls float over the picture and fade away.
  const controlsFloat = !isTwoPane && fullScreen && !textOpen && !settings.panelKeepControls;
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

  // Re-anchor the scroll container only when stage height actually changes (e.g. opening text), not during user scrolling.
  const prevRoomHeightRef = useRef<number>(0);
  useLayoutEffect(() => {
    const prevHeight = prevRoomHeightRef.current;
    prevRoomHeightRef.current = room.height;
    if (navMode !== 'scroll' || room.height <= 0 || prevHeight <= 0 || prevHeight === room.height) return;
    const root = scrollContainerRef.current;
    const card = scrollCardRefs.current[safeIndex];
    if (!root || !card) return;
    scrollingToRef.current = safeIndex;
    root.scrollTop += card.getBoundingClientRect().top - root.getBoundingClientRect().top;
    const frame = window.requestAnimationFrame(() => {
      if (scrollingToRef.current === safeIndex) scrollingToRef.current = null;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [navMode, room.height, safeIndex]);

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
    if ((e.target as HTMLElement | null)?.closest('button, a, input, [role="slider"]')) {
      dragStartRef.current = null;
      return;
    }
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
   * Tapping a bubble opens its text immediately (0ms delay). On background artwork, one tap toggles
   * text/controls and two taps in the same spot toggle fill zoom.
   */
  const handleArtTap = (e: React.MouseEvent, panel: PanelData, openBubble?: () => void) => {
    if (openBubble) {
      if (tapTimerRef.current !== null) window.clearTimeout(tapTimerRef.current);
      tapTimerRef.current = null;
      lastTapRef.current = null;
      openBubble();
      return;
    }
    const nextTap: TapPoint = { time: e.timeStamp, x: e.clientX, y: e.clientY };
    const isSecondTap = isDoubleTapHit(lastTapRef.current, nextTap, DOUBLE_TAP_MS);
    lastTapRef.current = isSecondTap ? null : nextTap;
    if (tapTimerRef.current !== null) window.clearTimeout(tapTimerRef.current);
    tapTimerRef.current = null;
    if (isSecondTap) {
      setZoomed({ panelId: panel.panel_id, zoom: zoomOf(panel) === null ? 'fill' : null });
      return;
    }
    tapTimerRef.current = window.setTimeout(() => {
      tapTimerRef.current = null;
      const bubblesUnknown = activeDialogues.length > 0 && activeDialogues.every((d) => !d.bbox);
      if (textOpen && !isTwoPane) closeText();
      else if (bubblesUnknown) openText(0);
      else if (controlsFloat) {
        if (controlsShown) setControlsShown(false);
        else showControls();
      } else {
        showControls();
      }
    }, DOUBLE_TAP_MS);
  };
  useEffect(
    () => () => {
      if (tapTimerRef.current !== null) window.clearTimeout(tapTimerRef.current);
    },
    []
  );

  // Swiping down on the text closes it, unless there is more text to scroll back to.
  const textDragRef = useRef<{ x: number; y: number } | null>(null);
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

  if (!activePanel) {
    return (
      <div className="px-6 py-12 text-center text-sm" style={{ color: 'var(--reader-text-muted)' }}>
        {t('This chapter has no panels.')}
      </div>
    );
  }

  const activeIsBookmarked = bookmarkedPanelKeys.has(`${chapter.chapter_id}::${activePanel.panel_id}`);

  const activeSpeechKey =
    selectedDialogueIndex !== null ? `panel-${activePanel.panel_id}-d-${selectedDialogueIndex}` : '';
  const isPlayingHere = Boolean(activeSpeechKey) && speakingId === activeSpeechKey;
  const isLoadingHere = Boolean(activeSpeechKey) && loadingSpeechId === activeSpeechKey;
  const activeLanguage = activeDialogue ? lineLanguage(activeDialogue) : JAPANESE;
  const activeSentenceSaved = activeDialogue
    ? savedItemIds.has(makeIslandItemId('sentence', lineToSave(activeDialogue), activeLanguage))
    : false;
  const bubbleBox = activeDialogue?.bbox;
  const cropKey = bubbleCropEnabled && bubbleCrop(1000, 1000, bubbleBox)
    ? JSON.stringify([
        seriesSlug, chapter.chapter_id, chapter.updated_at, activePanel.panel_id,
        /^(data|blob):/i.test(activePanel.image_url) ? null : activePanel.image_url.split(/[?#]/, 1)[0],
        bubbleBox,
      ])
    : null;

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
  const cutLabel = panelWork === 'read-text' ? t('Read missing text') : t('Cut into panels');
  const cropLabel = t('Show bubble image (this device only)');
  const nextEnds = !nextIsBubble && isLastPanel;

  const hasSource = (panel: PanelData) => Boolean(panel.source_page_url || panel.uncut_image_url || !panel.is_panel_cut);
  const menuItems: PanelLabMenuItem[] = [
    ...(!STORE_BUILD && isSignedIn && onRetryOcr && panels.some(hasSource) ? [
      {
        icon: Scissors, testId: 'retry-page-ocr',
        label: `${t('Retry')} · ${t('Read with AI')} · ${t('Page {pageNumber}', { pageNumber: activePanel.page_number ?? safeIndex + 1 })}`,
        disabled: splittingPanels || !hasSource(activePanel),
        onSelect: () => onRetryOcr('page', safeIndex),
      },
      {
        icon: BookOpen, testId: 'retry-chapter-ocr',
        label: `${t('Retry')} · ${t('Read with AI')} · ${t('Chapter')}`,
        disabled: splittingPanels,
        onSelect: () => onRetryOcr('chapter', safeIndex),
      },
    ] : []),
    { icon: MoveHorizontal, label: t('Sideways'), testId: 'panel-lab-mode-swipe', on: navMode === 'swipe', onSelect: () => setNavMode('swipe') },
    { icon: MoveVertical, label: t('Up and down'), testId: 'panel-lab-mode-scroll', on: navMode === 'scroll', onSelect: () => setNavMode('scroll') },
    { icon: Maximize, label: t('Full screen'), testId: 'panel-lab-full-screen', on: fullScreen, onSelect: () => setFullScreen(!fullScreen) },
    { icon: Hash, label: t('Number the bubbles'), testId: 'panel-lab-hints-toggle', on: showBubbleHints, onSelect: () => setShowBubbleHints((v) => !v) },
    {
      icon: activeIsBookmarked ? HeartOff : Heart,
      label: activeIsBookmarked ? t('Remove from favourites') : t('Add to favourites'),
      testId: 'panel-lab-bookmark-btn',
      onSelect: () => onToggleBookmark(activePanel, safeIndex + 1),
    },
    { icon: Plus, label: t('Add speech bubble'), testId: 'panel-lab-add-bubble', onSelect: () => onAddDialogue(activePanel) },
    { icon: Plus, label: t('Draw missing bubble'), testId: 'panel-lab-draw-bubble', onSelect: () => setDrawingBubble(true) },
    { icon: ZoomIn, label: t('Zoom'), testId: 'panel-lab-zoom-btn', onSelect: () => onZoomPanel(activePanel, safeIndex + 1) },
    { icon: SkipBack, label: t('Previous chapter'), testId: 'panel-lab-prev-chapter', disabled: !hasPrevChapter, onSelect: onPrevChapter },
    { icon: SkipForward, label: t('Next chapter'), testId: 'panel-lab-next-chapter', disabled: !hasNextChapter, onSelect: onNextChapter },
    { icon: BookOpen, label: t('Chapters and favourites'), testId: 'panel-lab-chapters', onSelect: onOpenChapters },
    { icon: GalleryVertical, label: t('Scroll'), testId: 'panel-lab-stream', onSelect: onOpenStream },
    ...(!STORE_BUILD && panelWork && fullScreen
      ? [{ icon: Scissors, label: cutLabel, testId: 'panel-lab-cut', disabled: splittingPanels, onSelect: onRequestSplitPanels }]
      : []),
  ];

  const studyMeta = activeDialogue && selectedDialogueIndex !== null
    ? [
        settings.showSpeakerLabels && activeDialogue.speaker_id && t(activeDialogue.speaker_id),
        activeDialogue.reader_edited && (activeDialogue.reader_added ? t('Added bubble') : t('Edited')),
        activeDialogues.length > 1 && t('{number} of {total}', { number: selectedDialogueIndex + 1, total: activeDialogues.length }),
      ]
        .filter(Boolean)
        .join(' · ')
    : '';
  const showTranslateAction = activeDialogue ? !isReadersLanguage(activeLanguage, settings.readerLanguage) : false;

  const studyActionStrip = activeDialogue && selectedDialogueIndex !== null ? (
    <div className={`flex flex-wrap items-center gap-1.5 ${isWideLandscape ? 'pt-2 border-t' : 'pt-1.5'}`} style={{ borderColor: 'var(--reader-border)' }}>
      <Button
        variant="unstyled"
        type="button"
        data-testid="panel-lab-listen-btn"
        aria-label={isPlayingHere ? t('Stop') : t('Listen')}
        aria-pressed={isPlayingHere}
        onClick={() =>
          onSpeakText({
            id: activeSpeechKey,
            kana: activeDialogue.spaced_kana,
            originalJp: activeDialogue.original_jp,
            lang: activeLanguage,
            kind: 'sentence',
            syncTokens: lineSyncTokens(activeDialogue, settings),
          })
        }
        className={`${isWideLandscape ? 'min-h-[48px] px-3.5 text-sm font-bold gap-2' : 'min-h-[48px] min-w-[48px]'} rounded-xl border inline-flex items-center justify-center shrink-0 disabled:opacity-35`}
        style={isPlayingHere || isLoadingHere ? accentStyle : plainStyle}
      >
        {isLoadingHere ? (
          <Loader2 className="w-5 h-5 animate-spin shrink-0" aria-hidden="true" />
        ) : isPlayingHere ? (
          <Square className="w-5 h-5 fill-current shrink-0" aria-hidden="true" />
        ) : (
          <Volume2 className="w-5 h-5 shrink-0" aria-hidden="true" />
        )}
        {isWideLandscape && <span>{isPlayingHere ? t('Stop') : t('Listen')}</span>}
      </Button>
      {showTranslateAction ? (
        <Button
          variant="unstyled"
          type="button"
          data-testid="panel-lab-translate-btn"
          aria-label={activeSentenceSaved ? t('Translate (saved)') : t('Translate')}
          onClick={() => onInspectSentence(activeDialogue)}
          className={`${isWideLandscape ? 'min-h-[48px] px-3.5 text-sm font-bold gap-2' : 'min-h-[48px] min-w-[48px]'} rounded-xl border inline-flex items-center justify-center shrink-0 disabled:opacity-35`}
          style={activeSentenceSaved ? accentStyle : plainStyle}
        >
          <Languages className="w-5 h-5 shrink-0" aria-hidden="true" />
          {isWideLandscape && <span>{activeSentenceSaved ? t('Translate (saved)') : t('Translate')}</span>}
        </Button>
      ) : (
        <Button
          variant="unstyled"
          type="button"
          data-testid="panel-lab-save-sentence-btn"
          aria-label={t('Save')}
          onClick={() => onInspectSentence(activeDialogue)}
          className={`${isWideLandscape ? 'min-h-[48px] px-3.5 text-sm font-bold gap-2' : 'min-h-[48px] min-w-[48px]'} rounded-xl border inline-flex items-center justify-center shrink-0 disabled:opacity-35`}
          style={activeSentenceSaved ? accentStyle : plainStyle}
        >
          <Bookmark className="w-5 h-5 shrink-0" aria-hidden="true" />
          {isWideLandscape && <span>{t('Save')}</span>}
        </Button>
      )}
      <Switch
        data-testid="panel-lab-bubble-crop-toggle"
        aria-label={cropLabel}
        title={cropLabel}
        checked={bubbleCropEnabled}
        indicator={false}
        onChange={onBubbleCropEnabledChange}
        className={iconButton}
        style={bubbleCropEnabled ? accentStyle : plainStyle}
      >
        <ImageIcon className="w-5 h-5" aria-hidden="true" />
      </Switch>
      <IconButton
        variant="unstyled"
        type="button"
        data-testid="panel-lab-copy-btn"
        aria-label={t('Copy')}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(lineToCopy(activeDialogue).text);
            setCopyErrorKey((current) => (current === activeSpeechKey ? null : current));
          } catch {
            setCopyErrorKey(activeSpeechKey);
          }
        }}
        className={iconButton}
        style={plainStyle}
      >
        <Copy className="w-5 h-5" aria-hidden="true" />
      </IconButton>
      <IconButton
        variant="unstyled"
        type="button"
        data-testid="panel-lab-edit-btn"
        aria-label={t('Edit text')}
        onClick={() => onEditDialogue(activePanel, selectedDialogueIndex)}
        className={iconButton}
        style={plainStyle}
      >
        <Pencil className="w-5 h-5" aria-hidden="true" />
      </IconButton>
    </div>
  ) : null;

  const studyPaneContent = (
    <div
      data-testid="panel-lab-study-pane"
      className={isTwoPane ? 'flex-1 min-h-0 flex flex-col' : 'flex flex-col'}
    >
      {/* Drag handle on collapsible portrait sheet */}
      {!isTwoPane && textOpen && (
        <div
          aria-hidden="true"
          className="pt-2 pb-1 flex justify-center shrink-0"
          onTouchStart={(e) => {
            if (e.touches.length === 1) {
              textDragRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
            }
          }}
          onTouchEnd={(e) => {
            const start = textDragRef.current;
            textDragRef.current = null;
            if (!start) return;
            const touch = e.changedTouches[0];
            if (isVerticalSheetDismiss(touch.clientX - start.x, touch.clientY - start.y, SWIPE_PX)) {
              closeText();
            }
          }}
        >
          <span
            className="w-10 h-1 rounded-full"
            style={{ backgroundColor: 'var(--reader-border)' }}
          />
        </div>
      )}

      {/* Study Card Header */}
      {(isTwoPane || (textOpen && activeDialogue)) && (
        <div
          className={`shrink-0 flex items-center justify-between gap-2 border-b ${
            isWideLandscape ? 'px-5 py-3' : 'px-3 sm:px-4 py-1.5'
          }`}
          style={{ borderColor: 'var(--reader-border)' }}
        >
          <div className="min-w-0 flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold tabular-nums truncate">
              {t('Panel {panelNumber} / {totalPanels}', { panelNumber: safeIndex + 1, totalPanels })}
            </span>
            {studyMeta && (
              <span
                className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold tabular-nums border"
                style={{
                  borderColor: 'var(--reader-border)',
                  backgroundColor: 'var(--reader-bg)',
                  color: 'var(--reader-text-muted)',
                }}
              >
                {studyMeta}
              </span>
            )}
          </div>
          {textOpen && activeDialogue && (
            <IconButton
              variant="unstyled"
              type="button"
              data-testid="panel-lab-hide-text-btn"
              aria-label={t('Hide text')}
              onClick={closeText}
              className="min-h-[48px] min-w-[48px] rounded-xl inline-flex items-center justify-center shrink-0"
              style={{ color: 'var(--reader-text-muted)' }}
            >
              <ChevronDown className="w-5 h-5" aria-hidden="true" />
            </IconButton>
          )}
        </div>
      )}

      {/* Study Card Scrollable Body */}
      <div
        ref={textRef}
        onTouchStart={(e) => {
          const oneFinger = e.touches.length === 1;
          textDragRef.current =
            oneFinger && textRef.current?.scrollTop === 0
              ? { x: e.touches[0].clientX, y: e.touches[0].clientY }
              : null;
        }}
        onTouchEnd={(e) => {
          const start = textDragRef.current;
          textDragRef.current = null;
          if (!textOpen || isTwoPane || !start) return;
          const touch = e.changedTouches[0];
          if (isVerticalSheetDismiss(touch.clientX - start.x, touch.clientY - start.y, SWIPE_PX)) {
            closeText();
          }
        }}
        className={`overflow-y-auto overscroll-contain touch-pan-y ${
          isTwoPane ? 'flex-1 min-h-0' : fullScreen ? 'max-h-[44dvh]' : 'max-h-[38dvh]'
        }`}
        style={{ backgroundColor: isTwoPane ? 'var(--reader-surface)' : 'var(--reader-bg)' }}
      >
        {activeDialogue && selectedDialogueIndex !== null ? (
          <div
            data-testid="panel-lab-text-sheet"
            className={`${isWideLandscape ? 'px-5 py-4 space-y-3' : 'px-3 sm:px-4 py-2 space-y-2'}`}
          >
            {activeDialogue.edit_conflict && (
              <p role="status" data-testid="panel-lab-edit-conflict" className="text-sm font-bold" style={{ color: 'var(--reader-accent)' }}>
                {t('OCR changed this line. Your edit was kept for review.')}
              </p>
            )}

            <div
              className={isWideLandscape ? 'rounded-xl border p-4 space-y-2' : 'space-y-1.5'}
              style={isWideLandscape ? { borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-bg)' } : undefined}
            >
              <ComicLine
                key={`${chapter.chapter_id}-${activeSpeechKey}`}
                panelId={activePanel.panel_id}
                lineIndex={selectedDialogueIndex}
                line={activeDialogue}
                settings={{ ...settings, ...textSettings }}
                savedItemIds={savedItemIds}
                spokenWordIndex={isPlayingHere ? speakingWordIndex : null}
                testId="panel-lab-dialogue"
                onInspectWord={onInspectWord}
                onInspectSentence={onInspectSentence}
                onRevealTranslation={(line) => onRevealTranslation(activePanel.panel_id, selectedDialogueIndex, line)}
              />
            </div>

            {cropKey && bubbleBox && (
              <BubbleCropPreview
                key={cropKey}
                cropKey={cropKey}
                imageSrc={studyImageUrl(activePanel.image_url)}
                box={bubbleBox}
                savedSrc={savedBubbleCrop?.key === cropKey ? savedBubbleCrop.src : undefined}
                onSave={onSaveBubbleCrop}
              />
            )}
            {copyErrorKey === activeSpeechKey && (
              <p
                role="alert"
                data-testid="panel-lab-copy-error"
                className="text-sm font-bold"
                style={{ color: 'var(--reader-accent)' }}
              >
                {t('Something went wrong')}
              </p>
            )}
            {!isTwoPane && studyActionStrip}
          </div>
        ) : isTwoPane ? (
          <div className={`${isWideLandscape ? 'p-5 space-y-3' : 'p-3 space-y-2'}`}>
            {activeDialogues.length > 0 ? (
              <>
                <Button
                  variant="unstyled"
                  type="button"
                  data-testid="panel-lab-text-toggle-btn"
                  onClick={() => openText(0)}
                  className="w-full min-h-[48px] px-4 rounded-xl border text-sm font-bold inline-flex items-center justify-center gap-2"
                  style={accentStyle}
                >
                  <MessageSquareText className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <span>{t('Show text ({count})', { count: activeDialogues.length })}</span>
                </Button>
                <div className="space-y-2">
                  {activeDialogues.map((entry, idx) => (
                    <Button
                      key={`${activePanel.panel_id}-preview-${idx}`}
                      variant="unstyled"
                      type="button"
                      onClick={() => openText(idx)}
                      className="w-full min-h-[48px] px-3 py-2 rounded-xl border text-start flex items-center gap-2.5"
                      style={{
                        borderColor: 'var(--reader-border)',
                        backgroundColor: 'var(--reader-bg)',
                        color: 'var(--reader-text)',
                      }}
                    >
                      <span
                        className="w-7 h-7 rounded-full text-xs font-extrabold tabular-nums flex items-center justify-center shrink-0 border"
                        style={{
                          borderColor: 'var(--reader-accent)',
                          backgroundColor: 'var(--reader-surface)',
                          color: 'var(--reader-text)',
                        }}
                      >
                        {idx + 1}
                      </span>
                      <span
                        lang={lineLanguage(entry)}
                        className="min-w-0 flex-1 text-sm font-semibold truncate"
                      >
                        {lineText(entry, settings) || t('Text {index}', { index: idx + 1 })}
                      </span>
                    </Button>
                  ))}
                </div>
              </>
            ) : (
              <div className="py-6 text-center space-y-3">
                <p className="text-sm font-medium" style={{ color: 'var(--reader-text-muted)' }}>
                  {t('No text to read for this panel.')}
                </p>
                <Button
                  variant="unstyled"
                  type="button"
                  onClick={() => onAddDialogue(activePanel)}
                  className="min-h-[48px] px-4 rounded-xl border text-sm font-bold inline-flex items-center gap-2"
                  style={plainStyle}
                >
                  <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{t('Add speech bubble')}</span>
                </Button>
              </div>
            )}
          </div>
        ) : null}
      </div>

      {/* Pinned action strip inside landscape Study Pane */}
      {isTwoPane && activeDialogue && selectedDialogueIndex !== null && (
        <div
          className={`shrink-0 ${isWideLandscape ? 'px-5 pb-4' : 'px-3 pb-2 border-t'}`}
          style={{ borderColor: 'var(--reader-border)' }}
        >
          {studyActionStrip}
        </div>
      )}
    </div>
  );

  const navBarRow = (
    <>
      {!isWideLandscape && (
        <div aria-hidden="true" className="h-[3px] shrink-0" style={{ backgroundColor: 'var(--reader-border)' }}>
          <div
            className="h-full"
            style={{ width: `${((safeIndex + 1) / totalPanels) * 100}%`, backgroundColor: 'var(--reader-accent)' }}
          />
        </div>
      )}
      <div className={`px-2 py-1.5 flex flex-wrap items-center gap-1.5 ${isWideLandscape ? 'sm:px-6' : ''}`}>
        <IconButton
          variant="unstyled"
          type="button"
          data-testid="panel-lab-menu-btn"
          aria-label={t('Reader menu')}
          aria-haspopup="dialog"
          onClick={() => setMenuOpen(true)}
          className={iconButton}
          style={plainStyle}
        >
          <Menu className="w-5 h-5" aria-hidden="true" />
        </IconButton>

        <div
          data-testid="panel-lab-counter"
          aria-hidden="true"
          className="text-sm font-bold tabular-nums ltr:tracking-tight whitespace-nowrap px-0.5"
        >
          {safeIndex + 1}/{totalPanels}
        </div>

        {isWideLandscape && (
          <input
            type="range"
            min={1}
            max={Math.max(1, totalPanels)}
            value={safeIndex + 1}
            aria-label={t('Panel {panelNumber} of {totalPanels}', { panelNumber: safeIndex + 1, totalPanels })}
            onChange={(e) => {
              const nextIdx = Number(e.target.value) - 1;
              if (Number.isFinite(nextIdx)) goToPanel(nextIdx, textOpen ? 'first' : 'closed');
            }}
            className="flex-1 min-w-[80px] max-w-md mx-2 cursor-pointer"
            style={{ accentColor: 'var(--reader-accent)' }}
          />
        )}

        {!isTwoPane && !textOpen && activeDialogues.length > 0 && (
          <IconButton
            variant="unstyled"
            type="button"
            data-testid="panel-lab-text-toggle-btn"
            aria-label={t('Show text ({count})', { count: activeDialogues.length })}
            onClick={() => openText(0)}
            className={iconButton}
            style={plainStyle}
          >
            <MessageSquareText className="w-5 h-5" aria-hidden="true" />
          </IconButton>
        )}

        {!fullScreen && (
          <IconButton
            variant="unstyled"
            type="button"
            data-testid="panel-lab-fullscreen-btn"
            aria-label={t('Full screen')}
            aria-pressed={false}
            onClick={() => setFullScreen(true)}
            className={`${iconButton} ${!isTwoPane && !textOpen && activeDialogues.length > 0 ? 'hidden min-[360px]:inline-flex' : ''}`}
            style={plainStyle}
          >
            <Maximize className="w-5 h-5" aria-hidden="true" />
          </IconButton>
        )}

        {/* The pair follows the swipe direction */}
        <div
          className={`ms-auto flex items-center justify-end gap-1.5 shrink-0 max-w-full ${nextFirst ? 'flex-row-reverse' : ''}`}
        >
          <Button
            variant="unstyled"
            type="button"
            data-testid="panel-lab-prev-btn"
            disabled={!previousIsBubble && safeIndex === 0 && !hasPrevChapter}
            aria-label={previousIsBubble ? t('Previous bubble') : safeIndex > 0 ? t('Previous panel') : t('Previous chapter')}
            onClick={stepBack}
            className={iconButton}
            style={plainStyle}
          >
            {leftStep > 0 ? (
              <ChevronLeft className="w-5 h-5" aria-hidden="true" />
            ) : (
              <ChevronRight className="w-5 h-5" aria-hidden="true" />
            )}
          </Button>
          <Button
            variant="unstyled"
            type="button"
            data-testid="panel-lab-next-btn"
            disabled={nextEnds && !hasNextChapter}
            aria-label={nextIsBubble ? t('Next bubble') : nextEnds ? t('Next chapter') : t('Next panel')}
            onClick={stepForward}
            className={`min-h-[48px] min-w-[76px] sm:min-w-[104px] max-w-full px-3 rounded-xl border text-base font-bold inline-flex items-center justify-center gap-1 en:whitespace-nowrap disabled:opacity-35 ${
              nextFirst ? 'flex-row-reverse' : ''
            }`}
            style={accentStyle}
          >
            <span className="min-w-0">{nextEnds && hasNextChapter ? t('Next ch.') : t('Next')}</span>
            {leftStep > 0 ? (
              <ChevronRight className={nextArrow} aria-hidden="true" />
            ) : (
              <ChevronLeft className={nextArrow} aria-hidden="true" />
            )}
          </Button>
        </div>
      </div>
    </>
  );

  const stageSection = (
    <div className="flex-1 min-w-0 min-h-0 flex flex-col">
      {!STORE_BUILD && panelWork && !fullScreen && !splittingPanels && (
        <div className="shrink-0 px-3 py-2 border-b" style={{ borderColor: 'var(--reader-border)' }}>
          <Button
            variant="unstyled"
            type="button"
            onClick={onRequestSplitPanels}
            data-testid="split-chapter-panels-btn"
            className="w-full sm:w-auto min-h-[48px] px-5 rounded-xl text-base font-bold inline-flex items-center justify-center gap-2"
            style={accentStyle}
          >
            <Scissors className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span>{cutLabel}</span>
          </Button>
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
              className="w-full h-full transition-transform duration-150 ease-out motion-reduce:transition-none"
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
                onZoom={(zoom) => setZoomed({ panelId: activePanel.panel_id, zoom })}
                onPinchEnd={startReading}
                onSelectBubble={(dIdx, e) => handleArtTap(e, activePanel, () => openText(dIdx))}
                drawingBubble={drawingBubble}
                onBubbleBox={(box) => {
                  setDrawingBubble(false);
                  onAddDialogue(activePanel, box);
                }}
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
                  lazy={Math.abs(idx - safeIndex) > 2}
                  onZoom={(zoom) => setZoomed({ panelId: panel.panel_id, zoom })}
                  onPinchEnd={startReading}
                  onSelectBubble={(dIdx, e) =>
                    handleArtTap(e, panel, () => {
                      if (idx !== safeIndex) moveTo(idx);
                      openText(dIdx);
                    })
                  }
                  drawingBubble={drawingBubble && idx === safeIndex}
                  onBubbleBox={(box) => {
                    if (idx !== safeIndex) moveTo(idx);
                    setDrawingBubble(false);
                    onAddDialogue(panel, box);
                  }}
                />
              </div>
            ))}
          </div>
        )}

        {/* Subtle panel pill on top-start */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute top-2 start-2 z-20 px-2.5 py-1 rounded-full text-xs font-bold tabular-nums border shadow-sm transition-opacity duration-300 motion-reduce:transition-none ${
            controlsHidden ? 'opacity-0' : ''
          }`}
          style={{
            borderColor: 'var(--reader-border)',
            backgroundColor: 'color-mix(in srgb, var(--reader-surface) 88%, transparent)',
            color: 'var(--reader-text)',
          }}
        >
          {t('Panel {panelNumber}', { panelNumber: safeIndex + 1 })}
        </div>

        {/* Fullscreen top-end controls: Options + Exit full screen */}
        {fullScreen && (
          <div
            className={`absolute top-2 end-2 z-30 flex items-center gap-2 transition-opacity duration-300 motion-reduce:transition-none ${
              controlsHidden ? 'opacity-0 pointer-events-none' : ''
            }`}
          >
            <IconButton
              variant="unstyled"
              type="button"
              data-testid="panel-lab-display"
              aria-label={t('Options')}
              aria-haspopup="dialog"
              onClick={onOpenDisplay}
              className={`${iconButton} shadow-lg`}
              style={plainStyle}
            >
              <ALargeSmall className="w-6 h-6" aria-hidden="true" />
            </IconButton>
            <IconButton
              variant="unstyled"
              type="button"
              data-testid="panel-lab-fullscreen-btn"
              aria-label={t('Full screen')}
              aria-pressed={true}
              onClick={() => setFullScreen(false)}
              className={`${iconButton} shadow-lg`}
              style={accentStyle}
            >
              <Minimize2 className="w-5 h-5" aria-hidden="true" />
            </IconButton>
          </div>
        )}

        {drawingBubble && (
          <div
            role="status"
            data-testid="panel-lab-draw-hint"
            className="absolute top-14 inset-x-3 z-30 flex flex-wrap items-center gap-2 rounded-xl border-2 p-3 text-sm font-bold shadow-lg"
            style={{
              borderColor: 'var(--reader-accent)',
              backgroundColor: 'var(--reader-bg)',
              color: 'var(--reader-text)',
            }}
          >
            <span className="flex-1 min-w-0">{t('Drag on the panel to draw the missing speech bubble.')}</span>
            <Button
              variant="unstyled"
              type="button"
              onClick={() => setDrawingBubble(false)}
              className="min-h-[44px] px-3 rounded-xl border text-sm font-bold"
              style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}
            >
              {t('Cancel')}
            </Button>
          </div>
        )}
        {showHint && (
          <div className="absolute inset-0 p-3 flex pointer-events-none z-30">
            <div
              role="group"
              aria-label={t('How Panel Lab works')}
              data-testid="panel-lab-hint"
              className="m-auto max-w-sm max-h-full overflow-y-auto pointer-events-auto rounded-2xl border-2 p-4 space-y-3 text-base font-semibold leading-snug shadow-lg"
              style={{
                borderColor: 'var(--reader-text)',
                backgroundColor: 'var(--reader-bg)',
                color: 'var(--reader-text)',
              }}
            >
              <p>{t('One panel at a time. Next shows each bubble, then the next panel.')}</p>
              <p>{t('Pinch to zoom.')}</p>
              <Button
                variant="unstyled"
                type="button"
                onClick={closeHint}
                className="w-full min-h-[52px] rounded-xl text-base font-bold"
                style={accentStyle}
              >
                {t('Start')}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <section
      ref={labSectionRef}
      onContextMenu={(event) => {
        if ((event.target as HTMLElement).closest('button, input, textarea, a') || window.getSelection()?.toString()) return;
        event.preventDefault();
        setMenuOpen(true);
      }}
      aria-label={t('Panel Lab')}
      data-testid="panel-focus-lab"
      data-full-screen={fullScreen}
      data-layout-mode={layoutMode}
      className={`min-w-0 flex ${isCompactLandscape ? 'flex-row' : 'flex-col'} ${
        fullScreen ? 'fixed inset-0 z-40' : 'relative w-full flex-1 min-h-0 h-full'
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
      {isWideLandscape ? (
        <>
          <div className="flex-1 min-h-0 flex flex-row">
            {stageSection}
            <aside
              className="shrink-0 min-h-0 border-s flex flex-col"
              style={{
                width: paneWidth,
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-surface)',
              }}
            >
              {studyPaneContent}
            </aside>
          </div>
          <div
            ref={dockRef}
            data-testid="panel-lab-bottom-dock"
            data-hidden={false}
            onFocusCapture={(e) => {
              if (e.target.matches(':focus-visible')) showControls();
            }}
            className="shrink-0 border-t z-30"
            style={{
              borderColor: 'var(--reader-border)',
              backgroundColor: 'var(--reader-surface)',
              paddingBottom: fullScreen ? 'env(safe-area-inset-bottom, 0px)' : undefined,
            }}
          >
            {navBarRow}
          </div>
        </>
      ) : (
        <>
          {stageSection}
          <div
            ref={dockRef}
            {...(controlsFloat && swipeHandlers)}
            data-testid="panel-lab-bottom-dock"
            data-hidden={controlsHidden}
            onFocusCapture={(e) => {
              if (e.target.matches(':focus-visible')) showControls();
            }}
            className={`z-30 transition-opacity duration-300 motion-reduce:transition-none ${
              isCompactLandscape
                ? 'shrink-0 border-s flex flex-col min-h-0'
                : controlsFloat
                  ? 'absolute bottom-0 inset-x-0 border-t touch-none'
                  : 'relative shrink-0 border-t'
            } ${controlsHidden ? 'opacity-0 pointer-events-none' : ''}`}
            style={{
              ...(isCompactLandscape ? { width: paneWidth } : undefined),
              borderColor: 'var(--reader-border)',
              backgroundColor: 'var(--reader-surface)',
              paddingBottom: fullScreen ? 'env(safe-area-inset-bottom, 0px)' : undefined,
            }}
          >
            {isCompactLandscape ? (
              <>
                {studyPaneContent}
                <div className="shrink-0 border-t" style={{ borderColor: 'var(--reader-border)' }}>
                  {navBarRow}
                </div>
              </>
            ) : (
              <>
                {textOpen && activeDialogue && studyPaneContent}
                {navBarRow}
              </>
            )}
          </div>
        </>
      )}

      {/* Moving on is said once and whole. The text itself holds buttons, which would be read out one by one. */}
      <p role="status" data-testid="panel-lab-status" className="sr-only">
        {t('Panel {panelNumber} of {totalPanels}', { panelNumber: safeIndex + 1, totalPanels })}.{' '}
        {activeDialogue ? (
          <span lang={activeLanguage}>{lineText(activeDialogue, settings)}</span>
        ) : (
          activeDialogues.length === 0 && t('No text.')
        )}
      </p>

      {menuOpen && (
        <PanelLabMenu
          items={menuItems}
          onClose={() => setMenuOpen(false)}
        />
      )}
    </section>
  );
};
