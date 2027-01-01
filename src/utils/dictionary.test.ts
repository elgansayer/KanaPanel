import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { buildDictionary, offlineDictionaryShards } from '../server/kaikkiDictionary';
import { createDictionaryStore } from '../server/dictionaries';
import { lineWords } from './comicLine';
import {
  cleanDictionaryAttribution,
  dictionaryEntries,
  dictionaryKeys,
  dictionaryPackKey,
  dictionaryReply,
  dictionaryShard,
  isDictionaryPack,
} from './dictionary';
import { sanitizeIslandItems } from './readerState';
import { toAnki, toIslandPack } from './islandPack';

const snapshot = '2026-10-01';
const fixture = (lang: string, word: string, gloss: string, forms?: { form: string; tags: string[] }[]) => ({
  lang_code: lang,
  word,
  senses: [{ glosses: [gloss] }],
  forms,
});

test('indexes headwords and forms in the original and expanded languages', () => {
  const cases = [
    { source: 'en', text: 'books', row: fixture('en', 'book', 'a work with pages', [{ form: 'books', tags: ['plural'] }]) },
    { source: 'ja', text: 'たべた', row: fixture('ja', '食べる', 'to eat', [{ form: '食べた', tags: ['past'] }, { form: 'たべた', tags: ['hiragana'] }]) },
    { source: 'zh', text: '電腦', row: fixture('zh', '电脑', 'computer', [{ form: '電腦', tags: ['traditional'] }]) },
    { source: 'ko', text: '먹었다', row: fixture('ko', '먹다', 'to eat', [{ form: '먹었다', tags: ['past'] }]) },
    { source: 'th', text: 'แมว', row: fixture('th', 'แมว', 'cat', [{ form: 'mɛɛo', tags: ['romanization'] }]) },
    { source: 'ar', text: 'كتاب', row: fixture('ar', 'كِتَاب', 'book') },
    { source: 'es', text: 'niños', row: fixture('es', 'niño', 'boy', [{ form: 'niños', tags: ['plural'] }]) },
    { source: 'fr', text: 'école', row: fixture('fr', 'école', 'school') },
    { source: 'de', text: 'Häuser', row: fixture('de', 'Haus', 'house', [{ form: 'Häuser', tags: ['plural'] }]) },
    { source: 'it', text: 'gatto', row: fixture('it', 'gatto', 'cat') },
    { source: 'pt', text: 'coração', row: fixture('pt', 'coração', 'heart') },
    { source: 'nl', text: 'fiets', row: fixture('nl', 'fiets', 'bicycle') },
    { source: 'pl', text: 'żaba', row: fixture('pl', 'żaba', 'frog') },
    { source: 'ru', text: 'дом', row: fixture('ru', 'дом', 'house') },
  ] as const;
  for (const { source, text, row } of cases) {
    const builder = buildDictionary(source);
    builder.add(row);
    const shards = builder.shards();
    const keys = dictionaryKeys(text, '', source);
    const key = keys.at(-1)!;
    const result = dictionaryReply(dictionaryEntries(shards[dictionaryShard(key)], key) ?? [], snapshot);
    assert.equal(result?.translation, row.senses[0].glosses[0], source);
    assert.deepEqual(result?.dictionary, { snapshot, words: [row.word] });
    if (source === 'th') assert.equal(result?.reading, 'mɛɛo');
    const pack = { version: 1, source, target: 'en', snapshot, shards: offlineDictionaryShards(shards, 50_000) };
    assert.equal(isDictionaryPack(pack, source), true);
    assert.equal(isDictionaryPack({ ...pack, target: 'fr' }, source), false);
  }
});

test('follows reliable lemma links and uses the printed Japanese spelling before kana', () => {
  const builder = buildDictionary('ja');
  builder.add(fixture('ja', '橋', 'bridge', [{ form: 'はし', tags: ['hiragana'] }]));
  builder.add(fixture('ja', '箸', 'chopsticks', [{ form: 'はし', tags: ['hiragana'] }]));
  builder.add(fixture('ja', 'はし', 'edge'));
  builder.add({
    lang_code: 'ja', word: 'お箸', senses: [{ glosses: ['form of 箸'], alt_of: [{ word: '箸' }] }],
  });
  const shards = builder.shards();
  const result = (text: string, written: string) => dictionaryKeys(text, written, 'ja').flatMap((key) =>
    dictionaryEntries(shards[dictionaryShard(key)], key) ?? [],
  ).map((entry) => entry.glosses[0]);
  assert.deepEqual(result('はし', '橋'), ['bridge']);
  assert.deepEqual(result('はし', '箸'), ['chopsticks']);
  assert.deepEqual(result('はし', 'お箸'), ['chopsticks']);
  assert.deepEqual(result('はし', '端'), []);
  assert.deepEqual(result('はし', ''), ['edge', 'bridge', 'chopsticks']);
});

