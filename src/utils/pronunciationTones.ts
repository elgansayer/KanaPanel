import type { PronunciationUnit } from './pronunciation';

const mandarinContours: number[][] = [[4], [1, 4], [2, 0, 2], [4, 0], []];
const cantoneseContours: number[][] = [[4], [2, 4], [2], [1, 0], [0, 2], [1]];
const pinyinMarks = ['\u0304', '\u0301', '\u030c', '\u0300'];
const hanText = /^\p{Script=Han}+$/u;

const pinyinSyllable = /^(?:(?:zh|ch|sh|[bpmfdtnlgkhjqxrzcswy])?(?:a(?:ng?|[io])?|e(?:ng?|[ir])?|o(?:ng|u)?|i(?:a(?:ng?|o)?|e|ng?|o(?:ng)?|u)?|u(?:a(?:ng?|i)?|e|n|o|i)?|ü(?:e|an|n)?)|m|n|ng)$/u;

function pinyinUnit(value: string, number?: string): PronunciationUnit | undefined {
  const normalized = value.normalize('NFD');
  const marks = [...normalized].filter(char => pinyinMarks.includes(char));
  // Tone marks only belong on a vowel (or a standalone syllabic m/n).
  if (marks.length > 1 || marks.length && !/[aeioumn]\u0308?[\u0300\u0301\u0304\u030c]/u.test(normalized)) return;
  const base = normalized.replace(/[\u0300\u0301\u0304\u030c]/gu, '').normalize('NFC');
  if (!pinyinSyllable.test(base)) return;
  const tone = number === undefined ? marks.length ? pinyinMarks.indexOf(marks[0]) + 1 : 5 : Number(number) || 5;
  if (number !== undefined && marks.length && tone !== pinyinMarks.indexOf(marks[0]) + 1) return;
  return { text: value, tone, contour: mandarinContours[tone - 1] };
}

