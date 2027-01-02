import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n/messages';
import { identifyComic, type LibraryIdentificationEntry } from '../utils/identification';
import { openComicZip } from '../utils/identificationZip';
import { hasInvalidPublication, publicationFromDraft } from '../utils/identificationEdits';
import { declaredImportSlug } from '../utils/prepareComicImport';
import { createImportDraftStore, type ImportDraft } from '../utils/importDrafts';
import type { UploadReceiptKind } from '../utils/uploadReceipt';
import { editImportMetadata, splitComicSelection, type ImportSource } from '../utils/importQueue';
import { yieldToMainThread } from '../utils/importYield';

export interface ImportItem extends ImportSource, ImportDraft {
  /** An archive that already contains data.json or .mokuro annotations needs no text recognition. */
  processedArchive?: boolean;
  restored?: boolean;
  sourceMissing?: boolean;
  progress?: { done: number; total: number };
  undo?: () => Promise<void>;
  resultNote?: string;
}

type SaveItem = (item: ImportItem, operation: {
  signal: AbortSignal;
  progress: (done: number, total: number) => void;
  complete: (options?: { remove?: boolean }) => Promise<void>;
}) => Promise<void | 'review'>;

export function coverDataUrl(cover: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(cover);
  });
}

function asDraft(item: ImportItem): ImportDraft {
  const {
    files: _files, undo: _undo, progress: _progress, resultNote: _resultNote,
    restored: _restored, sourceMissing: _sourceMissing, ...draft
  } = item;
  return {
    ...draft,
    error: draft.error?.slice(0, 500),
    suggested: draft.suggested ? { ...draft.suggested, coverDataUrl: undefined } : undefined,
  };
}

