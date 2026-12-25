import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { PanelData, ReaderSettings } from '../types/reader';
import { resolveMediaUrl } from '../native/devicePaths';
import { formatSpacedKanaTokens, resolveDialogueTokens } from '../utils/japaneseLanguage';
import {
  clampZoom,
  computePinchDistance,
  getFontCssFamily,
  MAX_ZOOM,
  MIN_ZOOM,
} from '../utils/readerState';

interface PanelLightboxProps {
  panel: PanelData | null;
  panelNumber: number;
  settings: ReaderSettings;
  onClose: () => void;
}

export const PanelLightbox: React.FC<PanelLightboxProps> = ({
  panel,
  panelNumber,
  settings,
  onClose,
}) => {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [showCaption, setShowCaption] = useState(true);

  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef<number>(1);
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!panel) return;
    setZoom(1);
    setPan({ x: 0, y: 0 });
    closeBtnRef.current?.focus();

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === '+' || e.key === '=') {
        setZoom((z) => clampZoom(z + 0.5));
      } else if (e.key === '-') {
        setZoom((z) => {
          const next = clampZoom(z - 0.5);
          if (next <= 1) setPan({ x: 0, y: 0 });
          return next;
        });
      } else if (e.key === '0') {
        setZoom(1);
        setPan({ x: 0, y: 0 });
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [panel, onClose]);

  if (!panel) {
    return null;
  }

  const handleZoomIn = () => setZoom((z) => clampZoom(z + 0.5));
  const handleZoomOut = () => {
    setZoom((z) => {
      const next = clampZoom(z - 0.5);
      if (next <= 1) setPan({ x: 0, y: 0 });
      return next;
    });
  };
  const handleReset = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      pinchStartDistRef.current = computePinchDistance(e.touches[0], e.touches[1]);
      pinchStartZoomRef.current = zoom;
      dragStartRef.current = null;
    } else if (e.touches.length === 1 && zoom > 1) {
      dragStartRef.current = {
        x: e.touches[0].clientX,
        y: e.touches[0].clientY,
        panX: pan.x,
        panY: pan.y,
      };
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchStartDistRef.current) {
      const dist = computePinchDistance(e.touches[0], e.touches[1]);
      const ratio = dist / pinchStartDistRef.current;
      const nextZoom = clampZoom(pinchStartZoomRef.current * ratio);
      setZoom(nextZoom);
      if (nextZoom <= 1) setPan({ x: 0, y: 0 });
    } else if (e.touches.length === 1 && dragStartRef.current && zoom > 1) {
      const dx = e.touches[0].clientX - dragStartRef.current.x;
      const dy = e.touches[0].clientY - dragStartRef.current.y;
      setPan({
        x: dragStartRef.current.panX + dx,
        y: dragStartRef.current.panY + dy,
      });
    }
  };

  const handleTouchEnd = () => {
    pinchStartDistRef.current = null;
    dragStartRef.current = null;
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (zoom <= 1) return;
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      panX: pan.x,
      panY: pan.y,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragStartRef.current || zoom <= 1) return;
    setPan({
      x: dragStartRef.current.panX + (e.clientX - dragStartRef.current.x),
      y: dragStartRef.current.panY + (e.clientY - dragStartRef.current.y),
    });
  };

  const handleMouseUp = () => {
    dragStartRef.current = null;
  };

  const handleDoubleClick = () => {
    if (zoom > 1) {
      handleReset();
    } else {
      setZoom(2);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Panel ${panelNumber} zoom viewer`}
      className="fixed inset-0 z-50 flex flex-col bg-black text-white"
    >
      {/* Top high-contrast zoom toolbar */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-neutral-700 bg-black shrink-0">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleZoomOut}
            disabled={zoom <= MIN_ZOOM}
            aria-label="Zoom out"
            className="min-h-[48px] min-w-[48px] rounded-xl border border-neutral-600 flex items-center justify-center disabled:opacity-40 hover:bg-neutral-900"
          >
            <ZoomOut className="w-5 h-5" aria-hidden="true" />
          </button>

          <span
            data-testid="lightbox-zoom-level"
            className="min-w-[60px] text-center text-base font-bold tabular-nums"
          >
            {Math.round(zoom * 100)}%
          </span>

          <button
            type="button"
            onClick={handleZoomIn}
            disabled={zoom >= MAX_ZOOM}
            aria-label="Zoom in"
            className="min-h-[48px] min-w-[48px] rounded-xl border border-neutral-600 flex items-center justify-center disabled:opacity-40 hover:bg-neutral-900"
          >
            <ZoomIn className="w-5 h-5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={handleReset}
            aria-label="Reset zoom"
            className="min-h-[48px] min-w-[48px] rounded-xl border border-neutral-600 flex items-center justify-center hover:bg-neutral-900"
          >
            <RotateCcw className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <button
          ref={closeBtnRef}
          type="button"
          onClick={onClose}
          aria-label="Close panel zoom"
          className="min-h-[48px] px-4 rounded-xl bg-white text-black font-bold text-base flex items-center gap-2 hover:opacity-90 whitespace-nowrap"
        >
          <X className="w-5 h-5" aria-hidden="true" />
          <span>Close</span>
        </button>
      </div>

      {/* Pinch-to-zoom & pan stage */}
      <div
        className="flex-1 overflow-hidden flex items-center justify-center touch-none select-none relative"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onDoubleClick={handleDoubleClick}
      >
        <img
          src={resolveMediaUrl(panel.image_url)}
          alt={panel.alt || `Manga panel ${panelNumber}`}
          draggable={false}
          referrerPolicy="no-referrer"
          className="max-w-full max-h-full object-contain transition-transform duration-100 ease-out"
          style={{
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
            cursor: zoom > 1 ? 'grab' : 'zoom-in',
          }}
        />
      </div>

      {/* Optional dialogue reference bar at bottom */}
      {panel.dialogues.length > 0 && (
        <div className="border-t border-neutral-700 bg-black px-4 py-3 shrink-0 max-h-[34vh] overflow-y-auto">
          <div className="flex items-center justify-between gap-4 mb-2">
            <span className="text-xs font-semibold text-neutral-300">
              Panel {panelNumber} Dialogue — Pinch or double-tap image to zoom
            </span>
            <button
              type="button"
              onClick={() => setShowCaption((v) => !v)}
              className="min-h-[36px] px-3 rounded-lg border border-neutral-600 text-xs font-semibold text-white whitespace-nowrap"
            >
              {showCaption ? 'Hide Text' : 'Show Text'}
            </button>
          </div>
          {showCaption && (
            <div className="space-y-2">
              {panel.dialogues.map((d, idx) => (
                <p
                  key={`lb-d-${idx}`}
                  lang="ja"
                  className="reader-dialogue text-lg sm:text-xl leading-relaxed text-[#FFE600]"
                  style={{ fontFamily: getFontCssFamily(settings.fontFamily) }}
                >
                  {settings.showSpeakerLabels && d.speaker_id ? `${d.speaker_id}: ` : ''}
                  {settings.showOriginalJp
                    ? d.original_jp
                    : formatSpacedKanaTokens(resolveDialogueTokens(d))}
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
