import { cleanLanguage } from './languages';
import {
  loadedEnglishStress,
  loadedJapanesePitch,
  loadEnglishPronunciation,
  loadJapanesePronunciation,
} from './pronunciationLexicon';
import { arabicVowels, koreanReading, russianStress, spanishStress } from './pronunciationReadings';
import { cantoneseTones, mandarinTones, thaiTone, vietnameseTones } from './pronunciationTones';

export { loadJapanesePronunciation };

export interface PronunciationInput {
  lang: string;
  text: string;
  reading?: string;
  romanization?: string;
  ipa?: string;
  scope?: 'word' | 'sentence';
}

export interface PronunciationUnit {
  text: string;
  contour?: number[];
  tone?: number | string;
  stress?: 'primary' | 'secondary';
  voice?: 'glottalized';
  vowelLength?: 'short' | 'long';
  sound?: string;
}

export interface PronunciationPattern {
  units: PronunciationUnit[];
  accent?: number;
  pitchPattern?: 'heiban' | 'atamadaka' | 'nakadaka' | 'odaka';
  particle?: PronunciationUnit;
  spokenExample?: string;
}

export interface PronunciationComparison {
  text: string;
  reading?: string;
  pattern: PronunciationPattern;
}

export interface PronunciationGuideData {
  kind: 'pitch' | 'tone' | 'stress' | 'reading';
  patterns: PronunciationPattern[];
  comparisons?: PronunciationComparison[];
  locale?: string;
  source?: { name: string; href: string; license: string; licenseUrl: string };
}

const PITCH_AND_TONE_LANGUAGES = new Set(['ja', 'zh', 'yue', 'th', 'vi']);
const GUIDE_LANGUAGES = new Set([...PITCH_AND_TONE_LANGUAGES, 'en', 'es', 'ru', 'ar', 'ko']);
const guideLanguage = (lang: string) => cleanLanguage(lang)?.split('-')[0];

export const hasPronunciationGuide = (lang: string): boolean => GUIDE_LANGUAGES.has(guideLanguage(lang) ?? '');
export const hasPitchOrToneGuide = (lang: string): boolean => PITCH_AND_TONE_LANGUAGES.has(guideLanguage(lang) ?? '');

export function loadPronunciation(lang: string): Promise<void> {
  if (guideLanguage(lang) === 'ja') return loadJapanesePronunciation();
  if (guideLanguage(lang) === 'en') return loadEnglishPronunciation();
  return Promise.resolve();
}

function makeGuide(
  kind: PronunciationGuideData['kind'],
  units: PronunciationUnit[] | undefined,
  locale?: string,
): PronunciationGuideData | undefined {
  return units?.length ? { kind, patterns: [{ units }], locale } : undefined;
}

const thaiExamples: Record<string, string[]> = {
  ภาษา: ['ภา', 'ษา'],
  สวัสดี: ['สะ', 'หวัด', 'ดี'],
};

function thaiWordTones(text: string): PronunciationUnit[] | undefined {
  const parts = Object.hasOwn(thaiExamples, text) ? thaiExamples[text] : [text];
  const units = parts.map(thaiTone);
  return units.every((unit): unit is PronunciationUnit => unit !== undefined) ? units : undefined;
}

export function pronunciationGuide(input: PronunciationInput): PronunciationGuideData | undefined {
  const text = input.text.normalize('NFC').trim();
  if (input.scope === 'sentence' || !text || [...text].length > 32) return;
  const latin = input.romanization?.normalize('NFC').trim() ?? '';
  switch (guideLanguage(input.lang)) {
    case 'ja': return loadedJapanesePitch(text, input.reading);
    case 'en': return loadedEnglishStress(text);
    case 'zh': return makeGuide('tone', mandarinTones(text, latin), 'zh-CN');
    case 'yue': return makeGuide('tone', cantoneseTones(text, latin), 'yue-HK');
    case 'th': return makeGuide('tone', thaiWordTones(text), 'th-TH');
    case 'vi': return makeGuide('tone', vietnameseTones(text), 'vi-VN');
    case 'es': return makeGuide('stress', spanishStress(text));
    case 'ru': return makeGuide('stress', russianStress(text, input.reading));
    case 'ar': return makeGuide('reading', arabicVowels(text, input.reading));
    case 'ko': return makeGuide('reading', koreanReading(text), 'ko-KR');
  }
}
