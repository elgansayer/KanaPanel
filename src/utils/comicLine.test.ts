import assert from 'node:assert/strict';
import test from 'node:test';
import type { DialogueEntry, LanguageIslandItem } from '../types/reader';
import { mapCharIndexToTokenIndex } from './speechSync';
import {
  alternateLineText,
  islandStudyLine,
  islandStudyTranslation,
  lineRomanization,
  lineSyncTokens,
  lineText,
  lineToCopy,
  lineTranslation,
  lineWords,
  automaticWordBoundaries,
  lineWordBoundaryParts,
  splitWordAt,
  mainLanguage,
  needsTranslation,
  selectableLine,
  shownLine,
  rubyReading,
  shownTranslation,
  withTranslation,
} from './comicLine';

const line = (lang: string | undefined, text: string, spaced = text, more: Partial<DialogueEntry> = {}): DialogueEntry => ({
  speaker_id: 'Girl', lang, original_jp: text, spaced_kana: spaced, ...more,
});
/** Puts the words together the way they are shown. */
const shown = (entry: DialogueEntry) => lineWords(entry).map((w) => w.kana + (w.spaceAfter ? ' ' : '')).join('');
/** The large text in the letters that the reader chose. */
const large = (entry: DialogueEntry, letters: 'own' | 'latin' | 'zhuyin', showOriginalJp = false) => {
  const { words, lang } = shownLine(entry, { letters, showOriginalJp });
  return { text: words.map((w) => w.text + (w.spaceAfter ? ' ' : '')).join(''), lang, tappable: words.every((w) => w.isPunctuation || w.word) };
};
const tappable = (entry: DialogueEntry) => lineWords(entry).filter((w) => !w.isPunctuation).map((w) => w.kana);

test('a line without a language is Japanese, as in every comic saved before 1.3.0', () => {
  const old = line(undefined, '猫です。', 'ねこ です。');
  assert.equal(shown(old), 'ねこ です。');
  assert.equal(lineRomanization(old), 'neko desu.');
  assert.equal(large(old, 'own', true).text, '猫です。');
  assert.equal(lineText(old, { showOriginalJp: true }), '猫です。');
});

test('a comma without a space after it does not join two Japanese words', () => {
  const entry = line('ja', 'はい、お魚だよ。', 'はい、おさかな だよ。');
  assert.equal(shown(entry), 'はい、 おさかな だよ。');
  assert.equal(tappable(entry).length, 3);
  assert.equal(large(entry, 'latin').text, 'hai, osakana dayo.');
});

test('until a line is translated for the reader, its English translation is shown', () => {
  const old = line(undefined, '猫', 'ねこ', { translation_en: 'Cat' });
  assert.deepEqual(shownTranslation(old, 'fr'), { text: 'Cat', lang: 'en' });
  assert.ok(needsTranslation(old, 'fr'));
  assert.deepEqual(shownTranslation(withTranslation(old, 'fr', 'Chat'), 'fr'), { text: 'Chat', lang: 'fr' });
  assert.equal(shownTranslation(old, 'ja'), null);
  assert.equal(shownTranslation(line('en', 'Cat', 'Cat', { translation_en: 'Cat' }), 'fr'), null);
  assert.equal(needsTranslation(withTranslation(old, 'zh-Hans', '猫咪'), 'zh-Hant'), false, 'the other Chinese script will do');
});

test('Thai has tappable words but no spaces that the comic does not have', () => {
  const thai = line('th', 'หนาวใช่ไหม กลับบ้านกันเถอะ!', 'หนาว ใช่ไหม กลับบ้าน กันเถอะ!');
  assert.deepEqual(tappable(thai), ['หนาว', 'ใช่', 'ไหม', 'กลับ', 'บ้าน', 'กัน', 'เถอะ']);
  assert.equal(shown(thai), 'หนาวใช่ไหม กลับบ้านกันเถอะ!');
});

test('a selectable Japanese line keeps its printed kanji text', () => {
  assert.deepEqual(selectableLine(line('ja', '猫です。', 'ねこ です。')), {
    text: '猫です。',
    lang: 'ja',
    dir: 'ltr',
  });
});

test('a selectable Arabic line is right to left and keeps its printed text', () => {
  const arabic = line('ar', 'مرحبا بالعالم');
  assert.deepEqual(selectableLine(arabic), {
    text: 'مرحبا بالعالم',
    lang: 'ar',
    dir: 'rtl',
  });
});

