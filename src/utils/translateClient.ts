import { getFirebaseAuthHeaders } from '../firebase';
import { isNativeApp } from '../native/platform';
import type { ChapterData, DialogueEntry } from '../types/reader';
import { coalesceInFlight, getLruMapEntry, setLruMapEntry, wordCacheKey, type CachedWordTranslation } from './cacheKeys';
import { setCachedWordTranslation } from './clientCache';
import { lineLanguage, needsTranslation, withTranslation } from './comicLine';
import { cleanDictionaryAttribution } from './dictionary';
import { lookupDownloadedDictionary } from './dictionaryClient';
import { DEFAULT_AI_URL, MakerError, studyGuideWith, translateWith } from './makerClient';
import { cleanServerUrl, loadMakers, modelPickId, type MakerSettings } from './makers';
import { resolveApiUrl } from './profileStorage';
import { TRANSLATION_SERVICES } from './services';
import { cleanStudyGuide, MAX_STUDY_SENTENCE, MAX_STUDY_WORD, type StudyGuide, type StudyGuideRequest } from './studyGuide';
import { MAX_LINES_TOGETHER, type TranslationRequest } from './wordTranslation';
import { getLocalLineTranslation, setLocalLineTranslation } from './localLineCache';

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

function translationRoute(makers: MakerSettings): string {
  const { translation: maker, aiUrl, picks } = makers;
  const model = modelPickId(makers);
  if (maker === 'own' || maker === 'local') {
    const server = maker === 'local' ? cleanServerUrl(aiUrl || DEFAULT_AI_URL, !isNativeApp) : null;
    return JSON.stringify([maker, model, picks[model]?.id, server]);
  }
  return maker;
}

const lineCacheKey = (route: string, source: string, target: string, text: string): string =>
  `${route}|${source}>${target}|${text}`;

function cachedLine(route: string, source: string, target: string, text: string) {
  const entry = getLocalLineTranslation(lineCacheKey(route, source, target, text));
  if (entry || (route !== 'kanapanel' && route !== 'device')) return entry;
  // Older caches used the reader's unrelated choice of a provider for their own key.
  for (const service of TRANSLATION_SERVICES) {
    const legacy = getLocalLineTranslation(lineCacheKey(`${route}|translation:${service}`, source, target, text));
    if (legacy) return legacy;
  }
  return undefined;
}

/** One word or sentence. Words are remembered on this device. */
export function translateText(req: TranslationRequest, again = false): Promise<CachedWordTranslation> {
  return translateUsing(req, loadMakers(), again);
}

function translateUsing(req: TranslationRequest, makers: MakerSettings, again = false): Promise<CachedWordTranslation> {
  const maker = makers.translation;
  const route = translationRoute(makers);
  const text = (req.sentenceJp || req.text).trim();
  const lineKey = req.kind === 'sentence' ? lineCacheKey(route, req.source, req.target, text) : '';
  const known = lineKey && !again ? cachedLine(route, req.source, req.target, text) : undefined;
  if (known) return Promise.resolve({ ...known, kanji: '' });
  const key = JSON.stringify([route, req.kind, req.source, req.target, req.kind === 'sentence' ? text : req.text,
    req.written, req.contextual && [req.sentenceKana, req.sentenceJp, req.sentenceTranslation]]);
  return coalesceInFlight(inFlight, key, async () => {
    if (req.kind === 'word' && !req.contextual) {
      const definition = await lookupDownloadedDictionary(req.text, req.written ?? '', req.source, req.target);
      if (definition) return definition;
    }
    const made: CachedWordTranslation = maker !== 'kanapanel'
      ? await translateWith(maker, req, makers)
      : req.kind === 'sentence'
        ? { translation: (await linesFromServer([text], req.source, req.target))[0], kanji: '' }
        : await wordFromServer(req);
    if (lineKey) {
      if (!made.translation?.trim()) throw new MakerError('Translation unavailable right now.');
      setLocalLineTranslation(lineKey, made);
    } else if (!made.dictionary && !req.contextual) {
      setCachedWordTranslation(wordCacheKey(req.text, req.source, req.target), made);
    }
    return made;
  });
}

const studyGuides = new Map<string, StudyGuide>();
const inFlightStudyGuides = new Map<string, Promise<StudyGuide>>();

function prepareStudyGuideRequest(req: StudyGuideRequest) {
  const makers = loadMakers();
  const request = {
    ...req,
    text: req.text.trim(),
    context: req.context?.trim().slice(0, MAX_STUDY_SENTENCE),
    reading: req.reading?.trim().slice(0, MAX_STUDY_WORD),
  };
  const key = JSON.stringify([makers.translation, makers.translationService, makers.aiUrl, makers.picks[modelPickId(makers)]?.id, request]);
  return { key, request, maker: makers.translation };
}

export function getCachedStudyGuide(req: StudyGuideRequest): StudyGuide | undefined {
  return studyGuides.get(prepareStudyGuideRequest(req).key);
}

/** Study notes depend on the chosen maker and the full context, unlike the word translation cache. */
export function fetchStudyGuide(req: StudyGuideRequest): Promise<StudyGuide> {
  const { key, request, maker } = prepareStudyGuideRequest(req);
  const known = getLruMapEntry(studyGuides, key);
  if (known) return Promise.resolve(known);
  return coalesceInFlight(inFlightStudyGuides, key, async () => {
    const result = maker === 'kanapanel'
      ? cleanStudyGuide(await askServer<StudyGuide & { error?: string }>('/api/translate/study', request), req.kind)
      : await studyGuideWith(maker, request);
    setLruMapEntry(studyGuides, key, result, 250);
    return result;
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
function nextLines(chapter: ChapterData, reader: string, language: string, maker: MakerSettings['translation']): DialogueEntry[] {
  // The other makers are asked line by line, a few at a time
  const together = maker === 'kanapanel' ? MAX_LINES_TOGETHER : 4;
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
  const makers = loadMakers();
  const maker = makers.translation;
  const route = translationRoute(makers);
  const lines = nextLines(chapter, reader, source, maker);
  const texts = lines.map(textOf);
  const cached = new Map(texts.map((text) => {
    const entry = cachedLine(route, source, reader, text);
    return [text, entry ? { ...entry, kanji: '' } : undefined] as const;
  }));
  const missing = texts.filter((text) => !cached.get(text));
  // The chapter can change while the answer is on its way, which asks for the same lines again.
  const fetched = missing.length === 0 ? [] : await coalesceInFlight<CachedWordTranslation[]>(
    inFlightLines,
    JSON.stringify([route, source, reader, missing]),
    async () => maker === 'kanapanel'
      ? (await linesFromServer(missing.map((text) => text.slice(0, 600)), source, reader))
          .map((translation) => ({ translation, kanji: '' }))
      : Promise.all(missing.map((text) => translateUsing({ kind: 'sentence', text, sentenceJp: text, source, target: reader }, makers)))
  );
  const made: Array<CachedWordTranslation | undefined> = texts.map((text) => cached.get(text) || fetched[missing.indexOf(text)]);
  // An empty answer would be asked for again and again.
  if (!made.every((entry) => entry?.translation?.trim())) throw new MakerError('Translation unavailable right now.');
  if (maker === 'kanapanel') {
    missing.forEach((text, index) => setLocalLineTranslation(lineCacheKey(route, source, reader, text), fetched[index]));
  }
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