test('reuses dialogue segmentation before looking up Thai and Chinese words', () => {
  for (const [lang, text, spaced, token] of [
    ['th', 'ฉันรักแมว', 'ฉัน รัก แมว', 'แมว'],
    ['zh-Hant', '我愛電腦', '我 愛 電腦', '電腦'],
  ]) {
    const result = lineWords({ lang, original_jp: text, spaced_kana: spaced, speaker_id: 'A' });
    assert.ok(result.some((word) => dictionaryKeys(word.kana, word.surface, lang === 'th' ? 'th' : 'zh').includes(token)));
  }
});

test('looks up a tapped word in dialogue in all six original dictionary languages', () => {
  const cases = [
    { lang: 'en', source: 'en', text: 'I read books.', token: 'books',
      row: fixture('en', 'book', 'a work with pages', [{ form: 'books', tags: ['plural'] }]) },
    { lang: 'ja', source: 'ja', text: '猫が鳴く。', token: '猫', row: fixture('ja', '猫', 'cat') },
    { lang: 'zh-Hant', source: 'zh', text: '我愛電腦。', token: '電腦',
      row: fixture('zh', '电脑', 'computer', [{ form: '電腦', tags: ['traditional'] }]) },
    { lang: 'ko', source: 'ko', text: '빵을 먹었다.', token: '먹었다',
      row: fixture('ko', '먹다', 'to eat', [{ form: '먹었다', tags: ['past'] }]) },
    { lang: 'th', source: 'th', text: 'ฉันรักแมว', token: 'แมว', row: fixture('th', 'แมว', 'cat') },
    { lang: 'ar', source: 'ar', text: 'هذا كتاب.', token: 'كتاب', row: fixture('ar', 'كِتَاب', 'book') },
  ] as const;
  for (const { lang, source, text, token, row } of cases) {
    const builder = buildDictionary(source);
    builder.add(row);
    const shards = builder.shards();
    const words = lineWords({ lang, original_jp: text, spaced_kana: '', speaker_id: 'A' });
    const tapped = words.find((word) => word.surface === token && !word.isPunctuation);
    assert.ok(tapped, `${lang} dialogue contains the tapped word`);
    const entries = dictionaryKeys(tapped.kana, tapped.surface, source)
      .flatMap((key) => dictionaryEntries(shards[dictionaryShard(key)], key) ?? []);
    const result = dictionaryReply(entries, snapshot);
    assert.equal(result?.translation, row.senses[0].glosses[0], lang);
    assert.deepEqual(result?.dictionary?.words, [row.word], lang);
  }
});

test('keeps definitions for both a headword and its unrelated inflected senses', () => {
  const builder = buildDictionary('en');
  builder.add({ lang_code: 'en', word: 'saw', senses: [
    { glosses: ['a cutting tool', 'a musical instrument', 'a maxim'] },
    { glosses: ['past of see'], form_of: [{ word: 'see' }] },
  ] });
  builder.add(fixture('en', 'see', 'to perceive with the eyes'));
  const shards = builder.shards();
  const result = dictionaryReply(dictionaryEntries(shards[dictionaryShard('saw')], 'saw') ?? [], snapshot);
  assert.equal(result?.translation, 'a cutting tool · to perceive with the eyes · a musical instrument');
  assert.deepEqual(result?.dictionary?.words, ['saw', 'see']);
});

test('caps matches for Arabic forms that share the same unvocalized spelling', () => {
  const builder = buildDictionary('ar');
  for (const [form, gloss] of [
    ['كتب', 'to write'], ['كُتُب', 'books'], ['كُتِبَ', 'was written'], ['كَتَّبَ', 'to make someone write'],
  ]) builder.add(fixture('ar', form, gloss));
  const shards = builder.shards();
  const entries = shards[dictionaryShard('كتب')]['كتب'];
  assert.deepEqual(entries.map(({ word }) => word), ['كتب', 'كُتُب', 'كُتِبَ']);
});

test('resolves forms on alternative spellings while avoiding circular lemma links', () => {
  const builder = buildDictionary('en');
  builder.add({
    lang_code: 'en', word: 'colour', senses: [{ alt_of: [{ word: 'color' }] }],
    forms: [{ form: 'colours', tags: ['plural'] }],
  });
  builder.add({ lang_code: 'en', word: 'color', senses: [
    { glosses: ['a visual property'] }, { alt_of: [{ word: 'colour' }] },
  ] });
  const shards = builder.shards();
  for (const key of ['colour', 'colours', 'color']) {
    const result = dictionaryReply(dictionaryEntries(shards[dictionaryShard(key)], key) ?? [], snapshot);
    assert.equal(result?.translation, 'a visual property', key);
    assert.deepEqual(result?.dictionary?.words, ['color']);
  }
});

