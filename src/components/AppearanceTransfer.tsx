import { useRef, useState } from 'react';
import { t } from '../i18n/messages';
import { isNativeApp, shareTextFile } from '../native/platform';
import type { ThemeId } from '../types/reader';
import { Button } from '../ui/components';
import type { AppAppearance } from '../utils/appearanceModel';
import { exportAppearance, importAppearance } from '../utils/portableAppearance';

export function AppearanceTransfer({ appearance, theme, onChange }: {
  appearance: AppAppearance;
  theme: ThemeId;
  onChange: (appearance: AppAppearance) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState('');
  const exportFile = async () => {
    const name = 'kanapanel-appearance.json';
    const content = exportAppearance(appearance, theme);
    if (isNativeApp) {
      try {
        await shareTextFile(name, content);
      } catch {
        setNotice(t('Something went wrong'));
      }
      return;
    }
    const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const importFile = async (file: File) => {
    try {
      const next = file.size <= 32768 ? importAppearance(await file.text(), appearance) : null;
      if (next) {
        onChange(next);
        setNotice(t('Appearance imported'));
        return;
      }
    } catch {
      // Use the same invalid-file message if the selected file could not be read.
    }
    setNotice(t('Invalid appearance file'));
  };
  return (
    <div className="space-y-2">
      <input ref={input} type="file" accept=".json,application/json" hidden data-testid="appearance-file"
        onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) void importFile(file);
        }}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="button" onPress={() => void exportFile()}>{t('Export appearance')}</Button>
        <Button type="button" onPress={() => input.current?.click()}>{t('Import appearance')}</Button>
      </div>
      <p role="status" className="text-sm empty:hidden">{notice}</p>
    </div>
  );
}
