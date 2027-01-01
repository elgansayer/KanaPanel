import { decodeXml } from './identificationEmbedded';
import {
  cleanIsbn, compactMetadata, directionFromMetadata, evidenceLanguage, evidenceRegion, metadataText,
  type ComicIdentificationMetadata,
} from './identificationModel';

const PDF_WINDOW = 512 * 1024;
const DELIMITERS = '[\\s()<>{}\\[\\]/%]|$';

function pdfString(source: string, key: string): string | undefined {
  const hit = new RegExp('/' + key + '(?=' + DELIMITERS + ')\\s*([(<])').exec(source);
  if (!hit) return;
  const start = hit.index + hit[0].length;
  const bytes: number[] = [];
  if (hit[1] === '<') {
    const hex = /^([a-f\d\s]{0,12000})>/i.exec(source.slice(start, start + 12001))?.[1].replace(/\s+/g, '');
    if (hex === undefined) return;
    for (let i = 0; i < hex.length; i += 2) bytes.push(parseInt(hex.slice(i, i + 2).padEnd(2, '0'), 16));
  } else {
    let depth = 1;
    for (let i = start; i < source.length && i < start + 12000; i++) {
      const ch = source[i];
      if (ch === '(') depth++;
      if (ch === ')' && --depth === 0) break;
      if (ch === '\\') {
        const escaped = source[++i];
        if (escaped === '\r' || escaped === '\n') {
          if (escaped === '\r' && source[i + 1] === '\n') i++;
          continue;
        }
        const octal = /^[0-7]{1,3}/.exec(source.slice(i, i + 3))?.[0];
        if (octal) {
          bytes.push(parseInt(octal, 8) & 255);
          i += octal.length - 1;
          continue;
        }
        const escapes: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' };
        bytes.push((escapes[escaped] ?? escaped ?? '').charCodeAt(0));
      } else {
        const code = source.charCodeAt(i);
        bytes.push(code <= 255 ? code : [...new TextEncoder().encode(ch)][0]);
      }
    }
    if (depth !== 0) return;
  }
  const data = Uint8Array.from(bytes);
  if (data[0] === 255 && data[1] === 254) return new TextDecoder('utf-16le').decode(data);
  if (data[0] === 254 && data[1] === 255) return new TextDecoder('utf-16be').decode(data);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(data); }
  catch {
    // PDFDocEncoding has printable typographic characters in the 0x80–0x9f range.
    const pdfDoc = '•†‡…—–ƒ⁄‹›−‰„“”‘’‚™ﬁﬂŁŒŠŸŽıłœšž';
    return Array.from(data, (byte) => byte >= 0x80 && byte <= 0x9e ? pdfDoc[byte - 0x80]
      : byte === 0xa0 ? '€' : String.fromCharCode(byte)).join('');
  }
}

function ref(source: string, key: string): string | undefined {
  const match = new RegExp('/' + key + '\\s+(\\d{1,10})\\s+(\\d{1,5})\\s+R\\b').exec(source);
  return match ? match.slice(1).join(' ') : undefined;
}

function objectInChunks(chunks: string[], id: string | undefined): string | undefined {
  if (!id) return;
  const pattern = new RegExp('(?:^|[\\r\\n])\\s*' + id.replace(' ', '\\s+') + '\\s+obj\\b([\\s\\S]{1,16000}?)\\bendobj\\b');
  return chunks.map((chunk) => pattern.exec(chunk)?.[1]).find(Boolean);
}

