import type { ComponentProps } from 'react';
import type { ReaderSettings } from '../types/reader';
import { readingDirection } from '../utils/languages';
import { getFontCssFamily, letterSpacingFor, LINE_HEIGHT_VALUES } from '../utils/readerTypography';

interface ReadingTextProps extends Omit<ComponentProps<'p'>, 'lang' | 'dir'> {
  lang: string;
  /** The visible words when inline controls or annotations are rendered with the text. */
  directionText?: string;
  settings: Pick<ReaderSettings, 'fontSize' | 'fontWeight' | 'fontFamily' | 'lineHeight' | 'letterSpacing'>;
}

/** A main reading line. Callers own its text, selection, interactive words and reading aids. */
export function ReadingText({ lang, directionText, settings, style, className, children, ...props }: ReadingTextProps) {
  return (
    <p
      {...props}
      lang={lang}
      dir={readingDirection(lang, directionText ?? (typeof children === 'string' ? children : ''))}
      className={['reader-dialogue', className].filter(Boolean).join(' ')}
      style={{
        color: 'var(--reader-text)',
        fontFamily: getFontCssFamily(settings.fontFamily, lang),
        fontSize: `${settings.fontSize}px`,
        fontWeight: settings.fontWeight,
        lineHeight: LINE_HEIGHT_VALUES[settings.lineHeight],
        letterSpacing: letterSpacingFor(settings, lang),
        ...style,
      }}
    >
      {children}
    </p>
  );
}
