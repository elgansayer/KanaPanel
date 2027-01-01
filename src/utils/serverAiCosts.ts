import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { getLruMapEntry, setLruMapEntry } from './cacheKeys';
import { MAX_SAVED_WORD_TRANSLATIONS } from './serverTranslationCache';
import type { AiRequestCost } from './serverAiMetrics';

const HISTORY_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const utcDate = (time: number) => new Date(time).toISOString().slice(0, 10);

const emptyDay = () => ({
  pricedAttempts: 0,
  unpricedAttempts: 0,
  spendUsd: 0,
  comicUploads: 0,
  comicPages: 0,
  comicSpendUsd: 0,
  comicUploadsWithoutFullCost: 0,
  dictionaryLookups: 0,
  dictionaryHits: 0,
  requestsAvoided: 0,
  pricedWordRequests: 0,
  wordSpendUsd: 0,
  batchSavingsUsd: 0,
});

type DailyCounts = ReturnType<typeof emptyDay>;

interface BatchCost {
  pricedAttempts: number;
  unpricedAttempts: number;
  spendUsd: number;
  savingUsd: number;
}

export interface AiCostsReport {
  days: Array<DailyCounts & { date: string; dictionarySavingsUsd: number | null }>;
  historyDays: number;
  storageHealthy: boolean;
}

function isDailyCounts(value: unknown): value is DailyCounts {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  const keys = Object.keys(emptyDay());
  return Object.keys(row).every((key) => keys.includes(key)) && keys.every((key) => {
    const count = row[key] ?? (key === 'batchSavingsUsd' ? 0 : undefined);
    return typeof count === 'number' && Number.isFinite(count) && count >= 0;
  });
}

/** One row per UTC day for the single server in production. The file contains aggregate numbers only. */
export class ServerAiCosts {
  // These digests are held only in memory to model translations that would have been cached.
  private readonly avoidedWords = new Map<string, true>();
  private days: Record<string, DailyCounts> = {};
  private batchMarks: Record<string, string> = {};
  private dirty = false;
  private canSave = true;
  private storageHealthy = true;

  constructor(private readonly file: string, private readonly now = Date.now) {
    try {
      const saved = JSON.parse(readFileSync(file, 'utf8')) as { version?: number; days?: unknown; batchMarks?: unknown };
      const rows = saved?.version === 2 ? saved.days : saved;
      if (!rows || typeof rows !== 'object' || Array.isArray(rows) || !Object.entries(rows).every(([date, row]) =>
        /^\d{4}-\d{2}-\d{2}$/.test(date) && isDailyCounts(row)
      )) throw new Error('Invalid AI cost history JSON');
      this.days = Object.fromEntries(Object.entries(rows).map(([date, row]) => [date, { ...emptyDay(), ...row }]));
      if (saved.version === 2) {
        const marks = saved.batchMarks;
        if (!marks || typeof marks !== 'object' || Array.isArray(marks) || !Object.entries(marks).every(([mark, date]) =>
          /^[0-9a-f]{64}$/.test(mark) && typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
        )) throw new Error('Invalid batch cost history JSON');
        this.batchMarks = marks as Record<string, string>;
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      this.canSave = this.storageHealthy = false;
      console.warn('Could not read AI cost history:', error);
    }
  }

  private today(date = utcDate(this.now())) {
    this.dirty = true;
    return this.days[date] ??= emptyDay();
  }

  attempt(estimatedUsd: number | null): void {
    const day = this.today();
    if (estimatedUsd === null) day.unpricedAttempts++;
    else {
      day.pricedAttempts++;
      day.spendUsd += estimatedUsd;
    }
  }

  comicUploaded(pages: number, cost: AiRequestCost): void {
    const day = this.today();
    day.comicUploads++;
    day.comicPages += pages;
    day.comicSpendUsd += cost.spendUsd;
    if (cost.unpricedAttempts) day.comicUploadsWithoutFullCost++;
  }

  dictionaryLookup(hit: boolean, avoidedKey?: string): void {
    const day = this.today();
    day.dictionaryLookups++;
    if (!hit) return;
    day.dictionaryHits++;
    if (avoidedKey && !getLruMapEntry(this.avoidedWords, avoidedKey)) {
      setLruMapEntry(this.avoidedWords, avoidedKey, true, MAX_SAVED_WORD_TRANSLATIONS);
      day.requestsAvoided++;
    }
  }

  wordRequest(cost: AiRequestCost): void {
    if (cost.unpricedAttempts || !cost.pricedAttempts) return;
    const day = this.today();
    day.pricedWordRequests++;
    day.wordSpendUsd += cost.spendUsd;
  }

  /** A keyed digest of the batch receipt prevents repeat polling from counting usage twice. */
  private recordBatch(mark: string, record: (day: DailyCounts) => void): void {
    if (!/^[0-9a-f]{64}$/.test(mark) || Object.hasOwn(this.batchMarks, mark)) return;
    const date = utcDate(this.now());
    record(this.today(date));
    this.batchMarks[mark] = date;
    this.flush();
  }

  batchSpend(mark: string, usage: BatchCost): void {
    this.recordBatch(mark, (day) => {
      day.pricedAttempts += usage.pricedAttempts;
      day.unpricedAttempts += usage.unpricedAttempts;
      day.spendUsd += usage.spendUsd;
      day.batchSavingsUsd += usage.savingUsd;
    });
  }

  batchComic(mark: string, pages: number, usage: Pick<BatchCost, 'spendUsd' | 'unpricedAttempts'>): void {
    this.recordBatch(mark, (day) => {
      day.comicUploads++;
      day.comicPages += pages;
      day.comicSpendUsd += usage.spendUsd;
      if (usage.unpricedAttempts) day.comicUploadsWithoutFullCost++;
    });
  }

  private recentDays() {
    const now = this.now();
    const first = utcDate(now - (HISTORY_DAYS - 1) * DAY_MS);
    const last = utcDate(now);
    return Object.entries(this.days).filter(([date]) => date >= first && date <= last).sort(([a], [b]) => b.localeCompare(a));
  }

  flush(): void {
    if (!this.dirty || !this.canSave) return;
    try {
      mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
      const temp = `${this.file}.tmp`;
      const recent = Object.fromEntries(this.recentDays());
      const batchMarks = Object.fromEntries(Object.entries(this.batchMarks).filter(([, date]) => Object.hasOwn(recent, date)));
      writeFileSync(temp, JSON.stringify({ version: 2, days: recent, batchMarks }), { mode: 0o600, flush: true });
      renameSync(temp, this.file);
      this.days = recent;
      this.batchMarks = batchMarks;
      this.dirty = false;
      this.storageHealthy = true;
    } catch (error) {
      if (this.storageHealthy) console.warn('Could not save AI cost history:', error);
      this.storageHealthy = false;
    }
  }

  report(): AiCostsReport {
    const recent = this.recentDays();
    const samples = recent.reduce((sum, [, row]) => sum + row.pricedWordRequests, 0);
    const wordSpend = recent.reduce((sum, [, row]) => sum + row.wordSpendUsd, 0);
    return {
      historyDays: HISTORY_DAYS,
      storageHealthy: this.storageHealthy,
      days: recent.map(([date, row]) => ({
        ...row,
        date,
        dictionarySavingsUsd: row.requestsAvoided === 0 ? 0 : samples ? row.requestsAvoided * (wordSpend / samples) : null,
      })),
    };
  }
}
