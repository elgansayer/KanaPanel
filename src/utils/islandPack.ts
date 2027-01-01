/**
 * Island packs (Island Pack v1) and the Anki import file they turn into.
 * Spec: https://github.com/elgansayer/shima-sanpo/tree/main/spec/island-pack
 *
 * The Anki output must match the spec byte for byte, so the same line exported from KanaPanel,
 * Shima Sanpo or the Renshuu Islands website lands on the same Anki note.
 */
import type { LanguageIslandItem } from '../types/reader';
import { makeFirestoreSafeId } from './gigaviewer';
import { WIKTIONARY_LICENSE, wiktionaryEntryUrl } from './dictionary';
import { ENGLISH, inLatinLetters, JAPANESE } from './languages';
import { t } from '../i18n/messages';

export const KANAPANEL_APP = Object.freeze({ id: 'kanapanel', name: 'KanaPanel' });

export interface PackToken {
  kana: string;
  surface?: string;
  romaji?: string;
  gloss?: string;
  pos?: string;
}

export interface PackItem {
  id: string;
  kind: 'sentence' | 'word';
  kana: string;
  text?: string;
  romaji?: string;
  translation: Record<string, string>;
  tokens?: PackToken[];
  note?: string;
  level?: string;
  tags?: string[];
  context?: { work?: string; section?: string; location?: string; url?: string };
  origin?: { app: string; id: string };
  addedAt?: string;
  extra?: Record<string, unknown>;
}

export interface PackIsland {
  id: string;
  name: string;
  kana?: string;
  description?: string;
  level?: string;
  items: PackItem[];
  extra?: Record<string, unknown>;
}

export interface IslandPack {
  format: 'island-pack';
  version: 1;
  language: string;
  app: { id: string; name: string };
  exportedAt?: string;
  islands: PackIsland[];
}

interface StudyPackForm {
  tag: string;
  system: string;
  text: string;
  latin?: true;
}

interface StudyPackItem extends Omit<PackItem, 'kana' | 'romaji' | 'tokens'> {
  text: string;
  forms?: Record<string, StudyPackForm>;
}

export interface StudyIslandPack extends Omit<IslandPack, 'version' | 'islands'> {
  version: 2;
  islands: (Omit<PackIsland, 'items'> & { items: StudyPackItem[] })[];
}

const ID = /^[A-Za-z0-9_-]{1,128}$/;
const MAX_ISLANDS = 300;
const MAX_ITEMS = 5000;
const MAX_STUDY_PACK_BYTES = 24 * 1024 * 1024;
/** Island for lines saved without a series. */
export const SAVED_ISLAND = Object.freeze({ id: 'saved', name: 'Saved lines' });

/** Stable island id for a series title: the same title always gives the same id. */
export function seriesIslandId(seriesTitle: string): string {
  return seriesTitle.trim() ? makeFirestoreSafeId('series', seriesTitle) : SAVED_ISLAND.id;
}

function packItemId(item: LanguageIslandItem): string {
  return ID.test(item.id) ? item.id : makeFirestoreSafeId(item.kind, item.kana);
}

function packItem(item: LanguageIslandItem): PackItem {
  // Built field by field so the file lists fields in the spec's order.
  const out = {
    id: packItemId(item),
    kind: item.kind,
    kana: item.kana.trim(),
  } as PackItem;
  if (item.originalJp.trim()) out.text = item.originalJp.trim();
  if (item.romaji.trim()) out.romaji = item.romaji.trim();
  out.translation = { [item.translationLang || ENGLISH]: item.translation.trim() };
  if (item.dictionary) {
    const { edition, snapshot, words } = item.dictionary;
    const sources = words.map((word) => wiktionaryEntryUrl(word, edition));
    out.note = `Adapted from Wiktionary (${snapshot}). ${sources.join(' ')} CC BY-SA 4.0 ${WIKTIONARY_LICENSE}`;
  }
  const context: NonNullable<PackItem['context']> = {};
  if (item.seriesTitle.trim()) context.work = item.seriesTitle.trim();
  if (item.chapterTitle.trim()) context.section = item.chapterTitle.trim();
  const place = [
    typeof item.sourcePageNumber === 'number' ? `page ${item.sourcePageNumber}` : '',
    item.sourcePanelId ? `panel ${item.sourcePanelId}` : '',
    typeof item.sourceBubbleIndex === 'number' ? `bubble ${item.sourceBubbleIndex}` : '',
  ].filter(Boolean);
  if (place.length) context.location = place.join(' · ');
  if (Object.keys(context).length) out.context = context;
  const saved = new Date(item.savedAt);
  if (Number.isFinite(item.savedAt) && !Number.isNaN(saved.getTime())) out.addedAt = saved.toISOString();
  return out;
}