function xmlValues(xml: string, tag: string): string[] {
  const lower = xml.replace(/<!--[\s\S]*?-->/g, '');
  const content = new RegExp('<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + tag + '\\s*>', 'i').exec(lower)?.[1];
  if (!content) return [];
  const list = [...content.matchAll(/<rdf:li(?:\s[^>]*)?>([\s\S]*?)<\/rdf:li>/gi)].map((item) => item[1]);
  return (list.length ? list : [content]).map((item) => metadataText(decodeXml(item.replace(/<[^>]*>/g, ' ')), 3000)).filter(Boolean) as string[];
}

function pdfYear(date?: string): number | undefined {
  const year = Number(/^(?:D:)?(\d{4})/.exec(date ?? '')?.[1]);
  return year >= 1400 && year < 2300 ? year : undefined;
}

/** Read bounded PDF windows. Compressed object streams and unusual xref chains may omit optional details. */
export async function pdfMetadata(blob: Blob, signal?: AbortSignal): Promise<ComicIdentificationMetadata> {
  const buffers = await Promise.all([
    blob.slice(0, PDF_WINDOW).arrayBuffer(),
    ...(blob.size > PDF_WINDOW ? [blob.slice(-PDF_WINDOW).arrayBuffer()] : []),
  ]);
  signal?.throwIfAborted();
  // Map each byte to the same code point so literal metadata strings can be decoded from their original bytes.
  const chunks = buffers.map((buffer) => {
    const bytes = new Uint8Array(buffer);
    const strings: string[] = [];
    for (let i = 0; i < bytes.length; i += 8192) strings.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
    return strings.join('');
  });
  if (!chunks[0].slice(0, 1024).includes('%PDF-')) return {};
  const tail = chunks.at(-1)!;
  const trailerIndex = tail.lastIndexOf('trailer');
  const trailer = trailerIndex >= 0 ? tail.slice(trailerIndex, trailerIndex + 5000) : tail.slice(-65536);
  if (ref(trailer, 'Encrypt')) return {};
  const info = objectInChunks(chunks, ref(trailer, 'Info')) ?? '';
  const catalog = objectInChunks(chunks, ref(trailer, 'Root')) ?? '';
  const pages = objectInChunks(chunks, ref(catalog, 'Pages')) ?? '';
  const pageCount = /\/Type\s*\/Pages\b/.test(pages) ? Number(/\/Count\s+(\d{1,8})\b/.exec(pages)?.[1]) : 0;
  const metadataChunks = chunks.flatMap((chunk) => ['x:xmpmeta', 'rdf:RDF'].flatMap((name) => {
    const start = chunk.indexOf('<' + name);
    if (start < 0) return [];
    const end = chunk.indexOf('</' + name + '>', start);
    return end > start && end - start <= 65000 ? [chunk.slice(start, end)] : [];
  }));
  const xmp = metadataChunks[0] ?? '';
  const decode = (text: string) => new TextDecoder().decode(Uint8Array.from(text, (character) => character.charCodeAt(0)));
  const value = (key: string) => xmlValues(decode(xmp), key);
  const titles = value('dc:title');
  const sourceLanguage = value('dc:language')[0] ?? pdfString(catalog, 'Lang');
  const direction = /\/Direction\s*\/(L2R|R2L)\b/.exec(catalog)?.[1];
  const published = value('dc:date')[0];
  const isbn = value('dc:identifier').map(cleanIsbn).find(Boolean);
  return compactMetadata({
    title: metadataText(titles[0] ?? pdfString(info, 'Title')),
    alternativeTitles: titles.slice(1).map((title) => title.slice(0, 250)),
    author: metadataText(value('dc:creator').join(', ') || pdfString(info, 'Author')),
    publisher: metadataText(value('dc:publisher')[0]),
    language: evidenceLanguage(sourceLanguage),
    region: evidenceRegion(sourceLanguage),
    direction: directionFromMetadata(direction === 'L2R' ? 'ltr' : direction === 'R2L' ? 'rtl' : undefined),
    pageCount: Number.isSafeInteger(pageCount) && pageCount > 0 ? pageCount : undefined,
    description: metadataText(value('dc:description')[0] ?? pdfString(info, 'Subject'), 3000),
    publicationDate: published ? /^\d{4}(?:-\d{2})?(?:-\d{2})?/.exec(published)?.[0] : undefined,
    publicationYear: pdfYear(published),
    isbn,
    identifiers: isbn ? { isbn } : undefined,
  });
}
