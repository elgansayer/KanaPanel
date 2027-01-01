import {
  cleanIsbn, compactMetadata, directionFromMetadata, evidenceLanguage, evidenceRegion,
  languageFromLocalText, metadataText, ordinal,
  type ComicIdentificationMetadata,
} from './identificationModel';
import { localArchivePath } from './identificationZip';

export function decodeXml(value: string): string {
  const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  return value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (full, entity: string) => {
    if (!entity.startsWith('#')) return entities[entity.toLowerCase()] ?? full;
    const code = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : full;
  });
}

interface XmlElement { attrs: Record<string, string>; text: string }

function elements(xml: string, tag: string): XmlElement[] {
  const safe = xml.replace(/<!--[\s\S]*?-->/g, '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, text: string) =>
    text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'));
  const attrs = (source: string): Record<string, string> => Object.fromEntries(
    [...source.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)]
      .map((m) => [m[1].toLowerCase(), decodeXml(m[2] ?? m[3])]));
  const items: XmlElement[] = [];
  const escaped = tag.replace('.', '\\.');
  // Match opening and closing tokens in one forward pass. Unclosed tags never rescan their contents.
  const tokens = new RegExp('<(/?)((?:[\\w.-]+:)?' + escaped + ')(?=\\s|/?>)([^<>]{0,8192})>', 'gi');
  let pending: { name: string; bodyStart: number; attrs: Record<string, string> } | undefined;
  for (const match of safe.matchAll(tokens)) {
    const name = match[2].toLowerCase();
    if (match[1]) {
      if (pending?.name !== name) continue;
      const text = decodeXml(safe.slice(pending.bodyStart, match.index).replace(/<[^>]*>/g, ' '));
      items.push({ attrs: pending.attrs, text });
      pending = undefined;
    } else {
      const fields = attrs(match[3]);
      if (match[3].endsWith('/') || tag === 'img') items.push({ attrs: fields, text: '' });
      else pending = { name, bodyStart: match.index + match[0].length, attrs: fields };
    }
  }
  return items;
}

function tagText(xml: string, name: string, limit?: number): string | undefined {
  return metadataText(elements(xml, name)[0]?.text, limit);
}

function positiveInteger(value: unknown): number | undefined {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d{1,8}$/.test(value.trim()))) return;
  const num = Number(value);
  return Number.isSafeInteger(num) && num > 0 && num <= 10000000 ? num : undefined;
}

function yearOf(value: unknown): number | undefined {
  if (typeof value !== 'string') return;
  const year = Number(/^(?:D:)?(\d{4})/.exec(value.trim())?.[1]);
  return year >= 1400 && year < 2300 ? year : undefined;
}

function dateParts(year: unknown, month: unknown, day: unknown): string | undefined {
  if (!Number.isSafeInteger(year) || Number(year) < 1400 || Number(year) >= 2300) return;
  if (month == null || !Number.isSafeInteger(month) || Number(month) < 1 || Number(month) > 12) return String(year);
  const prefix = [String(year), String(month).padStart(2, '0')].join('-');
  if (day == null || !Number.isSafeInteger(day) || Number(day) < 1 || Number(day) > 31) return prefix;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  return date.getUTCMonth() === Number(month) - 1 ? prefix + '-' + String(day).padStart(2, '0') : prefix;
}

function splitList(value: string | undefined): string[] | undefined {
  return value?.split(/[,;]/).slice(0, 30).map((item) => metadataText(item, 100)).filter((item): item is string => Boolean(item));
}

export function comicInfoMetadata(xml: string): { metadata: ComicIdentificationMetadata; coverIndex?: number } {
  if (!/<(?:[\w.-]+:)?ComicInfo(?:\s|>)/i.test(xml)) return { metadata: {} };
  const value = (name: string, limit?: number) => tagText(xml, name, limit);
  const language = value('LanguageISO');
  const isbn = cleanIsbn(value('ISBN') ?? value('GTIN'));
  const publicationYear = yearOf(value('Year'));
  const cover = elements(xml, 'Page').find((item) => item.attrs.type?.toLowerCase() === 'frontcover');
  const coverIndex = /^(?:0|[1-9]\d{0,4})$/.test(cover?.attrs.image ?? '') ? Number(cover?.attrs.image) : undefined;
  return { metadata: compactMetadata({
    title: value('Title'),
    alternativeTitles: splitList(value('AlternateTitle')),
    series: value('Series'),
    author: value('Writer'),
    artists: [...splitList(value('Penciller')) ?? [], ...splitList(value('Inker')) ?? [], ...splitList(value('CoverArtist')) ?? []],
    volume: ordinal(value('Volume')),
    chapter: ordinal(value('Number')),
    edition: value('Edition'),
    publisher: value('Publisher'),
    isbn,
    publicationYear,
    publicationDate: dateParts(publicationYear, positiveInteger(value('Month')), positiveInteger(value('Day'))),
    language: evidenceLanguage(language),
    region: evidenceRegion(language),
    direction: directionFromMetadata(value('ReadingDirection')) ?? directionFromMetadata(value('Manga')),
    pageCount: positiveInteger(value('PageCount')),
    description: value('Summary', 3000),
    genres: splitList(value('Genre')),
    tags: splitList(value('Tags')),
    identifiers: isbn ? { isbn } : undefined,
  }), coverIndex };
}

