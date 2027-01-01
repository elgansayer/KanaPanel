import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { CloudCreditLedger } from '../utils/cloudCredits';
import type { PageReading } from '../utils/pageReading';
import { cleanIdentification, MAX_COMIC_COVER_URL, type StoredComicIdentification } from '../utils/libraryIdentification';

const ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export const isBackgroundJobId = (value: unknown): value is string => typeof value === 'string' && ID.test(value);
const HOUR = 3_600_000;
const STAGING_TIMEOUT = HOUR;
const PROCESSING_TIMEOUT = 48 * HOUR;
const RECEIPT_TIMEOUT = 7 * 24 * HOUR;
// Firebase ID tokens last one hour. Keep the fence through cleanup and any in-flight upload.
const DELETION_FENCE_TIMEOUT = 2 * HOUR;
const MAX_ACTIVE_JOBS = 20;
export const MAX_BACKGROUND_PAGES = 24;

type Phase = 'staging' | 'queued' | 'submitting' | 'running' | 'ready' | 'failed';

export interface BackgroundComic {
  seriesSlug: string;
  englishTitle: string;
  japaneseTitle: string;
  titleKana: string;
  originalAuthor: string;
  sourcePublisher: string;
  cleanStartUrl: string;
  chapterNumber: number;
  volume?: number;
  chapterTitle: string;
  language: string | null;
  identification?: StoredComicIdentification;
}

/** Store only reviewable metadata for the owner. The batch provider receives page images separately. */
export function readBackgroundIdentification(raw: unknown): StoredComicIdentification | undefined {
  if (typeof raw !== 'string' || raw.length > MAX_COMIC_COVER_URL + 16_000) return;
  try {
    const clean = cleanIdentification(JSON.parse(raw));
    if (clean) {
      const { editionPreference: _edition, fingerprints: _fingerprints, ...details } = clean;
      return details;
    }
  } catch { /* Ignore malformed optional metadata. */ }
}

export interface BackgroundJob {
  id: string;
  uid: string;
  accountId: string;
  admin: boolean;
  quote: 0 | 1;
  createdAt: number;
  phase: Phase;
  pages: number;
  comic: BackgroundComic;
  remote?: string;
}

export interface BatchCost {
  pricedAttempts: number;
  unpricedAttempts: number;
  spendUsd: number;
  savingUsd: number;
}

export type BatchPageResult =
  | { state: 'pending' }
  | { state: 'failed' }
  | { state: 'ready'; readings: Map<number, PageReading>; cost?: BatchCost };

export interface ReaderBatchProvider {
  prepare: (job: BackgroundJob, pageFile: (page: number) => string) => Promise<unknown>;
  submit: (job: BackgroundJob, prepared: unknown) => Promise<string>;
  find: (id: string) => Promise<string | undefined>;
  check: (job: BackgroundJob, remote: string) => Promise<BatchPageResult>;
  remove: (remote: string) => Promise<void>;
}

/** A cancelled or expired job can still turn up after an uncertain provider response. */
interface DeletionReceipt {
  pending: boolean;
  until: number;
}

interface CleanupReceipt {
  id: string;
  until: number;
  remote?: string;
}

const terminal = (job: BackgroundJob) => job.phase === 'ready' || job.phase === 'failed';
const stages = new Set<Phase>(['staging', 'queued', 'submitting', 'running', 'ready', 'failed']);

function writePrivateJson(name: string, data: unknown): void {
  fs.mkdirSync(path.dirname(name), { recursive: true, mode: 0o700 });
  fs.writeFileSync(`${name}.tmp`, JSON.stringify(data), { mode: 0o600, flush: true });
  fs.renameSync(`${name}.tmp`, name);
}

export class BackgroundOcrQueue {
  private readonly jobs = new Map<string, BackgroundJob>();
  private readonly inProgress = new Map<string, Promise<unknown>>();
  private readonly deleting = new Map<string, Promise<void>>();
  private running = false;
  private nextFenceCleanup = 0;

  constructor(
    private readonly root: string,
    private readonly ledger: CloudCreditLedger,
    private readonly provider: ReaderBatchProvider,
    private readonly publish: (job: BackgroundJob, readings: Map<number, PageReading>, cost?: BatchCost) => Promise<string[]>,
    private readonly published: (job: BackgroundJob) => Promise<string[] | null>,
    private readonly now: () => number = Date.now,
  ) {
    fs.mkdirSync(root, { recursive: true, mode: 0o700 });
    for (const id of fs.readdirSync(root).filter((name) => ID.test(name))) {
      try {
        const found = JSON.parse(fs.readFileSync(path.join(root, id, 'job.json'), 'utf8')) as BackgroundJob;
        if (found.id === id && stages.has(found.phase)) this.jobs.set(id, found);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('Could not read a background OCR receipt.');
      }
    }
  }

