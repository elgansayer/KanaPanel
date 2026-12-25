import React, { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Bookmark,
  BookOpen,
  CheckCircle2,
  Cloud,
  CloudUpload,
  ExternalLink,
  Flag,
  GitBranch,
  Globe,
  LogIn,
  LogOut,
  Link2,
  RefreshCw,
  Scale,
  Search,
  Shield,
  ShieldAlert,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import type {
  BatchConvertStatus,
  CommunityReportEntry,
  MangaBookmark,
  ScrapeJobStatus,
  SeriesEntry,
  SeriesProgressRecord,
} from '../types/reader';
import { ALLOWED_GIGAVIEWER_HOSTS, getSeriesBookmarks } from '../utils/readerState';
import { PUBLISHER_NAMES } from '../utils/gigaviewer';
import { sanitizeAttributionUrl } from '../utils/pdfUploadHelper';
import { canDeleteCommunitySeries, isPlayStoreModeFlag } from '../utils/moderationHelper';

type GalleryTab = 'all' | 'community' | 'portals';

const DEFAULT_GITHUB_REPO_URL = 'https://github.com/elgansayer/KanaPanel';

interface MangaGalleryViewProps {
  user: User | null;
  isAdmin?: boolean;
  authReady: boolean;
  authError: string | null;
  seriesList: SeriesEntry[];
  activeSeriesSlug: string;
  progressBySeries: Record<string, SeriesProgressRecord>;
  bookmarks: MangaBookmark[];
  scrapeJobs: Record<string, ScrapeJobStatus>;
  batchConvertState: BatchConvertStatus;
  showOriginalJp: boolean;
  openReports?: CommunityReportEntry[];
  onSignIn: () => void;
  onSignOut: () => void;
  onSelectSeries: (seriesSlug: string) => void;
  onJumpToBookmark: (bookmark: MangaBookmark) => void;
  onReadFromLink: (url: string, englishTitle: string) => Promise<void>;
  onDeleteOwnSeries: (series: SeriesEntry) => Promise<void>;
  onAutoScrapeSeries: (series: SeriesEntry) => Promise<void> | void;
  onConvertAllCloud: (runOcr: boolean) => Promise<void> | void;
  onOpenUploadModal: () => void;
  onOpenAccountLegal?: (tab?: 'account' | 'privacy' | 'terms') => void;
  onReportCommunitySeries?: (series: SeriesEntry) => void;
  onDeleteCommunitySeries?: (seriesId: string) => Promise<void>;
  onResolveModerationReport?: (params: {
    report: CommunityReportEntry;
    action: 'remove-and-resolve' | 'resolve' | 'dismiss';
  }) => Promise<void>;
  hasMoreCloudSeries?: boolean;
  loadingMoreCloudSeries?: boolean;
  onLoadMoreCloudSeries?: () => void;
  hasMoreCommunitySeries?: boolean;
  loadingMoreCommunitySeries?: boolean;
  onLoadMoreCommunitySeries?: () => void;
  hasMoreReports?: boolean;
  loadingMoreReports?: boolean;
  onLoadMoreReports?: () => void;
}

export const MangaGalleryView: React.FC<MangaGalleryViewProps> = ({
  user,
  isAdmin = false,
  authReady,
  authError,
  seriesList,
  activeSeriesSlug,
  progressBySeries,
  bookmarks,
  scrapeJobs,
  batchConvertState,
  showOriginalJp,
  openReports = [],
  onSignIn,
  onSignOut,
  onSelectSeries,
  onJumpToBookmark,
  onReadFromLink,
  onDeleteOwnSeries,
  onAutoScrapeSeries,
  onConvertAllCloud,
  onOpenUploadModal,
  onOpenAccountLegal,
  onReportCommunitySeries,
  onDeleteCommunitySeries,
  onResolveModerationReport,
  hasMoreCloudSeries = false,
  loadingMoreCloudSeries = false,
  onLoadMoreCloudSeries,
  hasMoreCommunitySeries = false,
  loadingMoreCommunitySeries = false,
  onLoadMoreCommunitySeries,
  hasMoreReports = false,
  loadingMoreReports = false,
  onLoadMoreReports,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [galleryTab, setGalleryTab] = useState<GalleryTab>('all');
  const [showAddForm, setShowAddForm] = useState(true);
  const [englishTitle, setEnglishTitle] = useState('');
  const [startUrl, setStartUrl] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmDeleteSlug, setConfirmDeleteSlug] = useState<string | null>(null);
  const [deletingSlug, setDeletingSlug] = useState<string | null>(null);
  const [resolvingReportId, setResolvingReportId] = useState<string | null>(null);

  const playStoreMode = useMemo(
    () => isPlayStoreModeFlag(import.meta.env?.VITE_PLAY_STORE_MODE),
    []
  );

  const githubRepoUrl = useMemo(() => {
    const configured = (import.meta.env?.VITE_GITHUB_REPO_URL as string | undefined) || '';
    return sanitizeAttributionUrl(configured) || DEFAULT_GITHUB_REPO_URL;
  }, []);

  const communityCount = useMemo(
    () => seriesList.filter((s) => s.is_community || s.source_type === 'uploaded').length,
    [seriesList]
  );

  const filteredSeries = useMemo(() => {
    const byTab =
      galleryTab === 'community'
        ? seriesList.filter((s) => s.is_community || s.source_type === 'uploaded')
        : galleryTab === 'portals'
        ? seriesList.filter((s) => !s.is_community && s.source_type !== 'uploaded')
        : seriesList;

    const q = searchQuery.trim().toLowerCase();
    if (!q) return byTab;
    return byTab.filter(
      (s) =>
        s.english_title.toLowerCase().includes(q) ||
        s.series_title.toLowerCase().includes(q) ||
        s.series_title_kana.toLowerCase().includes(q) ||
        s.source_site.toLowerCase().includes(q) ||
        (s.original_author ?? '').toLowerCase().includes(q) ||
        (s.source_publisher ?? '').toLowerCase().includes(q) ||
        (s.created_by_name ?? '').toLowerCase().includes(q)
    );
  }, [seriesList, galleryTab, searchQuery]);

  const handleSubmitLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddError(null);
    setSubmitting(true);
    try {
      await onReadFromLink(startUrl.trim(), englishTitle.trim());
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'This link could not be opened.');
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
            Paste a link to a free episode, or upload your own PDF or page images. KanaPanel turns the text into
            large spaced kana you can read, tap and listen to.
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

          {onOpenAccountLegal && (
            <button
              type="button"
              onClick={() => onOpenAccountLegal('account')}
              data-testid="gallery-account-legal-btn"
              className="min-h-[44px] px-3.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-bg)',
                color: 'var(--reader-text)',
              }}
            >
              <Shield className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Profile &amp; Privacy</span>
            </button>
          )}

          <a
            href={githubRepoUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="gallery-github-link"
            className="min-h-[44px] px-3.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
            style={{
              borderColor: 'var(--reader-border)',
              backgroundColor: 'var(--reader-bg)',
              color: 'var(--reader-text)',
            }}
          >
            <GitBranch className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>GitHub</span>
            <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          </a>
        </div>
      </section>

      {/* Creator Attribution & Legal Source Notice */}
      <section
        aria-label="Original creator credits and source notice"
        data-testid="gallery-legal-notice"
        className="rounded-2xl border p-4 flex items-start gap-3 text-xs leading-relaxed"
        style={{
          borderColor: 'var(--reader-border)',
          backgroundColor: 'var(--reader-surface)',
          color: 'var(--reader-text-muted)',
        }}
      >
        <Scale className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--reader-text)' }} aria-hidden="true" />
        <div className="space-y-1">
          <p className="font-bold" style={{ color: 'var(--reader-text)' }}>
            Creator Attribution &amp; Official Source Transparency
          </p>
          <p>
            KanaPanel is an open-source accessibility and Japanese reading study tool. Every series below credits its
            original author, where known, and links to the page it came from. All artwork and story rights belong to
            their original creators and publishers. Please use the <strong>Official Source</strong> link on each card
            to read and support creators directly.
          </p>
        </div>
      </section>

      {authError && (
        <p role="alert" className="text-sm font-bold px-1">
          {authError}
        </p>
      )}

      {/* Search + Upload PDF / Python + Add Manga Controls */}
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
            placeholder="Search title, author, publisher, or uploader..."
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
            onClick={onOpenUploadModal}
            data-testid="open-upload-pipeline-btn"
            className="min-h-[48px] px-4 rounded-xl font-bold text-sm inline-flex items-center gap-2 whitespace-nowrap"
            style={{
              backgroundColor: 'var(--reader-accent)',
              color: 'var(--reader-accent-fg)',
            }}
          >
            <CloudUpload className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Upload PDF / Python</span>
          </button>

          {!playStoreMode && (
            <>
              <button
                type="button"
                aria-expanded={showAddForm}
                onClick={() => setShowAddForm((v) => !v)}
                data-testid="toggle-add-manga-btn"
                className="min-h-[48px] px-4 rounded-xl border font-bold text-sm inline-flex items-center gap-2 whitespace-nowrap"
                style={{
                  borderColor: 'var(--reader-border)',
                  backgroundColor: 'var(--reader-surface)',
                  color: 'var(--reader-text)',
                }}
              >
                <Link2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{showAddForm ? 'Hide link box' : 'Read from a link'}</span>
              </button>

              {isAdmin && (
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
                    : 'Cloud Convert All'}
                </span>
              </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Read a free episode from a publisher link */}
      {!playStoreMode && showAddForm && (
        <form
          onSubmit={handleSubmitLink}
          data-testid="read-link-form"
          aria-labelledby="read-link-heading"
          className="rounded-2xl border-2 p-5 space-y-4"
          style={{
            borderColor: 'var(--reader-accent)',
            backgroundColor: 'var(--reader-surface)',
          }}
        >
          <div className="space-y-1.5">
            <h2 id="read-link-heading" className="text-xl font-bold">
              Read from a link
            </h2>
            <p className="text-base leading-relaxed">
              Paste the address of a free episode. The author and publisher are credited, with a link to the original.
            </p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="gallery-link" className="block text-base font-bold">
              Episode link
            </label>
            <input
              id="gallery-link"
              type="url"
              required
              value={startUrl}
              onChange={(e) => setStartUrl(e.target.value)}
              placeholder="https://tonarinoyj.jp/episode/..."
              aria-describedby="gallery-link-sites"
              aria-invalid={Boolean(addError)}
              className="w-full min-h-[52px] px-4 rounded-xl border-2 text-base"
              style={{
                backgroundColor: 'var(--reader-bg)',
                borderColor: 'var(--reader-border)',
                color: 'var(--reader-text)',
              }}
            />
            <p id="gallery-link-sites" className="text-sm leading-relaxed">
              Works with {Object.values(PUBLISHER_NAMES).map((name) => name.replace(/ \(.*/, '')).join(', ')}.
            </p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="gallery-en-title" className="block text-base font-bold">
              English name (optional)
            </label>
            <input
              id="gallery-en-title"
              type="text"
              maxLength={160}
              value={englishTitle}
              onChange={(e) => setEnglishTitle(e.target.value)}
              className="w-full min-h-[52px] px-4 rounded-xl border-2 text-base"
              style={{
                backgroundColor: 'var(--reader-bg)',
                borderColor: 'var(--reader-border)',
                color: 'var(--reader-text)',
              }}
            />
          </div>

          {addError && (
            <p role="alert" className="text-base font-bold">
              {addError}
            </p>
          )}

          <button
            type={user ? 'submit' : 'button'}
            onClick={user ? undefined : onSignIn}
            disabled={submitting || !authReady}
            data-testid="read-link-submit"
            className="min-h-[52px] px-6 rounded-xl font-bold text-base disabled:opacity-50"
            style={{
              backgroundColor: 'var(--reader-accent)',
              color: 'var(--reader-accent-fg)',
            }}
          >
            {!user ? 'Sign in with Google to read a link' : submitting ? 'Opening link...' : 'Make it readable'}
          </button>
        </form>
      )}

      {/* Admin Moderation Queue (visible only to verified /admins/{uid} moderators) */}
      {isAdmin && (
        <section
          aria-label="Admin moderation queue"
          data-testid="admin-moderation-queue"
          className="rounded-2xl border p-4 sm:p-5 space-y-3"
          style={{
            borderColor: 'var(--reader-accent)',
            backgroundColor: 'var(--reader-surface)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 shrink-0" aria-hidden="true" />
              <h2 className="text-base font-bold tabular-nums">
                Admin Moderation Queue ({openReports.length} open)
              </h2>
            </div>
          </div>

          {openReports.length === 0 ? (
            <p className="text-xs" style={{ color: 'var(--reader-text-muted)' }}>
              No open community reports or DMCA requests.
            </p>
          ) : (
            <div className="space-y-2.5">
              {openReports.map((report) => {
                const busy = resolvingReportId === report.reportId;
                return (
                  <div
                    key={report.reportId}
                    className="rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    style={{
                      borderColor: 'var(--reader-border)',
                      backgroundColor: 'var(--reader-bg)',
                    }}
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="font-bold">
                        {report.seriesTitle}{' '}
                        <span style={{ color: 'var(--reader-text-muted)' }}>({report.reason})</span>
                      </div>
                      {report.details && (
                        <p className="leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                          {report.details}
                        </p>
                      )}
                    </div>
                    {onResolveModerationReport && (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            setResolvingReportId(report.reportId);
                            try {
                              await onResolveModerationReport({
                                report,
                                action: 'remove-and-resolve',
                              });
                            } finally {
                              setResolvingReportId(null);
                            }
                          }}
                          className="min-h-[40px] px-3 rounded-xl font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                          style={{
                            backgroundColor: 'var(--reader-accent)',
                            color: 'var(--reader-accent-fg)',
                          }}
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Remove Upload &amp; Resolve</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            setResolvingReportId(report.reportId);
                            try {
                              await onResolveModerationReport({ report, action: 'dismiss' });
                            } finally {
                              setResolvingReportId(null);
                            }
                          }}
                          className="min-h-[40px] px-3 rounded-xl border font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                          style={{
                            borderColor: 'var(--reader-border)',
                            color: 'var(--reader-text)',
                          }}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Dismiss</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
              {hasMoreReports && onLoadMoreReports && (
                <div className="pt-1 flex justify-center">
                  <button
                    type="button"
                    disabled={loadingMoreReports}
                    onClick={onLoadMoreReports}
                    className="min-h-[40px] px-4 rounded-xl border text-xs font-bold disabled:opacity-50"
                    style={{
                      borderColor: 'var(--reader-border)',
                      color: 'var(--reader-text)',
                    }}
                  >
                    {loadingMoreReports ? 'Loading reports...' : 'Load More Reports'}
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Gallery Scope Tabs (All / Community Uploads / From links) */}
      <div
        role="tablist"
        aria-label="Filter gallery source"
        className="flex items-center gap-4 border-b overflow-x-auto"
        style={{ borderColor: 'var(--reader-border)' }}
      >
        {(
          [
            { id: 'all', label: `All Manga (${seriesList.length})` },
            { id: 'community', label: `Community Uploads (${communityCount})` },
            { id: 'portals', label: `My library (${seriesList.length - communityCount})` },
          ] as const
        ).map((tab) => {
          const active = galleryTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`gallery-filter-${tab.id}`}
              onClick={() => setGalleryTab(tab.id)}
              className="min-h-[44px] pb-2.5 text-sm font-bold border-b-2 whitespace-nowrap tabular-nums"
              style={{
                borderBottomColor: active ? 'var(--reader-accent)' : 'transparent',
                color: active ? 'var(--reader-text)' : 'var(--reader-text-muted)',
              }}
            >
              {tab.label}
            </button>
          );
        })}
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

      {/* Visual Manga Cards Grid */}
      {filteredSeries.length === 0 ? (
        <div
          className="rounded-2xl border p-8 text-center space-y-3"
          style={{
            borderColor: 'var(--reader-border)',
            backgroundColor: 'var(--reader-surface)',
          }}
        >
          <p className="text-xl font-bold">
            {galleryTab === 'community'
              ? 'No community uploads yet'
              : seriesList.length === 0
              ? 'No comics yet'
              : 'No manga matched your search'}
          </p>
          <p className="text-base max-w-md mx-auto leading-relaxed">
            {galleryTab === 'community'
              ? 'Be the first to upload a PDF chapter or raw manga pages — Cloud AI converts them into spaced-kana and shares them here with creator credits.'
              : seriesList.length === 0
              ? 'Paste an episode link above, or upload a PDF, page images or a processed manga folder.'
              : 'Try clearing your search query or upload a PDF chapter directly.'}
          </p>
          {galleryTab === 'community' && (
            <button
              type="button"
              onClick={onOpenUploadModal}
              className="min-h-[44px] px-5 rounded-xl font-bold text-xs inline-flex items-center gap-2"
              style={{
                backgroundColor: 'var(--reader-accent)',
                color: 'var(--reader-accent-fg)',
              }}
            >
              <CloudUpload className="w-4 h-4" aria-hidden="true" />
              <span>Upload First Community Manga</span>
            </button>
          )}
        </div>
      ) : (
        <section aria-label="Manga catalog" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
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
            const safeOfficialUrl = sanitizeAttributionUrl(series.start_url);
            const canAutoScrape = (() => {
              if (!safeOfficialUrl || series.source_type === 'uploaded') return false;
              try {
                return ALLOWED_GIGAVIEWER_HOSTS.has(new URL(safeOfficialUrl).hostname.toLowerCase());
              } catch {
                return false;
              }
            })();

            const isOwnSeries =
              !series.is_community &&
              series.source_type !== 'bundled' &&
              (series.is_custom || Boolean(user && series.created_by_uid === user.uid));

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
                  <div className="space-y-2">
                    <div className="space-y-0.5">
                      <h2 className="text-xl font-bold leading-snug">{series.english_title}</h2>
                      <p
                        className="text-sm font-semibold"
                        lang="ja"
                        style={{ color: 'var(--reader-text-muted)' }}
                      >
                        {jpDisplay}
                      </p>
                    </div>

                    <div
                      className="text-xs font-semibold flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums"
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
                    </div>

                    {/* Creator & Source Attribution Block */}
                    <div
                      data-testid={`gallery-attribution-${series.series_slug}`}
                      className="rounded-xl border p-3 space-y-1 text-xs leading-relaxed"
                      style={{
                        borderColor: 'var(--reader-border)',
                        backgroundColor: 'var(--reader-bg)',
                        color: 'var(--reader-text-muted)',
                      }}
                    >
                      {series.original_author && (
                        <div className="flex items-start gap-1.5">
                          <UserIcon className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                          <span>
                            <strong style={{ color: 'var(--reader-text)' }}>Author:</strong>{' '}
                            {series.original_author}
                          </span>
                        </div>
                      )}

                      <div className="flex items-start gap-1.5">
                        <Globe className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>
                          <strong style={{ color: 'var(--reader-text)' }}>Source:</strong>{' '}
                          {series.source_publisher || series.source_site}
                        </span>
                      </div>

                      {series.source_attribution && (
                        <p className="text-[11px] leading-snug pt-0.5">{series.source_attribution}</p>
                      )}

                      {series.created_by_name && (
                        <p className="text-[11px] font-semibold pt-0.5" style={{ color: 'var(--reader-text)' }}>
                          Community upload by {series.created_by_name}
                        </p>
                      )}

                      {safeOfficialUrl && (
                        <div className="pt-1">
                          <a
                            href={safeOfficialUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            data-testid={`official-source-link-${series.series_slug}`}
                            className="inline-flex items-center gap-1 font-bold underline underline-offset-2"
                            style={{ color: 'var(--reader-text)' }}
                          >
                            <span>Official Source ({series.source_site})</span>
                            <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                          </a>
                        </div>
                      )}
                    </div>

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

                    {!playStoreMode && canAutoScrape && (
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
                    )}

                    {isOwnSeries && confirmDeleteSlug !== series.series_slug && (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteSlug(series.series_slug)}
                        data-testid={`delete-own-btn-${series.series_slug}`}
                        className="w-full min-h-[48px] px-4 rounded-xl border font-bold text-sm flex items-center justify-center gap-2"
                        style={{
                          borderColor: 'var(--reader-border)',
                          backgroundColor: 'var(--reader-bg)',
                          color: 'var(--reader-text)',
                        }}
                      >
                        <Trash2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>Delete comic</span>
                      </button>
                    )}

                    {isOwnSeries && confirmDeleteSlug === series.series_slug && (
                      <div
                        role="group"
                        aria-label={`Confirm deletion of ${series.english_title}`}
                        className="rounded-xl border-2 p-3 space-y-3 text-sm"
                        style={{
                          borderColor: 'var(--reader-accent)',
                          backgroundColor: 'var(--reader-bg)',
                        }}
                      >
                        <p className="font-bold">
                          Delete this comic from your library? Pages you uploaded are deleted from our server, along with any
                          community copy. This cannot be undone.
                        </p>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            disabled={deletingSlug === series.series_slug}
                            data-testid={`confirm-delete-own-btn-${series.series_slug}`}
                            onClick={async () => {
                              setDeletingSlug(series.series_slug);
                              try {
                                await onDeleteOwnSeries(series);
                                setConfirmDeleteSlug(null);
                              } finally {
                                setDeletingSlug(null);
                              }
                            }}
                            className="min-h-[48px] px-3 rounded-xl font-bold disabled:opacity-50"
                            style={{
                              backgroundColor: 'var(--reader-accent)',
                              color: 'var(--reader-accent-fg)',
                            }}
                          >
                            {deletingSlug === series.series_slug ? 'Deleting...' : 'Delete'}
                          </button>
                          <button
                            type="button"
                            autoFocus
                            disabled={deletingSlug === series.series_slug}
                            onClick={() => setConfirmDeleteSlug(null)}
                            className="min-h-[48px] px-3 rounded-xl border font-bold"
                            style={{
                              borderColor: 'var(--reader-border)',
                              color: 'var(--reader-text)',
                            }}
                          >
                            Keep
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Community Moderation Controls (Report / DMCA + Owner/Admin Delete with inline confirmation) */}
                    {series.is_community && (
                      <div className="pt-1 space-y-2">
                        <div className="flex items-center gap-2">
                          {onReportCommunitySeries && (
                            <button
                              type="button"
                              onClick={() => onReportCommunitySeries(series)}
                              data-testid={`report-community-btn-${series.series_slug}`}
                              className="flex-1 min-h-[40px] px-3 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5"
                              style={{
                                borderColor: 'var(--reader-border)',
                                backgroundColor: 'var(--reader-bg)',
                                color: 'var(--reader-text-muted)',
                              }}
                            >
                              <Flag className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>Report / DMCA</span>
                            </button>
                          )}

                          {onDeleteCommunitySeries &&
                            canDeleteCommunitySeries(series, user?.uid, isAdmin) &&
                            confirmDeleteSlug !== series.series_slug && (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteSlug(series.series_slug)}
                                data-testid={`delete-community-btn-${series.series_slug}`}
                                className="min-h-[40px] px-3 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5"
                                style={{
                                  borderColor: 'var(--reader-border)',
                                  backgroundColor: 'var(--reader-bg)',
                                  color: 'var(--reader-text)',
                                }}
                              >
                                <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span>Delete</span>
                              </button>
                            )}
                        </div>

                        {confirmDeleteSlug === series.series_slug && onDeleteCommunitySeries && (
                          <div
                            role="group"
                            aria-label={`Confirm deletion of ${series.english_title}`}
                            className="rounded-xl border p-2.5 flex items-center justify-between gap-2 text-xs"
                            style={{
                              borderColor: 'var(--reader-accent)',
                              backgroundColor: 'var(--reader-bg)',
                            }}
                          >
                            <span className="font-bold">Remove from gallery?</span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={deletingSlug === series.series_slug}
                                data-testid={`confirm-delete-community-btn-${series.series_slug}`}
                                onClick={async () => {
                                  setDeletingSlug(series.series_slug);
                                  try {
                                    await onDeleteCommunitySeries(series.series_slug);
                                    setConfirmDeleteSlug(null);
                                  } finally {
                                    setDeletingSlug(null);
                                  }
                                }}
                                className="min-h-[36px] px-3 rounded-lg font-bold disabled:opacity-50"
                                style={{
                                  backgroundColor: 'var(--reader-accent)',
                                  color: 'var(--reader-accent-fg)',
                                }}
                              >
                                {deletingSlug === series.series_slug ? 'Removing...' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                disabled={deletingSlug === series.series_slug}
                                onClick={() => setConfirmDeleteSlug(null)}
                                className="min-h-[36px] px-2.5 rounded-lg border font-bold"
                                style={{
                                  borderColor: 'var(--reader-border)',
                                  color: 'var(--reader-text)',
                                }}
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}

      {/* Pagination Buttons */}
      <div className="pt-2 flex flex-wrap justify-center gap-3">
        {hasMoreCommunitySeries && onLoadMoreCommunitySeries && (
          <button
            type="button"
            disabled={loadingMoreCommunitySeries}
            onClick={onLoadMoreCommunitySeries}
            data-testid="gallery-load-more-community-btn"
            className="min-h-[48px] px-6 rounded-xl border text-sm font-bold inline-flex items-center gap-2 disabled:opacity-55"
            style={{
              borderColor: 'var(--reader-border)',
              backgroundColor: 'var(--reader-surface)',
              color: 'var(--reader-text)',
            }}
          >
            <RefreshCw
              className={`w-4 h-4 ${loadingMoreCommunitySeries ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{loadingMoreCommunitySeries ? 'Loading community uploads...' : 'Load More Community Uploads'}</span>
          </button>
        )}

        {hasMoreCloudSeries && onLoadMoreCloudSeries && (
          <button
            type="button"
            disabled={loadingMoreCloudSeries}
            onClick={onLoadMoreCloudSeries}
            data-testid="gallery-load-more-btn"
            className="min-h-[48px] px-6 rounded-xl border text-sm font-bold inline-flex items-center gap-2 disabled:opacity-55"
            style={{
              borderColor: 'var(--reader-border)',
              backgroundColor: 'var(--reader-surface)',
              color: 'var(--reader-text)',
            }}
          >
            <RefreshCw
              className={`w-4 h-4 ${loadingMoreCloudSeries ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{loadingMoreCloudSeries ? 'Loading more manga...' : 'Load More My Synced Manga'}</span>
          </button>
        )}
      </div>
    </div>
  );
};
