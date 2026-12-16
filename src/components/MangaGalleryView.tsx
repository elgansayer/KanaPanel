import React, { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Bookmark,
  BookOpen,
  Cloud,
  FolderUp,
  LogIn,
  LogOut,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';
import type {
  BatchConvertStatus,
  MangaBookmark,
  ScrapeJobStatus,
  SeriesEntry,
  SeriesProgressRecord,
} from '../types/reader';
import { getSeriesBookmarks, validateMangaSeriesInput } from '../utils/readerState';

interface MangaGalleryViewProps {
  user: User | null;
  authReady: boolean;
  authError: string | null;
  seriesList: SeriesEntry[];
  activeSeriesSlug: string;
  progressBySeries: Record<string, SeriesProgressRecord>;
  bookmarks: MangaBookmark[];
  scrapeJobs: Record<string, ScrapeJobStatus>;
  batchConvertState: BatchConvertStatus;
  showOriginalJp: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  onSelectSeries: (seriesSlug: string) => void;
  onJumpToBookmark: (bookmark: MangaBookmark) => void;
  onAddAndAutoScrape: (series: SeriesEntry) => Promise<void> | void;
  onAutoScrapeSeries: (series: SeriesEntry) => Promise<void> | void;
  onConvertAllCloud: (runOcr: boolean) => Promise<void> | void;
  onOpenUploadModal: () => void;
}

export const MangaGalleryView: React.FC<MangaGalleryViewProps> = ({
  user,
  authReady,
  authError,
  seriesList,
  activeSeriesSlug,
  progressBySeries,
  bookmarks,
  scrapeJobs,
  batchConvertState,
  showOriginalJp,
  onSignIn,
  onSignOut,
  onSelectSeries,
  onJumpToBookmark,
  onAddAndAutoScrape,
  onAutoScrapeSeries,
  onConvertAllCloud,
  onOpenUploadModal,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [englishTitle, setEnglishTitle] = useState('');
  const [japaneseTitle, setJapaneseTitle] = useState('');
  const [startUrl, setStartUrl] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const filteredSeries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return seriesList;
    return seriesList.filter(
      (s) =>
        s.english_title.toLowerCase().includes(q) ||
        s.series_title.toLowerCase().includes(q) ||
        s.series_title_kana.toLowerCase().includes(q) ||
        s.source_site.toLowerCase().includes(q)
    );
  }, [seriesList, searchQuery]);

  const handleSubmitAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddError(null);
    const validated = validateMangaSeriesInput({
      englishTitle,
      title: japaneseTitle || englishTitle,
      titleKana: japaneseTitle || englishTitle,
      coverImageUrl: coverUrl,
      startUrl,
    });
    if (validated.ok === false) {
      setAddError(validated.error);
      return;
    }

    setSubmitting(true);
    try {
      await onAddAndAutoScrape(validated.series);
      setEnglishTitle('');
      setJapaneseTitle('');
      setStartUrl('');
      setCoverUrl('');
      setShowAddForm(false);
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Unable to add manga.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Header + Account Cloud Sync Bar */}
      <section
        aria-label="Account and gallery header"
        className="rounded-2xl border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        style={{
          borderColor: 'var(--reader-border)',
          backgroundColor: 'var(--reader-surface)',
        }}
      >
        <div className="space-y-1 min-w-0">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Manga Gallery</h1>
          <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
            Browse shared mangas, auto-scrape every episode live from GigaViewer publishers, or upload processed Python
            spaced-kana folders.
          </p>
        </div>

        <div className="shrink-0 flex flex-wrap items-center gap-2.5">
          {!authReady ? (
            <span className="text-xs font-semibold" style={{ color: 'var(--reader-text-muted)' }}>
              Checking account...
            </span>
          ) : user ? (
            <div className="flex items-center gap-3">
              {user.photoURL && (
                <img
                  src={user.photoURL}
                  alt=""
                  className="w-10 h-10 rounded-full border object-cover shrink-0"
                  style={{ borderColor: 'var(--reader-border)' }}
                />
              )}
              <div className="min-w-0 text-left">
                <div className="text-sm font-bold truncate max-w-[160px]">
                  {user.displayName || 'Signed In'}
                </div>
                <div
                  className="text-xs flex items-center gap-1"
                  style={{ color: 'var(--reader-text-muted)' }}
                >
                  <Cloud className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Cloud Sync On</span>
                </div>
              </div>
              <button
                type="button"
                onClick={onSignOut}
                className="min-h-[44px] px-3.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
                style={{
                  borderColor: 'var(--reader-border)',
                  backgroundColor: 'var(--reader-bg)',
                  color: 'var(--reader-text)',
                }}
              >
                <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Sign Out</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              data-testid="gallery-google-signin"
              className="min-h-[48px] px-4 rounded-xl font-bold text-sm inline-flex items-center gap-2 whitespace-nowrap"
              style={{
                backgroundColor: 'var(--reader-accent)',
                color: 'var(--reader-accent-fg)',
              }}
            >
              <LogIn className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Sign in with Google</span>
            </button>
          )}
        </div>
      </section>

      {authError && (
        <p role="alert" className="text-sm font-bold px-1">
          {authError}
        </p>
      )}

      {/* Search + Add Manga + Upload Python Output Controls */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search
            className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: 'var(--reader-text-muted)' }}
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search English or Japanese manga title..."
            aria-label="Search manga gallery"
            className="w-full min-h-[48px] pl-10 pr-4 rounded-xl border text-sm"
            style={{
              backgroundColor: 'var(--reader-surface)',
              borderColor: 'var(--reader-border)',
              color: 'var(--reader-text)',
            }}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            data-testid="toggle-add-manga-btn"
            className="min-h-[48px] px-4 rounded-xl font-bold text-sm inline-flex items-center gap-2 whitespace-nowrap"
            style={{
              backgroundColor: 'var(--reader-accent)',
              color: 'var(--reader-accent-fg)',
            }}
          >
            <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{showAddForm ? 'Cancel Add' : 'Add Manga (Auto-Scrape)'}</span>
          </button>

          <button
            type="button"
            disabled={batchConvertState.status === 'running'}
            onClick={() => void onConvertAllCloud(true)}
            data-testid="cloud-convert-all-btn"
            className="min-h-[48px] px-4 rounded-xl border font-bold text-sm inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-55"
            style={{
              borderColor: 'var(--reader-border)',
              backgroundColor: 'var(--reader-surface)',
              color: 'var(--reader-text)',
            }}
          >
            <Cloud
              className={`w-4 h-4 shrink-0 ${batchConvertState.status === 'running' ? 'animate-pulse' : ''}`}
              aria-hidden="true"
            />
            <span>
              {batchConvertState.status === 'running'
                ? `Converting (${batchConvertState.totalChaptersDiscovered} ch)...`
                : 'Cloud Convert All Manga'}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenUploadModal}
            data-testid="open-upload-pipeline-btn"
            className="min-h-[48px] px-4 rounded-xl border font-bold text-sm inline-flex items-center gap-2 whitespace-nowrap"
            style={{
              borderColor: 'var(--reader-border)',
              backgroundColor: 'var(--reader-surface)',
              color: 'var(--reader-text)',
            }}
          >
            <FolderUp className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Upload Python Results</span>
          </button>
        </div>
      </div>

      {/* Live Cloud Batch Conversion Banner */}
      {batchConvertState.status !== 'idle' && (
        <section
          role="status"
          data-testid="batch-convert-banner"
          className="rounded-2xl border p-4 space-y-2 text-xs sm:text-sm"
          style={{
            borderColor: 'var(--reader-border)',
            backgroundColor: 'var(--reader-surface)',
          }}
        >
          <div className="font-bold flex flex-wrap items-center justify-between gap-2 tabular-nums">
            <span>
              {batchConvertState.status === 'running'
                ? `Cloud Backend Converting: ${batchConvertState.currentSeries ?? 'Library'}${batchConvertState.currentChapter ? ` — ${batchConvertState.currentChapter}` : ''}`
                : batchConvertState.status === 'completed'
                ? `Cloud Conversion Complete: ${batchConvertState.totalChaptersDiscovered} chapters (${batchConvertState.totalPagesDiscovered.toLocaleString()} pages) indexed across ${batchConvertState.completedSeries} manga`
                : `Cloud Conversion Note: ${batchConvertState.error || 'Interrupted'}`}
            </span>
            {batchConvertState.ocrConvertedChapters > 0 && (
              <span>{batchConvertState.ocrConvertedChapters} chapter(s) spaced-kana OCR</span>
            )}
          </div>
        </section>
      )}

      {/* Add Manga + Instant Backend Auto-Scrape Form */}
      {showAddForm && (
        <form
          onSubmit={handleSubmitAdd}
          data-testid="add-manga-form"
          className="rounded-2xl border p-5 space-y-4"
          style={{
            borderColor: 'var(--reader-border)',
            backgroundColor: 'var(--reader-surface)',
          }}
        >
          <div className="space-y-1">
            <h2 className="text-lg font-bold">Add a Manga &amp; Auto-Scrape All Episodes</h2>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
              Enter an Episode 1 URL from Tonari no Young Jump, Shonen Jump+, Comic Days, Kurage Bunch, Sunday Webry, or
              any supported GigaViewer publisher. Our backend will automatically fetch the cover photo and crawl every
              public episode.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1">
              <label htmlFor="gallery-en-title" className="block text-xs font-bold">
                English Name *
              </label>
              <input
                id="gallery-en-title"
                type="text"
                required
                value={englishTitle}
                onChange={(e) => setEnglishTitle(e.target.value)}
                placeholder="e.g. Dandadan"
                className="w-full min-h-[44px] px-3.5 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--reader-bg)',
                  borderColor: 'var(--reader-border)',
                  color: 'var(--reader-text)',
                }}
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="gallery-jp-title" className="block text-xs font-bold">
                Japanese Title (auto-detected if blank)
              </label>
              <input
                id="gallery-jp-title"
                type="text"
                value={japaneseTitle}
                onChange={(e) => setJapaneseTitle(e.target.value)}
                placeholder="e.g. ダンダダン"
                className="w-full min-h-[44px] px-3.5 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--reader-bg)',
                  borderColor: 'var(--reader-border)',
                  color: 'var(--reader-text)',
                }}
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="gallery-start-url" className="block text-xs font-bold">
                Episode 1 URL *
              </label>
              <input
                id="gallery-start-url"
                type="url"
                required
                value={startUrl}
                onChange={(e) => setStartUrl(e.target.value)}
                placeholder="https://shonenjumpplus.com/episode/..."
                className="w-full min-h-[44px] px-3.5 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--reader-bg)',
                  borderColor: 'var(--reader-border)',
                  color: 'var(--reader-text)',
                }}
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="gallery-cover-url" className="block text-xs font-bold">
                Cover Photo URL (optional — auto-fetched from publisher)
              </label>
              <input
                id="gallery-cover-url"
                type="url"
                value={coverUrl}
                onChange={(e) => setCoverUrl(e.target.value)}
                placeholder="https://..."
                className="w-full min-h-[44px] px-3.5 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--reader-bg)',
                  borderColor: 'var(--reader-border)',
                  color: 'var(--reader-text)',
                }}
              />
            </div>
          </div>

          {addError && (
            <p role="alert" className="text-xs font-bold">
              {addError}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="min-h-[48px] px-6 rounded-xl font-bold text-sm disabled:opacity-50"
            style={{
              backgroundColor: 'var(--reader-accent)',
              color: 'var(--reader-accent-fg)',
            }}
          >
            {submitting ? 'Starting Auto-Scrape...' : 'Add & Auto-Scrape Now'}
          </button>
        </form>
      )}

      {/* Visual Manga Cards Grid */}
      <section aria-label="Shared manga catalog" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {filteredSeries.map((series) => {
          const isSelected = series.series_slug === activeSeriesSlug;
          const job = scrapeJobs[series.series_slug];
          const isScraping = job?.status === 'running';
          const effectiveChapterCount = Math.max(
            series.chapter_count || 0,
            job?.discoveredCount || 0
          );
          const readCount = progressBySeries[series.series_slug]?.readChapters.length ?? 0;
          const seriesBookmarks = getSeriesBookmarks(bookmarks, series.series_slug);
          const latestBookmark = seriesBookmarks[0] ?? null;
          const coverPhoto = job?.coverImageUrl || series.cover_image_url;
          const jpDisplay =
            !showOriginalJp && series.series_title_kana
              ? series.series_title_kana
              : series.series_title;

          return (
            <article
              key={series.series_slug}
              data-testid={`gallery-card-${series.series_slug}`}
              className="rounded-2xl border overflow-hidden flex flex-col"
              style={{
                borderColor: isSelected ? 'var(--reader-accent)' : 'var(--reader-border)',
                backgroundColor: 'var(--reader-surface)',
              }}
            >
              {/* Cover Image */}
              <div
                className="relative w-full aspect-[16/10] border-b overflow-hidden flex items-center justify-center"
                style={{
                  borderColor: 'var(--reader-border)',
                  backgroundColor: 'var(--reader-bg)',
                }}
              >
                {coverPhoto ? (
                  <img
                    src={coverPhoto}
                    alt={`${series.english_title} cover`}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="px-6 text-center space-y-1">
                    <div className="text-xl font-bold">{series.english_title}</div>
                    <div className="text-sm" lang="ja" style={{ color: 'var(--reader-text-muted)' }}>
                      {jpDisplay}
                    </div>
                  </div>
                )}
              </div>

              {/* Card Body */}
              <div className="p-4 flex-1 flex flex-col justify-between gap-4">
                <div className="space-y-1.5">
                  <h2 className="text-xl font-bold leading-snug">{series.english_title}</h2>
                  <p
                    className="text-sm font-semibold"
                    lang="ja"
                    style={{ color: 'var(--reader-text-muted)' }}
                  >
                    {jpDisplay}
                  </p>

                  <div
                    className="text-xs font-semibold flex flex-wrap items-center gap-x-2 gap-y-1 pt-1 tabular-nums"
                    style={{ color: 'var(--reader-text-muted)' }}
                  >
                    <span>
                      {effectiveChapterCount > 0 ? `${effectiveChapterCount} ch` : 'Not scraped yet'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {readCount} / {Math.max(effectiveChapterCount, readCount)} read
                    </span>
                    {seriesBookmarks.length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          {seriesBookmarks.length}{' '}
                          {seriesBookmarks.length === 1 ? 'bookmark' : 'bookmarks'}
                        </span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>{series.source_site}</span>
                  </div>

                  {series.created_by_name && (
                    <p className="text-xs" style={{ color: 'var(--reader-text-muted)' }}>
                      Shared by {series.created_by_name}
                    </p>
                  )}

                  {job && (job.status === 'running' || job.status === 'error') && (
                    <p
                      role="status"
                      data-testid={`scrape-progress-${series.series_slug}`}
                      className="text-xs font-bold pt-1 tabular-nums"
                    >
                      {job.status === 'running'
                        ? `Auto-scraping live: ${job.discoveredCount} episode(s)... ${job.latestTitle ?? ''}`
                        : `Scrape note: ${job.error}`}
                    </p>
                  )}
                </div>

                {/* Primary Actions */}
                <div className="grid grid-cols-1 gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectSeries(series.series_slug)}
                    className="w-full min-h-[48px] px-4 rounded-xl font-bold text-sm flex items-center justify-center gap-2"
                    style={{
                      backgroundColor: 'var(--reader-accent)',
                      color: 'var(--reader-accent-fg)',
                    }}
                  >
                    <BookOpen className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{isSelected ? 'Continue Reading' : 'Open Reader'}</span>
                  </button>

                  {latestBookmark && (
                    <button
                      type="button"
                      onClick={() => onJumpToBookmark(latestBookmark)}
                      data-testid={`gallery-resume-bookmark-${series.series_slug}`}
                      className="w-full min-h-[44px] px-4 rounded-xl border font-bold text-xs flex items-center justify-center gap-2"
                      style={{
                        borderColor: 'var(--reader-accent)',
                        backgroundColor: 'var(--reader-bg)',
                        color: 'var(--reader-text)',
                      }}
                    >
                      <Bookmark className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span className="truncate tabular-nums">
                        Resume Bookmark (Ch. {latestBookmark.chapterNumber} · Panel {latestBookmark.panelNumber})
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isScraping}
                    onClick={() => void onAutoScrapeSeries(series)}
                    data-testid={`auto-scrape-btn-${series.series_slug}`}
                    className="w-full min-h-[44px] px-4 rounded-xl border font-bold text-xs flex items-center justify-center gap-2 disabled:opacity-55"
                    style={{
                      borderColor: 'var(--reader-border)',
                      backgroundColor: 'var(--reader-bg)',
                      color: 'var(--reader-text)',
                    }}
                  >
                    <RefreshCw
                      className={`w-4 h-4 shrink-0 ${isScraping ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>
                      {isScraping
                        ? `Scraping (${job.discoveredCount} found)...`
                        : 'Auto-Scrape All Episodes (Ep. 1 → Latest)'}
                    </span>
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </section>
    </div>
  );
};
