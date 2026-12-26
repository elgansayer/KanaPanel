import fs from 'node:fs';
import path from 'node:path';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Readers may still have a replaced chapter open, or cached, for a while. */
export const REPLACED_PANEL_MAX_AGE_MS = 30 * DAY_MS;
const CROP_RE = /^page_\d+_[0-9a-z]+_p\d+\.webp$/;

const list = (dir: string) => fs.promises.readdir(dir).catch(() => [] as string[]);

async function isOlderThan(file: string, now: number): Promise<boolean> {
  const stat = await fs.promises.stat(file).catch(() => null);
  return stat !== null && now - stat.mtimeMs > REPLACED_PANEL_MAX_AGE_MS;
}

/** Deletes panel images that an earlier conversion of a chapter made and its data.json no longer uses. */
export async function pruneReplacedPanels(processedBase: string, now = Date.now()): Promise<number> {
  let removed = 0;
  for (const series of await list(processedBase)) {
    for (const chapter of await list(path.join(processedBase, series))) {
      const dir = path.join(processedBase, series, chapter);
      const crops = (await list(dir)).filter((name) => CROP_RE.test(name));
      if (crops.length === 0) continue;
      const data = await fs.promises.readFile(path.join(dir, 'data.json'), 'utf-8').catch(() => null);
      if (!data) continue;
      for (const name of crops) {
        if (data.includes(name) || !(await isOlderThan(path.join(dir, name), now))) continue;
        await fs.promises.rm(path.join(dir, name), { force: true });
        removed += 1;
      }
    }
  }
  return removed;
}

/**
 * Deletes panels cut by visitors who were not signed in, which was possible until December 2026.
 * No account refers to them. Cuts made by an account are marked `owned`; older account cuts used AI.
 * Cuts made since then are in a folder per user (see uploadStore.ts), which this does not touch.
 */
export async function pruneUnownedCuts(splitsBase: string, panelsBase: string, now = Date.now()): Promise<number> {
  let removed = 0;
  for (const name of await list(splitsBase)) {
    const id = /^([0-9a-f]{32})\.json$/.exec(name)?.[1];
    const file = path.join(splitsBase, name);
    if (!id || !(await isOlderThan(file, now))) continue;
    try {
      const cut = JSON.parse(await fs.promises.readFile(file, 'utf-8')) as { owned?: boolean; panelSplitMode?: string };
      if (cut.owned || (cut.panelSplitMode !== 'gutter' && cut.panelSplitMode !== 'none')) continue;
    } catch {
      continue;
    }
    await fs.promises.rm(path.join(panelsBase, id), { recursive: true, force: true });
    await fs.promises.rm(file, { force: true });
    removed += 1;
  }
  return removed;
}
