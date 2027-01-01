import type { ComicFiles } from './profileComics';

export const importStagePrefix = '.import-v1-';
const cleanupPrefix = '.import-cleanup-';
const stageName = /^\.import-v1-[a-f0-9-]{36}$/i;
const cleanupName = /^\.import-cleanup-[a-f0-9-]{36}$/i;
const legacyName = /^\.import-[a-f0-9-]{36}$/i;
const committed = 'chapter-import-committed';
const activeStages = new WeakMap<ComicFiles, Set<string>>();

export function registerActiveImport(files: ComicFiles, stage: string): () => void {
  const stages = activeStages.get(files) ?? new Set<string>();
  stages.add(stage);
  activeStages.set(files, stages);
  return () => { stages.delete(stage); };
}


export interface ImportJournal {
  hadManifest: boolean;
  chapters: Array<{ id: string; hadOriginal: boolean }>;
}

class ImportRecoveryError extends Error {
  constructor() {
    super('The interrupted import could not be recovered.');
  }
}

async function writeMarker(files: ComicFiles, filename: string, content: string): Promise<void> {
  await files.write(filename + '.new', content);
  await files.move(filename + '.new', filename);
}

export function writeImportJournal(files: ComicFiles, stage: string, journal: ImportJournal): Promise<void> {
  return writeMarker(files, stage + '/journal.json', JSON.stringify(journal));
}

export function markImportCommitted(files: ComicFiles, stage: string): Promise<void> {
  return writeMarker(files, stage + '/committed', committed);
}

async function cleanImportStage(files: ComicFiles, stage: string): Promise<void> {
  // Changing the directory name first means an interrupted cleanup cannot become a rollback.
  const cleanup = stage.replace('/' + importStagePrefix, '/' + cleanupPrefix);
  await files.move(stage, cleanup);
  await files.removeFolder(cleanup).catch(() => {});
}

function parseJournal(text: string): ImportJournal {
  const journal = JSON.parse(text) as ImportJournal | null;
  if (!journal || typeof journal.hadManifest !== 'boolean' || !Array.isArray(journal.chapters) ||
      !journal.chapters.length || journal.chapters.some((chapter) =>
        !chapter || typeof chapter.id !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(chapter.id) ||
        typeof chapter.hadOriginal !== 'boolean'
      ) || new Set(journal.chapters.map(({ id }) => id)).size !== journal.chapters.length) throw new ImportRecoveryError();
  return journal;
}

async function park(files: ComicFiles, live: string, parked: string): Promise<void> {
  if (!(await files.exists(live))) return;
  if (await files.exists(parked)) throw new ImportRecoveryError();
  await files.move(live, parked);
}

export async function recoverImportStage(files: ComicFiles, folder: string, stage: string): Promise<void> {
  if (!(await files.exists(stage))) return;
  const marker = stage + '/committed';
  if (await files.exists(marker) && await files.read(marker) === committed) {
    await cleanImportStage(files, stage);
    return;
  }
  const journalPath = stage + '/journal.json';
  if (!(await files.exists(journalPath))) {
    // The publisher does not touch live data until the completed journal is in place.
    await cleanImportStage(files, stage);
    return;
  }
  const journal = parseJournal(await files.read(journalPath));

  for (let index = journal.chapters.length - 1; index >= 0; index -= 1) {
    const { id, hadOriginal } = journal.chapters[index];
    const destination = folder + '/' + id;
    const backup = stage + '/previous-' + index;
    const parked = stage + '/discarded-' + index;
    if (await files.exists(backup)) {
      await park(files, destination, parked);
      await files.move(backup, destination);
    } else if (!hadOriginal) {
      await park(files, destination, parked);
    } else if (!(await files.exists(destination))) {
      throw new ImportRecoveryError();
    }
  }

  const destination = folder + '/manifest.json';
  const backup = stage + '/previous-manifest.json';
  const parked = stage + '/discarded-manifest.json';
  if (journal.hadManifest) {
    if (await files.exists(backup)) {
      const old = await files.read(backup);
      if (!(await files.exists(destination)) || await files.read(destination) !== old) {
        await park(files, destination, parked);
        await files.move(backup, destination);
      }
    } else if (!(await files.exists(destination))) {
      throw new ImportRecoveryError();
    }
  } else {
    await park(files, destination, parked);
  }
  await cleanImportStage(files, stage);
}

export async function recoverComicImports(
  files: ComicFiles, folder: string,
  listing?: Awaited<ReturnType<ComicFiles['list']>>,
): Promise<boolean> {
  if (!listing && !(await files.exists(folder))) return false;
  let recovered = false;
  for (const entry of listing ?? await files.list(folder)) {
    if (!entry.isFolder) continue;
    if (stageName.test(entry.name)) {
      const stage = folder + '/' + entry.name;
      if (activeStages.get(files)?.has(stage)) throw new ImportRecoveryError();
      await recoverImportStage(files, folder, stage);
      recovered = true;
    } else if (cleanupName.test(entry.name)) {
      await files.removeFolder(folder + '/' + entry.name).catch(() => {});
      recovered = true;
    } else if (legacyName.test(entry.name)) {
      // Older staging did not record its chapter mapping. Leave any backup where it can be recovered.
      const oldStage = folder + '/' + entry.name;
      if ((await files.list(oldStage)).some(({ name }) => name.startsWith('previous-'))) throw new ImportRecoveryError();
    }
  }
  return recovered;
}
