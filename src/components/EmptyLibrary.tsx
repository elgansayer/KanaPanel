import React from 'react';
import { Plus } from 'lucide-react';
import { t } from '../i18n/messages';
import { Button, EmptyState } from '../ui/components';

interface EmptyLibraryProps {
  onAddComic: () => void;
  /** Comics may be waiting in an account. The button for that is in the top bar. */
  signedOut: boolean;
  /** The account has comics that only the website opens. */
  linkComics: boolean;
}

/** Shown in the phone app only. */
export const LinkComicsNote: React.FC = () => (
  <p data-testid="link-comics-note" className="text-base leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
    {t('Some comics from other publishers open only on the website.')}
  </p>
);

/** First screen when the reader has no comics. */
export const EmptyLibrary: React.FC<EmptyLibraryProps> = ({ onAddComic, signedOut, linkComics }) => (
  <EmptyState
    title={t('No comics yet')}
    headingAs="h1"
    headingId="empty-library-heading"
    headingClassName="text-3xl font-bold"
    data-testid="empty-library"
    className="max-w-2xl mx-auto px-4 sm:px-6 py-8 space-y-5"
  >
    <Button
      variant="unstyled"
      data-testid="empty-add-comic"
      onPress={onAddComic}
      className="w-full min-h-[72px] px-5 py-3 rounded-2xl text-xl font-bold flex items-center justify-center gap-3"
      style={{ backgroundColor: 'var(--reader-accent)', color: 'var(--reader-accent-fg)' }}
    >
      <Plus className="w-7 h-7 shrink-0" aria-hidden="true" />
      {t('Add a comic')}
    </Button>
    {signedOut && (
      <p className="text-base leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
        {t('Comics in your account? Sign in at the top.')}
      </p>
    )}
    {linkComics && <LinkComicsNote />}
  </EmptyState>
);
