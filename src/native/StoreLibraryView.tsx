import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { ConfirmButton } from '../components/ConfirmButton';
import { LinkComicsNote } from '../components/EmptyLibrary';
import type { SeriesEntry } from '../types/reader';
import { DEVICE_PREFIX, resolveMediaUrl } from './devicePaths';

interface StoreLibraryViewProps {
  signedOut: boolean;
  linkComics: boolean;
  seriesList: SeriesEntry[];
  activeSeriesSlug: string;
  onAddComic: () => void;
  onSelectSeries: (slug: string) => void;
  onDeleteComic: (slug: string) => Promise<void>;
}

export const StoreLibraryView: React.FC<StoreLibraryViewProps> = ({
  signedOut,
  linkComics,
  seriesList,
  activeSeriesSlug,
  onAddComic,
  onSelectSeries,
  onDeleteComic,
}) => {
  const [error, setError] = useState<string | null>(null);

  const remove = async (slug: string) => {
    setError(null);
    try {
      await onDeleteComic(slug);
    } catch {
      setError('The comic could not be deleted. Please try again.');
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 space-y-5">
      <h1 className="text-2xl sm:text-3xl font-bold">My comics</h1>

      <button
        type="button"
        onClick={onAddComic}
        className="w-full sm:w-auto min-h-[56px] px-6 rounded-xl font-bold text-lg inline-flex items-center justify-center gap-2"
        style={{ backgroundColor: 'var(--reader-accent)', color: 'var(--reader-accent-fg)' }}
      >
        <Plus className="w-6 h-6 shrink-0" aria-hidden="true" />
        Add a comic
      </button>

      {error && (
        <p role="alert" className="text-base font-bold">
          {error}
        </p>
      )}

      {seriesList.length === 0 && (
        <p className="text-lg leading-relaxed">
          No comics yet.{signedOut && ' Comics in your account? Sign in at the top.'}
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

              {onDevice && (
                <ConfirmButton
                  icon={Trash2}
                  label="Delete"
                  name={`Delete ${series.english_title}`}
                  question="Delete this comic from this device?"
                  yes="Delete"
                  testId={`delete-comic-${series.series_slug}`}
                  onConfirm={() => void remove(series.series_slug)}
                />
              )}
            </li>
          );
        })}
      </ul>

      {linkComics && <LinkComicsNote />}
    </div>
  );
};
