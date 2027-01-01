import { useLayoutEffect, useRef, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { I18nProvider, Menu, MenuItem, MenuTrigger, Popover } from 'react-aria-components';
import { menuLanguage, t } from '../i18n/messages';
import type { SeriesEntry } from '../types/reader';
import { Button } from '../ui/components';
import { holdBack } from '../utils/backButton';
import { IdentifyLibrarySelection, type EditLibraryComic } from './LibraryIdentification';

const menuRow = 'menu-row flex min-h-[var(--ui-control-min-size)] cursor-pointer items-center rounded-lg px-3 py-2 text-start wrap-anywhere data-[focused]:bg-[var(--reader-surface-elevated)] data-[focus-visible]:outline data-[focus-visible]:outline-[var(--reader-focus)] data-[disabled]:opacity-50';

export function LibraryActions({ comics, onSave, onRetag }: {
  comics: readonly SeriesEntry[];
  onSave: EditLibraryComic;
  onRetag?: () => Promise<void>;
}) {
  const [selection, setSelection] = useState<SeriesEntry[]>();
  const [menuOpen, setMenuOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const more = useRef<HTMLButtonElement>(null);
  const editable = comics.filter((comic) => !comic.is_gallery && !comic.is_community && comic.source_type !== 'bundled');
  const canIdentify = editable.length >= 2;
  const hasActions = canIdentify || Boolean(onRetag);
  const updating = t('Updating tags...');

  useLayoutEffect(() => {
    if (!menuOpen || !hasActions) return;
    const releaseBack = holdBack();
    const closeFromBack = (event: KeyboardEvent) => {
      // The normal Escape key is handled by React Aria on the focused item.
      if (event.target !== document || event.key !== 'Escape') return;
      event.stopImmediatePropagation();
      setMenuOpen(false);
    };
    document.addEventListener('keydown', closeFromBack);
    return () => {
      document.removeEventListener('keydown', closeFromBack);
      releaseBack();
    };
  }, [hasActions, menuOpen]);

  const retag = async () => {
    if (busy || !onRetag) return;
    setBusy(true);
    setStatus('');
    try {
      await onRetag();
      setStatus(t('Tags updated'));
    } catch {
      setStatus(t('The tags could not be updated. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  if (!hasActions && !selection && !busy && !status) return null;
  return <div>
    {hasActions && <I18nProvider locale={menuLanguage()}>
      <MenuTrigger isOpen={menuOpen} onOpenChange={setMenuOpen}>
        <Button ref={more} type="button" data-testid="library-more-btn">
          <MoreHorizontal aria-hidden="true" />
          {t('More')}
        </Button>
        <Popover placement="bottom start" className="z-40 max-w-[min(24rem,calc(100vw-2rem))] overflow-auto rounded-xl border border-[var(--reader-border)] bg-[var(--reader-bg)] text-[var(--reader-text)] shadow-lg">
          <Menu className="space-y-1 p-2">
            {canIdentify && <MenuItem className={menuRow} data-testid="identify-selection-btn" onAction={() => {
              // Let the menu restore the background before the sheet makes it inert.
              requestAnimationFrame(() => setSelection(editable));
            }}>
              {t('Find information for several comics')}
            </MenuItem>}
            {onRetag && <MenuItem className={menuRow} data-testid="retag-library" isDisabled={busy} onAction={() => void retag()}>
              {busy ? updating : t('Update tags in my library')}
            </MenuItem>}
          </Menu>
        </Popover>
      </MenuTrigger>
    </I18nProvider>}
    <p role="status" className={busy || status ? 'mt-1 text-sm' : 'sr-only'}>{busy ? updating : status}</p>
    {selection && <IdentifyLibrarySelection comics={selection} onSave={onSave} onClose={() => {
      setSelection(undefined);
      // The menu item that opened the sheet was removed when the menu closed.
      requestAnimationFrame(() => more.current?.focus({ preventScroll: true }));
    }} />}
  </div>;
}