function orderedIslandItems(items: LanguageIslandItem[]): LanguageIslandItem[] {
  return [...items].filter((item) => item.kana.trim())
    .sort((a, b) => a.savedAt - b.savedAt || a.id.localeCompare(b.id));
}

/**
 * One island per series, in the order the series were first saved; lines oldest first.
 * Lines without a series go to the "Saved lines" island. Throws if the pack would break the
 * spec's limits (300 islands, 5,000 lines per island). A pack has one language, so the items must too.
 */
export function toIslandPack(items: LanguageIslandItem[], exportedAt?: string, language: string = JAPANESE): IslandPack {
  const ordered = orderedIslandItems(items);
  const islands = new Map<string, PackIsland>();
  const seen = new Map<string, Set<string>>();
  for (const item of ordered) {
    const series = item.seriesTitle.trim();
    const id = seriesIslandId(series);
    let island = islands.get(id);
    if (!island) {
      island = { id, name: series ? series.slice(0, 200) : SAVED_ISLAND.name, items: [] };
      islands.set(id, island);
      seen.set(id, new Set());
    }
    const next = packItem(item);
    const ids = seen.get(id)!;
    if (ids.has(next.id)) continue;
    ids.add(next.id);
    island.items.push(next);
  }
  const list = [...islands.values()];
  if (list.length > MAX_ISLANDS) {
    throw new Error(t('An island pack holds at most {limit} series. You have {count}.', { limit: MAX_ISLANDS, count: list.length }));
  }
  const big = list.find((island) => island.items.length > MAX_ITEMS);
  if (big) throw new Error(t('An island pack holds at most {limit} lines for each series. {name} has {count}.', { limit: MAX_ITEMS, name: big.name, count: big.items.length }));
  return {
    format: 'island-pack',
    version: 1,
    language,
    app: { ...KANAPANEL_APP },
    ...(exportedAt ? { exportedAt } : {}),
    islands: list,
  };
}

/** One pack for each language that words were saved in, Japanese first. */
export function toIslandPacks(items: LanguageIslandItem[], exportedAt?: string): IslandPack[] {
  const languages = [...new Set(items.map((item) => item.lang || JAPANESE))].sort((a, b) =>
    a === JAPANESE ? -1 : b === JAPANESE ? 1 : a.localeCompare(b)
  );
  return languages.map((language) =>
    toIslandPack(items.filter((item) => (item.lang || JAPANESE) === language), exportedAt, language)
  );
}

/** Optional v2 export for modern study readers. The original writing must be available. */
export function toStudyIslandPacks(items: LanguageIslandItem[], exportedAt?: string): StudyIslandPack[] {
  if (items.some((item) => item.originalUnavailable || !item.originalJp.trim() || !item.kana.trim())) {
    throw new Error(t('The export could not be made.'));
  }
  const sourceKey = (language: string, island: string, id: string) => JSON.stringify([language, island, id]);
  const sources = new Map<string, LanguageIslandItem>();
  for (const item of orderedIslandItems(items)) {
    const key = sourceKey(item.lang || JAPANESE, seriesIslandId(item.seriesTitle), packItemId(item));
    // Legacy packs keep the oldest matching item. Refuse an ambiguous v2 identity
    // so a caller cannot silently discard a differently authored original or reading.
    if (sources.has(key)) throw new Error(t('The export could not be made.'));
    sources.set(key, item);
  }
  return toIslandPacks(items, exportedAt).map((pack) => ({
    ...pack,
    version: 2,
    islands: pack.islands.map((island) => ({
      ...island,
      items: island.items.map(({ kana: _kana, romaji: _romaji, ...item }) => {
        const source = sources.get(sourceKey(pack.language, island.id, item.id));
        if (!source?.originalJp.trim()) throw new Error(t('The export could not be made.'));
        const forms: Record<string, StudyPackForm> = {};
        if (source.romaji.trim()) {
          forms.latin = { tag: inLatinLetters(pack.language), system: 'Romanization', text: source.romaji, latin: true };
        }
        if (pack.language === JAPANESE || source.kana !== source.originalJp) {
          forms[pack.language === JAPANESE ? 'kana' : 'spaced'] = {
            tag: pack.language,
            system: pack.language === JAPANESE ? 'Kana' : 'Word spacing',
            text: source.kana,
          };
        }
        const translation = source.translation.trim() ? { [source.translationLang || ENGLISH]: source.translation } : {};
        const context = { ...item.context };
        if (source.seriesTitle.trim()) context.work = source.seriesTitle;
        if (source.chapterTitle.trim()) context.section = source.chapterTitle;
        return {
          ...item,
          text: source.originalJp,
          translation,
          ...(Object.keys(context).length && { context }),
          ...(Object.keys(forms).length && { forms }),
        };
      }),
    })),
  }));
}

