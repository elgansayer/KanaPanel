import React, { useEffect, useState } from 'react';
import { loadAdminAiCosts } from '../services/administrators';
import type { AiCostsReport } from '../utils/serverAiCosts';
import { Button } from '../ui/components';

const dollars = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', maximumFractionDigits: 6 });
const percentages = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 1 });
const dates = new Intl.DateTimeFormat('en', { dateStyle: 'long', timeZone: 'UTC' });
const money = (amount: number | null) => amount === null ? 'Unavailable' : dollars.format(amount);

export const AdminAiCosts: React.FC = () => {
  const [report, setReport] = useState<AiCostsReport | null>(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;
    loadAdminAiCosts().then(
      (next) => { if (active) setReport(next); },
      () => { if (active) setError('AI costs could not be loaded. Please try again.'); },
    );
    return () => { active = false; };
  }, [revision]);

  return (
    <section aria-labelledby="admin-ai-costs-heading" className="space-y-3">
      <h2 id="admin-ai-costs-heading" className="text-xl font-bold">AI costs</h2>
      <p>Spending uses reported Gemini tokens and standard prices in US dollars. Check your provider invoice for billed amounts. Calls made with readers’ own keys are excluded.</p>
      <p>Conversion averages cover successful cloud comic uploads. Page counts include blank and reused pages and exclude unread pages.
        Dictionary rates cover supported server lookups, including misses when a pack is missing. Estimated calls avoided exclude existing
        translations and repeat hits in the temporary cache. The cache clears at server restart. Dictionary savings use the average cost
        of a comparable AI lookup. Batch savings compare reported batch usage with standard rates.</p>
      <Button type="button" disabled={!report && !error} onClick={() => {
        setReport(null);
        setError('');
        setRevision((current) => current + 1);
      }}>Refresh AI costs</Button>
      {!report && !error && <p role="status">Loading AI costs…</p>}
      {error && <p role="alert">{error}</p>}
      {report && <>
        {!report.storageHealthy && <p role="alert">The history file is unavailable. Some past activity may be missing.</p>}
        <h3 className="text-lg font-bold">Daily totals</h3>
        <p>Recorded activity for the last {report.historyDays} days in UTC.</p>
        {!report.days.length && <p>No activity has been recorded yet.</p>}
        <ol className="space-y-3">
          {report.days.map((day) => {
            const fullUploadCosts = day.comicUploadsWithoutFullCost === 0;
            const hitRate = day.dictionaryLookups ? percentages.format(day.dictionaryHits / day.dictionaryLookups) : 'Unavailable';
            const estimatedSavings = day.dictionarySavingsUsd !== null
              ? money(day.dictionarySavingsUsd + day.batchSavingsUsd)
              : day.batchSavingsUsd > 0 ? `At least ${money(day.batchSavingsUsd)}` : money(null);
            const figures = [
              ['AI spending', money(day.pricedAttempts || !day.unpricedAttempts ? day.spendUsd : null)],
              ['Cost per comic upload', money(fullUploadCosts && day.comicUploads ? day.comicSpendUsd / day.comicUploads : null)],
              ['Cost per 100 pages', money(fullUploadCosts && day.comicPages ? 100 * day.comicSpendUsd / day.comicPages : null)],
              ['Dictionary hit rate', `${hitRate} (${day.dictionaryHits} of ${day.dictionaryLookups})`],
              ['Estimated AI requests avoided', day.requestsAvoided.toLocaleString('en')],
              ['Estimated dictionary savings', money(day.dictionarySavingsUsd)],
              ['Estimated batch savings', money(day.batchSavingsUsd)],
              ['Estimated money saved', estimatedSavings],
            ];
            return (
              <li key={day.date} className="rounded-2xl border p-4 space-y-2" style={{ borderColor: 'var(--reader-border)' }}>
                <h4 className="text-base font-bold"><time dateTime={day.date}>{dates.format(new Date(day.date))}</time></h4>
                <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {figures.map(([label, value]) => <div key={label}>
                    <dt>{label}</dt>
                    <dd className="font-bold tabular-nums">{value}</dd>
                  </div>)}
                </dl>
                {day.unpricedAttempts > 0 && <p>Cost data was unavailable for {day.unpricedAttempts.toLocaleString('en')} AI attempts.</p>}
              </li>
            );
          })}
        </ol>
      </>}
    </section>
  );
};
