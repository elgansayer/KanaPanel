import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { islandInteropExamples } from '../../scripts/make-island-interop-examples';
import type { LanguageIslandItem } from '../types/reader';
import {
  KANAPANEL_APP,
  SAVED_ISLAND,
  seriesIslandId,
  stringifyIslandPack,
  toAnki,
  toIslandPack,
  toIslandPacks,
  toStudyIslandPacks,
  type IslandPack,
} from './islandPack';

// Copies of spec/island-pack/examples from the shima-sanpo repository (the conformance files).
const fixture = (name: string) => readFileSync(new URL(`./fixtures/island-pack/${name}`, import.meta.url), 'utf8');

function item(over: Partial<LanguageIslandItem>): LanguageIslandItem {
  return {
    id: 'sentence_1a2b3c4d5e6f7a8b',
    kind: 'sentence',
    kana: 'まって ください！',
    originalJp: '待ってください！',
    romaji: 'matte kudasai!',
    translation: 'Please wait!',
    seriesTitle: 'ほしの まち',
    chapterTitle: '第1話',
    savedAt: Date.UTC(2026, 11, 19, 21, 4, 5),
    ...over,
  };
}

for (const name of ['kanapanel', 'renshuu-islands']) {
  test(`${name} example pack gives exactly its Anki conformance file`, () => {
    const pack = JSON.parse(fixture(`${name}.json`)) as IslandPack;
    assert.equal(toAnki(pack), fixture(`${name}.anki.txt`));
  });
}

test('saved lines become one island per series with the spec fields', () => {
  const pack = toIslandPack(
    [
      item({}),
      item({
        id: 'word_0f1e2d3c4b5a6978',
        kind: 'word',
        kana: 'ほし',
        originalJp: '星',
        romaji: 'hoshi',
        translation: 'star',
        savedAt: Date.UTC(2026, 11, 19, 21, 5, 0),
      }),
    ],
    '2026-12-20T09:30:00.000Z'
  );
  assert.equal(pack.format, 'island-pack');
  assert.equal(pack.version, 1);
  assert.equal(pack.language, 'ja');
  assert.deepEqual(pack.app, KANAPANEL_APP);
  assert.equal(pack.exportedAt, '2026-12-20T09:30:00.000Z');
  assert.equal(pack.islands.length, 1);
  const [island] = pack.islands;
  assert.equal(island.id, seriesIslandId('ほしの まち'));
  assert.match(island.id, /^series_[0-9a-f]{16}$/);
  assert.equal(island.name, 'ほしの まち');
  assert.deepEqual(island.items[0], {
    id: 'sentence_1a2b3c4d5e6f7a8b',
    kind: 'sentence',
    kana: 'まって ください！',
    text: '待ってください！',
    romaji: 'matte kudasai!',
    translation: { en: 'Please wait!' },
    context: { work: 'ほしの まち', section: '第1話' },
    addedAt: '2026-12-19T21:04:05.000Z',
  });
  assert.equal(island.items[1].kind, 'word');
  assert.deepEqual(Object.keys(island.items[0]), ['id', 'kind', 'kana', 'text', 'romaji', 'translation', 'context', 'addedAt']);
});

test('a KanaPanel line keeps its id, so its Anki note GUID matches the other apps', () => {
  const anki = toAnki(toIslandPack([item({})]));
  const row = anki.trimEnd().split('\n').at(-1)!;
  assert.equal(
    row,
    [
      'kanapanel:sentence_1a2b3c4d5e6f7a8b',
      'KanaPanel::ほしの まち',
      `kanapanel::${seriesIslandId('ほしの まち')}`,
      '<div lang="ja">まって ください！</div>',
      '<b>Please wait!</b><br><span lang="ja">待ってください！</span><br><i>matte kudasai!</i><br><small>ほしの まち · 第1話</small>',
    ].join('\t')
  );
  // The same row the shared example produces for this line, apart from the island id tag.
  const example = fixture('kanapanel.anki.txt').split('\n').find((l) => l.startsWith('kanapanel:sentence_1a2b3c4d5e6f7a8b\t'))!;
  assert.equal(row.split('\t').filter((_, i) => i !== 2).join('\t'), example.split('\t').filter((_, i) => i !== 2).join('\t'));
});