test('a copied Japanese line keeps its printed kanji, not the spaced kana', () => {
  assert.deepEqual(lineToCopy(line('ja', '猫です。', 'ねこ です。')), {
    text: '猫です。',
    lang: 'ja',
    dir: 'ltr',
  });
});

test('a copied multiline line keeps its inner line break and drops outer spaces', () => {
  assert.deepEqual(lineToCopy(line('fr', '  Bonjour\nle monde  ')), {
    text: 'Bonjour\nle monde',
    lang: 'fr',
    dir: 'ltr',
  });
});

test('a copied vertical line is the same as the horizontal one', () => {
  const horizontal = line('ja', '猫です。', 'ねこ です。');
  const vertical = line('ja', '猫です。', 'ねこ です。', { vertical: true });
  assert.deepEqual(lineToCopy(vertical), lineToCopy(horizontal));
});

test('a copied Arabic line is right to left', () => {
  assert.deepEqual(lineToCopy(line('ar', 'مرحبا بالعالم')), {
    text: 'مرحبا بالعالم',
    lang: 'ar',
    dir: 'rtl',
  });
});

test('a selectable Thai line keeps its own spaces', () => {
  const thai = line('th', 'หนาวใช่ไหม กลับบ้านกันเถอะ!', 'หนาว ใช่ไหม กลับบ้าน กันเถอะ!');
  assert.equal(selectableLine(thai).text, 'หนาวใช่ไหม กลับบ้านกันเถอะ!');
});

test('Thai words are found on the device when the AI did not mark them, or changed the text', () => {
  for (const spaced of ['ฉันหิว', 'ฉัน หิวข้าว']) {
    const thai = line('th', 'ฉันหิว', spaced);
    assert.deepEqual(tappable(thai), ['ฉัน', 'หิว']);
    assert.equal(shown(thai), 'ฉันหิว');
  }
});

test('word type boundaries do not override paired Chinese pronunciations', () => {
  const original = line('zh-Hant', '你好嗎', '你好 嗎', { romaji: 'nǐhǎo ma' });
  const tagged = {
    ...original,
    tokens: [{ surface: '你', kana: '你', wordType: 'pronoun' }, { surface: '好嗎', kana: '好嗎', wordType: 'adjective' }],
  } satisfies DialogueEntry;
  assert.deepEqual(lineWords(tagged), lineWords(original));
  assert.deepEqual(large(tagged, 'latin'), large(original, 'latin'));
  assert.deepEqual(large(tagged, 'zhuyin'), large(original, 'zhuyin'));
});

test('Bangla, Arabic and English keep their own spaces and punctuation', () => {
  for (const [lang, text, words] of [
    ['bn', 'আরে, বৃষ্টি পড়ছে।', ['আরে', 'বৃষ্টি', 'পড়ছে']],
    ['ar', 'أين قبعتي؟', ['أين', 'قبعتي']],
    ['en', '“Wait… don’t go!”', ['Wait', 'don’t', 'go']],
  ] as const) {
    assert.deepEqual(tappable(line(lang, text)), words);
    assert.equal(shown(line(lang, text)), text);
  }
});

test('only Japanese has kana', () => {
  assert.deepEqual(large(line('zh-Hans', '下雨了。', '下雨 了。'), 'own'), { text: '下雨了。', lang: 'zh-Hans', tappable: true });
  assert.equal(lineText(line('zh-Hans', '下雨了。', '下雨 了。'), { showOriginalJp: false }), '下雨了。');
});

test('the romanization helper does not substitute IPA or guess missing Thai readings', () => {
  assert.equal(lineRomanization(line('th', 'ฝน', 'ฝน', { pronunciation: 'fǒn' })), '');
  assert.equal(lineRomanization(line('th', 'ฝน', 'ฝน', { romaji: 'fon' })), 'fon');
});

