/** Zhuyin (bopomofo), the letters that children in Taiwan learn to read Chinese with, made from pinyin. */

const INITIALS: Record<string, string> = {
  b: 'ㄅ', p: 'ㄆ', m: 'ㄇ', f: 'ㄈ', d: 'ㄉ', t: 'ㄊ', n: 'ㄋ', l: 'ㄌ', g: 'ㄍ', k: 'ㄎ', h: 'ㄏ', j: 'ㄐ', q: 'ㄑ', x: 'ㄒ',
  zh: 'ㄓ', ch: 'ㄔ', sh: 'ㄕ', r: 'ㄖ', z: 'ㄗ', c: 'ㄘ', s: 'ㄙ', '': '',
};
const FINALS: Record<string, string> = {
  a: 'ㄚ', o: 'ㄛ', e: 'ㄜ', ai: 'ㄞ', ei: 'ㄟ', ao: 'ㄠ', ou: 'ㄡ', an: 'ㄢ', en: 'ㄣ', ang: 'ㄤ', eng: 'ㄥ', er: 'ㄦ',
  i: 'ㄧ', ia: 'ㄧㄚ', io: 'ㄧㄛ', ie: 'ㄧㄝ', iao: 'ㄧㄠ', iu: 'ㄧㄡ', ian: 'ㄧㄢ', in: 'ㄧㄣ', iang: 'ㄧㄤ', ing: 'ㄧㄥ', iong: 'ㄩㄥ',
  u: 'ㄨ', ua: 'ㄨㄚ', uo: 'ㄨㄛ', uai: 'ㄨㄞ', ui: 'ㄨㄟ', uan: 'ㄨㄢ', un: 'ㄨㄣ', uang: 'ㄨㄤ', ong: 'ㄨㄥ',
  ü: 'ㄩ', üe: 'ㄩㄝ', üan: 'ㄩㄢ', ün: 'ㄩㄣ',
};
/** Syllables without a consonant are written with a y or a w in pinyin. */
const WITHOUT_CONSONANT: Record<string, string> = {
  yi: 'i', ya: 'ia', yo: 'io', ye: 'ie', yao: 'iao', you: 'iu', yan: 'ian', yin: 'in', yang: 'iang', ying: 'ing', yong: 'iong',
  wu: 'u', wa: 'ua', wo: 'uo', wai: 'uai', wei: 'ui', wan: 'uan', wen: 'un', wang: 'uang', weng: 'ong',
  yu: 'ü', yue: 'üe', yuan: 'üan', yun: 'ün',
};
const TONES: Record<string, string> = { '\u0304': '', '\u0301': 'ˊ', '\u030c': 'ˇ', '\u0300': 'ˋ' };
const TONE_MARK = /[\u0304\u0301\u030c\u0300]/g;

/** One syllable, or null if it is not one. */
function syllable(pinyin: string): string | null {
  const parts = pinyin.normalize('NFD');
  const tones = parts.match(TONE_MARK) ?? [];
  if (tones.length > 1) return null;
  const plain = parts.replace(TONE_MARK, '').normalize('NFC');
  let sound = WITHOUT_CONSONANT[plain] && FINALS[WITHOUT_CONSONANT[plain]];
  if (!sound) {
    const [, initial = '', rest = ''] = /^(zh|ch|sh|[bpmfdtnlgkhjqxrzcs])?(.*)$/.exec(plain) ?? [];
    if (!initial && /^[iuü]/.test(rest)) return null;
    // zhi, chi, shi, ri, zi, ci and si are written with the consonant alone; ju, qu and xu have an ü
    if (/^(zh|ch|sh|r|z|c|s)$/.test(initial) && rest === 'i') sound = INITIALS[initial];
    else {
      const final = FINALS[/^[jqx]$/.test(initial) ? rest.replace(/^u/, 'ü') : rest];
      sound = final && INITIALS[initial] + final;
    }
  }
  if (!sound) return null;
  // The neutral tone has a dot in front
  const [tone] = tones;
  return tone ? sound + TONES[tone] : `˙${sound}`;
}

/** All ways to divide a word into this many syllables would give the same letters, so the first one will do. */
function divide(pinyin: string, count: number): string[] | null {
  if (!pinyin) return count === 0 ? [] : null;
  if (count === 0) return null;
  // A tone mark is a character of its own here. "zhuāng" is the longest syllable.
  for (let length = Math.min(7, pinyin.length); length > 0; length -= 1) {
    const first = syllable(pinyin.slice(0, length));
    const others = first && divide(pinyin.slice(length), count - 1);
    if (others) return [first, ...others];
  }
  return null;
}

/** A word in zhuyin, or null if it is not pinyin. `characters` is how many Chinese characters it is written with. */
export function pinyinToZhuyin(word: string, characters: number): string | null {
  const parts = word.toLowerCase().normalize('NFD').split(/['’\s-]+/).filter(Boolean);
  if (parts.length === 1) return divide(parts[0], characters)?.join(' ') ?? null;
  // The apostrophe in "Xī’ān" divides it already
  const made = parts.map((part) => [1, 2, 3, 4].map((count) => divide(part, count)).find(Boolean));
  return made.every(Boolean) && made.flat().length === characters ? made.flat().join(' ') : null;
}
