import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { PanelData, ReaderSettings } from '../types/reader';
import { ComicImage } from './ComicImage';
import { useStudyImageUrl } from './OfflineStudy';
import { belowKana, dialogueWords } from './ComicLine';
import { shownLine } from '../utils/comicLine';
import { textDirection } from '../utils/languages';
import { fitPanel, type Size } from '../utils/panelFit';
import { getFontCssFamily, MAX_ZOOM, MIN_ZOOM } from '../utils/readerState';
import { usePinch } from '../utils/usePinch';
import { useWindow } from './Sheet';
import { pictureText, t } from '../i18n/messages';

interface PanelLightboxProps {
  panel: PanelData;
  panelNumber: number;
  settings: ReaderSettings;
  onClose: () => void;
}

const ZOOM_STEP = 0.5;
/** Share of the window that one press of an arrow key moves the picture. */
const ARROW_STEP = 0.2;
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** One panel on black, up to its largest size. The enlarged picture scrolls like any page. */
export const PanelLightbox: React.FC<PanelLightboxProps> = ({ panel, panelNumber, settings, onClose }) => {
  const studyImageUrl = useStudyImageUrl();
  const [zoom, setZoom] = useState(1);
  const [showText, setShowText] = useState(true);
  const [image, setImage] = useState<Size | null>(null);
  const [room, setRoom] = useState<Size>({ width: 0, height: 0 });
  const stageRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  /** Keeps the same spot of the picture at `at`, or in the middle. */
  const zoomTo = (next: number, at?: { x: number; y: number }) => {
    const stage = stageRef.current;
    const before = imgRef.current?.getBoundingClientRect();
    if (!stage || !before?.width) return;
    const view = stage.getBoundingClientRect();
    const { x, y } = at ?? { x: view.left + view.width / 2, y: view.top + view.height / 2 };
    flushSync(() => setZoom(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next))));
    const after = imgRef.current!.getBoundingClientRect();
    stage.scrollLeft += after.left + ((x - before.left) / before.width) * after.width - x;
    stage.scrollTop += after.top + ((y - before.top) / before.height) * after.height - y;
  };

  const { windowRef, closeRef } = useWindow({
    onClose,
    onKey: (e) => {
      const arrow = ARROWS[e.key];
      const stage = stageRef.current;
      if (arrow && stage) {
        e.preventDefault();
        stage.scrollBy(arrow[0] * stage.clientWidth * ARROW_STEP, arrow[1] * stage.clientHeight * ARROW_STEP);
      } else if (e.key === '+' || e.key === '=') zoomTo(zoom + ZOOM_STEP);
      else if (e.key === '-') zoomTo(zoom - ZOOM_STEP);
      else if (e.key === '0') zoomTo(1);
    },
  });

  usePinch(stageRef, { onPinch: (factor, x, y) => zoomTo(zoom * factor, { x, y }) });

  const noteLoaded = useCallback(() => {
    const img = imgRef.current;
    if (img?.complete && img.naturalWidth > 0) setImage({ width: img.naturalWidth, height: img.naturalHeight });
  }, []);
  useLayoutEffect(noteLoaded, [noteLoaded]);

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    // The outer size, because the inner one changes when scroll bars appear
    const measure = () => setRoom({ width: stage.offsetWidth, height: stage.offsetHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    measure();
    return () => observer.disconnect();
  }, []);

  const whole = image && fitPanel(image, room, false);
  const button =
    'min-h-[48px] min-w-[48px] rounded-xl border border-neutral-400 flex items-center justify-center shrink-0 disabled:opacity-40';

  return createPortal(
    <div
      ref={windowRef}
      role="dialog"
      aria-modal="true"
      aria-label={t('Panel {panelNumber}, zoom', { panelNumber })}
      data-testid="panel-lightbox"
      className="fixed inset-0 z-50 flex flex-col bg-black text-white"
      style={
        {
          // Always black here, so the focus ring of a light theme would not show
          '--reader-focus': '#ffe600',
          paddingTop: 'env(safe-area-inset-top, 0px)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        } as React.CSSProperties
      }
    >
      <div className="flex items-center gap-2 px-3 py-2 border-b border-neutral-700 shrink-0">
        <button type="button" onClick={() => zoomTo(zoom - ZOOM_STEP)} disabled={zoom <= MIN_ZOOM} aria-label={t('Zoom out')} className={button}>
          <ZoomOut className="w-5 h-5" aria-hidden="true" />
        </button>
        <span data-testid="lightbox-zoom-level" className="text-center text-base font-bold tabular-nums">
          {Math.round(zoom * 100)}%
        </span>
        <button type="button" onClick={() => zoomTo(zoom + ZOOM_STEP)} disabled={zoom >= MAX_ZOOM} aria-label={t('Zoom in')} className={button}>
          <ZoomIn className="w-5 h-5" aria-hidden="true" />
        </button>
        <button type="button" onClick={() => zoomTo(1)} aria-label={t('Whole picture')} className={button}>
          <RotateCcw className="w-5 h-5" aria-hidden="true" />
        </button>
        <button ref={closeRef} type="button" onClick={onClose} aria-label={t('Close')} className={`${button} ms-auto bg-white text-black`}>
          <X className="w-6 h-6" aria-hidden="true" />
        </button>
      </div>

      <div
        ref={stageRef}
        dir="ltr"
        data-testid="lightbox-stage"
        className="flex-1 min-h-0 overflow-auto overscroll-contain flex select-none [touch-action:pan-x_pan-y]"
        onDoubleClick={(e) => zoomTo(zoom > 1 ? 1 : 2, { x: e.clientX, y: e.clientY })}
        // A finger already scrolls; a mouse may drag
        onPointerMove={(e) => {
          if (e.pointerType === 'mouse' && e.buttons === 1) e.currentTarget.scrollBy(-e.movementX, -e.movementY);
        }}
      >
        <ComicImage
          ref={imgRef}
          src={studyImageUrl(panel.image_url)}
          alt={(panel.alt && pictureText(panel.alt)) || t('Panel {panelNumber}', { panelNumber })}
          draggable={false}
          referrerPolicy="no-referrer"
          onLoad={noteLoaded}
          className="m-auto shrink-0 max-w-none"
          style={
            whole
              ? { width: whole.width * zoom, height: whole.height * zoom, cursor: zoom > 1 ? 'grab' : 'zoom-in' }
              : { visibility: 'hidden' }
          }
        />
      </div>

      {panel.dialogues.length > 0 && (
        <div className="border-t border-neutral-700 px-4 py-2 shrink-0 max-h-[34dvh] overflow-y-auto">
          <button
            type="button"
            aria-expanded={showText}
            onClick={() => setShowText((v) => !v)}
            className="min-h-[48px] px-4 rounded-xl border border-neutral-400 text-base font-bold"
          >
            {t('Text')}
          </button>
          {showText && (
            <div className="pt-2 space-y-2">
              {panel.dialogues.map((d, idx) => {
                const { words, lang } = shownLine(d, settings);
                const kana = belowKana(d, { ...settings, showRomaji: false }, lang);
                return (
                  <p
                    key={`lb-d-${idx}`}
                    lang={lang}
                    dir={textDirection(lang)}
                    data-theme="yellow-black"
                    className="reader-dialogue text-lg sm:text-xl leading-relaxed"
                    style={{ color: 'var(--reader-text)', fontFamily: getFontCssFamily(settings.fontFamily, lang), fontWeight: settings.fontWeight }}
                  >
                    {settings.showSpeakerLabels && d.speaker_id ? `${t(d.speaker_id)}: ` : ''}
                    {dialogueWords(words, settings, lang).map(({ content, style, spaceAfter }, i) => (
                      <React.Fragment key={i}>
                        <span style={style}>{content}</span>
                        {spaceAfter ? ' ' : ''}
                      </React.Fragment>
                    ))}
                    {kana && <span className="block" lang="ja" style={{ fontSize: settings.pronunciationSize }}>{kana}</span>}
                  </p>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>,
    document.body
  );
};
