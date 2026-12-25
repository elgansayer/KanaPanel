import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import { LogIn, Plus, Trash2, UserCircle2 } from 'lucide-react';
import type { SeriesEntry } from '../types/reader';
import { DEVICE_PREFIX, resolveMediaUrl } from './devicePaths';

interface StoreLibraryViewProps {
  user: User | null;
  authReady: boolean;
  authError: string | null;
  seriesList: SeriesEntry[];
  activeSeriesSlug: string;
  onSignIn: () => void;
  onOpenAccount: () => void;
  onAddComic: () => void;
  onSelectSeries: (slug: string) => void;
  onDeleteComic: (slug: string) => Promise<void>;
}

export const StoreLibraryView: React.FC<StoreLibraryViewProps> = ({
  user,
  authReady,
  authError,
  seriesList,
  activeSeriesSlug,
  onSignIn,
  onOpenAccount,
  onAddComic,
  onSelectSeries,
  onDeleteComic,
}) => {
  const [confirming, setConfirming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const remove = async (slug: string) => {
    setError(null);
    try {
      await onDeleteComic(slug);
      setConfirming(null);
    } catch {
      setError('The comic could not be deleted. Please try again.');
    }
  };

  const outline: React.CSSProperties = {
    borderColor: 'var(--reader-text-muted)',
    backgroundColor: 'var(--reader-surface)',
    color: 'var(--reader-text)',
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 space-y-5">
      <h1 className="text-2xl sm:text-3xl font-bold">My comics</h1>

      <div className="grid gap-3 sm:grid-cols-2">
        <button
          type="button"
          onClick={onAddComic}
          className="min-h-[52px] px-4 rounded-xl font-bold text-base inline-flex items-center justify-center gap-2"
          style={{ backgroundColor: 'var(--reader-accent)', color: 'var(--reader-accent-fg)' }}
        >
          <Plus className="w-5 h-5" aria-hidden="true" />
          Add a comic
        </button>
        <button
          type="button"
          disabled={!authReady}
          onClick={user ? onOpenAccount : onSignIn}
          className="min-h-[52px] px-4 rounded-xl border font-bold text-base inline-flex items-center justify-center gap-2 disabled:opacity-60"
          style={outline}
        >
          {user ? (
            <UserCircle2 className="w-5 h-5" aria-hidden="true" />
          ) : (
            <LogIn className="w-5 h-5" aria-hidden="true" />
          )}
          {user ? 'Account and privacy' : 'Sign in with Google'}
        </button>
      </div>

      {(authError || error) && (
        <p role="alert" className="text-base font-bold">
          {authError || error}
        </p>
      )}

      {seriesList.length === 0 && (
        <p className="text-lg leading-relaxed">
          No comics yet. Choose “Add a comic” to use your own PDF or page images.
          {!user && ' Sign in to open the comics saved in your account.'}
        </p>
      )}

      <ul className="space-y-3">
        {seriesList.map((series) => {
          const onDevice = series.manifest_url.startsWith(DEVICE_PREFIX);
          return (
            <li
              key={series.series_slug}
              className="rounded-2xl border-2 p-3.5 space-y-3"
              style={{
                borderColor:
                  series.series_slug === activeSeriesSlug ? 'var(--reader-accent)' : 'var(--reader-border)',
                backgroundColor: 'var(--reader-surface)',
              }}
            >
              <button
                type="button"
                onClick={() => onSelectSeries(series.series_slug)}
                className="w-full flex items-center gap-4 text-left"
              >
                {series.cover_image_url && (
                  <img
                    src={resolveMediaUrl(series.cover_image_url)}
                    alt=""
                    className="w-20 h-28 rounded-lg object-cover shrink-0"
                  />
                )}
                <span className="min-w-0">
                  <span className="block text-lg font-bold break-words">{series.english_title}</span>
                  {series.series_title !== series.english_title && (
                    <span lang="ja" className="block text-base break-words">
                      {series.series_title}
                    </span>
                  )}
                  <span className="block text-sm mt-1" style={{ color: 'var(--reader-text-muted)' }}>
                    {[
                      series.original_author,
                      onDevice && `${series.chapter_count} chapter${series.chapter_count === 1 ? '' : 's'}`,
                      onDevice ? 'On this device' : 'In your account',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
              </button>

              {onDevice &&
                (confirming === series.series_slug ? (
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="text-base font-bold w-full">Delete this comic from this device?</span>
                    <button
                      type="button"
                      onClick={() => void remove(series.series_slug)}
                      className="min-h-[48px] px-5 rounded-xl font-bold text-base"
                      style={{ backgroundColor: 'var(--reader-accent)', color: 'var(--reader-accent-fg)' }}
                    >
                      Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirming(null)}
                      className="min-h-[48px] px-5 rounded-xl border font-bold text-base"
                      style={outline}
                    >
                      Keep
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirming(series.series_slug)}
                    aria-label={`Delete ${series.english_title}`}
                    className="min-h-[48px] px-4 rounded-xl border font-bold text-base inline-flex items-center gap-2"
                    style={outline}
                  >
                    <Trash2 className="w-5 h-5" aria-hidden="true" />
                    Delete
                  </button>
                ))}
            </li>
          );
        })}
      </ul>
    </div>
  );
};
