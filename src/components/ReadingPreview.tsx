import type { DialogueEntry, ReaderSettings, WordType } from '../types/reader';
import { alternateLineText, belowKana, shownLine } from '../utils/comicLine';
import { ENGLISH, JAPANESE, readingDirection } from '../utils/languages';
import samples from '../ui/foundations/display-samples.v1.json';
import { dialogueWords } from './dialogueWords';
import { ReadingText } from './ReadingText';

interface ReadingPreviewProps {
  language: string;
  settings: Pick<ReaderSettings, 'fontSize' | 'fontFamily' | 'fontWeight' | 'letterSpacing' | 'lineHeight' |
    'showOriginalJp' | 'letters' | 'wordSpacing' | 'wordBoundaries' | 'wordTypeColours' | 'kanaReading' |
    'pronunciationSize' | 'showRomaji'>;
  line?: DialogueEntry;
  long?: boolean;
  testId?: string;
}

// Local reading metadata for the short samples. The shared fixture keeps its original text.
type SampleWord = [surface: string, type?: WordType, kana?: string];
const sampleReadings: Partial<Record<string, { spaced_kana?: string; romaji?: string; words: SampleWord[] }>> = {
  en: { words: [['Cafe\u0301', 'noun'], ['by', 'adposition'], ['the', 'determiner'], ['bay', 'noun']] },
  ja: { romaji: 'shima no asa', words: [['島', 'noun', 'しま'], ['の', 'particle'], ['朝', 'noun', 'あさ']] },
  th: {
    spaced_kana: 'เช้า ที่ ริม ทะเล',
    romaji: 'chao thi rim thale',
    words: [['เช้า', 'noun'], ['ที่', 'adposition'], ['ริม'], ['ทะเล', 'noun']],
  },
  ar: {
    romaji: 'ṣabāḥun ʿinda al-mīnāʾi 12',
    words: [['صَبَاحٌ', 'noun'], ['عِنْدَ', 'adverb'], ['الْمِينَاءِ', 'noun'], ['،'], ['١٢', 'numeral']],
  },
  'zh-Hans': {
    spaced_kana: '岛 上 的 早晨',
    romaji: 'dǎo shàng de zǎochén',
    words: [['岛', 'noun'], ['上', 'adposition'], ['的', 'particle'], ['早晨', 'noun']],
  },
  'zh-Hant': {
    spaced_kana: '島 上 的 早晨',
    romaji: 'dǎo shàng de zǎochén',
    words: [['島', 'noun'], ['上', 'adposition'], ['的', 'particle'], ['早晨', 'noun']],
  },
  ko: { romaji: 'seomui achim', words: [['섬의'], ['아침', 'noun']] },
  hi: { romaji: 'dvīp kī subah', words: [['द्वीप', 'noun'], ['की', 'adposition'], ['सुबह', 'noun']] },
};

export function ReadingPreview({ language, settings, line, long = false, testId = 'reading-preview' }: ReadingPreviewProps) {
  const sample = samples.samples.find((entry) => entry.lang === language) ?? samples.samples.find((entry) => entry.lang === ENGLISH)!;
  const reading = sampleReadings[sample.lang];
  const sampleLine: DialogueEntry = {
    lang: sample.lang,
    speaker_id: '',
    original_jp: sample.text,
    spaced_kana: reading?.spaced_kana ?? (sample.lang === JAPANESE && sample.ruby ? `${sample.ruby.reading} の あさ` : sample.text),
    romaji: reading?.romaji,
    tokens: reading?.words.map(([surface, wordType, kana = surface]) => ({ surface, kana, wordType })),
  };
  const live = line && shownLine(line, settings);
  const useComic = Boolean(live?.words.length);
  const shown = useComic && live ? live : shownLine(sampleLine, settings);
  const previewLine = (useComic && line) || sampleLine;
  const kana = !long && belowKana(previewLine, settings, shown.lang);
  const alternate = !long && settings.showRomaji && alternateLineText(previewLine, shown.lang, settings);
  const verbatim = long && !useComic;
  const aidStyle = { color: 'var(--reader-text-muted)', fontSize: settings.pronunciationSize, lineHeight: 1.5 };

  return (
    <>
      <ReadingText
        lang={verbatim ? sample.lang : shown.lang}
        directionText={verbatim ? sample.longText : shown.words.map((word) => word.text).join('')}
        settings={settings}
        data-testid={testId}
        className="min-w-0"
      >
        {verbatim ? sample.longText : dialogueWords(shown.words, settings, shown.lang).map(({ content, spaceAfter, style, type }, index) => (
          <span key={index} data-word-type={type} style={style}>{content}{spaceAfter ? ' ' : ''}</span>
        ))}
        {!useComic && sample.identifier && <> <bdi dir="ltr">{sample.identifier}</bdi></>}
      </ReadingText>
      {kana && (
        <p lang="ja" dir="ltr" data-testid={`${testId}-kana`} className="reader-dialogue font-medium"
          style={aidStyle}>
          {kana}
        </p>
      )}
      {alternate && alternate.text && (
        <p lang={alternate.lang} dir={readingDirection(alternate.lang, alternate.text)} className="reader-dialogue font-medium tracking-wide"
          style={aidStyle}>
          {alternate.text}
        </p>
      )}
    </>
  );
}