test('reads server dictionary shards, falls back on unsupported targets and keeps saved attribution', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'kanapanel-dictionary-test-'));
  try {
    const source = 'zh';
    const word = '電腦';
    const shard = dictionaryShard(word);
    const builder = buildDictionary(source);
    builder.add(fixture(source, word, 'computer'));
    await mkdir(path.join(root, source));
    await writeFile(path.join(root, source, 'snapshot'), snapshot);
    const malformedKey = '壞';
    const malformedShard = dictionaryShard(malformedKey);
    const shards = builder.shards();
    await writeFile(path.join(root, source, `${shard}.json`), JSON.stringify(shards[shard]));
    await writeFile(path.join(root, source, `${malformedShard}.json`), JSON.stringify({
      ...shards[malformedShard], [malformedKey]: [{ word: malformedKey, glosses: null }],
    }));
    const dictionaries = createDictionaryStore(root);
    const found = await dictionaries.lookup(word, word, 'zh-Hant', 'en');
    assert.equal(found?.translation, 'computer');
    assert.equal(await dictionaries.lookup(word, word, 'zh-Hant', 'ar'), null);
    assert.equal(await dictionaries.lookup('missing', '', 'zh-Hans', 'en'), null);
    assert.equal(await dictionaries.lookup('constructor', '', '../../anything', 'en'), null);
    const entry = sanitizeIslandItems([{
      id: 'dictionary-example', kind: 'word', kana: word, lang: 'zh-Hant',
      translation: found?.translation, dictionary: found?.dictionary,
    }])[0];
    assert.deepEqual(entry.dictionary, { snapshot, words: [word] });
    const pack = toIslandPack([entry], undefined, 'zh-Hant');
    assert.match(toAnki(pack), /Adapted from Wiktionary.*https:\/\/creativecommons.org\/licenses\/by-sa\/4\.0\//);
    assert.equal(cleanDictionaryAttribution({ snapshot, words: ['../../'] }), undefined);
    assert.equal(await dictionaries.lookup(malformedKey, malformedKey, 'zh-Hant', 'en'), null);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});


test('keeps localized glosses, offline pack metadata and attribution separate from English', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'kanapanel-localized-dictionary-test-'));
  try {
    const source = 'es';
    const word = 'gato';
    const shard = dictionaryShard(word);
    for (const [target, gloss] of [['en', 'cat'], ['fr', 'chat']] as const) {
      const builder = buildDictionary(source);
      builder.add(fixture(source, word, gloss));
      const shards = builder.shards();
      const directory = path.join(root, dictionaryPackKey(source, target));
      await mkdir(directory, { recursive: true });
      await writeFile(path.join(directory, 'snapshot'), snapshot);
      await writeFile(path.join(directory, `${shard}.json`), JSON.stringify(shards[shard]));
      const pack = { version: target === 'en' ? 1 : 2, source, target, snapshot, shards };
      assert.equal(isDictionaryPack(pack, source, target), true);
      assert.equal(isDictionaryPack(pack, source, 'it'), false);
    }
    const dictionaries = createDictionaryStore(root);
    assert.equal((await dictionaries.lookup(word, '', source, 'en'))?.translation, 'cat');
    assert.equal(await dictionaries.lookup(word, '', source, 'de'), null);
    const localized = await dictionaries.lookup(word, '', source, 'fr-CA');
    assert.equal(localized?.translation, 'chat');
    assert.deepEqual(localized?.dictionary, { snapshot, words: [word], edition: 'fr' });
    assert.equal(cleanDictionaryAttribution({ ...localized?.dictionary, edition: '../en' }), undefined);

    const saved = sanitizeIslandItems([{
      id: 'localized-example', kind: 'word', kana: word, lang: source, translationLang: 'fr',
      translation: localized?.translation, dictionary: localized?.dictionary,
    }]);
    const pack = toIslandPack(saved, undefined, source);
    assert.match(toAnki(pack), /https:\/\/fr\.wiktionary\.org\/wiki\/gato/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});


test('large server shards evict the least recently used data before cache memory grows', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'kanapanel-dictionary-cache-test-'));
  try {
    const directory = path.join(root, 'en');
    await mkdir(directory);
    await writeFile(path.join(directory, 'snapshot'), snapshot);
    const writeShard = (word: string, description: string) =>
      writeFile(path.join(directory, `${dictionaryShard(word)}.json`), JSON.stringify({
        [word]: [{ word, glosses: [description] }],
      }));
    const before = 'A'.repeat(80);
    const after = 'B'.repeat(80);
    await writeShard('cat', before);
    await writeShard('book', before);
    const store = createDictionaryStore(root, 150);
    const lookup = (word: string) => store.lookup(word, word, 'en', 'en');
    assert.equal((await lookup('cat'))?.translation, before);
    await writeShard('cat', after);
    assert.equal((await lookup('cat'))?.translation, before, 'a small shard is reused');
    await lookup('book');
    assert.equal((await lookup('cat'))?.translation, after, 'the older shard was evicted');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
