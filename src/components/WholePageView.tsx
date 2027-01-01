import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
import { lineLanguage, lineSyncTokens, lineToSave, shownLine, type LineWord } from '../utils/comicLine';
import { isReadersLanguage, readingDirection } from '../utils/languages';
import { fitPanel, type Size } from '../utils/panelFit';
import { getFontCssFamily, letterSpacingFor, LINE_HEIGHT_VALUES, makeIslandItemId } from '../utils/readerState';
import type { SyncTokenInput } from '../utils/speechSync';
import {
  groupPanelsIntoPages,
  pageIndexOfPanel,
  pagePanelsAt,
  wholePageAt,
  wholePageOwnerPanel,
  type WholePageHotspot,
} from '../utils/wholePage';
import { ComicImage } from './ComicImage';
import { ComicLine } from './ComicLine';
import { useStudyImageUrl } from './OfflineStudy';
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
  onRevealTranslation: (panelId: string, lineIndex: number, dialogue: DialogueEntry) => Promise<boolean>;
  /** The panel whose text is shown, so the reader's place follows this view. */
  onPanelShown: (panel: PanelData, panelNumber: number) => void;
  /** The page the reader moved to has no uncut page image, so the panel view shows its first panel. */
  onPageUnavailable: (panel: PanelData, panelNumber: number) => void;
}

/** Share of the window's height that the page may take, so the text under it stays in view. */
const PAGE_ROOM_SHARE = 0.62;

const bubbleKey = (spot: WholePageHotspot) => `panel-${spot.panelId}-d-${spot.dialogueIndex}`;

function bubbleText(line: DialogueEntry, settings: ReaderSettings) {
  const { words, lang } = shownLine(line, settings);
  return { lang, text: words.map(({ text, spaceAfter }) => spaceAfter ? `${text} ` : text).join('').trimEnd() };
}

