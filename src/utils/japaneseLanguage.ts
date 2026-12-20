import type { DialogueEntry, WordToken } from '../types/reader';

const DIGRAPHS: Record<string, string> = {
  きゃ: 'kya', きゅ: 'kyu', きょ: 'kyo',
  しゃ: 'sha', しゅ: 'shu', しょ: 'sho',
  ちゃ: 'cha', ちゅ: 'chu', ちょ: 'cho',
  にゃ: 'nya', にゅ: 'nyu', にょ: 'nyo',
  ひゃ: 'hya', ひゅ: 'hyu', ひょ: 'hyo',
  みゃ: 'mya', みゅ: 'myu', みょ: 'myo',
  りゃ: 'rya', りゅ: 'ryu', りょ: 'ryo',
  ぎゃ: 'gya', ぎゅ: 'gyu', ぎょ: 'gyo',
  じゃ: 'ja', じゅ: 'ju', じょ: 'jo',
  びゃ: 'bya', びゅ: 'byu', びょ: 'byo',
  ぴゃ: 'pya', ぴゅ: 'pyu', ぴょ: 'pyo',
  ふぁ: 'fa', ふぃ: 'fi', ふぇ: 'fe', ふぉ: 'fo',
  てぃ: 'ti', でぃ: 'di', とぅ: 'tu', どぅ: 'du',
  うぃ: 'wi', うぇ: 'we', うぉ: 'wo',
  しぇ: 'she', ちぇ: 'che', じぇ: 'je',
  ゔぁ: 'va', ゔぃ: 'vi', ゔぇ: 've', ゔぉ: 'vo',
  つぁ: 'tsa', つぃ: 'tsi', つぇ: 'tse', つぉ: 'tso',
};

const MONOGRAPHS: Record<string, string> = {
  あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o',
  か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko',
  さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so',
  た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to',
  な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no',
  は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho',
  ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo',
  や: 'ya', ゆ: 'yu', よ: 'yo',
  ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro',
  わ: 'wa', ゐ: 'wi', ゑ: 'we', を: 'o', ん: 'n',
  が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go',
  ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo',
  だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do',
  ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo',
  ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po',
  ゔ: 'vu',
  ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o',
  ゃ: 'ya', ゅ: 'yu', ょ: 'yo',
};

const PUNCT_MAP: Record<string, string> = {
  '。': '.',
  '、': ',',
  '！': '!',
  '？': '?',
  '……': '...',
  '…': '...',
  '「': '"',
  '」': '"',
  '『': '"',
  '』': '"',
  '・': '·',
};

const STANDALONE_PARTICLE_ROMAJI: Record<string, string> = {
  は: 'wa',
  へ: 'e',
  を: 'o',
};

