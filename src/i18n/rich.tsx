import type { ReactNode } from 'react';
import { t } from './messages';

/**
 * A text with parts that look or work differently, in the word order of each language:
 * `rich('Read the <a>privacy policy</a>.', { a: (inner) => <a href="/privacy">{inner}</a> })`.
 */
export function rich(
  text: string,
  parts: Record<string, (inner: string) => ReactNode>,
  values?: Record<string, string | number>
): ReactNode[] {
  return t(text, values)
    .split(/(<\w+>[^<]*<\/\w+>)/)
    .map((piece, i) => {
      const [, name, inner] = /^<(\w+)>([^<]*)<\/\1>$/.exec(piece) ?? [];
      return name && parts[name] ? <span key={i}>{parts[name](inner)}</span> : piece;
    });
}
