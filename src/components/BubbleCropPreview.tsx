import { useEffect, useState } from 'react';
import type { NormalizedBox2D } from '../types/reader';
import { t } from '../i18n/messages';
import { bubbleCrop } from '../utils/bubbleCrop';

export interface SavedBubbleCrop {
  key: string;
  src: string;
}

const MAX_EDGE = 512;

interface BubbleCropPreviewProps {
  cropKey: string;
  imageSrc: string;
  box: NormalizedBox2D;
  savedSrc?: string;
  onSave: (crop: SavedBubbleCrop) => void;
}

export function BubbleCropPreview({ cropKey, imageSrc, box, savedSrc, onSave }: BubbleCropPreviewProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (savedSrc || !imageSrc) return;
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.referrerPolicy = 'no-referrer';
    image.onerror = () => setFailed(true);
    image.onload = () => {
      const rect = bubbleCrop(image.naturalWidth, image.naturalHeight, box);
      if (!rect) return;
      try {
        const scale = Math.min(1, MAX_EDGE / Math.max(rect.width, rect.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(rect.width * scale));
        canvas.height = Math.max(1, Math.round(rect.height * scale));
        const context = canvas.getContext('2d');
        if (!context) {
          setFailed(true);
          return;
        }
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, rect.x, rect.y, rect.width, rect.height, 0, 0, canvas.width, canvas.height);
        const src = canvas.toDataURL('image/jpeg', 0.85);
        if (src.startsWith('data:image/jpeg;base64,')) onSave({ key: cropKey, src });
        else setFailed(true);
      } catch {
        setFailed(true);
      }
    };
    image.src = imageSrc;
    return () => {
      image.onload = image.onerror = null;
      image.removeAttribute('src');
    };
  }, [box, cropKey, imageSrc, onSave, savedSrc]);

  if (savedSrc) {
    // The same dialogue is already presented as accessible text in the sheet.
    return <img src={savedSrc} alt="" data-testid="panel-lab-bubble-crop-preview" className="max-w-full max-h-48 object-contain rounded-lg" />;
  }
  return failed ? <p role="status" className="text-sm">{t('Could not read the image.')}</p> : null;
}
