import type { StoredComicIdentification } from './identification';
import type { PublicationDraft } from './identificationEdits';
import type { DuplicateDecision, ImportKind } from './importQueue';
import type { UploadReceiptKind } from './uploadReceipt';

export const MAX_DRAFT_BYTES = 480 * 1024 * 1024;
export const MAX_DRAFT_ITEMS = 500;
export const DRAFT_LIFETIME = 7 * 24 * 60 * 60 * 1000;
const NAMESPACE = 'kanapanel-import-queue-v1';

export interface ImportDraft {
  id: number;
  name: string;
  folder?: string;
  kind: ImportKind;
  uploadSlug: string;
  declaredSlug?: string;
  appendToExisting?: boolean;
  backgroundQuote?: 0 | 1;
  operationToken: string;
  state: 'queued' | 'identifying' | 'ready' | 'saving' | 'saved' | 'skipped' | 'failed';
  selected: boolean;
  details?: StoredComicIdentification;
  suggested?: StoredComicIdentification;
  publicationDraft?: PublicationDraft;
  chapterCount?: number;
  ai: boolean;
  attempted?: UploadReceiptKind[];
  duplicate?: DuplicateDecision;
  error?: string;
}

interface DraftRow { key: string; owner: string; updatedAt: number; bytes: number; draft: ImportDraft }
interface FileRow { key: string; files: Array<{ file: File; relativePath: string }> }
interface Budget { bytes: number; items: number }

let database: Promise<IDBDatabase> | undefined;

function openDatabase() {
  if (database) return database;
  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const open = indexedDB.open(NAMESPACE, 1);
    open.onupgradeneeded = () => {
      const db = open.result;
      db.createObjectStore('drafts', { keyPath: 'key' }).createIndex('owner', 'owner');
      db.createObjectStore('files', { keyPath: 'key' });
      db.createObjectStore('limits');
    };
    open.onerror = () => reject(open.error);
    open.onblocked = () => reject(new Error('Import storage unavailable'));
    open.onsuccess = () => {
      const db = open.result;
      if (database !== opening) {
        db.close();
        return;
      }
      const reset = () => {
        if (database === opening) database = undefined;
      };
      db.onclose = reset;
      db.onversionchange = () => {
        reset();
        db.close();
      };
      resolve(db);
    };
  });
  database = opening;
  void opening.catch(() => {
    if (database === opening) database = undefined;
  });
  return opening;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function complete(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('Import storage cancelled'));
    transaction.onerror = () => reject(transaction.error ?? new Error('Import storage unavailable'));
  });
}

const budgetKey = 'budget';
const revisionKey = (owner: string) => 'profile:' + owner;
const draftKey = (owner: string, token: string) => JSON.stringify([owner, token]);
const profileRevisions = new Map<string, number>();

async function readWrite<T>(task: (tx: IDBTransaction) => Promise<T>) {
  const db = await openDatabase();
  const tx = db.transaction(['drafts', 'files', 'limits'], 'readwrite');
  const done = complete(tx);
  void done.catch(() => {});
  try {
    const result = await task(tx);
    await done;
    return result;
  } catch (error) {
    try { tx.abort(); } catch { /* The database already aborted the transaction. */ }
    await done.catch(() => {});
    throw error;
  }
}

async function getBudget(tx: IDBTransaction): Promise<Budget> {
  return await request(tx.objectStore('limits').get(budgetKey)) ?? { items: 0, bytes: 0 };
}

function removeRow(tx: IDBTransaction, row: DraftRow, budget: Budget) {
  tx.objectStore('drafts').delete(row.key);
  tx.objectStore('files').delete(row.key);
  budget.items -= 1;
  budget.bytes -= row.bytes;
}

async function prune(tx: IDBTransaction, budget: Budget) {
  const expiredBefore = Date.now() - DRAFT_LIFETIME;
  const drafts = tx.objectStore('drafts');
  await new Promise<void>((resolve, reject) => {
    const rows = drafts.openCursor();
    rows.onerror = () => reject(rows.error);
    rows.onsuccess = () => {
      const cursor = rows.result;
      if (!cursor) { resolve(); return; }
      const row = cursor.value as DraftRow;
      if (row.updatedAt < expiredBefore) removeRow(tx, row, budget);
      cursor.continue();
    };
  });
}

