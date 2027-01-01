import type { DialogueEntry, WordToken } from '../types/reader';
import { JAPANESE, languageName } from './languages';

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

  // Common manga & action vocabulary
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

const PUNCTUATION_RUN = /([。、！？…・,.!?:;「」『』（）()\[\]｛｝【】〈〉《》“”‘’]+)/u;
const PUNCT_ONLY_RE = new RegExp(`^${PUNCTUATION_RUN.source}$`, 'u');
const CLOSING_OR_TRAILING_PUNCT_RE = /^[。、！？…・,.!?:;」』”’）)\]｝】〉》]+$/;
const OPENING_PUNCT_RE = /^[「『“‘（(\[｛【〈《]+$/;
const LEADING_ATTACH_KANA_RE = /^[っッぁぃぅぇぉゃゅょゎァィゥェォャュョヮー〜～―]/;
const ELONGATION_ONLY_RE = /^[ー〜～―]+$/;
const SINGLE_REPEATABLE_KANA_RE = /^[あいうえおぁぃぅぇぉアイウエオァィゥェォんンっッー〜～―]$/;
const HIRAGANA_ONLY_RE = /^[\u3041-\u3096ー〜～]+$/;

const STANDALONE_PARTICLES = new Set([
  'は', 'が', 'を', 'に', 'へ', 'で', 'と', 'も', 'の', 'や', 'か',
  'ね', 'よ', 'ぞ', 'ぜ', 'さ', 'わ', 'な', 'から', 'まで', 'より',
  'けど', 'けれど', 'けれども', 'ので', 'のに', 'でも', 'なら',
  'って', 'だけ', 'しか', 'ほど', 'ばかり', 'とか', 'など', 'こそ',
]);

// Bound verbal/adjectival suffixes that MeCab/UniDic or LLMs frequently over-split
const BOUND_CONJUGATION_SUFFIXES = new Set([
  'て', 'た', 'たら', 'たり',
  'ます', 'ました', 'ません', 'ませんでした', 'ましょう',
  'ない', 'なく', 'なくて', 'なかった', 'なきゃ', 'なければ', 'ず', 'ずに',
  'たい', 'たく', 'たかった', 'たがる',
  'れる', 'れた', 'れて', 'れない', 'られる', 'られた', 'られて', 'られない',
  'せる', 'せた', 'せて', 'させる', 'させた', 'させて',
  'ちゃう', 'ちゃった', 'ちゃって', 'ちまう', 'ちまった', 'ちまって',
  'じゃう', 'じゃった', 'じゃって',
  'てる', 'てた', 'てて', 'てます', 'てない',
  'ば', 'すぎ', 'すぎて', 'すぎた', 'すぎる',
  'やすく', 'やすい', 'にくい', 'ながら',
]);

const TE_CONTINUATION_AUXILIARIES = new Set([
  'い', 'いる', 'いた', 'いて', 'います', 'いました', 'いません', 'いない', 'いなかった',
]);

const SOKUON_CONTINUATIONS = new Set([
  'た', 'て', 'たら', 'たり', 'ち', 'ちゃ', 'ちゃっ', 'ちゃった', 'ちゃって',
  'ちゃう', 'ちまっ', 'ちまった', 'ちまって', 'ちまう',
  'てい', 'てる', 'てた', 'てます', 'とく', 'といた',
]);

function lastVowelClass(text: string): string {
  for (let i = text.length - 1; i >= 0; i -= 1) {
    const ch = katakanaToHiragana(text[i]);
    if ('あかがさざただなはばぱまやらわぁゃ'.includes(ch)) return 'a';
    if ('いきぎしじちぢにひびぴみりぃ'.includes(ch)) return 'i';
    if ('うくぐすずつづぬふぶぷむゆるぅゅ'.includes(ch)) return 'u';
    if ('えけげせぜてでねへべぺめれぇ'.includes(ch)) return 'e';
    if ('おこごそぞとどのほぼぽもよろをぉょ'.includes(ch)) return 'o';
    if (ch === 'ー' || ch === '〜' || ch === '～') continue;
    break;
  }
  return '';
}

type RawMergeToken = WordToken;

function splitMixedPunctuation(items: RawMergeToken[]): RawMergeToken[] {
  const out: RawMergeToken[] = [];
  for (const item of items) {
    const kana = item.kana.trim();
    if (!kana) continue;
    const surface = (item.surface || kana).trim();
    const readings = kana.split(PUNCTUATION_RUN).filter(Boolean);
    const written = surface.split(PUNCTUATION_RUN).filter(Boolean);
    if (readings.length === 1 || readings.length !== written.length ||
        readings.some((part, i) => isPunctuationToken(part) !== isPunctuationToken(written[i]))) {
      out.push({ ...item, kana, surface });
      continue;
    }
    const oneWord = readings.filter((part) => !isPunctuationToken(part)).length === 1;
    readings.forEach((part, i) => {
      out.push({
        ...(oneWord && !isPunctuationToken(part) ? item : {}),
        surface: written[i],
        kana: part,
      });
    });
  }
  return out;
}

function mergeTwoTokens(a: RawMergeToken, b: RawMergeToken): RawMergeToken {
  return {
    surface: `${a.surface}${b.surface}`,
    kana: `${a.kana}${b.kana}`,
    // Clear cached romaji/gloss so it recomputes accurately for the merged word
    romaji: undefined,
    gloss: undefined,
  };
}

/**
 * Heals over-split Japanese wakachigaki tokens produced by MeCab/UniDic or OCR:
 * - Re-attaches isolated small kana (っ/ぁ/ぃ/ぅ/ぇ/ぉ/ゃ/ゅ/ょ) and prolonged marks (ー/〜/―――)
 * - Collapses single-character scream runs (くそったれ え え え -> くそったれえええ)
 * - Re-joins split verb/adjective conjugations (つづい て い ます -> つづいています,
 *   おわ っ ち ま っ た -> おわっちまった, だっ た -> だった, おとさ れ た -> おとされた)
 * while strictly keeping standalone grammatical particles (は/が/を/に/で/と/も/の...) separate.
 */
export function normalizeSpacedKanaTokens(rawItems: RawMergeToken[]): RawMergeToken[] {
  const input = splitMixedPunctuation(rawItems);
  if (input.length <= 1) return input;

  // Pass 1: Collapse runs of 2+ identical single-kana tokens (e.g. あ あ あ あ -> ああああ)
  const pass1: RawMergeToken[] = [];
  for (let i = 0; i < input.length; i += 1) {
    const cur = input[i];
    if (SINGLE_REPEATABLE_KANA_RE.test(cur.kana)) {
      let end = i + 1;
      while (end < input.length && input[end].kana === cur.kana) {
        end += 1;
      }
      if (end - i >= 2) {
        let combined = cur;
        for (let k = i + 1; k < end; k += 1) {
          combined = mergeTwoTokens(combined, input[k]);
        }
        pass1.push(combined);
        i = end - 1;
        continue;
      }
    }
    pass1.push(cur);
  }

  // Pass 2: Attach leading small kana, prolonged sound marks, and elongated scream tails
  const pass2: RawMergeToken[] = [];
  for (let i = 0; i < pass1.length; i += 1) {
    const cur = pass1[i];
    const prev = pass2[pass2.length - 1];

    if (prev && !PUNCT_ONLY_RE.test(prev.kana)) {
      // Leading small kana (っ, ぁああ) or elongation bars (ー, 〜, ―――)
      if (LEADING_ATTACH_KANA_RE.test(cur.kana) || ELONGATION_ONLY_RE.test(cur.kana)) {
        pass2[pass2.length - 1] = mergeTwoTokens(prev, cur);
        continue;
      }
      // Elongated scream vowel run matching previous token's final vowel (e.g. くそったれ + ええええ, は + ああああ)
      if (
        cur.kana.length >= 2 &&
        /^(.)\1+$/.test(cur.kana) &&
        SINGLE_REPEATABLE_KANA_RE.test(cur.kana[0]) &&
        lastVowelClass(prev.kana) !== '' &&
        lastVowelClass(prev.kana) === lastVowelClass(cur.kana[0])
      ) {
        pass2[pass2.length - 1] = mergeTwoTokens(prev, cur);
        continue;
      }
    }

    pass2.push(cur);
  }

  // Pass 3: Re-join broken sokuon/prolonged continuations & verb/adjective auxiliary splits
  // Run up to 3 lightweight passes so chains like おわっ + ち + まっ + た or つづい + て + い + ます fold cleanly
  let current = pass2;
  for (let round = 0; round < 3; round += 1) {
    const nextList: RawMergeToken[] = [];
    let mergedAny = false;

    for (let i = 0; i < current.length; i += 1) {
      const cur = current[i];
      const prev = nextList[nextList.length - 1];
      const prevPrev = nextList.length >= 2 ? nextList[nextList.length - 2] : undefined;

      if (!prev || PUNCT_ONLY_RE.test(prev.kana) || PUNCT_ONLY_RE.test(cur.kana)) {
        nextList.push(cur);
        continue;
      }

      const prevEndsSokuon = /[っッ]$/.test(prev.kana);
      const prevEndsElong = /[ー〜～―]$/.test(prev.kana);
      const curIsElongatedScream = cur.kana.length >= 4 && /(.)\1{2,}/.test(cur.kana);

      // 3a. Broken gemination inside a word (だっ + た, なっ + て, おわっ + ち, まっ + た, ぐっ + はああああ)
      if (
        prevEndsSokuon &&
        (SOKUON_CONTINUATIONS.has(cur.kana) ||
          BOUND_CONJUGATION_SUFFIXES.has(cur.kana) ||
          (curIsElongatedScream && HIRAGANA_ONLY_RE.test(cur.kana)))
      ) {
        nextList[nextList.length - 1] = mergeTwoTokens(prev, cur);
        mergedAny = true;
        continue;
      }

      // 3b. Broken prolonged-bar word like どー + で + も -> どーでも (only short どー/そー/こー/あー + で)
      if (prevEndsElong && /^(ど|そ|こ|あ|も)ー$/.test(prev.kana) && (cur.kana === 'で' || cur.kana === 'でも')) {
        nextList[nextList.length - 1] = mergeTwoTokens(prev, cur);
        mergedAny = true;
        continue;
      }
      if (/^(ど|そ|こ|あ)ーで$/.test(prev.kana) && cur.kana === 'も') {
        nextList[nextList.length - 1] = mergeTwoTokens(prev, cur);
        mergedAny = true;
        continue;
      }

      // 3c. Split passive/causative/chi-matta morphemes:
      //  - ち / 〜っち + まった/まって/まう -> ちまった / 〜っちまった
      if (
        (prev.kana === 'ち' || prev.kana.endsWith('っち')) &&
        (cur.kana === 'まった' || cur.kana === 'まって' || cur.kana === 'まう' || cur.kana === 'まっ')
      ) {
        nextList[nextList.length - 1] = mergeTwoTokens(prev, cur);
        mergedAny = true;
        continue;
      }
      //  - passive stem れ + た/て/る/ない/ます -> れた/れて/れる/れない/れます
      if (prev.kana === 'れ' && (cur.kana === 'た' || cur.kana === 'て' || cur.kana === 'る' || cur.kana === 'ない' || cur.kana === 'ます')) {
        nextList[nextList.length - 1] = mergeTwoTokens(prev, cur);
        mergedAny = true;
        continue;
      }
      //  - causative stem さ + せ/せた/せて/せる -> させ/させた/させて/させる
      if (prev.kana === 'さ' && (cur.kana === 'せ' || cur.kana === 'せた' || cur.kana === 'せて' || cur.kana === 'せる')) {
        nextList[nextList.length - 1] = mergeTwoTokens(prev, cur);
        mergedAny = true;
        continue;
      }
      //  - explanatory ん + だ/だった/です/だろ -> んだ/んだった/んです/んだろ
      if (prev.kana === 'ん' && (cur.kana === 'だ' || cur.kana === 'だった' || cur.kana === 'です' || cur.kana === 'だろ' || cur.kana === 'だろう')) {
        nextList[nextList.length - 1] = mergeTwoTokens(prev, cur);
        mergedAny = true;
        continue;
      }

      // The browser dictionary can split the polite ending ました into ま + した.
      if (prev.kana === 'ま' && /^(す|した|せん|しょう)$/.test(cur.kana)) {
        nextList[nextList.length - 1] = mergeTwoTokens(prev, cur);
        mergedAny = true;
        continue;
      }

      // 3d. Verb 出る/する stems (で + た -> でた, し + て -> して) when NOT acting as case particle after a noun
      if (
        (prev.kana === 'で' || prev.kana === 'し') &&
        (cur.kana === 'た' || cur.kana === 'て' || cur.kana === 'ない' || cur.kana === 'ます' || cur.kana === 'ました') &&
        (!prevPrev || STANDALONE_PARTICLES.has(prevPrev.kana) || PUNCT_ONLY_RE.test(prevPrev.kana))
      ) {
        nextList[nextList.length - 1] = mergeTwoTokens(prev, cur);
        mergedAny = true;
        continue;
      }

      // 3e. Progressive 〜て / 〜で + い/いる/いた/いて/います/いない
      if (
        prev.kana.length >= 2 &&
        /[てで]$/.test(prev.kana) &&
        !STANDALONE_PARTICLES.has(prev.kana) &&
        TE_CONTINUATION_AUXILIARIES.has(cur.kana)
      ) {
        nextList[nextList.length - 1] = mergeTwoTokens(prev, cur);
        mergedAny = true;
        continue;
      }

      // 3f. General bound verbal/adjectival suffixes (て, た, ます, ない, たい, れた, させ, すぎて, なきゃ, ば...)
      if (
        !STANDALONE_PARTICLES.has(prev.kana) &&
        (BOUND_CONJUGATION_SUFFIXES.has(cur.kana) || cur.kana === 'させ') &&
        // Avoid merging onto single-char Latin letters or digits (e.g. "a" + "し")
        !/^[A-Za-z0-9]+$/.test(prev.kana)
      ) {
        nextList[nextList.length - 1] = mergeTwoTokens(prev, cur);
        mergedAny = true;
        continue;
      }

      // 3g. 〜なくて + も -> 〜なくても (common concessive form)
      if (prev.kana.endsWith('なくて') && cur.kana === 'も') {
        nextList[nextList.length - 1] = mergeTwoTokens(prev, cur);
        mergedAny = true;
        continue;
      }

      nextList.push(cur);
    }

    current = nextList;
    if (!mergedAny) break;
  }

  return current;
}

/**
 * Determines whether a visual space should appear between two adjacent tokens.
 * Prevents stray spaces before closing/sentence punctuation (！, ？, 。, 、, …, ）, 」)
 * and after opening quotes/brackets (「, 『, （, ().
 */
export function shouldInsertSpaceBetweenTokens(currentKana: string, nextKana: string): boolean {
  if (!currentKana || !nextKana) return false;
  if (OPENING_PUNCT_RE.test(currentKana)) return false;
  if (CLOSING_OR_TRAILING_PUNCT_RE.test(nextKana)) return false;
  return true;
}

/**
 * Formats an array of tokens into clean spaced-kana display text with proper Japanese punctuation spacing.
 */
export function formatSpacedKanaTokens(tokens: ReadonlyArray<{ kana: string }>): string {
  let out = '';
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i].kana;
    if (!tok) continue;
    if (i > 0 && shouldInsertSpaceBetweenTokens(tokens[i - 1].kana, tok)) {
      out += ' ';
    }
    out += tok;
  }
  return out.trim();
}

