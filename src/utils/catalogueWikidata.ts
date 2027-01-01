import { validCommonsFile } from './catalogueCover';
import { asRecord } from './identificationEmbedded';
import {
  cleanIsbn, compactMetadata, evidenceLanguage, metadataText, ordinal,
  type ComicIdentificationMetadata,
} from './identificationModel';

type Entity = Record<string, unknown>;
const COMIC_CLASSES = new Set([
  'Q1004', 'Q1760610', 'Q14406742', 'Q725377', 'Q838795', 'Q21198342', 'Q21202185', 'Q8274', 'Q754669',
  'Q562214', 'Q74262765', 'Q7978994', 'Q114830535', 'Q116505896', 'Q137637896', 'Q133863495', 'Q137644978',
  'Q11043972', 'Q470137', 'Q3285662', 'Q10915592', 'Q2380704', 'Q53460949',
]);
const PUBLIC_IDS: Record<string, string> = {
  P3589: 'grandComicsDatabase', P4087: 'myAnimeList', P8731: 'aniList', P1984: 'animeNewsNetwork',
  P675: 'googleBooks', P648: 'openLibrary',
};
export const validEntityId = (id: unknown): id is string => typeof id === 'string' && /^Q[1-9]\d{0,13}$/.test(id);

function statementValues(entity: Entity, property: string): unknown[] {
  const raw = asRecord(entity.claims)[property];
  if (!Array.isArray(raw)) return [];
  const statements = raw.slice(0, 50).map(asRecord).filter((claim) => claim.rank !== 'deprecated');
  const preferred = statements.filter((claim) => claim.rank === 'preferred');
  return (preferred.length ? preferred : statements).map((claim) => asRecord(asRecord(claim.mainsnak).datavalue).value)
    .filter((value) => value != null).slice(0, 20);
}

function properties(entity: Entity, key: string): string[] {
  return statementValues(entity, key).map((value) => metadataText(value)).filter((value): value is string => Boolean(value));
}

function related(entity: Entity, key: string): string[] {
  return statementValues(entity, key).map((value) => asRecord(value).id).filter(validEntityId);
}

function term(value: unknown, limit = 250): string | undefined {
  return metadataText(asRecord(value).value, limit);
}

function translatedTerms(entity: Entity, key: 'labels' | 'descriptions', locales: string[], limit = 250): string[] {
  const values = asRecord(entity[key]);
  const mains = locales.map((locale) => values[locale]);
  return [...mains, ...Object.values(values).slice(0, 16)]
    .map((element) => term(element, limit)).filter((item): item is string => Boolean(item));
}

export function entityMap(response: unknown): Record<string, Entity> {
  const raw = asRecord(asRecord(response).entities);
  return Object.fromEntries(Object.entries(raw).filter(([id, item]) => validEntityId(id) && !('missing' in asRecord(item)))
    .map(([id, item]) => [id, asRecord(item)]));
}

export function searchIds(response: unknown): string[] {
  const results = asRecord(response).search;
  return Array.isArray(results) ? [...new Set(results.slice(0, 12).map((item) => asRecord(item).id).filter(validEntityId))] : [];
}

export function isComicEntity(entity: Entity): boolean {
  const classes = [...related(entity, 'P31'), ...related(entity, 'P136'), ...related(entity, 'P7937')];
  return classes.some((id) => COMIC_CLASSES.has(id))
    || Object.keys(PUBLIC_IDS).slice(0, 4).some((property) => properties(entity, property).length > 0);
}

export function wikidataDependencies(entities: Record<string, Entity>): string[] {
  const ids: string[] = [];
  for (const property of ['P50', 'P110', 'P123', 'P179', 'P407', 'P136', 'P629']) {
    for (const entity of Object.values(entities)) ids.push(...related(entity, property).slice(0, 3));
  }
  return [...new Set(ids)].slice(0, 50);
}