export function useImportQueue(library: readonly LibraryIdentificationEntry[] = [], owner?: string) {
  const [items, setItems] = useState<ImportItem[]>([]);
  const [activeId, setActiveId] = useState<number>();
  const [paused, setPaused] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(Boolean(owner));
  const hydrating = useRef(Boolean(owner));
  const picksDuringLoad = useRef<File[][]>([]);
  const [resumed, setResumed] = useState(0);
  const [storageLimited, setStorageLimited] = useState(false);
  const draftStore = useRef<ReturnType<typeof createImportDraftStore> | null>(null);
  const durableWrites = useRef<Promise<void>>(Promise.resolve());
  const mounted = useRef(false);
  const current = useRef(items);
  const available = useRef(library);
  available.current = library;
  const pausedRef = useRef(false);
  const nextId = useRef(0);
  const identifying = useRef<AbortController | null>(null);
  const writes = useRef<{ controller: AbortController; pending: number[]; save: SaveItem } | null>(null);

  function persist(item: ImportItem, files?: File[]) {
    const store = draftStore.current;
    if (!store) return Promise.resolve();
    const completed = item.state === 'saved' || item.state === 'skipped';
    const write = async () => {
      if (completed) await store.remove(item.operationToken);
      else {
        const saved = await store.save(asDraft(item), files);
        if (!saved && mounted.current) setStorageLimited(true);
      }
    };
    durableWrites.current = durableWrites.current.then(write, write).catch(() => {
      if (mounted.current) setStorageLimited(true);
    });
    return durableWrites.current;
  }

  function update(change: (previous: ImportItem[]) => ImportItem[], persistent = true) {
    const before = current.current;
    const next = change(before);
    if (persistent) {
      const old = new Map(before.map((item) => [item.id, item]));
      for (const item of next) {
        if (old.get(item.id) === item || item.kind === 'unsupported') continue;
        void persist(item, old.has(item.id) ? undefined : item.files);
      }
    }
    current.current = next;
    if (mounted.current) setItems(next);
  }

  function patch(id: number, change: Partial<ImportItem> | ((item: ImportItem) => Partial<ImportItem>), persistent = true) {
    update((prev) => prev.map((item) => {
      if (item.id !== id) return item;
      const updated = { ...item, ...(typeof change === 'function' ? change(item) : change) };
      if (updated.attempted?.includes('ai')) updated.ai = true;
      return updated;
    }), persistent);
  }

  async function markAttempt(id: number, kind: UploadReceiptKind, active: boolean) {
    patch(id, (item) => ({
      attempted: active ? [...new Set([...(item.attempted ?? []), kind])] : item.attempted?.filter((mode) => mode !== kind),
      restored: active ? item.restored : false,
    }));
    await durableWrites.current;
  }

  async function identifyNext() {
    if (!mounted.current || pausedRef.current || identifying.current || writes.current) return;
    const item = current.current.find((entry) => entry.state === 'queued');
    if (!item) return;
    const controller = new AbortController();
    identifying.current = controller;
    patch(item.id, { state: 'identifying', error: undefined });
    try {
      let archiveIndex: Awaited<ReturnType<typeof openComicZip>> | undefined;
      let chapterCount: number | undefined;
      let processedArchive = false;
      if (item.kind === 'archive') {
        archiveIndex = await openComicZip(item.files[0], controller.signal).catch(() => {
          throw new Error(t('This file is not a readable .zip file.'));
        });
        chapterCount = archiveIndex.entries.filter(({ name }) => /(?:^|\/)data\.json$/i.test(name)).length || 1;
        processedArchive = archiveIndex.entries.some(({ name }) => /(?:^|\/)data\.json$/i.test(name) || /\.mokuro$/i.test(name))
          || item.files.some((file) => /\.mokuro$/i.test(file.name));
      }
      const { cover, ...details } = await identifyComic(item.files, {
        signal: controller.signal, folder: item.folder, library: available.current, archiveIndex,
      });
      const declaredSlug = await declaredImportSlug(item, archiveIndex);
      if (!details.metadata.title?.trim()) {
        details.metadata.title = item.name.replace(/\.(?:kanapanel\.)?[a-z0-9]+$/i, '').trim() || item.name;
        details.provenance.title = { source: item.folder ? 'folder' : 'filename', confidence: 0.35 };
      }
      if (cover) details.coverDataUrl = await coverDataUrl(cover).catch(() => undefined);
      if (!controller.signal.aborted) patch(item.id, {
        state: 'ready', details, suggested: details, chapterCount, declaredSlug,
        ...(item.kind === 'archive' ? { processedArchive } : {}),
      });
    } catch (error) {
      if (!controller.signal.aborted) {
        patch(item.id, {
          state: 'failed',
          error: error instanceof Error ? error.message : t('The comic file could not be opened.'),
        });
      }
    } finally {
      if (identifying.current === controller) {
        identifying.current = null;
        void identifyNext();
      }
    }
  }

  function add(list: ArrayLike<File>): ImportItem[] {
    if (!mounted.current) return [];
    if (hydrating.current) {
      picksDuringLoad.current.push(Array.from(list));
      return [];
    }
    const sources = splitComicSelection(list);
    const next = sources.map((source): ImportItem => ({
      ...source,
      id: ++nextId.current,
      uploadSlug: `import-${crypto.randomUUID().replaceAll('-', '')}`,
      operationToken: crypto.randomUUID().replaceAll('-', ''),
      ai: false,
      selected: source.kind !== 'unsupported',
      state: source.kind === 'unsupported' ? 'failed' : 'queued',
      error: source.kind === 'unsupported' ? t('KanaPanel cannot open this kind of file.') : undefined,
    }));
    if (!next.length) return next;
    update((prev) => [...prev.filter((item) => item.state !== 'saved' && item.state !== 'skipped'), ...next]);
    setActiveId(next[0].id);
    void identifyNext();
    return next;
  }

  async function writeNext() {
    const run = writes.current;
    if (!run || pausedRef.current) return;
    const id = run.pending.shift();
    if (id === undefined || run.controller.signal.aborted) {
      writes.current = null;
      setSaving(false);
      void identifyNext();
      return;
    }
    const queued = current.current.find((candidate) => candidate.id === id && candidate.state === 'ready');
    if (!queued || hasInvalidPublication(queued.publicationDraft)) return writeNext();
    const publication = publicationFromDraft(queued.publicationDraft);
    let details = queued.details;
    if (details && 'publicationYear' in publication) details = editImportMetadata(details, 'publicationYear', publication.publicationYear);
    if (details && 'publicationDate' in publication) details = editImportMetadata(details, 'publicationDate', publication.publicationDate);
    const item = { ...queued, details, publicationDraft: undefined };
    patch(id, { details, publicationDraft: undefined, state: 'saving', error: undefined, progress: undefined });
    let completion: Promise<void> | undefined;
    const complete = (options?: { remove?: boolean }) => {
      if (!completion) {
        if (writes.current === run && !options?.remove) {
          patch(id, { state: 'saved', selected: false, files: [], progress: undefined });
          completion = durableWrites.current;
        } else {
          if (writes.current === run) {
            update((previous) => previous.filter((entry) => entry.id !== id), false);
            setActiveId((selected) => selected === id ? current.current.find((entry) => entry.state === 'ready')?.id : selected);
          }
          completion = persist({ ...item, state: 'saved' });
        }
      }
      return completion;
    };
    try {
      const result = await run.save(item, {
        signal: run.controller.signal,
        complete,
        progress: (done, total) => {
          if (writes.current === run && !run.controller.signal.aborted) patch(id, { progress: { done, total } }, false);
        },
      });
      if (result === 'review') {
        if (writes.current === run) patch(id, { state: 'ready' });
        return;
      }
      await complete();
    } catch (error) {
      if (writes.current !== run || completion) return;
      patch(id, (entry) => run.controller.signal.aborted
        ? { state: 'skipped', selected: false, files: [] }
        : {
            state: 'failed',
            error: entry.sourceMissing && !entry.attempted?.length
              ? t('Choose the original files again to add this comic.')
              : error instanceof Error ? error.message : t('The comic could not be added.'),
          });
    } finally {
      if (writes.current === run) {
        if (run.pending.length > 0 && !pausedRef.current && !run.controller.signal.aborted) {
          await yieldToMainThread();
        }
        if (writes.current === run && !pausedRef.current) void writeNext();
      }
    }
  }

  function save(ids: number[], operation: SaveItem) {
    if (!ids.length || loading || writes.current || pausedRef.current || identifying.current) return;
    const requested = new Set(ids);
    const invalid = current.current.find((item) => requested.has(item.id) && hasInvalidPublication(item.publicationDraft));
    if (invalid) {
      setActiveId(invalid.id);
      return;
    }
    writes.current = { controller: new AbortController(), pending: [...ids], save: operation };
    setSaving(true);
    void writeNext();
  }

  function pause() {
    pausedRef.current = true;
    setPaused(true);
    if (identifying.current) {
      identifying.current.abort();
      update((prev) => prev.map((item) => item.state === 'identifying' ? { ...item, state: 'queued' } : item));
    }
  }

  function resume() {
    if (!pausedRef.current) return;
    pausedRef.current = false;
    setPaused(false);
    if (!current.current.some((item) => item.state === 'saving')) void writeNext();
    void identifyNext();
  }

  function cancel() {
    const inProgress = current.current.find((item) => item.state === 'saving');
    identifying.current?.abort();
    if (writes.current) {
      writes.current.pending = [];
      if (!inProgress?.ai && !inProgress?.attempted?.includes('ai')) writes.current.controller.abort();
    }
    if (!inProgress) {
      writes.current = null;
      setSaving(false);
    }
    pausedRef.current = false;
    setPaused(false);
    update((prev) => prev.map((item) => {
      if (item.state === 'saved' || item.state === 'saving' || item.state === 'skipped') return item;
      if (item.attempted?.includes('ai')) return { ...item, ai: true, state: 'failed', selected: false };
      return { ...item, state: 'skipped', selected: false, files: [] };
    }));
  }

  useEffect(() => {
    mounted.current = true;
    let live = true;
    hydrating.current = Boolean(owner);
    draftStore.current = owner ? createImportDraftStore(owner) : null;
    if (draftStore.current) {
      void draftStore.current.load().then((saved) => {
        if (!live) return;
        const restored: ImportItem[] = saved.map(({ draft, files }) => {
          const sourceMissing = files.length === 0;
          const canReplay = Boolean(draft.attempted?.length);
          const interrupted = draft.state === 'saving';
          const failed = interrupted || draft.state === 'failed' || sourceMissing;
          return {
            ...draft,
            ai: draft.ai || Boolean(draft.attempted?.includes('ai')),
            id: ++nextId.current,
            files,
            restored: true,
            sourceMissing,
            // Replacing an existing comic needs a new confirmation after reopening.
            duplicate: draft.duplicate?.kind === 'replace' ? undefined : draft.duplicate,
            state: failed ? 'failed' : draft.details ? 'ready' : 'queued',
            error: sourceMissing && !canReplay ? t('Choose the original files again to add this comic.')
              : interrupted ? t('This import was interrupted. Choose Retry to check for the result.')
              : draft.error,
          };
        });
        if (restored.length) {
          update(() => restored, false);
          setActiveId(restored[0].id);
          setResumed(restored.length);
          const queued = restored.some((item) => item.state === 'queued');
          pausedRef.current = queued;
          setPaused(queued);
        }
      }).catch(() => { if (live) setStorageLimited(true); })
        .finally(() => {
          if (!live) return;
          hydrating.current = false;
          setLoading(false);
          for (const picked of picksDuringLoad.current.splice(0)) add(picked);
        });
    } else {
      hydrating.current = false;
      setLoading(false);
    }
    return () => {
      live = false;
      mounted.current = false;
      picksDuringLoad.current = [];
      identifying.current?.abort();
      identifying.current = null;
      writes.current?.controller.abort();
      writes.current = null;
    };
  }, [owner]);

  return {
    items, activeId, setActiveId, add, patch, save, pause, resume, cancel, paused, saving, loading, resumed, storageLimited, markAttempt,
    flush: () => durableWrites.current,
    selectAll: (selected: boolean) => update((prev) => prev.map((item) =>
      item.state === 'ready' || item.state === 'queued' || item.state === 'identifying' ? { ...item, selected } : item)),
    skip: (id: number) => patch(id, (item) => item.attempted?.includes('ai')
      ? {} : { selected: false, state: 'skipped', files: [] }),
    retry: (id: number) => {
      patch(id, (item) => item.sourceMissing && !item.attempted?.length ? {} :
        { state: item.details ? 'ready' : 'queued', error: undefined, selected: true });
      void identifyNext();
    },
  };
}

export type ImportQueue = ReturnType<typeof useImportQueue>;
