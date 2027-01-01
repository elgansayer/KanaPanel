import React from 'react';
import type { DialogueEntry, ReaderSettings, VoiceId } from '../types/reader';
import { AccessibilityControls, type AppOptionsProps, type OptionsPage } from './AccessibilityControls';
import { Sheet } from './Sheet';
import { t } from '../i18n/messages';

interface DisplayDrawerProps extends AppOptionsProps {
  isOpen: boolean;
  startPage?: OptionsPage;
  settings: ReaderSettings;
  comicLanguage: string;
  chapterLanguages?: string[];
  previewLine?: DialogueEntry;
  onChange: (next: ReaderSettings) => void;
  onPreviewVoice?: (voice: VoiceId, rate: number) => void;
  onOpenAccountLegal?: (tab?: 'account' | 'privacy' | 'terms') => void;
  onClose: () => void;
}

export const DisplayDrawer: React.FC<DisplayDrawerProps> = ({ isOpen, onOpenAccountLegal, onClose, ...controls }) => {
  if (!isOpen) return null;
  return (
    <Sheet bar side label={t('Options')} testId="options-window" onClose={onClose}>
      <AccessibilityControls
        inWindow
        {...controls}
        onOpenAccountLegal={
          onOpenAccountLegal &&
          ((tab) => {
            onClose();
            onOpenAccountLegal(tab);
          })
        }
      />
    </Sheet>
  );
};
