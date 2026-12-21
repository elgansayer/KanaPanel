import React, { useEffect, useState } from 'react';
import { Flag, LogIn, ShieldAlert, X } from 'lucide-react';
import type { CommunityReportReason, SeriesEntry } from '../types/reader';
import { COMMUNITY_REPORT_REASONS, validateCommunityReportInput } from '../utils/moderationHelper';

interface ReportContentModalProps {
  series: SeriesEntry | null;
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

  useEffect(() => {
    if (!series) return;
    setReason('copyright');
    setDetails('');
    setError(null);
    setSubmitted(false);
    setSubmitting(false);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [series, submitting, onClose]);

  if (!series) return null;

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
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-content-modal-title"
      data-testid="report-content-modal"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div
        className="w-full sm:max-w-lg max-h-[90vh] rounded-t-3xl sm:rounded-2xl border flex flex-col overflow-hidden"
        style={{
          backgroundColor: 'var(--reader-bg)',
          color: 'var(--reader-text)',
          borderColor: 'var(--reader-border)',
        }}
      >
        <div
          className="flex items-center justify-between gap-4 px-5 py-4 border-b shrink-0"
          style={{ borderColor: 'var(--reader-border)' }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <ShieldAlert className="w-5 h-5 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2 id="report-content-modal-title" className="text-base sm:text-lg font-bold truncate">
                Report or Request DMCA Removal
              </h2>
              <p className="text-xs truncate" style={{ color: 'var(--reader-text-muted)' }}>
                {series.english_title}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close report dialog"
            className="min-h-[44px] min-w-[44px] rounded-xl border flex items-center justify-center shrink-0"
            style={{ borderColor: 'var(--reader-border)' }}
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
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
              <p className="text-xs leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                Your report has been logged for moderation review. Copyright / DMCA takedown requests and unsafe
                content reports are prioritized for prompt removal.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 rounded-xl text-sm font-bold"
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
              <p className="text-xs leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                To prevent automated abuse of our moderation queue, please sign in with Google before flagging a
                community upload.
              </p>
              <button
                type="button"
                data-testid="report-signin-btn"
                onClick={onSignIn}
                className="min-h-[44px] px-4 rounded-xl text-sm font-bold inline-flex items-center gap-2"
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
                <legend className="text-xs font-bold mb-1.5">Why are you reporting this upload?</legend>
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
                      <div className="space-y-0.5 text-xs">
                        <div className="font-bold">{opt.label}</div>
                        <p style={{ color: 'var(--reader-text-muted)' }}>{opt.description}</p>
                      </div>
                    </label>
                  );
                })}
              </fieldset>

              <div className="space-y-1">
                <label htmlFor="report-details-textarea" className="block text-xs font-bold">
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
                    borderColor: 'var(--reader-border)',
                    color: 'var(--reader-text)',
                  }}
                />
              </div>

              {error && (
                <p role="alert" className="text-xs font-bold">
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
                <span>{submitting ? 'Submitting Report...' : 'Submit Report for Review'}</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
