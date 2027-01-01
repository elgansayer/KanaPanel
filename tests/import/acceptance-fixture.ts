import { Directory, Filesystem } from '@capacitor/filesystem';
import { findDeviceComics } from '../../src/native/comicStore';
import { createImportDraftStore, clearImportDrafts, MAX_DRAFT_ITEMS, type ImportDraft } from '../../src/utils/importDrafts';
import { conversionFiles } from '../../src/utils/prepareComicImport';
import { GUEST_PROFILE_ID } from '../../src/utils/profileStorage';

export async function inspectPickerDrafts() {
  const drafts = await createImportDraftStore(GUEST_PROFILE_ID).load();
  return drafts.map(({ draft, files }) => ({
    name: draft.name,
    details: draft.details,
    sources: files.map(({ name }) => name),
    conversionInputs: conversionFiles({ ...draft, files }).map(({ name }) => name),
  }));
}

export async function inspectSavedComics() {
  const { series, manifests } = await findDeviceComics(GUEST_PROFILE_ID);
  async function filesUnder(path: string): Promise<string[]> {
    const found = await Filesystem.readdir({ directory: Directory.Data, path });
    const paths = await Promise.all(found.files.map(({ name, type }) => {
      const child = path + '/' + name;
      return type === 'directory' ? filesUnder(child) : [child];
    }));
    return paths.flat();
  }
  const files = (await filesUnder(`comics/${GUEST_PROFILE_ID}`)).sort();
  return {
    comics: series.map((entry) => ({
      title: entry.english_title,
      author: entry.original_author,
      details: entry.identification,
      cover: manifests.get(entry.series_slug)?.cover_image_url,
    })),
    files,
  };
}

export async function exerciseDraftCountLimit() {
  const owner = 'import-count-test';
  const store = createImportDraftStore(owner);
  const create = (id: number) => ({
    id,
    name: `Comic ${id}`,
    kind: 'pages' as const,
    uploadSlug: `import-test-count-${id}`,
    operationToken: id.toString(16).padStart(32, '0'),
    state: 'ready' as const,
    ai: false,
    selected: true,
  });
  const paid: ImportDraft = { ...create(0), state: 'saving', ai: true, attempted: ['ai'] };
  const file = new File(['test page'], 'example.webp', { type: 'image/webp' });
  try {
    await store.load();
    const accepted = [await store.save(paid, [file])];
    for (let id = 1; id < MAX_DRAFT_ITEMS; id++) accepted.push(await store.save(create(id), [file]));
    const overflow = await store.save(create(MAX_DRAFT_ITEMS), [file]);
    const restored = await createImportDraftStore(owner).load();
    const original = restored.find(({ draft }) => draft.operationToken === paid.operationToken);
    return {
      count: restored.length,
      allAccepted: accepted.every(Boolean),
      overflow,
      attempted: original?.draft.attempted,
      originalFile: await original?.files[0]?.text(),
    };
  } finally {
    await clearImportDrafts(owner);
  }
}