export function mandarinTones(text: string, reading: string): PronunciationUnit[] | undefined {
  if (!hanText.test(text) || reading.length > 256) return;
  const characters = [...text];
  const length = characters.length;
  const withSourceText = (units: PronunciationUnit[]) => units.map((unit, i) => ({ ...unit, text: characters[i] }));
  const input = reading.toLowerCase().normalize('NFC').replace(/u:|v/g, 'ü');
  if (!/[0-5]|[\u0300\u0301\u0304\u030c]/u.test(input.normalize('NFD'))) return;
  const chunks = input.split(/[\s’'-]+/u);
  if (chunks.some(chunk => !chunk)) return;

  if (/[0-5]/.test(input)) {
    const units: PronunciationUnit[] = [];
    for (const chunk of chunks) {
      const matches = [...chunk.matchAll(/([\p{Script=Latin}]+)([0-5])/gu)];
      if (matches.map(match => match[0]).join('') !== chunk) return;
      for (const [, value, tone] of matches) {
        const unit = pinyinUnit(value, tone);
        if (!unit) return;
        units.push(unit);
      }
    }
    return units.length === length ? withSourceText(units) : undefined;
  }

  // OCR joins the Pinyin syllables of a word. Match the number of Han characters, respecting
  // any explicit spaces/apostrophes, and omit a diagram when there are competing segmentations.
  const cache = new Map<string, PronunciationUnit[][]>();
  const search = (chunk: number, offset: number, remaining: number): PronunciationUnit[][] => {
    if (chunk === chunks.length) return remaining === 0 ? [[]] : [];
    if (offset === chunks[chunk].length) return search(chunk + 1, 0, remaining);
    if (remaining <= 0) return [];
    // Pinyin orthography requires an apostrophe before an internal syllable that
    // starts with a, e or o. For example, bǎo is one syllable.
    if (offset && /^[aeo]/.test(chunks[chunk][offset].normalize('NFD'))) return [];
    const key = `${chunk}:${offset}:${remaining}`;
    const cached = cache.get(key);
    if (cached) return cached;
    const results: PronunciationUnit[][] = [];
    for (let end = offset + 1; end <= chunks[chunk].length && end <= offset + 6; end += 1) {
      const unit = pinyinUnit(chunks[chunk].slice(offset, end));
      if (!unit) continue;
      for (const tail of search(chunk, end, remaining - 1)) {
        results.push([unit, ...tail]);
        if (results.length === 2) break;
      }
      if (results.length === 2) break;
    }
    cache.set(key, results);
    return results;
  };
  const solutions = search(0, 0, length);
  if (solutions.length === 1) return withSourceText(solutions[0]);
}

const jyutping = /^(?:[bpmfdtnlgkhwzcsj]|ng|gw|kw)?(?:(?:aa|a|e|i|o|oe|eo|u|yu)(?:ng|[imnptku])?|m|ng)$/u;

export function cantoneseTones(text: string, reading: string): PronunciationUnit[] | undefined {
  if (!hanText.test(text) || reading.length > 256) return;
  const input = reading.toLowerCase().replace(/[\s’'-]/gu, '');
  const matches = [...input.matchAll(/([a-z]+)([1-6])/g)];
  if (matches.length !== [...text].length || matches.map(match => match[0]).join('') !== input) return;
  if (matches.some(([, value]) => !jyutping.test(value))) return;
  const characters = [...text];
  return matches.map(([, , tone], i) => ({ text: characters[i], tone: Number(tone), contour: cantoneseContours[Number(tone) - 1] }));
}

const vietnameseTonesByMark: Record<string, PronunciationUnit> = {
  '': { text: '', tone: 'ngang', contour: [3] },
  '\u0300': { text: '', tone: 'huyền', contour: [2, 1] },
  '\u0301': { text: '', tone: 'sắc', contour: [2, 4] },
  '\u0309': { text: '', tone: 'hỏi', contour: [2, 0, 1] },
  '\u0303': { text: '', tone: 'ngã', contour: [1, 2, 4], voice: 'glottalized' },
  '\u0323': { text: '', tone: 'nặng', contour: [2, 0], voice: 'glottalized' },
};

const vietnameseSouthernContours: Record<string, PronunciationUnit> = {
  '': { text: '', tone: 'ngang', contour: [3] },
  '\u0300': { text: '', tone: 'huyền', contour: [2, 1] },
  '\u0301': { text: '', tone: 'sắc', contour: [2, 4] },
  '\u0309': { text: '', tone: 'hỏi', contour: [2, 1, 3] },
  '\u0303': { text: '', tone: 'ngã', contour: [2, 1, 3] },
  '\u0323': { text: '', tone: 'nặng', contour: [1, 2] },
};

// Vietnamese writing marks the lexical tone of each space-separated syllable. Defaults to
// Northern (Hanoi) citation contours; Southern (Ho Chi Minh City) merges hỏi/ngã without
// Hanoi glottalization (Kirby 2011; Brunelle 2009).
export function vietnameseTones(text: string, dialect: 'hanoi' | 'saigon' = 'hanoi'): PronunciationUnit[] | undefined {
  const table = dialect === 'saigon' ? vietnameseSouthernContours : vietnameseTonesByMark;
  const syllables = text.split(/\s+/u);
  const units: PronunciationUnit[] = [];
  for (const syllable of syllables) {
    const normalized = syllable.toLowerCase().normalize('NFD');
    const marks = [...normalized].filter(character => character && character in table);
    const plain = normalized.replace(/[\u0300\u0301\u0303\u0309\u0323]/gu, '').normalize('NFC');
    if (marks.length > 1 || !/^(?:ngh|ng|gh|ch|gi|kh|nh|ph|qu|th|tr|[bcdđghklmnpqrtvx])?[aăâeêioôơuưy]+(?:ch|nh|ng|[cmnpt])?$/u.test(plain)) return;
    const tone = table[marks[0] ?? ''];
    const checked = /(?:[cpt]|ch)$/u.test(plain);
    if (checked && tone.tone !== 'sắc' && tone.tone !== 'nặng') return;
    units.push({ ...tone, text: syllable, ...(checked && { voice: undefined }) });
  }
  return units;
}

const thaiContours: Record<string, number[]> = {
  mid: [2], low: [1, 0], falling: [3, 4, 0], high: [2, 4], rising: [2, 0, 4],
};
const thaiClasses: Record<string, string> = {
  mid: 'กจฎฏดตบปอ',
  high: 'ขฃฉฐถผฝศษสห',
  low: 'คฅฆงชซฌญฑฒณทธนพฟภมยรลวฬฮ',
};

const thaiToneAfterMark: Record<string, string[]> = {
  mid: ['low', 'falling', 'high', 'rising'],
  high: ['low', 'falling'],
  low: ['falling', 'high'],
};

// A narrow syllable grammar covers only explicit common vowels and regular codas. Complex
// lexical cases with implicit vowels, silent letters or ambiguous syllable boundaries need
// a dictionary rather than a guess about which consonant determines tone.
export function thaiTone(text: string): PronunciationUnit | undefined {
  const shape = /^([เแโใไ]?)(อย|ห[งญนมยรลว]|[ก-ฮ])([ะาำัิีึืุูอ]?[่้๊๋]?[ะาำ]?[ก-ฮ]?)$/u.exec(text);
  if (!shape) return;
  const [, leadingVowel, onset, tail] = shape;
  const consonantClass = onset === 'อย'
    ? 'mid'
    : Object.keys(thaiClasses).find(group => thaiClasses[group].includes(onset[0]));
  if (!consonantClass) return;
  const mark = /[่้๊๋]/u.exec(tail)?.[0];
  const ending = tail.replace(/[่้๊๋]/gu, '');
  let vowel = '';
  let coda = '';
  if (leadingVowel) {
    const front = /^([ะา]?)([ก-ฮ]?)$/u.exec(ending);
    if (!front || /^[ใไ]$/u.test(leadingVowel) && ending) return;
    [, vowel, coda] = front;
    if (vowel === 'า' && (leadingVowel !== 'เ' || coda)) return;
  } else {
    const written = /^([ะาำัิีึืุู])([ก-ฮ]?)$/u.exec(ending);
    if (!written) return;
    [, vowel, coda] = written;
    if (vowel === 'ั' && !coda || /^[ะำ]$/u.test(vowel) && coda) return;
  }
  if (coda === 'อ') return;
  let tone = mark ? thaiToneAfterMark[consonantClass]['่้๊๋'.indexOf(mark)] : undefined;
  if (mark && !tone) return;
  if (!tone) {
    const short = /[ะัิึุ]/u.test(vowel);
    const live = /^[ใไ]$/u.test(leadingVowel) || vowel === 'ำ' || leadingVowel === 'เ' && vowel === 'า'
      || (coda ? /[งญณนมยรลฬว]/u.test(coda) : !short);
    tone = live ? consonantClass === 'high' ? 'rising' : 'mid'
      : consonantClass !== 'low' ? 'low'
      : short ? 'high' : 'falling';
  }
  return { text, tone, contour: thaiContours[tone] };
}