test('a saved line with a source writes its place into context.location', () => {
  const pack = toIslandPack([
    item({
      sourceSeriesSlug: 'sample-manga',
      sourceChapterId: 'chapter_0001',
      sourcePanelId: 'panel_0002',
      sourcePageNumber: 4,
      sourceBubbleIndex: 1,
    }),
  ]);
  assert.equal(pack.islands[0].items[0].context?.location, 'page 4 · panel panel_0002 · bubble 1');
});

test('a saved line without a source packs byte-identically', () => {
  const pack = toIslandPack([item({})], '2026-12-20T09:30:00.000Z');
  const expected = {
    format: 'island-pack',
    version: 1,
    language: 'ja',
    app: { ...KANAPANEL_APP },
    exportedAt: '2026-12-20T09:30:00.000Z',
    islands: [
      {
        id: seriesIslandId('ほしの まち'),
        name: 'ほしの まち',
        items: [
          {
            id: 'sentence_1a2b3c4d5e6f7a8b',
            kind: 'sentence',
            kana: 'まって ください！',
            text: '待ってください！',
            romaji: 'matte kudasai!',
            translation: { en: 'Please wait!' },
            context: { work: 'ほしの まち', section: '第1話' },
            addedAt: '2026-12-19T21:04:05.000Z',
          },
        ],
      },
    ],
  };
  assert.equal(stringifyIslandPack(pack), JSON.stringify(expected, null, 2) + '\n');
  assert.equal('location' in (pack.islands[0].items[0].context ?? {}), false);
});

test('island ids are stable, series order follows first save, lines are oldest first', () => {
  const items = [
    item({ id: 'sentence_b', kana: 'b', seriesTitle: 'Two', savedAt: 30 }),
    item({ id: 'sentence_a', kana: 'a', seriesTitle: 'One', savedAt: 20 }),
    item({ id: 'sentence_c', kana: 'c', seriesTitle: 'Two', savedAt: 10 }),
    item({ id: 'sentence_d', kana: 'd', seriesTitle: '  ', savedAt: 40 }),
  ];
  const pack = toIslandPack(items);
  assert.deepEqual(pack.islands.map((i) => i.name), ['Two', 'One', SAVED_ISLAND.name]);
  assert.deepEqual(pack.islands[0].items.map((i) => i.id), ['sentence_c', 'sentence_b']);
  assert.equal(pack.islands[2].id, SAVED_ISLAND.id);
  assert.deepEqual(pack.islands[2].items[0].context, { section: '第1話' });
  assert.deepEqual(toIslandPack([...items].reverse()).islands.map((i) => i.id), pack.islands.map((i) => i.id));
  assert.equal(seriesIslandId('Two'), seriesIslandId('Two'));
  assert.notEqual(seriesIslandId('Two'), seriesIslandId('One'));
});

test('ids the spec does not allow are replaced deterministically and repeats are written once', () => {
  const pack = toIslandPack([
    item({ id: 'legacy id/1', kana: 'ねこ', kind: 'word' }),
    item({ id: 'legacy id/1', kana: 'ねこ', kind: 'word', savedAt: 1 }),
    item({ id: 'sentence_1a2b3c4d5e6f7a8b', savedAt: 2 }),
    item({ id: 'sentence_1a2b3c4d5e6f7a8b', savedAt: 3, translation: 'Wait!' }),
  ]);
  const ids = pack.islands[0].items.map((i) => i.id);
  assert.equal(ids.length, 2);
  assert.ok(ids.every((id) => /^[A-Za-z0-9_-]{1,128}$/.test(id)));
  assert.deepEqual(toIslandPack([item({ id: 'legacy id/1', kana: 'ねこ', kind: 'word' })]).islands[0].items[0].id, ids[0]);
  assert.equal(toAnki(pack).trimEnd().split('\n').length, 7 + 2);
});

test('empty fields are left out, a missing translation stays an empty English entry', () => {
  const [only] = toIslandPack([item({ originalJp: ' ', romaji: '', translation: '', chapterTitle: '', savedAt: Number.NaN })])
    .islands[0].items;
  assert.deepEqual(only, {
    id: 'sentence_1a2b3c4d5e6f7a8b',
    kind: 'sentence',
    kana: 'まって ください！',
    translation: { en: '' },
    context: { work: 'ほしの まち' },
  });
});

