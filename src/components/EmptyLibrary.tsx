import React from 'react';
import { FileText, FolderUp, Link2, LogIn, type LucideIcon } from 'lucide-react';

interface EmptyLibraryProps {
  /** Present in the phone app while signed out. */
  onSignIn?: () => void;
  /** Absent in the store edition, which does not read publisher links. */
  onReadLink?: () => void;
  onUploadPages: () => void;
  onUploadProcessed: () => void;
}

/** First screen when the reader has no comics. KanaPanel ships none of its own. */
export const EmptyLibrary: React.FC<EmptyLibraryProps> = ({ onSignIn, onReadLink, onUploadPages, onUploadProcessed }) => {
  const choices: Array<{ icon: LucideIcon; title: string; text: string; onClick?: () => void }> = [
    {
      icon: LogIn,
      title: 'Sign in with Google',
      text: 'Open the comics saved in your account.',
      onClick: onSignIn,
    },
    {
      icon: Link2,
      title: 'Read from a link',
      text: 'Paste a free episode link. The author and publisher are credited.',
      onClick: onReadLink,
    },
    {
      icon: FileText,
      title: 'Add a PDF or images',
      text: 'Use pages from a comic you own.',
      onClick: onUploadPages,
    },
    {
      icon: FolderUp,
      title: 'Add processed manga',
      text: 'Open a comic already made with the KanaPanel pipeline.',
      onClick: onUploadProcessed,
    },
  ];

  return (
    <section
      aria-labelledby="empty-library-heading"
      data-testid="empty-library"
      className="max-w-2xl mx-auto px-4 sm:px-6 py-10 space-y-6"
    >
      <div className="space-y-2">
        <h1 id="empty-library-heading" className="text-3xl font-bold">
          Add your first comic
        </h1>
        <p className="text-lg leading-relaxed">KanaPanel does not come with comics. You choose what to read.</p>
      </div>
      <ul className="space-y-4">
        {choices.map(
          ({ icon: Icon, title, text, onClick }) =>
            onClick && (
              <li key={title}>
                <button
                  type="button"
                  onClick={onClick}
                  className="w-full min-h-[88px] p-5 rounded-2xl border-2 text-left flex items-center gap-4"
                  style={{
                    borderColor: 'var(--reader-accent)',
                    backgroundColor: 'var(--reader-surface)',
                    color: 'var(--reader-text)',
                  }}
                >
                  <Icon className="w-8 h-8 shrink-0" aria-hidden="true" />
                  <span className="space-y-1">
                    <span className="block text-xl font-bold">{title}</span>
                    <span className="block text-base leading-relaxed">{text}</span>
                  </span>
                </button>
              </li>
            )
        )}
      </ul>
    </section>
  );
};
