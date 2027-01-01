/** Build KanaPanel dictionary data from one Kaikki Wiktionary edition's JSONL (optionally gzip-compressed). */
import { createReadStream } from 'node:fs';
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';
import {
  DICTIONARY_LANGUAGES,
  dictionaryLanguage,
  dictionaryPackKey,
  dictionaryTarget,
  WIKTIONARY_LICENSE,
  type DictionaryLanguage,
  type DictionaryPack,
} from '../src/utils/dictionary';
import { buildDictionary, offlineDictionaryShards } from '../src/server/kaikkiDictionary';

const [snapshot, input, output, ...options] = process.argv.slice(2);
const targetOption = options.find((option) => option.startsWith('--target='));
const target = dictionaryTarget(targetOption ? targetOption.slice('--target='.length) : 'en');
const skipInvalidLines = options.includes('--skip-invalid-lines');
const wanted = options.filter((option) => option !== targetOption && option !== '--skip-invalid-lines');
const languages = wanted.length ? wanted.map(dictionaryLanguage) : DICTIONARY_LANGUAGES;
if (!/^\d{4}-\d{2}-\d{2}$/.test(snapshot ?? '') || !input || !output || !target || languages.some((lang) => lang === null)) {
  console.error('Usage: npx tsx scripts/build-dictionaries.ts YYYY-MM-DD INPUT.jsonl[.gz] OUTPUT [SOURCE...] [--target=LANGUAGE] [--skip-invalid-lines]');
  process.exit(2);
}

const builders = new Map([...new Set(languages as DictionaryLanguage[])].map((language) => [language, buildDictionary(language)]));
const file = createReadStream(input);
const stream = input.endsWith('.gz') ? file.pipe(createGunzip()) : file;
if (stream !== file) file.on('error', (error) => stream.destroy(error));
let badLines = 0;
const knownLanguages = new Map<string, DictionaryLanguage | null>();
for await (const line of createInterface({ input: stream, crlfDelay: Infinity })) {
  if (!line.trim()) continue;
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    badLines += 1;
    continue;
  }
  if (raw && typeof raw === 'object' && 'lang_code' in raw && typeof raw.lang_code === 'string') {
    if (!knownLanguages.has(raw.lang_code)) knownLanguages.set(raw.lang_code, dictionaryLanguage(raw.lang_code));
    const language = knownLanguages.get(raw.lang_code);
    if (language) builders.get(language)?.add(raw);
  }
}
if (badLines) {
  const message = `Input contained ${badLines} invalid JSON lines.`;
  if (!skipInvalidLines) throw new Error(message);
  console.warn(`${message} Skipped those lines.`);
}

for (const [source, builder] of builders) {
  const shards = builder.shards();
  const indexed = shards.reduce((sum, shard) => sum + Object.keys(shard).length, 0);
  if (!indexed) throw new Error(`No ${target} definitions for ${source} in input.`);
  const destination = path.join(output, dictionaryPackKey(source, target));
  await mkdir(path.dirname(destination), { recursive: true });
  const stage = await mkdtemp(path.join(path.dirname(destination), `.${source}-`));
  try {
    for (let number = 0; number < shards.length; number += 1) {
      await writeFile(path.join(stage, `${number}.json`), JSON.stringify(shards[number]));
    }
    const pack: DictionaryPack = {
      version: target === 'en' ? 1 : 2,
      source,
      target,
      snapshot,
      attribution: {
        contributor: 'Wiktionary contributors',
        sourceUrl: `https://${target}.wiktionary.org/`,
        licenseUrl: WIKTIONARY_LICENSE,
        changes: 'Selected and indexed glosses and word forms from Kaikki data.',
      },
      shards: offlineDictionaryShards(shards, 24 * 1024 * 1024),
    };
    await writeFile(path.join(stage, 'pack.json'), JSON.stringify(pack));
    await writeFile(path.join(stage, 'snapshot'), `${snapshot}\n`);
    await rename(stage, destination);
    const downloadable = pack.shards.reduce((sum, shard) => sum + Object.keys(shard).length, 0);
    console.log(`${source} → ${target}: ${indexed} server lookup keys, ${downloadable} in the offline pack`);
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
  builders.delete(source);
}
