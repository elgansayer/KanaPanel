import type { SeriesEntry } from '../types/reader';
import { cleanIdentification, identifyExistingDuplicate, metadataFromSeries, type StoredComicIdentification } from './libraryIdentification';

export function forReplacementEdition(
  existing: SeriesEntry,
  incoming: StoredComicIdentification,
  updatedAt: number,
): StoredComicIdentification {
  const approved = identifyExistingDuplicate(existing, incoming);
  return {
    ...approved.identification,
    metadata: { ...metadataFromSeries(approved) },
    editionPreference: { previousSlug: existing.series_slug, preferred: true, updatedAt },
    // The earlier edition owns its own fingerprints. A search for its bytes still finds it.
    fingerprint: incoming.fingerprint,
    fingerprints: incoming.fingerprints,
    coverDataUrl: incoming.coverDataUrl ?? approved.identification?.coverDataUrl,
  };
}

export function changeEditionPreference(identification: StoredComicIdentification | undefined, preferred: boolean) {
  const current = cleanIdentification(identification);
  if (!current?.editionPreference || (!preferred && !current.editionPreference.preferred)) return current;
  return {
    ...current,
    editionPreference: {
      ...current.editionPreference,
      preferred,
      updatedAt: Math.max(Date.now(), current.editionPreference.updatedAt + 1),
    },
  };
}

interface ComicEditionGroup {
  active: SeriesEntry;
  earlier: SeriesEntry[];
}

function comparePreferredEditions(first: SeriesEntry, second: SeriesEntry) {
  return (second.identification!.editionPreference!.updatedAt - first.identification!.editionPreference!.updatedAt) ||
    first.series_slug.localeCompare(second.series_slug);
}

/** Keep older versions addressable by their original IDs, including all reader and OCR data. */
export function groupComicEditions(comics: readonly SeriesEntry[]) {
  const index = new Map(comics.map((comic) => [comic.series_slug, comic]));
  const roots = new Map<string, string>();
  const groups: ComicEditionGroup[] = [];
  const archived = new Set<string>();
  const byRoot = new Map<string, SeriesEntry[]>();

  for (const comic of comics) {
    if (!comic.identification?.editionPreference) continue;
    const visited = new Set<string>();
    let current = comic;
    while (current.identification?.editionPreference && !visited.has(current.series_slug)) {
      const previous = index.get(current.identification.editionPreference.previousSlug);
      if (!previous) break;
      visited.add(current.series_slug);
      const knownRoot = roots.get(previous.series_slug);
      current = knownRoot ? index.get(knownRoot)! : previous;
    }
    // A broken or circular link leaves every copy individually accessible.
    if (!visited.size || visited.has(current.series_slug)) continue;
    for (const slug of visited) roots.set(slug, current.series_slug);
    const editions = byRoot.get(current.series_slug) ?? [current];
    editions.push(comic);
    byRoot.set(current.series_slug, editions);
  }

  for (const editions of byRoot.values()) {
    const preferred = editions.filter((comic) => comic.identification?.editionPreference?.preferred).sort(comparePreferredEditions);
    const active = preferred[0] ?? editions[0];
    const earlier = editions.filter((comic) => comic !== active);
    for (const comic of earlier) archived.add(comic.series_slug);
    groups.push({ active, earlier });
  }
  return { groups, archived };
}
