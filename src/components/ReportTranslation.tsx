import React, { useState } from 'react';
import { sendAiReport, type AiReport, type AiReportReason } from '../services/aiReports';
import { buildAiReportMailto } from '../native/storeBuild';
import { msg, t } from '../i18n/messages';
import { Button } from '../ui/components';

interface ReportTranslationProps {
  /** The signed-in reader, who can send a report without leaving the app. */
  uid: string | null;
  report: Omit<AiReport, 'id' | 'reason'>;
  study?: boolean;
  onSignIn?: () => void;
  onDone: (note: string) => void;
}

const REASONS: { id: AiReportReason; label: string }[] = [
  { id: 'offensive', label: msg('Offensive or unsafe') },
  { id: 'wrong', label: msg('Wrong') },
];

/** Reports a translation or study guide made by AI. */
export const ReportTranslation: React.FC<ReportTranslationProps> = ({ uid, report, study, onSignIn, onDone }) => {
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);

  const send = async (reason: AiReportReason) => {
    if (!uid) return;
    setSending(true);
    setFailed(false);
    try {
      // Offline, Firestore would wait for ever
      const late = new Promise<never>((_, reject) => window.setTimeout(() => reject(new Error('No answer')), 10_000));
      await Promise.race([sendAiReport(uid, { ...report, reason }), late]);
      onDone(t('Report sent'));
    } catch {
      setFailed(true);
      setSending(false);
    }
  };

  const button = 'min-h-[52px] px-4 rounded-xl border text-base font-bold inline-flex items-center disabled:opacity-50';
  const plain = { borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)', color: 'var(--reader-text)' };
  const label = study ? t('Report a problem') : t('Report this translation');
  const question = study ? t('Report a problem') : t('What is wrong with this translation?');

  return (
    <div role="group" aria-label={label} data-testid="report-translation" className="space-y-2">
      <p className="text-base font-bold" role={failed ? 'alert' : undefined}>
        {failed
          ? t('The report was not sent. Check your connection and try again.')
          : uid
            ? question
            : t('Sign in to report it here, or send an email.')}
      </p>
      <div className="flex flex-wrap gap-2">
        {uid ? (
          REASONS.map(({ id, label }) => (
            <Button variant="unstyled"
              key={id}
              type="button"
              data-testid={`report-${id}`}
              disabled={sending}
              onClick={() => void send(id)}
              className={button}
              style={plain}
            >
              {label}
            </Button>
          ))
        ) : (
          <>
            <Button variant="unstyled" type="button" onClick={onSignIn} className={button} style={plain}>
              {t('Sign in')}
            </Button>
            <a href={buildAiReportMailto(report)} target="_blank" rel="noopener noreferrer" className={button} style={plain}>
              {t('Email')}
            </a>
          </>
        )}
      </div>
    </div>
  );
};
