import { useState } from 'react';
import { t } from '../i18n/messages';
import { Button } from '../ui/components';

export function RetagLibraryButton({ update }: { update: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const retag = async () => {
    if (busy) return;
    setBusy(true);
    setStatus('');
    try {
      await update();
      setStatus(t('Tags updated'));
    } catch {
      setStatus(t('The tags could not be updated. Please try again.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-1">
      <Button type="button" data-testid="retag-library" disabled={busy} aria-busy={busy}
        onClick={() => void retag()}>
        {busy ? t('Updating tags...') : t('Update tags in my library')}
      </Button>
      <p role="status" className="text-sm">{status}</p>
    </div>
  );
}
