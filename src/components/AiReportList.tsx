import React, { useEffect, useState } from 'react';
import { loadAiReports, removeAiReport, type AiReport } from '../services/aiReports';
import { JAPANESE, titleLanguage } from '../utils/languages';
import { Button } from '../ui/components';

/** Translations that readers reported. Only administrators see this. */
export const AiReportList: React.FC = () => {
  const [reports, setReports] = useState<AiReport[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    loadAiReports().then(setReports, () => setFailed(true));
  }, []);

  const remove = async (id: string) => {
    try {
      await removeAiReport(id);
      setReports((all) => all.filter((r) => r.id !== id));
    } catch {
      setFailed(true);
    }
  };

  return (
    <section aria-label="Reported translations" data-testid="ai-report-list" className="space-y-2.5">
      <h3 className="text-base font-bold tabular-nums">Reported translations ({reports.length})</h3>
      {failed && <p role="alert">The reported translations did not load or change. Try again later.</p>}
      {reports.map((r) => (
        <div
          key={r.id}
          className="rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-3 text-sm"
          style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-bg)' }}
        >
          <div className="min-w-0 space-y-1 break-words">
            <p className="font-bold">
              {r.reason === 'offensive' ? 'Offensive or unsafe' : 'Wrong'} <span className="font-normal">({r.maker})</span>
            </p>
            <p lang={titleLanguage(r.original || r.kana, JAPANESE)}>{r.original || r.kana}</p>
            <p>{r.translation}</p>
          </div>
          <Button variant="unstyled"
            type="button"
            onClick={() => void remove(r.id)}
            className="min-h-[44px] px-4 rounded-xl border font-bold"
            style={{ borderColor: 'var(--reader-border)' }}
          >
            Done
          </Button>
        </div>
      ))}
    </section>
  );
};