test('a line can be shown in Latin letters, and its words can still be tapped', () => {
  assert.deepEqual(large(line(undefined, '猫です。', 'ねこ です。'), 'latin'), { text: 'neko desu.', lang: 'ja-Latn', tappable: true });
  assert.deepEqual(large(line('zh-Hans', '你好，下雨了。', '你好， 下雨 了。', { romaji: 'nǐhǎo, xiàyǔ le' }), 'latin'), { text: 'nǐhǎo, xiàyǔ le.', lang: 'zh-Latn', tappable: true });
  assert.deepEqual(large(line('ko', '비가 오네.', undefined, { romaji: 'biga one' }), 'latin'), { text: 'biga one.', lang: 'ko-Latn', tappable: true });
  assert.deepEqual(large(line('ar', 'أين قبعتي؟', undefined, { romaji: 'ayna qubbaʿatī?' }), 'latin'), { text: 'ayna qubbaʿatī?', lang: 'ar-Latn', tappable: true });
  assert.equal(large(line('fr', 'Il pleut.'), 'latin').lang, 'fr');
});

test('Chinese can be shown in zhuyin, other languages cannot', () => {
  assert.deepEqual(large(line('zh-Hant', '下雨了。', '下雨 了。', { romaji: 'xiàyǔ le' }), 'zhuyin'), { text: 'ㄒㄧㄚˋ ㄩˇ ˙ㄌㄜ.', lang: 'zh-Bopo', tappable: true });
  assert.equal(large(line('ko', '비', undefined, { romaji: 'bi' }), 'zhuyin').text, '비');
});

test('alternate text keeps Pinyin available with Zhuyin and shows the original under romanization', () => {
  const chinese = line('zh-Hant', '下雨了。', '下雨 了。', { romaji: 'xiàyǔ le' });
  const settings = { letters: 'zhuyin', showOriginalJp: true } as const;
  assert.deepEqual(alternateLineText(chinese, 'zh-Bopo', settings), { text: 'xiàyǔ le', lang: 'zh-Latn' });
  assert.deepEqual(alternateLineText(chinese, 'zh-Latn', settings), { text: '下雨了。', lang: 'zh-Hant' });
  assert.equal(alternateLineText(line('es', 'Llueve.'), 'es', settings), undefined);
});

test('when the sounds do not match the words, a tap asks about the line, and nothing is marked while it is spoken', () => {
  const thai = line('th', 'ไม่ได้', 'ไม่ได้', { romaji: 'mai dai yu' });
  assert.deepEqual(large(thai, 'latin'), { text: 'mai dai yu ', lang: 'th-Latn', tappable: false });
  assert.deepEqual(lineSyncTokens(thai, { letters: 'latin', showOriginalJp: false }), []);
  assert.deepEqual(alternateLineText(thai, 'th', { letters: 'own', showOriginalJp: true }), { text: 'mai dai yu', lang: 'th-Latn' });
  assert.ok(lineWords(thai).every(({ romaji }) => romaji === ''), 'unpaired line readings do not become word readings');
  assert.equal(large(line('th', 'ฝน'), 'latin').text, 'ฝน', 'without any sound the comic stays as printed');
});

test('a word is marked while it is spoken in whatever letters it is shown', () => {
  const entry = line('zh-Hans', '下雨了。', '下雨 了。', { romaji: 'xiàyǔ le' });
  for (const letters of ['own', 'latin', 'zhuyin'] as const) {
    assert.deepEqual(lineSyncTokens(entry, { letters, showOriginalJp: false }).map((token) => token.text), ['下雨', '了', '。']);
  }
});

test('with a phone voice the word that is marked is the one that is spoken, although kana is longer than kanji', () => {
  const settings = { letters: 'own', showOriginalJp: false } as const;
  const free = line('ja', '寒いでしょう？', 'さむい でしょう？', {
    tokens: [['寒い', 'さむい'], ['でしょう', 'でしょう'], ['？', '？']].map(([surface, kana]) => ({ surface, kana, romaji: '', gloss: '' })),
  });
  assert.equal(mapCharIndexToTokenIndex(lineSyncTokens(free, settings), 2, '寒いでしょう？'), 1);
  // Comics that AI read do not say which characters a word has
  const read = lineSyncTokens(line('ja', '寒いでしょう？', 'さむい でしょう？'), settings);
  assert.deepEqual([0, 2, 4].map((at) => mapCharIndexToTokenIndex(read, at, '寒いでしょう？')), [0, 1, 1]);
});