/** The pack as a file: 2-space JSON, no byte order mark, ending with a newline. */
export function stringifyIslandPack(pack: IslandPack | StudyIslandPack): string {
  const content = JSON.stringify(pack, null, 2) + '\n';
  if (pack.version === 2 && new TextEncoder().encode(content).length > MAX_STUDY_PACK_BYTES) {
    throw new Error(t('The export could not be made.'));
  }
  return content;
}

// Anki text import, exactly as in the spec's "Anki export" section.
// Unicode White_Space, spelled out so every implementation agrees.
const SPACE = /[\t\n\u000B\f\r \u0085\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]+/gu;
const trimSpaces = (v: string) => v.replace(/^ +| +$/g, '');
const esc = (v: string) =>
  v
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\r\n|\r|\n/g, '<br>')
    .replace(/\t/g, ' ');
const clean = (v: string) => trimSpaces(v.replace(/"/g, "'").replace(SPACE, ' ').replace(/:{2,}/g, ':'));
const tag = (v: string) => v.replace(SPACE, '_').replace(/"/g, '');
const bare = (v: string) => v.replace(SPACE, '');

/** Anki 2.1.54+ text import file (File > Import): one Basic note per line, each GUID once. */
export function toAnki(...packs: IslandPack[]): string {
  const lines = [
    '#separator:tab',
    '#html:true',
    '#notetype:Basic',
    '#guid column:1',
    '#deck column:2',
    '#tags column:3',
    '#columns:GUID\tDeck\tTags\tFront\tBack',
  ];
  const seen = new Set<string>();
  for (const { pack, island } of packs.flatMap((pack) => pack.islands.map((island) => ({ pack, island })))) {
    const lang = pack.language;
    for (const it of island.items) {
      const origin = it.origin ?? { app: pack.app.id, id: it.id };
      const guid = `${origin.app}:${origin.id}`;
      if (seen.has(guid)) continue;
      seen.add(guid);
      const tags = [
        ...new Set([`${pack.app.id}::${island.id}`, it.level || island.level || '', ...(it.tags ?? [])].map(tag)),
      ].filter(Boolean);
      const t = it.translation;
      const meaning = t.en ?? Object.values(t)[0] ?? '';
      const back: string[] = [];
      if (meaning) back.push(`<b>${esc(meaning)}</b>`);
      if (it.text && bare(it.text) !== bare(it.kana)) back.push(`<span lang="${lang}">${esc(it.text)}</span>`);
      if (it.romaji) back.push(`<i>${esc(it.romaji)}</i>`);
      if (it.note) back.push(`<small>${esc(it.note)}</small>`);
      const where = [it.context?.work, it.context?.section].filter(Boolean).join(' · ');
      if (where) back.push(`<small>${esc(where)}</small>`);
      lines.push(
        [
          guid,
          `${clean(pack.app.name)}::${clean(island.name)}`,
          tags.join(' '),
          `<div lang="${lang}">${esc(it.kana)}</div>`,
          back.join('<br>'),
        ].join('\t')
      );
    }
  }
  return lines.join('\n') + '\n';
}