test('the file has no byte order mark, ends with a newline and reads back the same', () => {
  const pack = toIslandPack([item({})], '2026-12-20T09:30:00.000Z');
  const text = stringifyIslandPack(pack);
  assert.notEqual(text.charCodeAt(0), 0xfeff);
  assert.ok(text.endsWith('}\n'));
  assert.deepEqual(JSON.parse(text), pack);
  const anki = toAnki(pack);
  assert.ok(anki.startsWith('#separator:tab\n#html:true\n#notetype:Basic\n'));
  assert.ok(anki.endsWith('\n') && !anki.includes('\r'));
});

test('packs over the spec limits are refused instead of cut short', () => {
  const many = Array.from({ length: 301 }, (_, n) => item({ id: `sentence_${n}`, seriesTitle: `Series ${n}`, savedAt: n }));
  assert.throws(() => toIslandPack(many), /at most 300 series/);
  assert.equal(toIslandPack(many.slice(0, 300)).islands.length, 300);
});

test('each language gets its own pack, and Anki gets all of them', () => {
  const thai = item({ id: 'word_th', kind: 'word', kana: 'แมว', originalJp: 'แมว', romaji: 'maeo', translation: 'বিড়াল', lang: 'th', translationLang: 'bn' });
  const packs = toIslandPacks([thai, item({})]);
  assert.deepEqual(packs.map((pack) => pack.language), ['ja', 'th']);
  assert.deepEqual(packs[1].islands[0].items[0].translation, { bn: 'বিড়াল' });
  const anki = toAnki(...packs);
  assert.match(anki, /<div lang="th">แมว<\/div>\t<b>বিড়াল<\/b>/);
  assert.equal(anki.match(/^#guid/gm)?.length, 1);
});

test('the synthetic interoperability exports still match their recorded bytes', () => {
  const receipt = readFileSync(new URL('../../scripts/island-interop.sha256', import.meta.url), 'utf8').trim().split('\n');
  const actual = Object.entries(islandInteropExamples)
    .map(([file, content]) => `${createHash('sha256').update(content).digest('hex')}  ${file}`);
  assert.deepEqual(receipt.sort(), actual.sort());
});

test('v2 retains original spaces, saved readings, meaning, source and stable identity', () => {
  const source = item({
    lang: 'th',
    kana: 'ท่า เรือ',
    originalJp: ' ท่าเรือ！ ',
    romaji: ' thāruea ',
    translationLang: 'fr',
    translation: ' l’embarcadère ',
    seriesTitle: ' Récit ',
    chapterTitle: ' Arrivée ',
    sourcePanelId: 'KP-42-ท่าเรือ',
  });
  const [legacy] = toIslandPacks([source]);
  const [study] = toStudyIslandPacks([source]);
  const [line] = study.islands[0].items;
  assert.equal(study.version, 2);
  assert.equal(study.language, 'th');
  assert.deepEqual(study.app, legacy.app);
  assert.equal(study.islands[0].id, legacy.islands[0].id);
  assert.equal(line.id, legacy.islands[0].items[0].id);
  assert.equal(line.text, source.originalJp);
  assert.equal(line.forms?.spaced.text, source.kana);
  assert.deepEqual(line.forms?.latin, { tag: 'th-Latn', system: 'Romanization', text: source.romaji, latin: true });
  assert.deepEqual(line.translation, { fr: source.translation });
  assert.deepEqual(line.context, { work: source.seriesTitle, section: source.chapterTitle, location: 'panel KP-42-ท่าเรือ' });
  assert.equal(line.origin, undefined);
  assert.throws(() => toStudyIslandPacks([source, item({ originalJp: '' })]), /export could not be made/);
  assert.throws(() => toStudyIslandPacks([{ ...source, originalUnavailable: true }]), /export could not be made/);
});

test('v2 refuses ambiguous saved identities instead of discarding an original', () => {
  const original = item({ id: 'one', originalJp: '文', kana: 'ぶん' });
  const revised = { ...original, originalJp: '分' };
  assert.throws(() => toStudyIslandPacks([original, revised]), /export could not be made/);
  assert.throws(() => toStudyIslandPacks([
    { ...original, id: 'invalid/one' },
    { ...revised, id: 'invalid/two' },
  ]), /export could not be made/);
});
