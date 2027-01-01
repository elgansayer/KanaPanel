import type { PronunciationUnit } from './pronunciation';

export function spanishStress(text: string): PronunciationUnit[] | undefined {
  if (!/^[a-záéíóúüñ]+$/iu.test(text) || text.toLowerCase().endsWith('mente')) return;
  const letters = [...text.toLowerCase()];
  const primary = letters.findIndex(letter => /[áéíóú]/u.test(letter));
  if (primary !== -1) return stressAt(text, primary);

  // Find the vowel nuclei relevant to written stress rules. A strong vowel beside
  // another strong vowel forms a hiatus. Silent u in gue/gui/que/qui is excluded.
  const nuclei: number[][] = [];
  for (let i = 0; i < letters.length; i += 1) {
    const current = letters[i];
    const weak = /[iuüy]/u;
    if (!/[aeiouü]/u.test(current) && !(i === letters.length - 1 && current === 'y')) continue;
    if (current === 'u' && /[gq]/.test(letters[i - 1] ?? '') && /[ie]/.test(letters[i + 1] ?? '')) continue;
    const previous = nuclei.at(-1);
    const last = previous?.at(-1) ?? -2;
    if (previous && last + 1 === i && (weak.test(current) || weak.test(letters[last])) && letters[last] !== current) previous.push(i);
    else nuclei.push([i]);
  }
  if (nuclei.length < 2) return;
  const endsWithVowelOrNS = /(?:[aeiouü]|[aeiouü][ns])$/i.test(text);
  const stressed = nuclei.at(endsWithVowelOrNS ? -2 : -1)!;
  const start = stressed.find(position => !/[iuüy]/.test(letters[position])) ?? stressed.at(-1)!;
  return stressAt(text, start);
}

function stressAt(text: string, offset: number): PronunciationUnit[] {
  return Array.from(text, (letter, index) => ({ text: letter, ...(index === offset && { stress: 'primary' as const }) }));
}

export function russianStress(text: string, reading?: string): PronunciationUnit[] | undefined {
  const original = text.normalize('NFC');
  const removeStress = (value: string) => value.normalize('NFC').replace(/[\u0300\u0301]/gu, '').toLowerCase();
  const provided = reading && removeStress(reading) === removeStress(original) ? reading : original;
  if (!/^(?:[а-яё][\u0300\u0301]?)+$/iu.test(provided.normalize('NFC'))) return;
  const letters = provided.normalize('NFC').match(/[а-яё][\u0300\u0301]?/giu)!;
  const acute = letters.filter(letter => letter.endsWith('\u0301'));
  const yo = letters.filter(letter => /^ё/iu.test(letter));
  if (acute.length > 1 || !acute.length && yo.length !== 1) return;
  const units: PronunciationUnit[] = [];
  for (const letter of letters) {
    const marked = /[\u0300\u0301]$/u.test(letter);
    if (marked && !/^[аеёиоуыэюя]/iu.test(letter)) return;
    const stress = letter.endsWith('\u0301') || !acute.length && /^ё/iu.test(letter) ? 'primary' as const
      : letter.endsWith('\u0300') ? 'secondary' as const
      : undefined;
    units.push({ text: letter, stress });
  }
  return units;
}

const arabicBase = /^\p{Script=Arabic}$/u;
const arabicWord = /^(?:\p{Script=Arabic}(?:[\u064b-\u0652\u0670])*)+$/u;
const shortVowels: Record<string, { carrier: string; sound: string; long: string }> = {
  '\u064e': { carrier: 'ا', sound: 'a', long: 'ā' },
  '\u064f': { carrier: 'و', sound: 'u', long: 'ū' },
  '\u0650': { carrier: 'ي', sound: 'i', long: 'ī' },
};

export function arabicVowels(text: string, reading?: string): PronunciationUnit[] | undefined {
  const normalized = text.normalize('NFC').replaceAll('ـ', '');
  const candidate = reading?.normalize('NFC').replaceAll('ـ', '');
  const skeleton = (value: string) => value.replace(/[\u064b-\u0652\u0670]/gu, '');
  const provided = candidate && skeleton(candidate) === skeleton(normalized) ? candidate : normalized;
  if (!arabicWord.test(provided) || !/[\u064e-\u0650\u0670]/u.test(provided)) return;
  const clusters = provided.match(/\p{Script=Arabic}[\u064b-\u0652\u0670]*/gu)!;
  const units: PronunciationUnit[] = [];
  for (let i = 0; i < clusters.length; i += 1) {
    const cluster = clusters[i];
    if (!arabicBase.test(cluster[0]) || !/\p{Letter}/u.test(cluster[0])) return;
    const mark = /[\u064e-\u0650]/u.exec(cluster)?.[0];
    const vowel = mark ? shortVowels[mark] : undefined;
    const next = clusters[i + 1];
    if (cluster.includes('\u0670')) {
      units.push({ text: cluster, vowelLength: 'long', sound: 'ā' });
    } else if (vowel && (next === vowel.carrier || vowel.carrier === 'ا' && next === 'ى')) {
      units.push({ text: cluster + next, vowelLength: 'long', sound: vowel.long });
      i += 1;
    } else if (vowel) {
      units.push({ text: cluster, vowelLength: 'short', sound: vowel.sound });
    } else {
      units.push({ text: cluster });
    }
  }
  return units;
}

// Representative verified Standard Korean lexical forms, including cases where
// morphology prevents a universal spelling-based replacement. See data notes.
const koreanExamples: Record<string, string> = {
  국물: '궁물', 읍내: '음내', 앞문: '암문', 겉모양: '건모양', 신라: '실라', 논리: '놀리',
  근로자: '글로자', 칼날: '칼랄', 줄넘기: '줄럼끼', 같이: '가치', 꽃이: '꼬치', 국어: '구거',
  굳이: '구지', 놓고: '노코', 좋다: '조타', 학교: '학꾜', 합리: '함니', 설날: '설랄',
};

export function koreanReading(text: string): PronunciationUnit[] | undefined {
  const key = text.normalize('NFC');
  const known = Object.hasOwn(koreanExamples, key) ? koreanExamples[key] : undefined;
  return known ? [...known].map(character => ({ text: character })) : undefined;
}