test('a translation belongs to the language of its reader', () => {
  const japanese = line(undefined, '猫', 'ねこ', { translation_en: 'cat' });
  assert.equal(lineTranslation(japanese, 'en'), 'cat');
  assert.equal(lineTranslation(japanese, 'th'), '', 'English must not be shown as Thai');
  assert.ok(needsTranslation(japanese, 'th'));
  const both = withTranslation(japanese, 'th', 'แมว');
  assert.equal(lineTranslation(both, 'th'), 'แมว');
  assert.equal(lineTranslation(both, 'en'), 'cat');
  assert.ok(!needsTranslation(both, 'th'));
});

test('a reader needs no translation of a comic in their own language', () => {
  assert.ok(!needsTranslation(line('th', 'ฝน'), 'th'));
});

test('a comic has the language of most of its lines', () => {
  assert.equal(mainLanguage([{ dialogues: [{ lang: 'th' }, {}] }, { dialogues: [{ lang: 'th' }] }]), 'th');
  assert.equal(mainLanguage([{ dialogues: [{}] }]), 'ja');
  assert.equal(mainLanguage([{ dialogues: [] }]), null);
});

test('printed Japanese keeps taps and speech aligned across compounds, kana and punctuation', () => {
  const settings = { letters: 'own', showOriginalJp: true } as const;
  const entry = line('ja', '学校で、食べる。', 'がっこう で、たべる。', {
    tokens: [['学校', 'がっこう'], ['で', 'で'], ['、', '、'], ['食べる', 'たべる'], ['。', '。']]
      .map(([surface, kana]) => ({ surface, kana, gloss: '', romaji: '' })),
  });
  const { words } = shownLine(entry, settings);
  assert.deepEqual(words.map(w => w.text), ['学校', 'で', '、', '食べる', '。']);
  assert.equal(words[3].word?.kana, 'たべる');
  assert.equal(mapCharIndexToTokenIndex(lineSyncTokens(entry, settings), 4, entry.original_jp), 3);
  assert.deepEqual(rubyReading('食べる', 'たべる'), { before: '', base: '食', after: 'べる', sound: 'た' });
  assert.equal(rubyReading('学校', 'がっこう')?.sound, 'がっこう');
  assert.equal(rubyReading('お茶', 'おちゃ')?.sound, 'ちゃ');
  assert.equal(rubyReading('取り出す', 'とりだす'), null);
  assert.equal(rubyReading('食べる', 'たべた'), null);
  assert.equal(rubyReading('かな', 'かな'), null);
  entry.tokens![0].surface = '大学';
  const partial = shownLine(entry, settings).words;
  assert.equal(partial[0].word?.surface, '学校');
  assert.equal(partial[0].word?.romaji, '');
  assert.equal(partial.at(-2)?.word?.kana, 'たべる');
});

test('a saved line keeps Google attribution only for translations from the offline translator', () => {
  let entry = withTranslation(line('th', 'แมว'), 'en', 'Cat', true);
  entry = withTranslation(entry, 'ar', 'قطة', true);
  assert.deepEqual(entry.google_translated_languages, ['en', 'ar']);
  entry = withTranslation(entry, 'en', 'A cat');
  assert.deepEqual(entry.google_translated_languages, ['ar']);
  assert.equal(lineTranslation(entry, 'ar'), 'قطة');
});

test('words are separated at internal punctuation, keeping contractions, joiners and decimals', () => {
  const text = 'Go…now — re-read 1.5, l’arbre!';
  assert.deepEqual(tappable(line('en', text)), ['Go', 'now', 're-read', '1.5', 'l’arbre']);
  assert.equal(shown(line('en', text)), text);
  const persian = 'می‌روم؛چرا؟';
  assert.deepEqual(tappable(line('fa', persian)), ['می‌روم', 'چرا']);
  assert.equal(shown(line('fa', persian)), persian);
});

test('OCR boundaries cannot create a word that crosses a printed space', () => {
  const entry = line('zh-Hans', '你好 下雨了。', '你好下 雨 了。');
  assert.deepEqual(tappable(entry), ['你好', '下雨', '了']);
  assert.equal(shown(entry), '你好 下雨了。');
});

test('Thai words with pronunciation guides keep their validated boundaries', () => {
  const thai = line('th', 'หนาวใช่ไหม!', 'หนาว ใช่ไหม!', { romaji: 'nao chaimai' });
  assert.deepEqual(lineWords(thai).map(({ surface, romaji }) => [surface, romaji]), [
    ['หนาว', 'nao'], ['ใช่ไหม', 'chaimai'], ['!', ''],
  ]);
  const incomplete = { ...thai, romaji: 'nao' };
  assert.deepEqual(tappable(incomplete), ['หนาว', 'ใช่', 'ไหม']);
  assert.ok(lineWords(incomplete).every(({ romaji }) => !romaji));
});