  jobDir(id: string): string {
    if (!ID.test(id)) throw new Error('Invalid background conversion identifier.');
    return path.join(this.root, id);
  }

  workDir(id: string): string {
    return path.join(this.jobDir(id), 'work');
  }

  pageFile(id: string, page: number): string {
    return path.join(this.workDir(id), `page_${String(page).padStart(3, '0')}.webp`);
  }

  find(uid: string, id: string): BackgroundJob | undefined {
    const job = this.jobs.get(id);
    return job?.uid === uid ? job : undefined;
  }

  list(uid: string): BackgroundJob[] {
    return [...this.jobs.values()].filter((job) => job.uid === uid).sort((a, b) => b.createdAt - a.createdAt);
  }

  begin(input: Omit<BackgroundJob, 'phase' | 'createdAt'>): BackgroundJob | null {
    if (this.jobs.has(input.id) || this.deleting.has(input.uid) || this.deletionFenced(input.uid)) return null;
    const active = [...this.jobs.values()].filter((job) => !terminal(job));
    if (active.length >= MAX_ACTIVE_JOBS || active.some((job) => job.accountId === input.accountId)) return null;
    const job: BackgroundJob = { ...input, createdAt: this.now(), phase: 'staging' };
    this.save(job);
    return job;
  }

  queue(job: BackgroundJob): boolean {
    if (this.jobs.get(job.id)?.phase !== 'staging' || this.deleting.has(job.uid) || this.deletionFenced(job.uid)) return false;
    if (!this.ledger.reserveBackground(job.accountId, job.id, job.quote, job.admin)) return false;
    this.save({ ...job, phase: 'queued' });
    return true;
  }

  async stage(job: BackgroundJob, prepare: () => Promise<void>): Promise<boolean> {
    if (this.jobs.get(job.id)?.phase !== 'staging' || this.deleting.has(job.uid) || this.deletionFenced(job.uid)) return false;
    const staging = Promise.resolve().then(prepare).then(() => this.queue(job));
    this.inProgress.set(job.id, staging);
    try {
      return await staging;
    } finally {
      this.inProgress.delete(job.id);
    }
  }

  discardStaging(job: BackgroundJob): void {
    if (this.jobs.get(job.id)?.phase !== 'staging') return;
    this.ledger.refundBackground(job.accountId, job.id);
    this.remove(job.id);
  }

  acknowledge(uid: string, id: string): boolean {
    const job = this.find(uid, id);
    if (!job || !terminal(job)) return false;
    this.rememberCleanup(job);
    this.remove(id);
    return true;
  }

  async deleteUser(uid: string): Promise<void> {
    const inProgress = this.deleting.get(uid);
    if (inProgress) return inProgress;
    writePrivateJson(this.deletionFile(uid), { pending: true, until: this.now() + DELETION_FENCE_TIMEOUT } satisfies DeletionReceipt);
    await this.purgeUser(uid);
  }

  private deletionFile(uid: string): string {
    const digest = createHash('sha256').update(uid).digest('hex');
    return path.join(this.root, 'deletions', `${digest}.json`);
  }

  private deletionFenced(uid: string): boolean {
    try {
      const receipt = this.readDeletion(this.deletionFile(uid));
      return receipt.pending || receipt.until > this.now();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw error;
    }
  }

  private readDeletion(file: string): DeletionReceipt {
    const receipt = JSON.parse(fs.readFileSync(file, 'utf8')) as DeletionReceipt;
    if (!Number.isSafeInteger(receipt?.until) || receipt.until <= 0 || typeof receipt.pending !== 'boolean') {
      throw new Error('Invalid background deletion receipt JSON.');
    }
    return receipt;
  }

  private pruneDeletions(): void {
    const now = this.now();
    if (now < this.nextFenceCleanup) return;
    this.nextFenceCleanup = now + HOUR;
    const dir = path.join(this.root, 'deletions');
    if (!fs.existsSync(dir)) return;
    const stagedOwners = new Set([...this.jobs.values()].map((job) => this.deletionFile(job.uid)));
    for (const file of fs.readdirSync(dir).filter((name) => /^[a-f0-9]{64}\.json$/.test(name))) {
      const receipt = path.join(dir, file);
      try {
        const { pending, until } = this.readDeletion(receipt);
        if (until <= now && !(pending && stagedOwners.has(receipt))) fs.rmSync(receipt, { force: true });
      } catch {
        console.warn('A background deletion receipt could not be cleaned up.');
      }
    }
  }

  private purgeUser(uid: string): Promise<void> {
    const inProgress = this.deleting.get(uid);
    if (inProgress) return inProgress;
    const deletion = this.finishDeletion(uid).finally(() => this.deleting.delete(uid));
    this.deleting.set(uid, deletion);
    return deletion;
  }

