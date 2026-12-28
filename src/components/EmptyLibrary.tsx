import React from 'react';
import { BookOpen, Plus } from 'lucide-react';
import { STORE_BUILD } from '../native/storeBuild';
import { t } from '../i18n/messages';

interface EmptyLibraryProps {
  onAddComic: () => void;
  /** Opens the list with KanaPanel's own free comics. */
  onOpenGallery: () => void;
  /** Comics may be waiting in an account. The button for that is in the top bar. */
  signedOut: boolean;
  /** The account has comics that only the website opens. */
  linkComics: boolean;
}

/** Shown in the phone app only. */
export const LinkComicsNote: React.FC = () => (
  <p data-testid="link-comics-note" className="text-base leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
    {t('Comics you added from a link open only on the website.')}
  </p>
);

/** First screen when the reader has no comics. */
export const EmptyLibrary: React.FC<EmptyLibraryProps> = ({ onAddComic, onOpenGallery, signedOut, linkComics }) => (
  <section
    aria-labelledby="empty-library-heading"
    data-testid="empty-library"
    className="max-w-2xl mx-auto px-4 sm:px-6 py-8 space-y-5"
  >
    <h1 id="empty-library-heading" className="text-3xl font-bold">
      {t('No comics yet')}
    </h1>
    <button
      type="button"
      data-testid="empty-add-comic"
      onClick={onAddComic}
      className="w-full min-h-[72px] px-5 py-3 rounded-2xl text-xl font-bold flex items-center justify-center gap-3"
      style={{ backgroundColor: 'var(--reader-accent)', color: 'var(--reader-accent-fg)' }}
    >
      <Plus className="w-7 h-7 shrink-0" aria-hidden="true" />
      {t('Add a comic')}
    </button>
    <p className="text-lg leading-relaxed">
      {STORE_BUILD ? t('Use your own PDF or page images.') : t('Use a link, your own PDF or page images.')}
    </p>
    <button type="button" data-testid="empty-free-comics" onClick={onOpenGallery} className="button w-full min-h-[60px] text-lg">
      <BookOpen aria-hidden="true" />
      {t('Free comics')}
    </button>
    {signedOut && (
      <p className="text-base leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
        {t('Comics in your account? Sign in at the top.')}
      </p>
    )}
    {linkComics && <LinkComicsNote />}
  </section>
);