test('printed Japanese finds legacy readings between kana particles', () => {
  const settings = { letters: 'own', showOriginalJp: true } as const;
  const entry = line('ja', '昨日は映画を見ました。', 'きのう は えいが を みました。');
  const words = shownLine(entry, settings).words.filter(({ isPunctuation }) => !isPunctuation);
  assert.deepEqual(words.map(({ text, word }) => [text, word?.kana]), [
    ['昨日', 'きのう'], ['は', 'は'], ['映画', 'えいが'], ['を', 'を'], ['見ました', 'みました'],
  ]);
  assert.equal(mapCharIndexToTokenIndex(lineSyncTokens(entry, { ...settings, showOriginalJp: false }), 6, entry.original_jp), 4);
});

test('unread Japanese kanji have tap targets without mislabelled pronunciation', () => {
  const entry = line('ja', '図書館に行った。');
  assert.deepEqual(tappable(entry), ['図書館', 'に', '行った']);
  assert.equal(large(entry, 'own', true).tappable, true);
  assert.equal(lineRomanization(entry), '');
  assert.equal(lineWords(entry)[0].romaji, '');
  assert.deepEqual(tappable(line('ja', '本を読みました。')), ['本', 'を', '読みました']);
});

test('reader joins preserve spaces, hard punctuation and every source offset', () => {
  const source = line('en', 'New York… again!');
  assert.deepEqual(automaticWordBoundaries(source), [4]);
  const corrected = { ...source, word_boundaries: [] };
  assert.deepEqual(tappable(corrected), ['New York', 'again']);
  assert.equal(shown(corrected), source.original_jp);
  assert.deepEqual(lineSyncTokens(corrected, { letters: 'own', showOriginalJp: true }).map(({ text }) => text), ['New York', '…', 'again', '!']);
  assert.deepEqual(lineWordBoundaryParts(corrected).map(({ text, start, end }) => [text, start, end]), [
    ['New York', 0, 8], ['…', 8, 9], ['again', 10, 15], ['!', 15, 16],
  ]);
});

test('reader splits follow grapheme boundaries and invalid stored cuts are ignored', () => {
  assert.deepEqual(splitWordAt('مَعًا'), [2, 4]);
  assert.deepEqual(splitWordAt('𠮷野'), [2]);
  assert.deepEqual(splitWordAt('கி'), []);
  const source = line('ar', 'مَعًا؟');
  assert.deepEqual(tappable({ ...source, word_boundaries: [2] }), ['مَ', 'عًا']);
  assert.deepEqual(tappable({ ...source, word_boundaries: [1] }), ['مَعًا']);
  assert.equal(shown({ ...source, word_boundaries: [2] }), source.original_jp);
});

test('reader joins keep aligned Japanese readings and splits leave uncertain readings empty', () => {
  const source = line('ja', '学校で帰る。', 'がっこう で かえる。', {
    tokens: [{ surface: '学校', kana: 'がっこう' }, { surface: 'で', kana: 'で' }, { surface: '帰る', kana: 'かえる' }, { surface: '。', kana: '。' }],
  });
  assert.deepEqual(automaticWordBoundaries(source), [2, 3]);
  const joined = { ...source, word_boundaries: [3] };
  const split = { ...source, word_boundaries: [1, 2, 3] };
  const settings = { letters: 'own', showOriginalJp: true } as const;
  assert.deepEqual(shownLine(joined, settings).words.map(({ text }) => text), ['学校で', '帰る', '。']);
  assert.deepEqual(lineWords(joined).slice(0, 1).map(({ surface, kana, romaji }) => [surface, kana, romaji]), [['学校で', 'がっこうで', 'gakkou de']]);
  assert.deepEqual(lineWords(split).slice(0, 2).map(({ surface, romaji }) => [surface, romaji]), [['学', ''], ['校', '']]);
  assert.equal(lineRomanization(split), 'gakkou de kaeru.');
});

