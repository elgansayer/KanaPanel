import type { DialogueEntry, ReaderSettings } from '../types/reader';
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
}

// Local reading metadata for the short samples. The shared fixture keeps its original text.
const sampleReadings: Record<string, { spaced_kana?: string; romaji: string }> = {
  'ja': { romaji: 'shima no asa' },
  'th': { spaced_kana: 'เช้า ที่ ริม ทะเล', romaji: 'chao thi rim thale' },
  'ar': { romaji: 'ṣabāḥun ʿinda al-mīnāʾi 12' },
  'zh-Hans': { spaced_kana: '岛 上 的 早 晨', romaji: 'dǎo shàng de zǎo chén' },
  'zh-Hant': { spaced_kana: '島 上 的 早 晨', romaji: 'dǎo shàng de zǎo chén' },
  'ko': { romaji: 'seomui achim' },
  'hi': { romaji: 'dvīp kī subah' },
};

export function ReadingPreview({ language, settings, line, long = false }: ReadingPreviewProps) {
  const sample = samples.samples.find((entry) => entry.lang === language) ?? samples.samples.find((entry) => entry.lang === ENGLISH)!;
  const sampleLine: DialogueEntry = {
    lang: sample.lang,
    speaker_id: '',
    original_jp: sample.text,
    spaced_kana: sample.lang === JAPANESE && sample.ruby ? `${sample.ruby.reading} の あさ` : sample.text,
    ...sampleReadings[sample.lang],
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
        data-testid="reading-preview"
        className="min-w-0"
      >
        {verbatim ? sample.longText : dialogueWords(shown.words, settings, shown.lang).map(({ content, spaceAfter, style }, index) => (
          <span key={index} style={style}>{content}{spaceAfter ? ' ' : ''}</span>
        ))}
        {!useComic && sample.identifier && <> <bdi dir="ltr">{sample.identifier}</bdi></>}
      </ReadingText>
      {kana && (
        <p lang="ja" dir="ltr" data-testid="reading-preview-kana" className="reader-dialogue font-medium"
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