export function epubPackagePath(container: string): string | undefined {
  const path = elements(container, 'rootfile')[0]?.attrs['full-path'];
  return path ? localArchivePath(path) : undefined;
}

function epubLocalReference(packagePath: string, href: string): string | undefined {
  try {
    const path = decodeURIComponent(href.split(/[?#]/, 1)[0]).replaceAll('\\', '/');
    if (!path || path.startsWith('/') || /^[a-z][a-z\d+.-]*:/i.test(path)) return;
    const folder = packagePath.split('/').slice(0, -1);
    for (const segment of path.split('/')) {
      if (!segment || segment === '.') continue;
      if (segment === '..') {
        if (!folder.length) return;
        folder.pop();
      } else folder.push(segment);
    }
    return localArchivePath(folder.join('/'));
  } catch { return; }
}

/** Accept a balanced package with one metadata block. Never open a manifest or resolve a DTD. */
export function externalOpfMetadata(xml: string): ComicIdentificationMetadata {
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml)) return {};
  const body = xml.trim().replace(/^<\?xml\s[^<>]*\?>/, '').replace(/<!--[\s\S]*?-->/g, '').trim();
  const stack: string[] = [];
  let start = -1;
  let metadata = '';
  const token = /<!\[CDATA\[[\s\S]*?\]\]>|<([/]?)([\w.:-]+)((?:\s+[\w.:-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>|[^<]+/gy;
  while (token.lastIndex < body.length) {
    const match = token.exec(body);
    if (!match) return {};
    const [raw, closing, name, attrs, empty] = match;
    if (!raw.startsWith('<![CDATA[') && /&(?!(?:amp|lt|gt|apos|quot|#\d+|#x[\da-fA-F]+);)/.test(raw)) return {};
    if (!name) {
      if (!stack.length) return {};
      continue;
    }
    const local = name.split(':').pop();
    if (closing) {
      if (attrs || empty || stack.pop() !== name) return {};
      if (stack.length === 1 && local === 'metadata') metadata = body.slice(start, token.lastIndex);
      if (!stack.length && token.lastIndex !== body.length) return {};
    } else {
      if (!stack.length && (local !== 'package' || empty)) return {};
      if (stack.length === 1 && local === 'metadata') {
        if (start !== -1 || empty) return {};
        start = match.index;
      }
      if (!empty) stack.push(name);
    }
  }
  return stack.length || !metadata ? {} : epubMetadata(metadata, '').metadata;
}

export function epubMetadata(opf: string, packagePath: string): {
  metadata: ComicIdentificationMetadata;
  coverPath?: string;
  spine: { path: string; image: boolean }[];
} {
  const meta = elements(opf, 'meta');
  const getMeta = (key: string) => meta.find((item) => item.attrs.name === key || item.attrs.property === key);
  const collection = getMeta('belongs-to-collection');
  const seriesCollection = collection && meta.find((item) => item.attrs.property === 'collection-type'
    && item.attrs.refines === '#' + collection.attrs.id && item.text.trim() === 'series');
  const titles = elements(opf, 'title').map((item) => metadataText(item.text)).filter((item): item is string => Boolean(item));
  const mainTitle = meta.find((item) => item.attrs.property === 'title-type' && item.text.trim() === 'main')?.attrs.refines;
  const preferredTitle = mainTitle ? metadataText(elements(opf, 'title').find((item) => '#' + item.attrs.id === mainTitle)?.text) : undefined;
  const language = tagText(opf, 'language');
  const originalLanguage = getMeta('original-language')?.text;
  const refines = (id: string | undefined, property: string) => id ? meta.find((item) => item.attrs.refines === '#' + id
    && item.attrs.property === property)?.text.trim() : undefined;
  const creators = elements(opf, 'creator');
  const artistRoles = new Set(['art', 'ill', 'drm']);
  const authors = creators.filter((creator) => !artistRoles.has(refines(creator.attrs.id, 'role') ?? creator.attrs['opf:role']));
  const artists = [...creators, ...elements(opf, 'contributor')].filter((person) =>
    artistRoles.has(refines(person.attrs.id, 'role') ?? person.attrs['opf:role']))
    .map((artist) => metadataText(artist.text)).filter((artist): artist is string => Boolean(artist));
  const isbn = elements(opf, 'identifier').map((item) => cleanIsbn(item.text)).find(Boolean);
  const published = tagText(opf, 'date', 40);
  const subjects = elements(opf, 'subject').slice(0, 30).map((item) => metadataText(item.text, 100))
    .filter((item): item is string => Boolean(item));
  const items = new Map(elements(opf, 'item').filter((item) => item.attrs.id && item.attrs.href)
    .map((item) => [item.attrs.id, item.attrs]));
  const cover = [...items.values()].find((item) => item.properties?.split(/\s+/).includes('cover-image'))
    ?? items.get(getMeta('cover')?.attrs.content ?? '');
  const spine = elements(opf, 'spine')[0];
  const spineItems = elements(opf, 'itemref').map((item) => items.get(item.attrs.idref))
    .flatMap((item) => {
      const path = item && epubLocalReference(packagePath, item.href);
      return path ? [{ path, image: /^image\//i.test(item['media-type']) }] : [];
    });
  const title = preferredTitle ?? titles[0];
  return { metadata: compactMetadata({
    title,
    alternativeTitles: [...new Set(titles.filter((other) => other !== title))],
    author: metadataText(authors.map((creator) => creator.text.trim()).filter(Boolean).join(', ')),
    artists,
    series: metadataText(getMeta('calibre:series')?.attrs.content ?? (seriesCollection ? collection?.text : undefined)),
    volume: ordinal(getMeta('calibre:series_index')?.attrs.content ?? refines(collection?.attrs.id, 'group-position')),
    publisher: tagText(opf, 'publisher'),
    publicationDate: /^\d{4}(?:-\d{2})?(?:-\d{2})?/.exec(published ?? '')?.[0],
    publicationYear: yearOf(published),
    language: evidenceLanguage(language),
    originalLanguage: evidenceLanguage(originalLanguage),
    region: evidenceRegion(language),
    direction: directionFromMetadata(spine?.attrs['page-progression-direction']),
    isbn,
    description: tagText(opf, 'description', 3000)?.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(),
    tags: subjects,
    identifiers: isbn ? { isbn } : undefined,
  }), coverPath: cover && epubLocalReference(packagePath, cover.href), spine: spineItems };
}

export function epubDocumentImages(html: string, path: string): string[] {
  return ['img', 'image'].flatMap((tag) => elements(html, tag)).slice(0, 100).flatMap((item) => {
    const href = item.attrs.src ?? item.attrs.href ?? item.attrs['xlink:href'];
    const image = href && epubLocalReference(path, href);
    return image ? [image] : [];
  });
}

export function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function mokuroMetadata(raw: unknown): ComicIdentificationMetadata {
  const data = asRecord(raw);
  const pages = Array.isArray(data.pages) ? data.pages : [];
  const samples: string[] = [];
  for (const page of pages.slice(0, 8)) {
    const { blocks } = asRecord(page);
    if (!Array.isArray(blocks)) continue;
    for (const block of blocks.slice(0, 25)) {
      const { lines } = asRecord(block);
      if (!Array.isArray(lines)) continue;
      for (const line of lines.slice(0, 10)) {
        const text = metadataText(typeof line === 'string' ? line : asRecord(line).text, 200);
        if (text) samples.push(text);
      }
    }
  }
  const markedNumber = metadataText(data.volume)?.match(/(?:vol(?:ume)?\.?\s*|第\s*)?(\d+(?:\.\d+)?)\s*(?:巻|卷)?$/i)?.[1];
  return compactMetadata({
    title: metadataText(data.title) ?? metadataText(data.volume),
    series: metadataText(data.title),
    author: metadataText(data.author),
    volume: ordinal(data.volume) ?? ordinal(markedNumber),
    language: evidenceLanguage(data.language) ?? languageFromLocalText(samples),
    direction: directionFromMetadata(data.reading_direction),
    pageCount: positiveInteger(pages.length),
    identifiers: metadataText(data.volume_uuid, 80) ? { mokuro: metadataText(data.volume_uuid, 80)! } : undefined,
  });
}

export function kanapanelMetadata(raw: unknown): ComicIdentificationMetadata {
  const data = asRecord(raw);
  const chapters = Array.isArray(data.chapters) ? data.chapters : [];
  const title = metadataText(data.english_title) ?? metadataText(data.series_title);
  const original = metadataText(data.series_title);
  return compactMetadata({
    title,
    alternativeTitles: original && original !== title ? [original] : undefined,
    series: original,
    author: metadataText(data.original_author),
    language: evidenceLanguage(data.language),
    description: metadataText(data.description, 3000),
    publisher: metadataText(data.source_publisher),
    volume: ordinal(data.volume),
    chapter: chapters.length === 1 ? ordinal(asRecord(chapters[0]).chapter_number) : undefined,
    edition: metadataText(data.edition),
    direction: directionFromMetadata(data.reading_direction ?? data.panel_order),
  });
}
