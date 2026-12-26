import React, { useState } from 'react';
import { CheckCircle2, Cloud, ShieldAlert, Trash2 } from 'lucide-react';
import { AiReportList } from './AiReportList';
import type { BatchConvertStatus, CommunityReportEntry } from '../types/reader';

interface AdminQueueProps {
  openReports: CommunityReportEntry[];
  batchConvertState: BatchConvertStatus;
  onConvertAllCloud: (runOcr: boolean) => Promise<void> | void;
  onResolveModerationReport?: (params: {
    report: CommunityReportEntry;
    action: 'remove-and-resolve' | 'resolve' | 'dismiss';
  }) => Promise<void>;
  hasMoreReports?: boolean;
  loadingMoreReports?: boolean;
  onLoadMoreReports?: () => void;
}

/** Reports about shared comics. Only administrators see this. */
export const AdminQueue: React.FC<AdminQueueProps> = ({
  openReports,
  batchConvertState,
  onConvertAllCloud,
  onResolveModerationReport,
  hasMoreReports = false,
  loadingMoreReports = false,
  onLoadMoreReports,
}) => {
  const [resolvingReportId, setResolvingReportId] = useState<string | null>(null);

  return (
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

      <AiReportList />
    </section>
  );
};
