import React from 'react';
import type { ConversionProgress } from '../utils/conversionClient';
import type { LocalOcrOptions } from '../utils/localOcrImport';
import { t } from '../i18n/messages';
import { comicName } from '../utils/gallery';
import { Button } from '../ui/components';
import { ConversionProgressBar } from './ConversionProgressBar';
import { LocalOcrFields } from './LocalOcrImport';
import { Sheet } from './Sheet';
import type { SeriesEntry } from '../types/reader';

interface ReprocessUploadedSheetProps {
  series: SeriesEntry;
  options: LocalOcrOptions;
  onOptions: (options: LocalOcrOptions) => void;
  busy: boolean;
  status: string;
  progress: ConversionProgress;
  error: string;
  onStartLocal: () => void;
  onStartAi: () => void;
  onClose: () => void;
}

/** Choose how to read an uploaded comic again, without uploading its files a second time. */
export const ReprocessUploadedSheet: React.FC<ReprocessUploadedSheetProps> = ({
  series,
  options,
  onOptions,
  busy,
  status,
  progress,
  error,
  onStartLocal,
  onStartAi,
  onClose,
}) => (
  <Sheet
    bar
    label={t('Reprocess')}
    closeLabel={t('Close')}
    testId="reprocess-uploaded-sheet"
    busy={busy}
    onClose={onClose}
    heading={<h2 className="text-xl font-bold leading-snug break-words">{comicName(series.english_title)}</h2>}
  >
    <div className="space-y-4">
      <p className="text-base leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
        {t('Choose page images. Recognition and saving stay on this device. Select the text language and reading direction for better results.')}
      </p>
      <LocalOcrFields value={options} onChange={onOptions} allowFallback />
      {busy && (
        <div className="space-y-2">
          {status && <p role="status" className="text-sm font-bold">{status}</p>}
          <ConversionProgressBar progress={progress} startingLabel={t('Preparing pages...')} />
        </div>
      )}
      {error && <p role="alert" className="text-base font-bold">{t(error)}</p>}
      <div className="grid gap-2 sm:grid-cols-2">
        <Button
          type="button"
          variant="primary"
          data-testid="reprocess-local-start"
          disabled={busy || !options.ocrLanguage}
          className="min-h-[52px]"
          onPress={onStartLocal}
        >
          {busy ? t('Reprocessing...') : t('Smart')}
        </Button>
        <Button
          type="button"
          data-testid="reprocess-ai-start"
          disabled={busy}
          className="min-h-[52px]"
          onPress={onStartAi}
        >
          {busy ? t('Reprocessing...') : t('Read with AI')}
        </Button>
      </div>
    </div>
  </Sheet>
);