/** The words of spaced kana. The AI sometimes leaves out the space after a comma or a full stop. */
const kanaParts = (spacedKana: string): string[] =>
  spacedKana.trim().split(/\s+/).filter(Boolean);

/**
 * Normalizes a raw spaced_kana string by healing broken morphemes/screams and fixing punctuation spacing.
 */
export function normalizeSpacedKana(rawSpacedKana: string): string {
  const parts = kanaParts(rawSpacedKana);
  if (parts.length === 0) return '';
  const healed = normalizeSpacedKanaTokens(parts.map((p) => ({ surface: p, kana: p })));
  return formatSpacedKanaTokens(healed);
}

/**
 * Segments original Japanese (kanji + kana) text into clean word tokens for Show Kanji mode
 * so synchronized audio highlighting works smoothly in both Spaced Kana and Show Kanji views.
 */
export function segmentOriginalJpTokens(originalJp: string): Array<{ text: string; isPunctuation: boolean }> {
  const trimmed = (originalJp || '').trim();
  if (!trimmed) return [];

  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    try {
      const SegmenterCtor = (Intl as unknown as {
        Segmenter: new (locale: string, opts: { granularity: 'word' }) => {
          segment: (input: string) => Iterable<{ segment: string; isWordLike?: boolean }>;
        };
      }).Segmenter;
      const segmenter = new SegmenterCtor('ja', { granularity: 'word' });
      const raw: Array<{ text: string; isPunctuation: boolean }> = [];
      for (const seg of segmenter.segment(trimmed)) {
        const piece = seg.segment;
        if (!piece || /^\s+$/.test(piece)) continue;
        const isPunct = PUNCT_ONLY_RE.test(piece);
        // Attach isolated small kana or elongation bars onto previous word
        if (
          raw.length > 0 &&
          !raw[raw.length - 1].isPunctuation &&
          (LEADING_ATTACH_KANA_RE.test(piece) || ELONGATION_ONLY_RE.test(piece))
        ) {
          raw[raw.length - 1].text += piece;
          continue;
        }
        raw.push({ text: piece, isPunctuation: isPunct });
      }
      if (raw.length > 0) return raw;
    } catch {
      // Fallback below
    }
  }

  return trimmed
    .split(/\s+/)
    .filter(Boolean)
    .map((text) => ({ text, isPunctuation: PUNCT_ONLY_RE.test(text) }));
}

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
    if (ch === 'ー' || ch === '〜' || ch === '～') {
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
  const parts = kanaParts(spacedKana);
  const healed = normalizeSpacedKanaTokens(parts.map((part) => ({ surface: part, kana: part })));
  const converted = healed.map((tok) => kanaTokenToRomaji(tok.kana));
  return converted
    .join(' ')
    .replace(/\s+([.,!?])/g, '$1')
    .replace(/\s+(\.\.\.)/g, '$1')
    .trim();
}