test('a corrected split without aligned readings keeps taps in Latin and zhuyin modes', () => {
  const source = line('zh-Hans', '我们一起走。', '我们 一起 走。', { romaji: 'wǒmen yìqǐ zǒu.' });
  const corrected = { ...source, word_boundaries: [1, 2, 4] };
  for (const letters of ['latin', 'zhuyin'] as const) {
    const display = shownLine(corrected, { letters, showOriginalJp: true });
    assert.equal(display.lang, 'zh-Hans');
    assert.deepEqual(display.words.filter(({ isPunctuation }) => !isPunctuation).map(({ word }) => word?.surface), ['我', '们', '一起', '走']);
  }
});

test('saved lines use reader word segmentation and keep their saved answer in its language', () => {
  const item: LanguageIslandItem = {
    id: 'sentence', kind: 'sentence', kana: 'เด็กสวมหมวก', originalJp: 'เด็กสวมหมวก', lang: 'th',
    romaji: '', translation: 'أين القبعة؟', translationLang: 'ar',
    seriesTitle: '', chapterTitle: '', savedAt: 0,
  };
  const study = islandStudyLine(item);
  assert.deepEqual(tappable(study), ['เด็ก', 'สวม', 'หมวก']);
  assert.equal(shown(study), item.originalJp);
  assert.equal(lineTranslation(study, 'ar'), item.translation);
  assert.equal(lineTranslation(study, 'en'), '');
  assert.deepEqual(shownTranslation(study, 'ar'), { text: item.translation, lang: 'ar' });
});

test('saved lines reuse matching source pronunciation and word boundaries only', () => {
  const item: LanguageIslandItem = {
    id: 'sentence', kind: 'sentence', kana: 'ねこ です。', originalJp: '猫です。',
    romaji: 'neko desu', translation: 'It is a cat.', seriesTitle: '', chapterTitle: '', savedAt: 0,
  };
  const source = line(undefined, item.originalJp, item.kana, {
    word_boundaries: [1], pronunciation: 'ne̞ko̞', translation_en: item.translation,
  });
  assert.equal(islandStudyLine(item, source), source);
  const edited = { ...source, original_jp: '犬です。', spaced_kana: 'いぬ です。' };
  const study = islandStudyLine(item, edited);
  assert.equal(study.pronunciation, undefined);
  assert.equal(study.word_boundaries, undefined);
  assert.equal(study.original_jp, item.originalJp);
  assert.equal(lineTranslation(study, 'en'), item.translation);
});

test('saved words use the matching source word type and pronunciation', () => {
  const item: LanguageIslandItem = {
    id: 'word', kind: 'word', kana: 'เด็ก', originalJp: 'เด็ก', lang: 'th',
    romaji: '', translation: 'child', seriesTitle: '', chapterTitle: '', savedAt: 0,
  };
  const source = line('th', 'เด็กสวมหมวก', 'เด็ก สวม หมวก', {
    tokens: [
      { surface: 'เด็ก', kana: 'เด็ก', wordType: 'noun', pronunciation: 'dèk' },
      { surface: 'สวม', kana: 'สวม', wordType: 'verb' },
      { surface: 'หมวก', kana: 'หมวก', wordType: 'noun' },
    ],
  });
  const study = islandStudyLine(item, source);
  assert.equal(study.original_jp, item.originalJp);
  assert.equal(study.pronunciation, 'dèk');
  assert.equal(lineWords(study)[0].wordType, 'noun');
  assert.equal(islandStudyLine(item, { ...source, lang: 'en' }).pronunciation, undefined);
});

test('a saved sentence can be inspected with a translation added to its source later', () => {
  const item: LanguageIslandItem = {
    id: 'sentence', kind: 'sentence', lang: 'th', kana: 'เด็กสวมหมวก', originalJp: 'เด็กสวมหมวก',
    translation: '', romaji: '', seriesTitle: '', chapterTitle: '', savedAt: 0,
  };
  const source = line('th', item.originalJp, 'เด็ก สวม หมวก', {
    translation_en: 'The child wears a hat.',
  });
  const study = islandStudyLine(item, source);
  assert.deepEqual(islandStudyTranslation(item, study, 'en'), { text: source.translation_en, lang: 'en' });
  assert.deepEqual(islandStudyTranslation(item, study, 'ar'), { text: '', lang: 'ar' });
  const translated = { ...item, translation: 'أين القبعة؟', translationLang: 'ar' };
  assert.deepEqual(islandStudyTranslation(translated, study, 'en'), { text: translated.translation, lang: 'ar' });
});
