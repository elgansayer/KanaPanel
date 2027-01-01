// Reproduce the original synthetic examples with the reader's exporter.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { LanguageIslandItem } from '../src/types/reader';
import { stringifyIslandPack, toAnki, toIslandPacks } from '../src/utils/islandPack';
import { makeIslandItemId } from '../src/utils/readerState';

const savedAt = Date.parse('2026-12-29T09:00:00Z');
const sentence: LanguageIslandItem = {
  id: makeIslandItemId('sentence', 'とうだいで ひとやすみ しましょう。', 'ja'),
  kind: 'sentence',
  lang: 'ja',
  kana: 'とうだいで ひとやすみ しましょう。',
  originalJp: '灯台でひと休みしましょう。',
  romaji: 'tōdai de hitoyasumi shimashō.',
  translation: 'Let’s rest at the lighthouse.',
  seriesTitle: '灯台のノート',
  chapterTitle: '朝の散歩',
  sourcePageNumber: 1,
  sourcePanelId: 'demo-1-灯台',
  sourceBubbleIndex: 0,
  savedAt,
};
const word: LanguageIslandItem = {
  ...sentence,
  id: makeIslandItemId('word', 'とうだい', 'ja'),
  kind: 'word',
  kana: 'とうだい',
  originalJp: '灯台',
  romaji: 'tōdai',
  translation: 'lighthouse',
  sourcePageNumber: undefined,
  sourcePanelId: undefined,
  sourceBubbleIndex: undefined,
  savedAt: savedAt + 60_000,
};
const thai: LanguageIslandItem = {
  ...sentence,
  id: makeIslandItemId('sentence', 'เรา พัก ที่ ท่าเรือ กัน เถอะ', 'th'),
  lang: 'th',
  kana: 'เรา พัก ที่ ท่าเรือ กัน เถอะ',
  originalJp: 'เราพักที่ท่าเรือกันเถอะ',
  romaji: 'rao phak thi tharuea kan thoe',
  translation: 'Let’s rest at the pier.',
  seriesTitle: 'สมุดริมทะเล',
  chapterTitle: 'เดินตอนเช้า',
  sourcePanelId: 'demo-2-ท่าเรือ',
};
const [japanese, thaiPack] = toIslandPacks([sentence, word, thai], '2026-12-29T10:00:00.000Z');
assert.equal(japanese.language, 'ja');
assert.equal(thaiPack.language, 'th');

const [replayed] = toIslandPacks([sentence, word], '2026-12-30T10:00:00.000Z');
assert.deepEqual({ ...replayed, exportedAt: japanese.exportedAt }, japanese);
const [amended] = toIslandPacks([
  { ...sentence, translation: 'Let’s take a break at the lighthouse.' },
  word,
], '2026-12-31T10:00:00.000Z');
assert.equal(amended.islands[0].id, japanese.islands[0].id);
assert.deepEqual(amended.islands[0].items.map((item) => item.id), japanese.islands[0].items.map((item) => item.id));

// Compatibility probe only. The reader still exports v1. Keep the supplied text and
// reading verbatim and omit timing, span and origin data that KanaPanel does not own.
const thaiV2Probe = {
  ...thaiPack,
  version: 2,
  islands: thaiPack.islands.map((island) => ({
    ...island,
    items: island.items.map(({ kana: _kana, romaji: _romaji, ...item }) => ({
      ...item,
      text: thai.originalJp,
      forms: {
        latin: { tag: 'th-Latn', system: 'Latin letters', text: thai.romaji, latin: true },
      },
    })),
  })),
};
export const islandInteropExamples: Readonly<Record<string, string>> = {
  'kanapanel-ja-v1.json': stringifyIslandPack(japanese),
  'kanapanel-ja-replay-v1.json': stringifyIslandPack(replayed),
  'kanapanel-ja-amended-v1.json': stringifyIslandPack(amended),
  'kanapanel-th-v1.json': stringifyIslandPack(thaiPack),
  'kanapanel-ja-v1.anki.txt': toAnki(japanese),
  'kanapanel-th-v2-probe.json': JSON.stringify(thaiV2Probe, null, 2) + '\n',
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const output = process.argv[2];
  assert.ok(output, 'Usage: npx tsx scripts/make-island-interop-examples.ts OUTPUT_DIRECTORY');
  mkdirSync(output, { recursive: true });
  for (const [name, content] of Object.entries(islandInteropExamples)) {
    writeFileSync(path.join(output, name), content);
  }
}