  private async finishDeletion(uid: string): Promise<void> {
    for (const job of this.list(uid)) {
      await this.inProgress.get(job.id)?.catch(() => {});
      const current = this.find(uid, job.id);
      if (!current) continue;
      this.ledger.refundBackground(current.accountId, current.id);
      this.rememberCleanup(current);
      this.remove(current.id);
    }
    writePrivateJson(this.deletionFile(uid), { pending: false, until: this.now() + DELETION_FENCE_TIMEOUT } satisfies DeletionReceipt);
  }

  private save(job: BackgroundJob): BackgroundJob {
    writePrivateJson(path.join(this.jobDir(job.id), 'job.json'), job);
    this.jobs.set(job.id, job);
    return job;
  }

  private remove(id: string): void {
    this.discardWork(id);
    fs.rmSync(this.jobDir(id), { recursive: true, force: true });
    this.jobs.delete(id);
  }

  private discardWork(id: string): void {
    fs.rmSync(this.workDir(id), { recursive: true, force: true });
  }

  private rememberCleanup(job: BackgroundJob): void {
    if (!job.remote && job.phase !== 'submitting') return;
    writePrivateJson(path.join(this.root, 'cleanup', `${job.id}.json`), {
      id: job.id,
      until: this.now() + RECEIPT_TIMEOUT,
      ...(job.remote && { remote: job.remote }),
    } satisfies CleanupReceipt);
  }

  private async cleanProvider(): Promise<void> {
    const dir = path.join(this.root, 'cleanup');
    if (!fs.existsSync(dir)) return;
    for (const file of fs.readdirSync(dir)) {
      const id = file.slice(0, -5);
      if (!file.endsWith('.json') || !ID.test(id)) continue;
      const name = path.join(dir, file);
      let until: number | undefined;
      try {
        const receipt = JSON.parse(fs.readFileSync(name, 'utf8')) as CleanupReceipt;
        until = receipt.until;
        const remote = receipt.remote ?? await this.provider.find(id);
        if (remote) await this.provider.remove(remote);
        if (remote || receipt.until <= this.now()) fs.rmSync(name, { force: true });
      } catch {
        if (until != null && until <= this.now()) fs.rmSync(name, { force: true });
        console.warn('A remote background OCR receipt could not be cleaned up.');
      }
    }
  }

  private fail(job: BackgroundJob): void {
    this.ledger.refundBackground(job.accountId, job.id);
    this.rememberCleanup(job);
    this.save({ ...job, remote: undefined, phase: 'failed' });
    this.discardWork(job.id);
  }

  private finish(job: BackgroundJob, failedPages: string[]): void {
    this.ledger.settleBackground(job.accountId, job.id, failedPages);
    this.rememberCleanup(job);
    this.save({ ...job, remote: undefined, phase: 'ready' });
    this.discardWork(job.id);
  }

  private async advance(job: BackgroundJob): Promise<void> {
    const age = this.now() - job.createdAt;
    if (terminal(job)) {
      this.discardWork(job.id);
      if (job.phase === 'failed' && age > RECEIPT_TIMEOUT) this.acknowledge(job.uid, job.id);
      return;
    }
    if (job.phase === 'staging') {
      if (age > STAGING_TIMEOUT) this.discardStaging(job);
      return;
    }
    if (job.phase === 'running') {
      const recovered = await this.published(job);
      if (recovered) return this.finish(job, recovered);
    }
    if (age > PROCESSING_TIMEOUT) return this.fail(job);
    if (job.phase === 'queued') {
      let prepared: unknown;
      try {
        prepared = await this.provider.prepare(job, (page) => this.pageFile(job.id, page));
      } catch {
        this.fail(job);
        return;
      }
      if (this.deleting.has(job.uid)) return;
      job = this.save({ ...job, phase: 'submitting' });
      const remote = await this.provider.submit(job, prepared);
      this.save({ ...job, remote, phase: 'running' });
      return;
    }
    if (job.phase === 'submitting') {
      const remote = await this.provider.find(job.id);
      if (remote) this.save({ ...job, remote, phase: 'running' });
      return;
    }
    if (!job.remote || this.deleting.has(job.uid)) return;
    const outcome = await this.provider.check(job, job.remote);
    if (outcome.state === 'pending' || this.deleting.has(job.uid)) return;
    if (outcome.state === 'failed' || !outcome.readings.size) return this.fail(job);
    this.finish(job, await this.publish(job, outcome.readings, outcome.cost));
  }

  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      for (const job of this.jobs.values()) {
        if (this.deleting.has(job.uid) || this.inProgress.has(job.id)) continue;
        if (this.deletionFenced(job.uid)) {
          await this.purgeUser(job.uid);
          continue;
        }
        const running = this.advance(job).catch(() => console.warn('Background OCR needs to resume from its receipt.'));
        this.inProgress.set(job.id, running);
        await running;
        this.inProgress.delete(job.id);
      }
      await this.cleanProvider();
      this.pruneDeletions();
    } finally {
      this.running = false;
    }
  }
}