function dateClaim(entity: Entity): [date?: string, year?: number] {
  for (const value of statementValues(entity, 'P577')) {
    const { time, precision } = asRecord(value);
    if (typeof time !== 'string' || typeof precision !== 'number' || precision < 9) continue;
    const match = /^\+(\d{4})-(\d{2})-(\d{2})T/.exec(time);
    if (!match || Number(match[1]) < 1400 || Number(match[1]) >= 2300) continue;
    const date = precision >= 11 && match[3] !== '00' ? match.slice(1, 4).join('-')
      : precision >= 10 && match[2] !== '00' ? match.slice(1, 3).join('-') : match[1];
    return [date, Number(match[1])];
  }
  return [];
}

export interface CatalogueRecord extends ComicIdentificationMetadata { coverFilename?: string }

export function wikidataDetails(
  id: string, entity: Entity, dependencies: Record<string, Entity>, locales: string[],
): CatalogueRecord {
  const label = (id: string) => translatedTerms(dependencies[id] ?? {}, 'labels', locales)[0];
  const labels = (key: string) => related(entity, key).map(label).filter((item): item is string => Boolean(item));
  const languages = (source: Entity) => related(source, 'P407').map((lang) =>
    [...properties(dependencies[lang] ?? {}, 'P218'), ...properties(dependencies[lang] ?? {}, 'P220')]
      .map(evidenceLanguage).find(Boolean)).filter((item): item is string => Boolean(item));
  const workTitles = statementValues(entity, 'P1476').map(asRecord)
    .map(({ text, language }) => ({ text: metadataText(text), language })).filter((item) => item.text);
  const title = workTitles.find((item) => item.language === locales[0])?.text ?? workTitles[0]?.text
    ?? translatedTerms(entity, 'labels', locales)[0];
  const aliases = Object.values(asRecord(entity.aliases)).slice(0, 16).flatMap((items) => Array.isArray(items) ? items.slice(0, 8) : []);
  const alternativeTitles = [...new Set([
    ...workTitles.map((item) => item.text),
    ...translatedTerms(entity, 'labels', locales),
    ...aliases.map((item) => term(item)),
  ])].filter((item): item is string => Boolean(item && item !== title)).slice(0, 20);
  const isbn = [...properties(entity, 'P212'), ...properties(entity, 'P957')].map(cleanIsbn).find(Boolean);
  const identifiers: Record<string, string> = { wikidata: id };
  for (const [property, name] of Object.entries(PUBLIC_IDS)) {
    const value = metadataText(properties(entity, property)[0], 80);
    if (value && /^[a-z\d_/-]+$/i.test(value)) identifiers[name] = value;
  }
  if (isbn) identifiers.isbn = isbn;
  const [publicationDate, publicationYear] = dateClaim(entity);
  const pages = asRecord(statementValues(entity, 'P1104')[0]).amount;
  const pageCount = typeof pages === 'string' && /^\+?\d{1,6}$/.test(pages) && Number(pages) > 0 ? Number(pages) : undefined;
  const languageValues = [...new Set(languages(entity))];
  const originalWork = related(entity, 'P629')[0];
  const isEdition = Boolean(originalWork || related(entity, 'P31').includes('Q3331189'));
  const originalLanguages = isEdition ? languages(dependencies[originalWork] ?? {}) : languageValues;
  const directions = related(entity, 'P1406');
  const direction = directions.length === 1 ? ({ Q17321844: 'ltr', Q7333457: 'rtl' } as const)[directions[0] as 'Q17321844' | 'Q7333457'] : undefined;
  const coverFilename = properties(entity, 'P18').find(validCommonsFile);
  return { ...compactMetadata({
    title,
    alternativeTitles,
    author: metadataText([...labels('P50'), ...properties(entity, 'P2093')].join(', ')),
    artists: labels('P110'),
    series: labels('P179')[0],
    volume: ordinal(properties(entity, 'P478')[0]),
    chapter: ordinal(properties(entity, 'P792')[0]),
    edition: properties(entity, 'P393')[0],
    publisher: metadataText(labels('P123').join(', ')),
    publicationDate,
    publicationYear,
    isbn,
    language: languageValues.length === 1 ? languageValues[0] : undefined,
    originalLanguage: originalLanguages.length === 1 ? originalLanguages[0] : undefined,
    pageCount,
    direction,
    description: translatedTerms(entity, 'descriptions', locales, 1000)[0],
    genres: labels('P136'),
    identifiers,
  }), ...(coverFilename && { coverFilename }) };
}
