import React, { useState } from 'react';
import { Flag, LogIn } from 'lucide-react';
import type { CommunityReportReason, SeriesEntry } from '../types/reader';
import { COMMUNITY_REPORT_REASONS, validateCommunityReportInput } from '../utils/moderationHelper';
import { Sheet } from './Sheet';
import { t } from '../i18n/messages';
import { Button, TextArea } from '../ui/components';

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
      setError(err instanceof Error ? err.message : t('Unable to submit report right now.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Sheet bar form label={t('Report this comic')} testId="report-content-modal" busy={submitting} onClose={onClose}>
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
              <p className="text-sm font-bold">{t('Report received — thank you.')}</p>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                {t('Your report has been logged for moderation review. Copyright / DMCA takedown requests and unsafe content reports are prioritized for prompt removal.')}
              </p>
              <Button
                type="button"
                onClick={onClose}
                variant="primary"
              >
                {t('Done')}
              </Button>
            </div>
          ) : !isSignedIn ? (
            <div
              className="rounded-xl border p-4 space-y-3"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-surface)',
              }}
            >
              <p className="text-sm font-bold">{t('Sign in to submit a moderation or DMCA report')}</p>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                {t('To prevent automated abuse of our moderation queue, please sign in with Google before flagging a community upload.')}
              </p>
              <Button
                type="button"
                data-testid="report-signin-btn"
                onClick={onSignIn}
                variant="primary"
              >
                <LogIn aria-hidden="true" />
                <span>{t('Sign in with Google')}</span>
              </Button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <fieldset className="space-y-2">
                <legend className="text-sm font-bold mb-1.5">{t('Why are you reporting this upload?')}</legend>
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
                        <div className="font-bold">{t(opt.label)}</div>
                        <p style={{ color: 'var(--reader-text-muted)' }}>{t(opt.description)}</p>
                      </div>
                    </label>
                  );
                })}
              </fieldset>

              <div className="space-y-1">
                <label htmlFor="report-details-textarea" className="block text-sm font-bold">
                  {reason === 'other' ? t('Additional details (required)') : t('Additional details (optional)')}
                </label>
                <TextArea
                  id="report-details-textarea"
                  rows={3}
                  maxLength={1000}
                  value={details}
                  onChange={(e) => setDetails(e.target.value)}
                  placeholder={t('Provide copyright holder details, official source URL, or context for moderators...')}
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
                  {t(error)}
                </p>
              )}

              <Button
                type="submit"
                disabled={submitting}
                data-testid="submit-community-report-btn"
                variant="primary" className="w-full"
              >
                <Flag aria-hidden="true" />
                <span>{submitting ? t('Sending...') : t('Send report')}</span>
              </Button>
            </form>
          )}
    </Sheet>
  );
};