export const OFFLINE_WORD_GLOSS: Record<string, { kanji?: string; gloss: string }> = {
  // Particles & core grammar
  は: { gloss: 'topic marker (as for)' },
  が: { gloss: 'subject marker' },
  を: { gloss: 'direct object marker' },
  の: { gloss: 'possessive / of' },
  に: { gloss: 'at / to / in' },
  へ: { gloss: 'toward / to' },
  で: { gloss: 'by / at / with' },
  と: { gloss: 'and / with' },
  も: { gloss: 'also / too' },
  よ: { gloss: 'emphasis particle (!)' },
  な: { gloss: 'casual reflection / adjective linker' },
  か: { gloss: 'question marker (?)' },
  だ: { gloss: 'is / am (plain copula)' },
  から: { gloss: 'from / because' },
  まで: { gloss: 'until / up to' },
  のに: { gloss: 'even though / despite' },
  ども: { gloss: 'plural suffix (pejorative/humble)' },
  たち: { gloss: 'plural suffix (people)' },
  もの: { kanji: '者', gloss: 'person / one who' },
  この: { gloss: 'this' },
  その: { gloss: 'that' },
  また: { gloss: 'again' },
  すぐ: { gloss: 'immediately / right away' },
  なんだ: { gloss: 'what is it' },
  なんだか: { gloss: 'somehow / a bit' },

  // One-Punch Man Ch 1 & 2 vocabulary
  にんげん: { kanji: '人間', gloss: 'humans / mankind' },
  おれ: { kanji: '俺', gloss: 'I / me (rough masculine)' },
  ちきゅう: { kanji: '地球', gloss: 'the Earth' },
  いし: { kanji: '意志', gloss: 'will / intention' },
  うまれた: { kanji: '生まれた', gloss: 'was born' },
  おまえ: { kanji: 'お前', gloss: 'you (blunt/confrontational)' },
  おせん: { kanji: '汚染', gloss: 'pollution / contamination' },
  した: { gloss: 'did (past tense of suru)' },
  まち: { kanji: '街', gloss: 'city / town' },
  きょう: { kanji: '今日', gloss: 'today' },
  おわり: { kanji: '終わり', gloss: 'the end' },
  なにも: { kanji: '何者', gloss: 'who (combined with no)' },
  なにもの: { kanji: '何者', gloss: 'who / what sort of person' },
  てめえ: { gloss: 'you (rude / aggressive)' },
  しゅみ: { kanji: '趣味', gloss: 'hobby' },
  ヒーロー: { gloss: 'hero' },
  やっている: { gloss: 'doing / being (ongoing)' },
  ワンパン: { gloss: 'one punch' },
  おわって: { kanji: '終わって', gloss: 'ending / finishing' },
  しまった: { gloss: 'ended up (regretfully)' },
  くそっ: { gloss: 'damn it! / crap!' },
  スーパー: { gloss: 'supermarket' },
  とくばいび: { kanji: '特売日', gloss: 'bargain sale day' },
  だった: { gloss: 'was (plain past)' },
  たまご: { kanji: '卵', gloss: 'eggs' },
  ぎゅうにゅう: { kanji: '牛乳', gloss: 'milk' },
  わりびき: { kanji: '割引', gloss: 'discount' },
  まに: { kanji: '間に', gloss: 'in time (part of ma ni au)' },
  あわなかった: { kanji: '合わなかった', gloss: 'did not make it / missed' },
  し: { kanji: '市', gloss: 'city (municipal)' },
  いじょう: { kanji: '異常', gloss: 'abnormal / unusual' },
  エネルギー: { gloss: 'energy' },
  はんのう: { kanji: '反応', gloss: 'reaction / reading' },
  かくにん: { kanji: '確認', gloss: 'confirmation / verified' },
  げんば: { kanji: '現場', gloss: 'scene / site' },
  むかい: { kanji: '向かい', gloss: 'heading toward' },
  かいじん: { kanji: '怪人', gloss: 'mysterious being / monster' },
  はいじょ: { kanji: '排除', gloss: 'elimination / neutralize' },
  する: { gloss: 'to do' },
  ん: { gloss: 'hmm? / huh?' },
  そら: { kanji: '空', gloss: 'sky' },
  くらくなって: { kanji: '暗くなって', gloss: 'getting dark' },
  きた: { kanji: 'きた', gloss: 'has come to / started to' },
  せんたくもの: { kanji: '洗濯物', gloss: 'laundry' },
  しまう: { gloss: 'put away / bring inside' },
  まえ: { kanji: '前', gloss: 'before' },
  サボテン: { gloss: 'cactus' },
  みず: { kanji: '水', gloss: 'water' },
  やっとく: { gloss: 'do in advance (casual yatte oku)' },

  // Kaiju No. 8 (Series 2) vocabulary
  うそ: { kanji: '嘘', gloss: 'no way / lie' },
  だろ: { gloss: 'right? / must be' },
  こんな: { gloss: 'this kind of / such a' },
  おおきな: { kanji: '大きな', gloss: 'huge / massive' },
  あしあと: { kanji: '足跡', gloss: 'footprint' },
  かいじゅう: { kanji: '怪獣', gloss: 'kaiju / giant monster' },
  まだ: { gloss: 'still' },
  ちかく: { kanji: '近く', gloss: 'nearby / close by' },
  いる: { gloss: 'exists / is here (animate)' },
  ぼうえいたい: { kanji: '防衛隊', gloss: 'Defense Force' },
  ぜんいん: { kanji: '全員', gloss: 'all personnel / everyone' },
  たいせい: { kanji: '態勢', gloss: 'formation / readiness' },
  ととのえろ: { kanji: '整えろ', gloss: 'prepare! / get ready!' },
  ひなん: { kanji: '避難', gloss: 'evacuation' },
  ゆうどう: { kanji: '誘導', gloss: 'guidance / escort' },
  さいゆうせん: { kanji: '最優先', gloss: 'top priority' },

  // Common manga action & narration vocabulary
  とつじょ: { kanji: '突如', gloss: 'suddenly; all of a sudden' },
  あらわれた: { kanji: '現れた', gloss: 'appeared; showed up' },
  なぞ: { kanji: '謎', gloss: 'mystery; mysterious' },
  きょうふ: { kanji: '恐怖', gloss: 'terror; fear' },
  はかい: { kanji: '破壊', gloss: 'destruction' },
  たすけて: { kanji: '助けて', gloss: 'help! / save me!' },
  だいじょうぶ: { kanji: '大丈夫', gloss: 'all right; okay' },
  つよい: { kanji: '強い', gloss: 'strong; powerful' },
  さいきょう: { kanji: '最強', gloss: 'the strongest' },
  にいさん: { kanji: '兄さん', gloss: 'older brother' },
  かた: { kanji: '肩', gloss: 'shoulder' },
  ころせ: { kanji: '殺せ', gloss: 'kill!' },
  どうして: { gloss: 'why; how come' },
  ただ: { gloss: 'just; only; merely' },
  つよさ: { kanji: '強さ', gloss: 'strength; power' },
  やっと: { gloss: 'finally; at last' },
  おとこ: { kanji: '男', gloss: 'man' },

  // High-frequency everyday & manga vocabulary (0ms instant offline lookup)
  わたし: { kanji: '私', gloss: 'I / me' },
  ぼく: { kanji: '僕', gloss: 'I / me (masculine casual)' },
  あなた: { gloss: 'you' },
  きみ: { kanji: '君', gloss: 'you (familiar)' },
  やつ: { kanji: '奴', gloss: 'guy / bastard / thing' },
  だれ: { kanji: '誰', gloss: 'who' },
  なに: { kanji: '何', gloss: 'what' },
  なん: { kanji: '何', gloss: 'what' },
  どこ: { gloss: 'where' },
  いつ: { gloss: 'when' },
  なぜ: { gloss: 'why' },
  どう: { gloss: 'how' },
  こう: { gloss: 'like this / in this way' },
  そう: { gloss: 'so / like that / right' },
  これ: { gloss: 'this' },
  それ: { gloss: 'that' },
  あれ: { gloss: 'that (over there)' },
  ここ: { gloss: 'here' },
  そこ: { gloss: 'there' },
  いま: { kanji: '今', gloss: 'now' },
  あと: { kanji: '後', gloss: 'after / later' },
  とき: { kanji: '時', gloss: 'time / when' },
  ひと: { kanji: '人', gloss: 'person' },
  みんな: { gloss: 'everyone / all' },
  せかい: { kanji: '世界', gloss: 'world' },
  ちから: { kanji: '力', gloss: 'power / strength' },
  てき: { kanji: '敵', gloss: 'enemy / foe' },
  たたかう: { kanji: '戦う', gloss: 'to fight / battle' },
  まける: { kanji: '負ける', gloss: 'to lose / be defeated' },
  かつ: { kanji: '勝つ', gloss: 'to win' },
  にげる: { kanji: '逃げる', gloss: 'to run away / escape' },
  にげろ: { kanji: '逃げろ', gloss: 'run away! / flee!' },
  とまれ: { kanji: '止まれ', gloss: 'stop! / halt!' },
  まって: { kanji: '待って', gloss: 'wait!' },
  いく: { kanji: '行く', gloss: 'to go' },
  いくぞ: { kanji: '行くぞ', gloss: "let's go! / here I come!" },
  くる: { kanji: '来る', gloss: 'to come' },
  みる: { kanji: '見る', gloss: 'to see / look' },
  みろ: { kanji: '見ろ', gloss: 'look!' },
  しぬ: { kanji: '死ぬ', gloss: 'to die' },
  ころす: { kanji: '殺す', gloss: 'to kill' },
  まもる: { kanji: '守る', gloss: 'to protect / defend' },
  わかる: { kanji: '分かる', gloss: 'to understand' },
  しらない: { kanji: '知らない', gloss: "don't know" },
  できる: { gloss: 'can do / be able to' },
  ない: { gloss: 'not / does not exist' },
  ある: { gloss: 'exists / there is' },
  なる: { gloss: 'to become' },
  なった: { gloss: 'became / turned into' },
  いう: { kanji: '言う', gloss: 'to say' },
  おもう: { kanji: '思う', gloss: 'to think' },
  すげえ: { gloss: 'awesome / incredible (casual)' },
  すごい: { gloss: 'amazing / incredible' },
  やばい: { gloss: 'dangerous / crazy / oh no' },
  はやい: { kanji: '速い', gloss: 'fast / quick / early' },
  おおきい: { kanji: '大きい', gloss: 'big / large' },
  ちいさい: { kanji: '小さい', gloss: 'small / tiny' },
  あぶない: { kanji: '危ない', gloss: 'dangerous! / watch out!' },
  むり: { kanji: '無理', gloss: 'impossible / no way' },
  ほんとう: { kanji: '本当', gloss: 'really / truth' },
  まじ: { gloss: 'seriously / for real' },
  まさか: { gloss: 'no way / could it be' },
  やっぱり: { gloss: 'as expected / after all' },
  でも: { gloss: 'but / however' },
  しかし: { gloss: 'however / but' },
  だけど: { gloss: 'but / though' },
  だから: { gloss: 'so / therefore' },
  もし: { gloss: 'if' },
  もう: { gloss: 'already / anymore' },
  もっと: { gloss: 'more' },
  ぜんぶ: { kanji: '全部', gloss: 'all / everything' },
  なにもかも: { gloss: 'everything / anything and everything' },
  いちげき: { kanji: '一撃', gloss: 'one blow / single strike' },
  こうげき: { kanji: '攻撃', gloss: 'attack / strike' },
  ばくはつ: { kanji: '爆発', gloss: 'explosion' },
  いのち: { kanji: '命', gloss: 'life' },
  こころ: { kanji: '心', gloss: 'heart / mind' },
  からだ: { kanji: '体', gloss: 'body' },
  め: { kanji: '目', gloss: 'eye(s)' },
  て: { kanji: '手', gloss: 'hand' },
  こえ: { kanji: '声', gloss: 'voice' },
  なまえ: { kanji: '名前', gloss: 'name' },
  りゆう: { kanji: '理由', gloss: 'reason' },
  いみ: { kanji: '意味', gloss: 'meaning' },
  ほんき: { kanji: '本気', gloss: 'serious / for real' },
  ぜったい: { kanji: '絶対', gloss: 'definitely / absolutely' },
  かならず: { kanji: '必ず', gloss: 'certainly / without fail' },
  ありがとう: { gloss: 'thank you' },
  ごめん: { gloss: 'sorry' },
  おい: { gloss: 'hey!' },
  なあ: { gloss: 'hey / say' },
  よし: { gloss: 'alright! / okay!' },
  くそ: { gloss: 'damn / crap' },
  ちくしょう: { gloss: 'damn it!' },
  ばか: { kanji: '馬鹿', gloss: 'fool / idiot / absurd' },
  やめろ: { gloss: 'stop it!' },
  だめ: { gloss: 'no good / useless / stop' },
};

