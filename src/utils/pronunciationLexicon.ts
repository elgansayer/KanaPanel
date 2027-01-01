import { katakanaToHiragana } from './japaneseLanguage';
import type { PronunciationComparison, PronunciationGuideData, PronunciationPattern } from './pronunciation';

export const KANJIUM_SOURCE = {
  name: 'Uros O. (Kanjium)',
  href: 'https://github.com/mifunetoshiro/kanjium/tree/9ebca4589565c696e7c39e089e2e928ad65f678c',
  license: 'CC BY-SA 4.0',
  licenseUrl: '/licenses/kanjium-LICENSE.txt',
};

export const CMUDICT_SOURCE = {
  name: 'Carnegie Mellon University (CMUdict)',
  href: 'https://github.com/cmusphinx/cmudict/tree/74790861f652b15e4ac49015a90074ad62a27690',
  license: 'CMUdict license',
  licenseUrl: '/licenses/cmudict-LICENSE.txt',
};

type PitchEntry = { text: string; reading: string; accents: Set<number> };
type JapaneseLexicon = {
  byText: Map<string, PitchEntry[]>;
  byReading: Map<string, PitchEntry[]>;
};

const asHiragana = (text: string) => katakanaToHiragana(text.trim().normalize('NFKC'));
const smallKana = /^[ぁぃぅぇぉゃゅょゎ]$/u;

export function japaneseMora(reading: string): string[] {
  const kana = asHiragana(reading);
  if (!/^[ぁ-ゖー]+$/u.test(kana)) return [];
  const mora: string[] = [];
  for (const character of kana) {
    if (smallKana.test(character) && mora.length && !/[んっー]$/u.test(mora.at(-1)!)) {
      mora[mora.length - 1] += character;
    } else {
      mora.push(character);
    }
  }
  return mora;
}

function addEntry(map: Map<string, PitchEntry[]>, key: string, entry: PitchEntry) {
  const entries = map.get(key);
  if (entries) entries.push(entry);
  else map.set(key, [entry]);
}

export function parseJapaneseLexicon(raw: string): JapaneseLexicon {
  const index: JapaneseLexicon = { byText: new Map(), byReading: new Map() };
  for (const row of raw.split(/\r?\n/)) {
    const [spelling, rawKana, codes, ...extra] = row.split('\t');
    if (!spelling || !codes || extra.length || !/^\d+(,\d+)*$/.test(codes)) continue;
    const text = spelling.trim().normalize('NFKC');
    const reading = asHiragana(rawKana || text);
    const mora = japaneseMora(reading);
    if (!mora.length) continue;
    const accents = codes.split(',').map(Number).filter(accent => accent <= mora.length);
    if (!accents.length) continue;
    const old = index.byText.get(text)?.find(entry => entry.reading === reading);
    if (old) {
      accents.forEach(accent => old.accents.add(accent));
      continue;
    }
    const entry = { text, reading, accents: new Set(accents) };
    addEntry(index.byText, text, entry);
    addEntry(index.byReading, reading, entry);
  }
  return index;
}

// Kanjium's plain numeric rows lack part-of-speech information. The named
// particle is used only with vetted nouns. An ellipsis shows continuation
// for other words without presenting an arbitrary spoken phrase.
const PARTICLE_EXAMPLES = new Set([
  '橋:はし', '箸:はし', '端:はし', '飴:あめ', '雨:あめ', '胡椒:こしょう',
]);

function pitchPattern(entry: PitchEntry, accent: number): PronunciationPattern {
  const mora = japaneseMora(entry.reading);
  const hasParticleExample = PARTICLE_EXAMPLES.has(`${entry.text}:${entry.reading}`);
  return {
    units: mora.map((text, i) => ({
      text,
      contour: [i === 0 ? Number(accent === 1) * 4 : (accent === 0 || i < accent) ? 4 : 0],
    })),
    particle: { text: hasParticleExample ? 'が' : '…', contour: [accent === 0 ? 4 : 0] },
    ...(hasParticleExample && { spokenExample: entry.text + 'が' }),
    accent,
    pitchPattern: accent === 0 ? 'heiban'
      : accent === 1 ? 'atamadaka'
      : accent === mora.length ? 'odaka'
      : 'nakadaka',
  };
}