export async function clearImportDrafts(owner: string): Promise<void> {
  profileRevisions.set(owner, (profileRevisions.get(owner) ?? 0) + 1);
  await readWrite(async (tx) => {
    const limits = tx.objectStore('limits');
    const key = revisionKey(owner);
    const revision = Number(await request(limits.get(key))) || 0;
    const budget = await getBudget(tx);
    const rows: DraftRow[] = await request(tx.objectStore('drafts').index('owner').getAll(owner));
    for (const row of rows) removeRow(tx, row, budget);
    limits.put(revision + 1, key);
    limits.put(budget, budgetKey);
  });
}

export function createImportDraftStore(owner: string) {
  const localRevision = profileRevisions.get(owner) ?? 0;
  let revision: number | undefined;

  async function current(tx: IDBTransaction) {
    if ((profileRevisions.get(owner) ?? 0) !== localRevision) return false;
    const currentRevision = Number(await request(tx.objectStore('limits').get(revisionKey(owner)))) || 0;
    if (revision === undefined) revision = currentRevision;
    return currentRevision === revision;
  }

  return {
    async load(): Promise<Array<{ draft: ImportDraft; files: File[] }>> {
      return readWrite(async (tx) => {
        if (!await current(tx)) return [];
        const budget = await getBudget(tx);
        await prune(tx, budget);
        tx.objectStore('limits').put(budget, budgetKey);
        const rows: DraftRow[] = await request(tx.objectStore('drafts').index('owner').getAll(owner));
        const filesStore = tx.objectStore('files');
        const loaded = await Promise.all(rows.map(async (row) => {
          const source: FileRow | undefined = await request(filesStore.get(row.key));
          const files = (source?.files ?? []).map(({ file, relativePath }) => {
            if (relativePath) Object.defineProperty(file, 'webkitRelativePath', { value: relativePath });
            return file;
          });
          return { draft: row.draft, files };
        }));
        return loaded.sort((a, b) => a.draft.id - b.draft.id);
      });
    },
    async save(draft: ImportDraft, files?: File[]): Promise<boolean> {
      return readWrite(async (tx) => {
        if (!await current(tx)) return false;
        const drafts = tx.objectStore('drafts');
        const key = draftKey(owner, draft.operationToken);
        const previous: DraftRow | undefined = await request(drafts.get(key));
        if (previous) {
          drafts.put({ ...previous, updatedAt: Date.now(), draft });
          return files === undefined || previous.bytes === files.reduce((size, file) => size + file.size, 0);
        }
        const budget = await getBudget(tx);
        if (budget.items >= MAX_DRAFT_ITEMS) return false;
        const size = files?.reduce((sum, file) => sum + file.size, 0) ?? 0;
        // If the source is too large, keep the small operation record for paid receipt recovery.
        const keepFiles = Boolean(files?.length && budget.bytes + size <= MAX_DRAFT_BYTES);
        drafts.put({ key, owner, updatedAt: Date.now(), bytes: keepFiles ? size : 0, draft } satisfies DraftRow);
        if (keepFiles) tx.objectStore('files').put({
          key,
          files: files!.map((file) => ({ file, relativePath: file.webkitRelativePath || '' })),
        } satisfies FileRow);
        budget.items += 1;
        if (keepFiles) budget.bytes += size;
        tx.objectStore('limits').put(budget, budgetKey);
        return keepFiles || !files;
      });
    },
    async remove(token: string): Promise<void> {
      await readWrite(async (tx) => {
        if (!await current(tx)) return;
        const row: DraftRow | undefined = await request(tx.objectStore('drafts').get(draftKey(owner, token)));
        if (!row) return;
        const budget = await getBudget(tx);
        removeRow(tx, row, budget);
        tx.objectStore('limits').put(budget, budgetKey);
      });
    },
  };
}