const PUNCT_ONLY_RE = /^[。、！？…・,.!?\-ー「」『』（）()]+$/;

export function katakanaToHiragana(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    // Katakana range ァ (0x30A1) to ヶ (0x30F6) -> Hiragana offset -0x60
    if (code >= 0x30a1 && code <= 0x30f6) {
      out += String.fromCharCode(code - 0x60);
    } else {
      out += input[i];
    }
  }
  return out;
}

export function kanaTokenToRomaji(token: string): string {
  const trimmed = token.trim();
  if (!trimmed) return '';
  if (PUNCT_MAP[trimmed]) return PUNCT_MAP[trimmed];
  if (STANDALONE_PARTICLE_ROMAJI[trimmed]) return STANDALONE_PARTICLE_ROMAJI[trimmed];

  const hira = katakanaToHiragana(trimmed);
  let result = '';
  let i = 0;

  while (i < hira.length) {
    const ch = hira[i];

    // Small tsu (gemination): double the following consonant
    if (ch === 'っ') {
      const nextPair = hira.slice(i + 1, i + 3);
      const nextSingle = hira[i + 1] ?? '';
      const nextRomaji = DIGRAPHS[nextPair] || MONOGRAPHS[nextSingle] || '';
      if (nextRomaji.startsWith('ch')) {
        result += 't';
      } else if (nextRomaji && /^[a-z]/.test(nextRomaji)) {
        result += nextRomaji[0];
      }
      i += 1;
      continue;
    }

    // Long vowel bar ー: repeat previous vowel if present
    if (ch === 'ー') {
      const lastChar = result[result.length - 1];
      if (lastChar && 'aeiou'.includes(lastChar)) {
        result += lastChar;
      }
      i += 1;
      continue;
    }

    // 2-char digraph lookup
    const pair = hira.slice(i, i + 2);
    if (pair.length === 2 && DIGRAPHS[pair]) {
      result += DIGRAPHS[pair];
      i += 2;
      continue;
    }

    // Single kana lookup
    if (MONOGRAPHS[ch]) {
      const rom = MONOGRAPHS[ch];
      // Add apostrophe after 'n' before vowel or 'y' for readability (e.g. ken'i)
      if (ch === 'ん') {
        const nextPair = hira.slice(i + 1, i + 3);
        const nextSingle = hira[i + 1] ?? '';
        const nextRom = DIGRAPHS[nextPair] || MONOGRAPHS[nextSingle] || '';
        result += nextRom && /^[aiueoy]/.test(nextRom) ? "n'" : 'n';
      } else {
        result += rom;
      }
      i += 1;
      continue;
    }

    // Punctuation or ASCII passthrough
    if (PUNCT_MAP[ch]) {
      result += PUNCT_MAP[ch];
    } else {
      result += ch;
    }
    i += 1;
  }

  return result;
}

