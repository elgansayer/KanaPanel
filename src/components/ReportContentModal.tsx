import React, { useState } from 'react';
import { Flag, LogIn } from 'lucide-react';
import type { CommunityReportReason, SeriesEntry } from '../types/reader';
import { COMMUNITY_REPORT_REASONS, validateCommunityReportInput } from '../utils/moderationHelper';
import { Sheet } from './Sheet';

interface ReportContentModalProps {
  series: SeriesEntry;
  isSignedIn: boolean;
  onSignIn: () => void;
  onSubmitReport: (payload: {
    seriesId: string;
    seriesTitle: string;
    reason: CommunityReportReason;
    details: string;
  }) => Promise<void>;
  onClose: () => void;
}

export const ReportContentModal: React.FC<ReportContentModalProps> = ({
  series,
  isSignedIn,
  onSignIn,
  onSubmitReport,
  onClose,
}) => {
  const [reason, setReason] = useState<CommunityReportReason>('copyright');
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const check = validateCommunityReportInput({
      seriesId: series.series_slug,
      seriesTitle: series.english_title || series.series_title,
      reason,
      details,
    });
    if (check.ok === false) {
      setError(check.error);
      return;
    }

    setSubmitting(true);
    try {
      await onSubmitReport({
        seriesId: series.series_slug,
        seriesTitle: check.seriesTitle,
        reason: check.reason,
        details: check.details,
      });
      setSubmitted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit report right now.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Sheet bar form label="Report this comic" testId="report-content-modal" busy={submitting} onClose={onClose}>
          <p className="text-base font-bold break-words">{series.english_title}</p>
          {submitted ? (
            <div
              role="status"
              data-testid="report-submitted-confirmation"
              className="rounded-xl border p-4 space-y-3"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-surface)',
              }}
            >
              <p className="text-sm font-bold">Report received — thank you.</p>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                Your report has been logged for moderation review. Copyright / DMCA takedown requests and unsafe
                content reports are prioritized for prompt removal.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[48px] px-4 rounded-xl text-sm font-bold"
                style={{
                  backgroundColor: 'var(--reader-accent)',
                  color: 'var(--reader-accent-fg)',
                }}
              >
                Done
              </button>
            </div>
          ) : !isSignedIn ? (
            <div
              className="rounded-xl border p-4 space-y-3"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-surface)',
              }}
            >
              <p className="text-sm font-bold">Sign in to submit a moderation or DMCA report</p>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                To prevent automated abuse of our moderation queue, please sign in with Google before flagging a
                community upload.
              </p>
              <button
                type="button"
                data-testid="report-signin-btn"
                onClick={onSignIn}
                className="min-h-[48px] px-4 rounded-xl text-sm font-bold inline-flex items-center gap-2"
                style={{
                  backgroundColor: 'var(--reader-accent)',
                  color: 'var(--reader-accent-fg)',
                }}
              >
                <LogIn className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Sign in with Google</span>
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <fieldset className="space-y-2">
                <legend className="text-sm font-bold mb-1.5">Why are you reporting this upload?</legend>
                {COMMUNITY_REPORT_REASONS.map((opt) => {
                  const selected = reason === opt.id;
                  return (
                    <label
                      key={opt.id}
                      className="flex items-start gap-3 rounded-xl border p-3 cursor-pointer"
                      style={{
                        borderColor: selected ? 'var(--reader-accent)' : 'var(--reader-border)',
                        backgroundColor: 'var(--reader-surface)',
                      }}
                    >
                      <input
                        type="radio"
                        name="report-reason"
                        value={opt.id}
                        checked={selected}
                        onChange={() => setReason(opt.id)}
                        className="mt-1 h-4 w-4 shrink-0"
                      />
                      <div className="space-y-0.5 text-sm">
                        <div className="font-bold">{opt.label}</div>
                        <p style={{ color: 'var(--reader-text-muted)' }}>{opt.description}</p>
                      </div>
                    </label>
                  );
                })}
              </fieldset>

              <div className="space-y-1">
                <label htmlFor="report-details-textarea" className="block text-sm font-bold">
                  Additional details {reason === 'other' ? '(required)' : '(optional)'}
                </label>
                <textarea
                  id="report-details-textarea"
                  rows={3}
                  maxLength={1000}
                  value={details}
                  onChange={(e) => setDetails(e.target.value)}
                  placeholder="Provide copyright holder details, official source URL, or context for moderators..."
                  className="w-full p-3 rounded-xl border text-sm"
                  style={{
                    backgroundColor: 'var(--reader-surface)',
                    borderColor: 'var(--reader-text-muted)',
                    color: 'var(--reader-text)',
                  }}
                />
              </div>

              {error && (
                <p role="alert" className="text-sm font-bold">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                data-testid="submit-community-report-btn"
                className="w-full min-h-[48px] rounded-xl font-bold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--reader-accent)',
                  color: 'var(--reader-accent-fg)',
                }}
              >
                <Flag className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{submitting ? 'Sending...' : 'Send report'}</span>
              </button>
            </form>
          )}
    </Sheet>
  );
};
