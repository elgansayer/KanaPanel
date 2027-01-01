import { inflateSync } from 'fflate';

const MAX_ENTRIES = 5000;
const MAX_DIRECTORY = 8 * 1024 * 1024;
const MAX_ENTRY = 20 * 1024 * 1024;
const MAX_TOTAL = 300 * 1024 * 1024;
const ZIP_END_SIZE = 22;
const UTF8 = new TextDecoder('utf-8', { fatal: true });

interface ZipEntry {
  name: string;
  size: number;
  compressed: number;
  method: number;
  flags: number;
  crc: number;
  offset: number;
  rawName: Uint8Array;
}

export interface ComicZipIndex {
  entries: readonly ZipEntry[];
  read(entry: ZipEntry, limit: number): Promise<Uint8Array<ArrayBuffer> | undefined>;
}

function damaged(): never {
  throw new Error('Unreadable archive');
}

async function view(blob: Blob, start: number, end: number): Promise<DataView<ArrayBuffer>> {
  return new DataView(await blob.slice(start, end).arrayBuffer());
}

function entriesAtEnd(tail: DataView): { size: number; offset: number; entries: number; position: number } {
  for (let pos = tail.byteLength - ZIP_END_SIZE; pos >= 0; pos--) {
    if (tail.getUint32(pos, true) !== 0x06054b50 || pos + ZIP_END_SIZE + tail.getUint16(pos + 20, true) !== tail.byteLength) continue;
    const entries = tail.getUint16(pos + 10, true);
    const size = tail.getUint32(pos + 12, true);
    const offset = tail.getUint32(pos + 16, true);
    if (tail.getUint32(pos + 4, true) !== 0 || entries !== tail.getUint16(pos + 8, true)
      || entries > MAX_ENTRIES || size > MAX_DIRECTORY || offset === 0xffffffff) damaged();
    return { size, offset, entries, position: pos };
  }
  return damaged();
}

export function localArchivePath(path: string): string | undefined {
  const value = path.replaceAll('\\', '/').replace(/^(?:\.\/)+/, '');
  if (value.length > 1024 || /[\x00-\x1f\x7f]/.test(value) || /^[a-z][a-z0-9+.-]*:/i.test(value)
    || value.startsWith('/') || value.split('/').some((part) => part === '..')) return;
  return value;
}

function entryName(raw: Uint8Array, utf8: boolean): string {
  try { return UTF8.decode(raw); }
  catch {
    if (utf8) return damaged();
    // Old archives can omit the UTF-8 flag. Decode their ASCII components without treating filename bytes as markup.
    return new TextDecoder('windows-1252').decode(raw);
  }
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  return crc >>> 0;
});
function crc32(data: Uint8Array): number {
  let crc = -1;
  for (const byte of data) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ byte) & 255];
  return (crc ^ -1) >>> 0;
}

/** Inspect the central directory and inflate only the small entries requested by metadata extraction. */
export async function openComicZip(blob: Blob, signal?: AbortSignal): Promise<ComicZipIndex> {
  signal?.throwIfAborted();
  const tailStart = Math.max(0, blob.size - (65535 + ZIP_END_SIZE));
  const tail = await view(blob, tailStart, blob.size);
  const end = entriesAtEnd(tail);
  if (end.offset + end.size > tailStart + end.position) damaged();
  const dir = await view(blob, end.offset, end.offset + end.size);
  const entries: ZipEntry[] = [];
  const names = new Set<string>();
  let pos = 0;
  let total = 0;
  for (let i = 0; i < end.entries; i++) {
    if (pos + 46 > dir.byteLength || dir.getUint32(pos, true) !== 0x02014b50) damaged();
    const flags = dir.getUint16(pos + 8, true);
    const method = dir.getUint16(pos + 10, true);
    const crc = dir.getUint32(pos + 16, true);
    const compressed = dir.getUint32(pos + 20, true);
    const size = dir.getUint32(pos + 24, true);
    const nameLength = dir.getUint16(pos + 28, true);
    const next = pos + 46 + nameLength + dir.getUint16(pos + 30, true) + dir.getUint16(pos + 32, true);
    const offset = dir.getUint32(pos + 42, true);
    if (next > dir.byteLength || nameLength > 1024 || offset + 30 + compressed > end.offset
      || dir.getUint16(pos + 34, true) !== 0 || (flags & 0x2041)) damaged();
    const rawName = new Uint8Array(dir.buffer, pos + 46, nameLength);
    const name = localArchivePath(entryName(rawName, Boolean(flags & 0x800)));
    pos = next;
    total += size;
    if (!name || total > MAX_TOTAL || names.has(name)) damaged();
    names.add(name);
    if (name.endsWith('/') || name.startsWith('__MACOSX/') || name.split('/').some((part) => part.startsWith('.'))) continue;
    entries.push({ name, method, flags, crc, compressed, size, offset, rawName });
  }
  signal?.throwIfAborted();
  const indexedEntries = new Set(entries);
  return {
    entries,
    async read(entry, limit) {
      signal?.throwIfAborted();
      if (!indexedEntries.has(entry) || entry.size > Math.min(limit, MAX_ENTRY)
        || entry.compressed > Math.min(limit + 65536, MAX_ENTRY)
        || ![0, 8].includes(entry.method)) return;
      if (entry.method === 0 && entry.compressed !== entry.size) return damaged();
      const header = await view(blob, entry.offset, entry.offset + 30);
      if (header.getUint32(0, true) !== 0x04034b50 || header.getUint16(6, true) !== entry.flags
        || header.getUint16(8, true) !== entry.method || header.getUint16(26, true) !== entry.rawName.length) damaged();
      const nameStart = entry.offset + 30;
      const dataStart = nameStart + entry.rawName.length + header.getUint16(28, true);
      if (dataStart + entry.compressed > end.offset) damaged();
      const rawName = new Uint8Array(await blob.slice(nameStart, nameStart + entry.rawName.length).arrayBuffer());
      if (rawName.some((byte, index) => byte !== entry.rawName[index])) damaged();
      const data = new Uint8Array(await blob.slice(dataStart, dataStart + entry.compressed).arrayBuffer());
      signal?.throwIfAborted();
      // One extra byte lets us reject an inflated stream larger than its declared size.
      const bytes = entry.method === 0 ? data : inflateSync(data, { out: new Uint8Array(entry.size + 1) });
      if (bytes.length !== entry.size || crc32(bytes) !== entry.crc) damaged();
      return bytes;
    },
  };
}
