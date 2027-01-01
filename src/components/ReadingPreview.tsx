import type { DialogueEntry, ReaderSettings } from '../types/reader';
import { shownLine } from '../utils/comicLine';
import { ENGLISH } from '../utils/languages';
import samples from '../ui/foundations/display-samples.v1.json';
import { dialogueWords } from './dialogueWords';
import { ReadingText } from './ReadingText';

interface ReadingPreviewProps {
  language: string;
  settings: Pick<ReaderSettings, 'fontSize' | 'fontFamily' | 'fontWeight' | 'letterSpacing' | 'lineHeight' |
    'showOriginalJp' | 'letters' | 'wordSpacing' | 'wordBoundaries' | 'wordTypeColours' | 'kanaReading' | 'pronunciationSize'>;
  line?: DialogueEntry;
  long?: boolean;
}

export function ReadingPreview({ language, settings, line, long = false }: ReadingPreviewProps) {
  const shown = line && shownLine(line, settings);
  if (shown?.words.length) {
    return (
      <ReadingText lang={shown.lang} settings={settings} data-testid="reading-preview" className="min-w-0">
        {dialogueWords(shown.words, settings, shown.lang).map(({ content, spaceAfter, style }, index) => (
          <span key={index} style={style}>{content}{spaceAfter ? ' ' : ''}</span>
        ))}
      </ReadingText>
    );
  }

  const sample = samples.samples.find((entry) => entry.lang === language) ?? samples.samples.find((entry) => entry.lang === ENGLISH)!;
  const ruby = !long && settings.kanaReading === 'above' && sample.ruby;
  return (
    <ReadingText lang={sample.lang} settings={settings} data-testid="reading-preview" className="min-w-0">
      {long ? sample.longText : ruby ? (
        <><ruby>{ruby.base}<rt style={{ fontSize: settings.pronunciationSize, letterSpacing: 'normal' }}>{ruby.reading}</rt></ruby>{sample.text.slice(ruby.base.length)}</>
      ) : sample.text}
      {sample.identifier && <> <bdi dir="ltr">{sample.identifier}</bdi></>}
    </ReadingText>
  );
}
