import React from 'react';
import type { User } from 'firebase/auth';
import { GitBranch, LogOut, ShieldAlert, Terminal, UserRound } from 'lucide-react';
import { STORE_BUILD } from '../native/storeBuild';
import { Sheet } from './Sheet';
import { t } from '../i18n/messages';
import { Button } from '../ui/components';

interface AccountMenuProps {
  user: User;
  onOpenAccount: () => void;
  onOpenPipelineGuide: () => void;
  /** Only for administrators. */
  onOpenAdmin?: () => void;
  onSignOut: () => void;
  onClose: () => void;
}

/** What the photo in the top bar opens: under it on larger screens, from the bottom on a phone. */
export const AccountMenu: React.FC<AccountMenuProps> = ({ user, onOpenAccount, onOpenPipelineGuide, onOpenAdmin, onSignOut, onClose }) => {
  const row = 'w-full min-h-[52px] px-3 py-2 rounded-xl text-base font-bold flex items-center gap-3 text-start menu-row';
  const pick = (action: () => void) => () => {
    onClose();
    action();
  };
  return (
    <Sheet
      menu
      label={t('Account')}
      testId="account-menu"
      onClose={onClose}
      heading={
        <div className="min-h-[52px] flex items-center gap-3">
          {user.photoURL && (
            <img src={user.photoURL} alt="" referrerPolicy="no-referrer" className="w-12 h-12 rounded-full object-cover shrink-0" />
          )}
          <p className="min-w-0 text-lg font-bold leading-tight break-words">{user.displayName || t('Signed in')}</p>
        </div>
      }
    >
      {/* Below the photo and the close button, where a long address has the whole width */}
      <p data-testid="account-email" className="text-sm break-words" style={{ color: 'var(--reader-text-muted)' }}>
        {user.email}
      </p>
      <p className="text-sm" style={{ color: 'var(--reader-text-muted)' }}>
        {t('Your place, favourites, saved words and settings are kept in your account.')}
      </p>
      <div className="-mx-1">
        <Button variant="unstyled" type="button" data-testid="open-account" onClick={pick(onOpenAccount)} className={row}>
          <UserRound className="w-5 h-5 shrink-0" aria-hidden="true" />
          {t('Account and privacy')}
        </Button>
        {onOpenAdmin && (
          <Button variant="unstyled" type="button" lang="en" data-testid="open-admin" onClick={pick(onOpenAdmin)} className={row}>
            <ShieldAlert className="w-5 h-5 shrink-0" aria-hidden="true" />
            Administration
          </Button>
        )}
        {!STORE_BUILD && (
          <>
            <Button variant="unstyled" type="button" data-testid="open-pipeline-guide" onClick={pick(onOpenPipelineGuide)} className={row}>
              <Terminal className="w-5 h-5 shrink-0" aria-hidden="true" />
              {t('Make comics on a computer')}
            </Button>
            <a href="https://github.com/elgansayer/KanaPanel" target="_blank" rel="noopener noreferrer" className={row}>
              <GitBranch className="w-5 h-5 shrink-0" aria-hidden="true" />
              {t('Source code on GitHub')}
            </a>
          </>
        )}
      </div>
      <div className="-mx-1 pt-3 border-t" style={{ borderColor: 'var(--reader-border)' }}>
        <Button variant="unstyled" type="button" onClick={pick(onSignOut)} className={row}>
          <LogOut className="w-5 h-5 shrink-0" aria-hidden="true" />
          {t('Sign out')}
        </Button>
      </div>
    </Sheet>
  );
};