export function kanaToRomaji(spacedKana: string): string {
  const parts = spacedKana.trim().split(/\s+/).filter(Boolean);
  const converted = parts.map((part) => kanaTokenToRomaji(part));
  return converted
    .join(' ')
    .replace(/\s+([.,!?])/g, '$1')
    .replace(/\s+(\.\.\.)/g, '$1')
    .trim();
}

export interface ResolvedWordToken {
  surface: string;
  kana: string;
  romaji: string;
  gloss: string;
  isPunctuation: boolean;
}

export function isPunctuationToken(text: string): boolean {
  return PUNCT_ONLY_RE.test(text.trim());
}

export function lookupWordGloss(kana: string, surface?: string): { kanji: string; gloss: string } {
  const direct = OFFLINE_WORD_GLOSS[kana];
  if (direct) {
    return {
      kanji: surface || direct.kanji || kana,
      gloss: direct.gloss,
    };
  }
  const hira = katakanaToHiragana(kana);
  const byHira = OFFLINE_WORD_GLOSS[hira];
  if (byHira) {
    return {
      kanji: surface || byHira.kanji || kana,
      gloss: byHira.gloss,
    };
  }
  return {
    kanji: surface || kana,
    gloss: '',
  };
}

export function hasKnownWordTranslation(translation: string | undefined): boolean {
  return Boolean(translation && translation.trim().length > 0);
}

