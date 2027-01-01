import { getFirebaseAuthHeaders } from '../firebase';
import type { ChapterData, DialogueEntry } from '../types/reader';
import { coalesceInFlight, wordCacheKey, type CachedWordTranslation } from './cacheKeys';
import { setCachedWordTranslation } from './clientCache';
import { lineLanguage, needsTranslation, withTranslation } from './comicLine';
import { cleanDictionaryAttribution } from './dictionary';
import { lookupDownloadedDictionary } from './dictionaryClient';
import { MakerError, translateWith } from './makerClient';
import { loadMakers, modelPickId } from './makers';
import { resolveApiUrl } from './profileStorage';
import { MAX_LINES_TOGETHER, type TranslationRequest } from './wordTranslation';

/** Translations from the maker the reader chose. If it fails, the text goes to nobody else. */

/** KanaPanel's own translations are for signed-in readers. */
export class SignInNeeded extends MakerError {}

async function askServer<T extends { error?: string }>(path: string, body: Record<string, unknown>): Promise<T> {
  const authHeaders = await getFirebaseAuthHeaders();
  if (!authHeaders.Authorization) throw new SignInNeeded('Sign in with Google to translate.');
  let res: Response;
  try {
    res = await fetch(resolveApiUrl(path), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify(body),
    });
  } catch {
    throw new MakerError('KanaPanel did not answer. Check your connection.');
  }
  const reply = (await res.json().catch(() => ({}))) as T;
  if (res.status === 401) throw new SignInNeeded(reply.error || 'Sign in with Google to translate.');
  if (!res.ok) throw new MakerError(reply.error || 'Translation unavailable right now.');
  return reply;
}

async function linesFromServer(lines: string[], source: string, target: string): Promise<string[]> {
  const { translations } = await askServer<{ translations?: string[]; error?: string }>('/api/translate/lines', { lines, source, target });
  if (translations?.length !== lines.length) throw new MakerError('Translation unavailable right now.');
  return translations;
}

async function wordFromServer(req: TranslationRequest): Promise<CachedWordTranslation> {
  const { translation, kanji, reading, dictionary: attribution } = await askServer<Partial<CachedWordTranslation> & { error?: string }>('/api/translate/word', {
    word: req.text,
    written: req.written ?? '',
    contextual: req.contextual === true,
    source: req.source,
    target: req.target,
    sentenceKana: req.sentenceKana ?? '',
    sentenceJp: req.sentenceJp ?? '',
    sentenceTranslation: req.sentenceTranslation ?? '',
  });
  if (!translation) throw new MakerError('Translation unavailable right now.');
  const dictionary = cleanDictionaryAttribution(attribution);
  return { translation: translation.trim(), kanji: (kanji ?? '').trim(), ...(reading && { reading }), ...(dictionary && { dictionary }) };
}

const inFlight = new Map<string, Promise<CachedWordTranslation>>();
const inFlightLines = new Map<string, Promise<CachedWordTranslation[]>>();

/** One word or sentence. Words are remembered on this device. */
export function translateText(req: TranslationRequest): Promise<CachedWordTranslation> {
  const maker = loadMakers().translation;
  const key = JSON.stringify([maker, modelPickId(loadMakers()), req.kind, req.source, req.target, req.text,
    req.written, req.contextual && [req.sentenceKana, req.sentenceJp, req.sentenceTranslation]]);
  return coalesceInFlight(inFlight, key, async () => {
    if (maker === 'kanapanel' && req.kind === 'sentence') {
      return { translation: (await linesFromServer([req.sentenceJp || req.text], req.source, req.target))[0], kanji: '' };
    }
    if (req.kind === 'word' && !req.contextual) {
      const definition = await lookupDownloadedDictionary(req.text, req.written ?? '', req.source, req.target);
      if (definition) return definition;
    }
    const made = maker === 'kanapanel' ? await wordFromServer(req) : await translateWith(maker, req);
    if (req.kind === 'word' && !made.dictionary && !req.contextual) {
      setCachedWordTranslation(wordCacheKey(req.text, req.source, req.target), made);
    }
    return made;
  });
}

const linesOf = (chapter: ChapterData): DialogueEntry[] => chapter.panels.flatMap((panel) => panel.dialogues);
const textOf = (line: DialogueEntry): string => (line.original_jp || line.spaced_kana).trim();
/** Something to translate: a line of only punctuation says the same in every language. */
const hasWords = (line: DialogueEntry): boolean => /\p{L}/u.test(textOf(line));

const missingLines = (chapter: ChapterData, reader: string): DialogueEntry[] =>
  linesOf(chapter).filter((line) => needsTranslation(line, reader) && hasWords(line));

/** The languages of the lines that this reader has no translation of yet. */
export const untranslatedLanguages = (chapter: ChapterData, reader: string): string[] => [
  ...new Set(missingLines(chapter, reader).map(lineLanguage)),
];

/** Lines that are asked for together. */
function nextLines(chapter: ChapterData, reader: string, language: string): DialogueEntry[] {
  // The other makers are asked line by line, a few at a time
  const together = loadMakers().translation === 'kanapanel' ? MAX_LINES_TOGETHER : 4;
  const texts = new Set<string>();
  return missingLines(chapter, reader).filter((line) => {
    if (lineLanguage(line) !== language || texts.size >= together || texts.has(textOf(line))) return false;
    texts.add(textOf(line));
    return true;
  });
}

/**
 * Translates the next lines in one language that the reader has no translation of. Returns a change to the
 * chapter and not the chapter itself, because its panels may have changed in the meantime.
 */
export async function translateNextLines(
  chapter: ChapterData,
  reader: string,
  source: string
): Promise<(chapter: ChapterData) => ChapterData> {
  const lines = nextLines(chapter, reader, source);
  const texts = lines.map(textOf);
  // The chapter can change while the answer is on its way, which asks for the same lines again
  const maker = loadMakers().translation;
  const made = await coalesceInFlight<CachedWordTranslation[]>(inFlightLines, JSON.stringify([maker, source, reader, texts]), async () =>
    maker === 'kanapanel'
      ? (await linesFromServer(texts.map((text) => text.slice(0, 600)), source, reader)).map((translation) => ({ translation, kanji: '' }))
      : Promise.all(
          texts.map((text) => translateText({ kind: 'sentence', text, sentenceJp: text, source, target: reader }))
        )
  );
  // An empty answer would be asked for again and again
  if (!made.every(({ translation }) => translation?.trim())) throw new MakerError('Translation unavailable right now.');
  const found = new Map(texts.map((text, i) => [text, made[i]]));
  return (current) => ({
    ...current,
    panels: current.panels.map((panel) => ({
      ...panel,
      dialogues: panel.dialogues.map((line) => {
        const translation = lineLanguage(line) === source && needsTranslation(line, reader) ? found.get(textOf(line)) : undefined;
        return translation ? withTranslation(line, reader, translation.translation, translation.googleTranslate) : line;
      }),
    })),
  });
}