export interface ResolvedWordToken extends WordToken {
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

/** A printed word always has tap text, even if its reading is unavailable. */
export function resolvePrintedJapaneseWord(surface: string): ResolvedWordToken {
  return { ...resolveJapaneseWord({ surface, kana: surface }), surface };
}

function resolveJapaneseWord(tok: RawMergeToken): ResolvedWordToken {
  const isPunctuation = isPunctuationToken(tok.kana);
  const lookup = lookupWordGloss(tok.kana, tok.surface !== tok.kana ? tok.surface : undefined);
  return {
    ...tok,
    surface: tok.surface !== tok.kana ? tok.surface : lookup.kanji,
    romaji: tok.romaji || (/\p{Script=Han}/u.test(tok.kana) ? '' : kanaTokenToRomaji(tok.kana)),
    gloss: isPunctuation ? '' : tok.gloss || lookup.gloss,
    isPunctuation,
  };
}

export function resolveDialogueTokens(dialogue: DialogueEntry): ResolvedWordToken[] {
  const reading = dialogue.spaced_kana.trim();
  const original = dialogue.original_jp.trim();
  const rawTokens: RawMergeToken[] = dialogue.tokens?.length
    ? dialogue.tokens.map((tok: WordToken) => ({
        ...tok,
        surface: tok.surface || tok.kana,
        kana: tok.kana || tok.surface,
      }))
    : (!reading || (reading === original && /\p{Script=Han}/u.test(reading))
      ? segmentOriginalJpTokens(original).map(({ text }) => text)
      : kanaParts(reading)
    ).map((part) => ({ surface: part, kana: part }));

  return normalizeSpacedKanaTokens(rawTokens).map(resolveJapaneseWord);
}

function escapeCsvCell(value: string): string {
  const safe = value.replace(/"/g, '""');
  return `"${safe}"`;
}

export function exportLanguageIslandCsv(
  items: { kind: string; kana: string; originalJp: string; romaji: string; translation: string; lang?: string; seriesTitle: string; chapterTitle: string }[]
): string {
  const header = ['Type', 'Spaced Kana', 'Original', 'Pronunciation', 'Translation', 'Series', 'Chapter', 'Language'];
  const rows = items.map((item) =>
    [
      item.kind,
      item.kana,
      item.originalJp,
      item.romaji,
      item.translation,
      item.seriesTitle,
      item.chapterTitle,
      languageName(item.lang || JAPANESE),
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  return '\uFEFF' + [header.join(','), ...rows].join('\n');
}
