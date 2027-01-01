import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n/messages';
import { identifyComic, type LibraryIdentificationEntry, type StoredComicIdentification } from '../utils/identification';
import { openComicZip } from '../utils/identificationZip';
import { splitComicSelection, type DuplicateDecision, type ImportSource } from '../utils/importQueue';

type ImportState = 'queued' | 'identifying' | 'ready' | 'saving' | 'saved' | 'skipped' | 'failed';
export interface ImportItem extends ImportSource {
  id: number;
  uploadSlug: string;
  operationToken: string;
  state: ImportState;
  selected: boolean;
  details?: StoredComicIdentification;
  suggested?: StoredComicIdentification;
  ai: boolean;
  duplicate?: DuplicateDecision;
  error?: string;
  progress?: { done: number; total: number };
  chapterCount?: number;
  undo?: () => Promise<void>;
  resultNote?: string;
}

type SaveItem = (item: ImportItem, operation: {
  signal: AbortSignal;
  progress: (done: number, total: number) => void;
}) => Promise<void>;

export function coverDataUrl(cover: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(cover);
  });
}

export function useImportQueue(library: readonly LibraryIdentificationEntry[] = []) {
  const [items, setItems] = useState<ImportItem[]>([]);
  const [activeId, setActiveId] = useState<number>();
  const [paused, setPaused] = useState(false);
  const [saving, setSaving] = useState(false);
  const current = useRef(items);
  const available = useRef(library);
  available.current = library;
  const pausedRef = useRef(false);
  const nextId = useRef(0);
  const identifying = useRef<AbortController | null>(null);
  const writes = useRef<{ controller: AbortController; pending: number[]; save: SaveItem } | null>(null);

  function update(change: (previous: ImportItem[]) => ImportItem[]) {
    current.current = change(current.current);
    setItems(current.current);
  }

  function patch(id: number, change: Partial<ImportItem> | ((item: ImportItem) => Partial<ImportItem>)) {
    update((prev) => prev.map((item) => item.id === id ? { ...item, ...(typeof change === 'function' ? change(item) : change) } : item));
  }

  async function identifyNext() {
    if (pausedRef.current || identifying.current || writes.current) return;
    const item = current.current.find((entry) => entry.state === 'queued');
    if (!item) return;
    const controller = new AbortController();
    identifying.current = controller;
    patch(item.id, { state: 'identifying', error: undefined });
    try {
      let archiveIndex: Awaited<ReturnType<typeof openComicZip>> | undefined;
      let chapterCount: number | undefined;
      if (item.kind === 'archive') {
        archiveIndex = await openComicZip(item.files[0], controller.signal).catch(() => {
          throw new Error(t('This file is not a readable .zip file.'));
        });
        chapterCount = archiveIndex.entries.filter(({ name }) => /(?:^|\/)data\.json$/i.test(name)).length || 1;
      }
      const { cover, ...details } = await identifyComic(item.files, {
        signal: controller.signal, folder: item.folder, library: available.current, archiveIndex,
      });
      if (!details.metadata.title?.trim()) {
        details.metadata.title = item.name.replace(/\.(?:kanapanel\.)?[a-z0-9]+$/i, '').trim() || item.name;
        details.provenance.title = { source: item.folder ? 'folder' : 'filename', confidence: 0.35 };
      }
      if (cover) details.coverDataUrl = await coverDataUrl(cover).catch(() => undefined);
      if (!controller.signal.aborted) patch(item.id, { state: 'ready', details, suggested: details, chapterCount });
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
    const item = current.current.find((candidate) => candidate.id === id && candidate.state === 'ready');
    if (!item) return writeNext();
    patch(id, { state: 'saving', error: undefined, progress: undefined });
    try {
      await run.save(item, {
        signal: run.controller.signal,
        progress: (done, total) => {
          if (writes.current === run && !run.controller.signal.aborted) patch(id, { progress: { done, total } });
        },
      });
      if (writes.current === run) patch(id, { state: 'saved', selected: false, files: [], progress: undefined });
    } catch (error) {
      if (writes.current !== run) return;
      patch(id, run.controller.signal.aborted
        ? { state: 'skipped', selected: false, files: [] }
        : {
            state: 'failed',
            error: error instanceof Error ? error.message : t('The comic could not be added.'),
          });
    } finally {
      if (writes.current === run) void writeNext();
    }
  }

  function save(ids: number[], operation: SaveItem) {
    if (!ids.length || writes.current || pausedRef.current || identifying.current) return;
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
    const inProgress = current.current.some((item) => item.state === 'saving');
    identifying.current?.abort();
    writes.current?.controller.abort();
    if (!inProgress) {
      writes.current = null;
      setSaving(false);
    }
    pausedRef.current = false;
    setPaused(false);
    update((prev) => prev.map((item) =>
      item.state === 'saved' || item.state === 'saving' || item.state === 'skipped'
        ? item : { ...item, state: 'skipped', selected: false, files: [] }));
  }

  useEffect(() => () => {
    identifying.current?.abort();
    identifying.current = null;
    writes.current?.controller.abort();
    writes.current = null;
  }, []);

  return {
    items, activeId, setActiveId, add, patch, save, pause, resume, cancel, paused, saving,
    selectAll: (selected: boolean) => update((prev) => prev.map((item) =>
      item.state === 'ready' || item.state === 'queued' || item.state === 'identifying' ? { ...item, selected } : item)),
    skip: (id: number) => patch(id, { selected: false, state: 'skipped', files: [] }),
    retry: (id: number) => {
      patch(id, (item) => ({ state: item.details ? 'ready' : 'queued', error: undefined, selected: true }));
      void identifyNext();
    },
  };
}

export type ImportQueue = ReturnType<typeof useImportQueue>;