export function resolveDialogueTokens(dialogue: DialogueEntry): ResolvedWordToken[] {
  if (dialogue.tokens && dialogue.tokens.length > 0) {
    return dialogue.tokens.map((tok: WordToken) => {
      const punct = isPunctuationToken(tok.kana || tok.surface);
      const romaji = tok.romaji || kanaTokenToRomaji(tok.kana || tok.surface);
      const fallback = lookupWordGloss(tok.kana, tok.surface);
      return {
        surface: tok.surface || fallback.kanji,
        kana: tok.kana,
        romaji,
        gloss: tok.gloss || fallback.gloss,
        isPunctuation: punct,
      };
    });
  }

  const parts = dialogue.spaced_kana.trim().split(/\s+/).filter(Boolean);
  return parts.map((part) => {
    const punct = isPunctuationToken(part);
    const lookup = lookupWordGloss(part);
    return {
      surface: lookup.kanji,
      kana: part,
      romaji: kanaTokenToRomaji(part),
      gloss: punct ? '' : lookup.gloss,
      isPunctuation: punct,
    };
  });
}

export function resolveDialogueRomaji(dialogue: DialogueEntry): string {
  return dialogue.romaji?.trim() || kanaToRomaji(dialogue.spaced_kana);
}

export function resolveDialogueTranslation(dialogue: DialogueEntry): string {
  return dialogue.translation_en?.trim() || '';
}

function escapeCsvCell(value: string): string {
  const safe = value.replace(/"/g, '""');
  return `"${safe}"`;
}

export function exportLanguageIslandCsv(
  items: { kind: string; kana: string; originalJp: string; romaji: string; translation: string; seriesTitle: string; chapterTitle: string }[]
): string {
  const header = ['Type', 'Spaced Kana', 'Original Japanese', 'Romaji', 'Translation', 'Series', 'Chapter'];
  const rows = items.map((item) =>
    [
      item.kind,
      item.kana,
      item.originalJp,
      item.romaji,
      item.translation,
      item.seriesTitle,
      item.chapterTitle,
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  return '\uFEFF' + [header.join(','), ...rows].join('\n');
}