export function japanesePitch(lexicon: JapaneseLexicon, spelling: string, knownReading?: string): PronunciationGuideData | undefined {
  const text = spelling.trim().normalize('NFKC');
  const candidates = lexicon.byText.get(text);
  const reading = knownReading && asHiragana(knownReading);
  // A reading that disagrees with the lexicon can distinguish a different word or an OCR error.
  const selected = reading
    ? candidates?.find(entry => entry.reading === reading)
    : candidates?.length === 1 ? candidates[0] : candidates?.find(entry => asHiragana(text) === entry.reading);
  if (!selected) return undefined;
  const comparisons: PronunciationComparison[] = [];
  const accents = new Set(selected.accents);
  for (const entry of lexicon.byReading.get(selected.reading) ?? []) {
    if (entry.text === text || !/\p{Script=Han}/u.test(entry.text)) continue;
    const accent = [...entry.accents].find(candidate => !accents.has(candidate));
    if (accent === undefined) continue;
    accents.add(accent);
    comparisons.push({ text: entry.text, reading: entry.reading, pattern: pitchPattern(entry, accent) });
    if (comparisons.length === 3) break;
  }
  return {
    kind: 'pitch', locale: 'ja-JP', source: KANJIUM_SOURCE,
    patterns: [...selected.accents].map(accent => pitchPattern(selected, accent)),
    comparisons,
  };
}

// Keep a dictionary's original phoneme groups and identify the vowel nucleus of each
// syllable; splitting consonant clusters would imply syllable boundaries CMUdict lacks.
type EnglishLexicon = Map<string, string[][]>;

export function parseEnglishLexicon(raw: string): EnglishLexicon {
  const index: EnglishLexicon = new Map();
  for (const row of raw.split(/\r?\n/)) {
    const [word, ...phones] = row.split('#', 1)[0].trim().split(/\s+/);
    if (!word || !phones.some(phone => /[012]$/.test(phone))) continue;
    const headword = word.replace(/\(\d+\)$/, '');
    const variants = index.get(headword);
    if (variants) variants.push(phones);
    else index.set(headword, [phones]);
  }
  return index;
}

const ARPABET_VOWELS: Record<string, string> = {
  AA: 'ɑ', AE: 'æ', AH: 'ʌ', AO: 'ɔ', AW: 'aʊ', AY: 'aɪ', EH: 'ɛ', ER: 'ɝ',
  EY: 'eɪ', IH: 'ɪ', IY: 'i', OW: 'oʊ', OY: 'ɔɪ', UH: 'ʊ', UW: 'u',
};

export function englishStress(lexicon: EnglishLexicon, text: string): PronunciationGuideData | undefined {
  const readings = lexicon.get(text.toLowerCase().replace(/[’‘]/g, "'"));
  if (!readings) return undefined;
  const patterns: PronunciationPattern[] = [];
  const shown = new Set<string>();
  for (const phones of readings) {
    const units = phones.flatMap(phone => {
      const match = /^([A-Z]+)([012])$/.exec(phone);
      if (!match || !ARPABET_VOWELS[match[1]]) return [];
      const [, vowel, stress] = match;
      const value = stress === '0' && vowel === 'AH' ? 'ə'
        : stress === '0' && vowel === 'ER' ? 'ɚ'
        : ARPABET_VOWELS[vowel];
      return [{ text: value, stress: stress === '1' ? 'primary' as const : stress === '2' ? 'secondary' as const : undefined }];
    });
    const key = JSON.stringify(units);
    if (units.length && !shown.has(key)) {
      shown.add(key);
      patterns.push({ units });
    }
  }
  return patterns.length ? { kind: 'stress', locale: 'en-US', source: CMUDICT_SOURCE, patterns } : undefined;
}

let japanese: JapaneseLexicon | undefined;
let english: EnglishLexicon | undefined;
let japaneseLoad: Promise<void> | undefined;
let englishLoad: Promise<void> | undefined;

export function loadJapanesePronunciation(): Promise<void> {
  return japaneseLoad ??= import('../data/pronunciation/kanjium-accents.txt?raw').then(({ default: raw }) => {
    japanese = parseJapaneseLexicon(raw);
  }).catch(error => {
    japaneseLoad = undefined;
    throw error;
  });
}

export function loadEnglishPronunciation(): Promise<void> {
  return englishLoad ??= import('../data/pronunciation/cmudict.txt?raw').then(({ default: raw }) => {
    english = parseEnglishLexicon(raw);
  }).catch(error => {
    englishLoad = undefined;
    throw error;
  });
}

export const loadedJapanesePitch = (text: string, reading?: string) =>
  japanese && japanesePitch(japanese, text, reading);

export const loadedEnglishStress = (text: string) => english && englishStress(english, text);