/**
 * One uncut page with positioned bubble buttons and a high-contrast dialogue area under the picture.
 * The reader's own handlers keep speech, bookmarks, edits and translations consistent across layouts.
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
  // Undefined shows the entry dialogue, null closes it, and a key pins a bubble.
  const [selected, setSelected] = useState<string | null>();
  const [preview, setPreview] = useState<{ key: string; input: 'focus' | 'pointer' } | null>(null);
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [room, setRoom] = useState<Size>({ width: 0, height: 0 });
  const [loaded, setLoaded] = useState<{ url: string; image: Size } | null>(null);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const dialogueId = useId();
  const viewRef = useRef<HTMLDivElement | null>(null);
  const textRef = useRef<HTMLElement | null>(null);
  const dialogueRef = useRef<HTMLDivElement | null>(null);
  const dismissRef = useRef<HTMLButtonElement | null>(null);
  const transcriptToggleRef = useRef<HTMLButtonElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const page = pages[pageIndex];
  const whole = useMemo(() => wholePageAt(panels, pageIndex, direction), [panels, pageIndex, direction]);
  const hotspots = whole?.hotspots ?? [];
  const hasUnboxedLines = hotspots.some((spot) => !spot.hasExactBox);

  const resetDialogue = () => {
    setSelected(undefined);
    setPreview(null);
    setTranscriptOpen(false);
  };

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

  const studyImageUrl = useStudyImageUrl();
  const imageUrl = whole ? studyImageUrl(whole.imageUrl) : undefined;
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

  const pinnedSpot = selected === undefined
    ? hotspots.find((spot) => spot.panelId === initialPanelId) ?? hotspots[0]
    : hotspots.find((spot) => bubbleKey(spot) === selected);
  const activeSpot = hotspots.find((spot) => bubbleKey(spot) === preview?.key) ?? pinnedSpot;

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
    // A bookmark replaces the open bubble, even on the same page. Our own progress report keeps it.
    if (reportedRef.current !== initialPanelId) resetDialogue();
  }, [panels, initialPanelId, direction]);

  const progressOwner = wholePageOwnerPanel(whole, pinnedSpot?.panelId ?? initialPanelId);
  const progressNumber = progressOwner ? panels.indexOf(progressOwner) + 1 : 0;
  const progressOwnerId = progressOwner?.panel_id;
  const owner = activeSpot ? wholePageOwnerPanel(whole, activeSpot.panelId) : progressOwner;
  const ownerNumber = owner ? panels.findIndex((panel) => panel.panel_id === owner.panel_id) + 1 : 0;
  const lineIndex = activeSpot?.dialogueIndex ?? 0;
  const line = activeSpot ? owner?.dialogues[lineIndex] : undefined;

  // Only opening a page or pinning a bubble moves the reader's place.
  const shownRef = useRef(onPanelShown);
  shownRef.current = onPanelShown;
  const progressOwnerRef = useRef<PanelData | undefined>(undefined);
  progressOwnerRef.current = progressOwner;
  useEffect(() => {
    const panel = progressOwnerRef.current;
    if (panel && progressNumber > 0) {
      reportedRef.current = panel.panel_id;
      shownRef.current(panel, progressNumber);
    }
  }, [progressOwnerId, progressNumber]);

  const activeBubbleId = activeSpot?.hasExactBox ? `${dialogueId}-bubble-${activeSpot.readingIndex + 1}` : undefined;
  const dismissDialogue = useCallback(() => {
    if (dismissRef.current === document.activeElement || dialogueRef.current?.contains(document.activeElement)) {
      const bubble = activeBubbleId ? document.getElementById(activeBubbleId) : null;
      (bubble ?? transcriptToggleRef.current ?? textRef.current)?.focus({ preventScroll: true });
    }
    setSelected(null);
    setPreview(null);
  }, [activeBubbleId]);

  const dialogueOpen = Boolean(activeSpot);
  useEffect(() => {
    if (!dialogueOpen) return;
    const dismissWithEscape = (event: KeyboardEvent) => {
      const view = viewRef.current;
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || view?.closest('[inert]')) return;
      if (preview?.input !== 'pointer' && !view?.contains(document.activeElement)) return;
      event.preventDefault();
      dismissDialogue();
    };
    document.addEventListener('keydown', dismissWithEscape);
    return () => document.removeEventListener('keydown', dismissWithEscape);
  }, [dialogueOpen, dismissDialogue, preview?.input]);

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
  const speechKey = activeSpot ? bubbleKey(activeSpot) : '';
  const isPlayingHere = Boolean(speechKey) && speakingId === speechKey;
  const isLoadingHere = Boolean(speechKey) && loadingSpeechId === speechKey;
  const sentenceSaved = line ? savedItemIds.has(makeIslandItemId('sentence', lineToSave(line), language)) : false;
  const isBookmarked = owner ? bookmarkedPanelKeys.has(`${chapter.chapter_id}::${owner.panel_id}`) : false;
  const failed = failedUrl === imageUrl;
  const announcement = line ? bubbleText(line, settings) : undefined;

  const pin = (spot: WholePageHotspot) => {
    setSelected(bubbleKey(spot));
    setPreview(null);
  };

  return (
    <div
      ref={viewRef}
      onPointerLeave={() => setPreview((current) => current?.input === 'pointer' ? null : current)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setPreview((current) => current?.input === 'focus' ? null : current);
        }
      }}
      className="px-4 sm:px-6 py-4 space-y-4 min-w-0 max-w-full"
    >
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
            <ComicImage
              ref={imgRef}
              data-testid="whole-page-image"
              src={imageUrl}
              alt={(page[0]?.alt && pictureText(page[0].alt)) || t('Page {pageNumber}', { pageNumber })}
              draggable={false}
              referrerPolicy="no-referrer"
              onLoad={noteLoaded}
              onError={() => setFailedUrl(imageUrl ?? null)}
              className="block w-full h-full"
            />
            {image && hotspots.filter((spot) => spot.hasExactBox).map((spot) => {
              const key = bubbleKey(spot);
              const isActive = activeSpot === spot;
              const bubbleNum = spot.readingIndex + 1;
              const spotPanelNumber = panels.findIndex((panel) => panel.panel_id === spot.panelId) + 1;
              const targetWidth = `max(48px, ${spot.widthPct}%)`;
              const targetHeight = `max(48px, ${spot.heightPct}%)`;
              return (
                <button
                  key={key}
                  id={`${dialogueId}-bubble-${bubbleNum}`}
                  type="button"
                  data-testid={`whole-page-bubble-${bubbleNum}`}
                  data-active={isActive || undefined}
                  aria-label={t('Show text for speech bubble {bubbleNum} in panel {panelNumber}', {
                    bubbleNum,
                    panelNumber: spotPanelNumber,
                  })}
                  aria-controls={dialogueId}
                  aria-pressed={selected === key}
                  onFocus={() => setPreview({ key, input: 'focus' })}
                  onPointerEnter={(event) => {
                    if (event.pointerType !== 'touch' && event.buttons === 0) setPreview({ key, input: 'pointer' });
                  }}
                  onClick={() => pin(spot)}
                  className="absolute rounded-xl cursor-pointer focus-visible:z-10"
                  style={{
                    top: `clamp(0px, calc(${spot.centerYPct}% - max(24px, ${spot.heightPct / 2}%)), calc(100% - ${targetHeight}))`,
                    left: `clamp(0px, calc(${spot.centerXPct}% - max(24px, ${spot.widthPct / 2}%)), calc(100% - ${targetWidth}))`,
                    width: targetWidth,
                    height: targetHeight,
                    border: isActive ? '3px solid var(--reader-accent)' : '2px dashed var(--reader-accent)',
                    boxShadow: isActive ? '0 0 0 2px rgba(0, 0, 0, 0.75)' : undefined,
                  }}
                />
              );
            })}
        </div>
      </div>

      {/* The text of the chosen bubble, in the reader's own colours */}
      <section
        ref={textRef}
        tabIndex={-1}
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
          <div className="flex flex-wrap items-center gap-2">
            {hasUnboxedLines && (
              <Button variant="unstyled"
                ref={transcriptToggleRef}
                type="button"
                aria-expanded={transcriptOpen}
                aria-controls={`${dialogueId}-transcript`}
                data-testid="whole-page-transcript-toggle"
                onClick={() => setTranscriptOpen((open) => !open)}
                className={`${iconButton} px-3`}
                style={plainStyle}
              >
                {transcriptOpen ? t('Hide text') : t('Show text ({count})', { count: hotspots.length })}
              </Button>
            )}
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
            {dialogueOpen && (
              <Button variant="unstyled"
                ref={dismissRef}
                type="button"
                data-testid="whole-page-dismiss-btn"
                onClick={dismissDialogue}
                className={`${iconButton} px-3`}
                style={plainStyle}
              >
                {t('Dismiss')}
              </Button>
            )}
          </div>
        </div>

        {hasUnboxedLines && (
          <ol
            id={`${dialogueId}-transcript`}
            hidden={!transcriptOpen}
            data-testid="whole-page-transcript"
            className="list-decimal ps-6 space-y-2"
          >
            {transcriptOpen && hotspots.map((spot) => {
              const key = bubbleKey(spot);
              const { text, lang } = bubbleText(spot.dialogue, settings);
              return (
                <li key={key}>
                  <Button variant="unstyled"
                    type="button"
                    aria-controls={dialogueId}
                    aria-pressed={selected === key}
                    onClick={() => pin(spot)}
                    lang={lang}
                    dir={readingDirection(lang, text)}
                    className="reader-dialogue min-h-[48px] min-w-[48px] max-w-full rounded-xl border px-3 py-2 text-start"
                    style={{
                      ...(activeSpot === spot ? accentStyle : plainStyle),
                      fontSize: `calc(${settings.fontSize}px * var(--app-study-scale, 1))`,
                      fontWeight: settings.fontWeight,
                      lineHeight: `calc(${LINE_HEIGHT_VALUES[settings.lineHeight]} * var(--app-line-spacing, 1))`,
                      letterSpacing: letterSpacingFor(settings, lang),
                      fontFamily: getFontCssFamily(settings.fontFamily, lang),
                    }}
                  >
                    {text}
                  </Button>
                </li>
              );
            })}
          </ol>
        )}
        <div role="status" data-testid="whole-page-announcement" className="sr-only" lang={announcement?.lang}>
          {announcement?.text ?? ''}
        </div>

        <div ref={dialogueRef} id={dialogueId}>
          {hotspots.length === 0 && (
            <p className="text-base" style={{ color: 'var(--reader-text-muted)' }}>
              {t('No text to read for this panel.')}
            </p>
          )}
          {owner && line && (
            <div role="group" aria-label={t('Text {index}', { index: lineIndex + 1 })} className="space-y-3 min-w-0 max-w-full">
              <div className="flex flex-wrap items-center gap-2">
                <span className="flex-1 min-w-0 break-words text-sm font-bold" style={{ color: 'var(--reader-text-muted)' }}>
                  {settings.showSpeakerLabels && line.speaker_id && t(line.speaker_id)}
                </span>
                <IconButton variant="unstyled"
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
                </IconButton>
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

              <div className="[&_button]:min-h-[48px] [&_button]:min-w-[48px] [&_.reader-word-btn]:inline-block">
                <ComicLine
                  key={speechKey}
                  panelId={owner.panel_id}
                  lineIndex={lineIndex}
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
            </div>
          )}
        </div>
      </section>

      <nav aria-label={t('Page {pageNumber}', { pageNumber })} className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="unstyled"
          type="button"
          data-testid="whole-page-prev-btn"
          disabled={pageIndex <= 0}
          onClick={() => {
            resetDialogue();
            setPageIndex((current) => Math.max(0, current - 1));
          }}
          aria-label={t('Previous page')}
          className="min-h-[56px] min-w-[48px] max-w-full px-5 py-3 rounded-xl border font-bold text-base inline-flex items-center gap-2 disabled:opacity-35"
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
            resetDialogue();
            setPageIndex((current) => Math.min(pages.length - 1, current + 1));
          }}
          aria-label={t('Next page')}
          className="min-h-[56px] min-w-[48px] max-w-full px-5 py-3 rounded-xl border font-bold text-base inline-flex items-center gap-2 disabled:opacity-35"
          style={plainStyle}
        >
          <span>{t('Next page')}</span>
          <ChevronRight className="w-5 h-5 shrink-0" aria-hidden="true" />
        </Button>
      </nav>
    </div>
  );
};
