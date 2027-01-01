import { assertFirebaseAccount, auth, getFirebaseAuthHeaders } from '../firebase';
import type { ChapterData, DialogueEntry } from '../types/reader';
import { coalesceInFlight, getLruMapEntry, setLruMapEntry, wordCacheKey, type CachedWordTranslation } from './cacheKeys';
import { getSavedDictionaryTranslation, setCachedWordTranslation } from './clientCache';
import { lineLanguage, needsTranslation, withTranslation } from './comicLine';
import { cleanDictionaryAttribution } from './dictionary';
import { lookupDownloadedDictionary } from './dictionaryClient';
import { MakerError, studyGuideWith, translateWith } from './makerClient';
import { loadMakers, modelPickId } from './makers';
import { resolveApiUrl } from './profileStorage';
import { cleanStudyGuide, MAX_STUDY_SENTENCE, MAX_STUDY_WORD, type StudyGuide, type StudyGuideRequest } from './studyGuide';
import { isContextFreeWord, MAX_LINES_TOGETHER, type TranslationRequest } from './wordTranslation';
import { getLocalLineTranslation, setLocalLineTranslation } from './localLineCache';

/** Translations from the maker the reader chose. If it fails, the text goes to nobody else. */

/** KanaPanel's own translations are for signed-in readers. */
export class SignInNeeded extends MakerError {}

async function askServer<T extends { error?: string }>(path: string, body: Record<string, unknown>, account?: string): Promise<T> {
  if (!account) throw new SignInNeeded('Sign in with Google to translate.');
  const authHeaders = await getFirebaseAuthHeaders(account);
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
  assertFirebaseAccount(account);
  if (res.status === 401) throw new SignInNeeded(reply.error || 'Sign in with Google to translate.');
  if (!res.ok) throw new MakerError(reply.error || 'Translation unavailable right now.');
  return reply;
}

const inFlightLines = new Map<string, Promise<string[]>>();
const recentLineBatches = new Map<string, string[]>();

function linesFromServer(lines: string[], source: string, target: string, account?: string): Promise<string[]> {
  // A line can mean something different alongside different lines, or at a different position.
  const key = JSON.stringify([account, source, target, lines]);
  const known = getLruMapEntry(recentLineBatches, key);
  if (known) return Promise.resolve(known);
  return coalesceInFlight(inFlightLines, key, async () => {
    const { translations } = await askServer<{ translations?: string[]; error?: string }>('/api/translate/lines', { lines, source, target }, account);
    if (!Array.isArray(translations) || translations.length !== lines.length ||
      !translations.every((line) => typeof line === 'string' && line.trim())) {
      throw new MakerError('Translation unavailable right now.');
    }
    setLruMapEntry(recentLineBatches, key, translations, 24);
    return translations;
  });
}

async function wordFromServer(req: TranslationRequest, account?: string): Promise<CachedWordTranslation> {
  const { translation, kanji, reading, dictionary: attribution } = await askServer<Partial<CachedWordTranslation> & { error?: string }>('/api/translate/word', {
    word: req.text,
    written: req.written ?? '',
    contextual: req.contextual === true,
    source: req.source,
    target: req.target,
    sentenceKana: req.sentenceKana ?? '',
    sentenceJp: req.sentenceJp ?? '',
    sentenceTranslation: req.sentenceTranslation ?? '',
  }, account);
  if (!translation) throw new MakerError('Translation unavailable right now.');
  const dictionary = cleanDictionaryAttribution(attribution);
  return { translation: translation.trim(), kanji: (kanji ?? '').trim(), ...(reading && { reading }), ...(dictionary && { dictionary }) };
}

const inFlight = new Map<string, Promise<CachedWordTranslation>>();
const recentContextualWords = new Map<string, CachedWordTranslation>();

/** One word or sentence. Contextual AI answers are remembered only for this session. */
export async function translateText(req: TranslationRequest, { refresh = false } = {}): Promise<CachedWordTranslation> {
  const makers = loadMakers();
  const maker = makers.translation;
  const model = modelPickId(makers);
  const account = auth.currentUser?.uid;
  const lineText = req.sentenceJp || req.text;
  const lineKey = req.kind === 'sentence' ? await singleLineCacheKey(makers, req.source, req.target, lineText, account) : undefined;
  const cachedLine = lineKey ? getLocalLineTranslation(lineKey) : undefined;
  if (cachedLine) return { translation: cachedLine, kanji: '' };
  if (maker === 'kanapanel' && req.kind === 'sentence') {
    const [translation] = await linesFromServer([lineText.slice(0, 600)], req.source, req.target, account);
    if (lineKey) setLocalLineTranslation(lineKey, translation);
    return { translation, kanji: '' };
  }

  const key = JSON.stringify([maker, model, makers.picks[model]?.id, makers.aiUrl, account, req.kind, req.source, req.target,
    req.text, req.written ?? '', req.contextual === true, req.sentenceKana ?? '', req.sentenceJp ?? '', req.sentenceTranslation ?? '']);
  const contextFreeWord = isContextFreeWord(req);
  const rememberContext = req.kind === 'word' && !contextFreeWord;
  const known = rememberContext && !refresh ? getLruMapEntry(recentContextualWords, key) : undefined;
  if (known) return known;
  return coalesceInFlight(inFlight, key, async () => {
    if (req.kind === 'word' && !req.contextual) {
      const definition = await lookupDownloadedDictionary(req.text, req.written ?? '', req.source, req.target);
      if (definition) return definition;
      const saved = getSavedDictionaryTranslation(req.written || req.text, req.source, req.target);
      if (saved) return saved;
    }
    const made = maker === 'kanapanel' ? await wordFromServer(req, account) : await translateWith(maker, req);
    if (!made.dictionary && contextFreeWord) {
      setCachedWordTranslation(wordCacheKey(req.text, req.source, req.target), made);
    } else if (!made.dictionary && rememberContext) {
      setLruMapEntry(recentContextualWords, key, made, 250);
    }
    return made;
  });
}

const studyGuides = new Map<string, StudyGuide>();
const inFlightStudyGuides = new Map<string, Promise<StudyGuide>>();

function prepareStudyGuideRequest(req: StudyGuideRequest) {
  const makers = loadMakers();
  const account = auth.currentUser?.uid;
  const request = {
    ...req,
    text: req.text.trim(),
    context: req.context?.trim().slice(0, MAX_STUDY_SENTENCE),
    reading: req.reading?.trim().slice(0, MAX_STUDY_WORD),
  };
  const key = JSON.stringify([makers.translation, makers.translationService, makers.aiUrl, makers.picks[modelPickId(makers)]?.id, account, request]);
  return { key, request, maker: makers.translation, account };
}

export function getCachedStudyGuide(req: StudyGuideRequest): StudyGuide | undefined {
  return studyGuides.get(prepareStudyGuideRequest(req).key);
}

/** Study notes depend on the chosen maker and the full context, unlike the word translation cache. */
export function fetchStudyGuide(req: StudyGuideRequest): Promise<StudyGuide> {
  const { key, request, maker, account } = prepareStudyGuideRequest(req);
  const known = getLruMapEntry(studyGuides, key);
  if (known) return Promise.resolve(known);
  return coalesceInFlight(inFlightStudyGuides, key, async () => {
    const result = maker === 'kanapanel'
      ? cleanStudyGuide(await askServer<StudyGuide & { error?: string }>('/api/translate/study', request, account), req.kind)
      : await studyGuideWith(maker, request);
    setLruMapEntry(studyGuides, key, result, 250);
    return result;
  });
}

const linesOf = (chapter: ChapterData): DialogueEntry[] => chapter.panels.flatMap((panel) => panel.dialogues);
const textOf = (line: DialogueEntry): string => (line.original_jp || line.spaced_kana).trim();
async function singleLineCacheKey(makers: ReturnType<typeof loadMakers>, source: string, target: string, line: string, account?: string) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return undefined;
  const model = modelPickId(makers);
  // Keep the lookup valid offline without writing the source text or account ID to the cache key.
  const request = JSON.stringify([makers.translation, model, makers.picks[model]?.id, makers.aiUrl, account, source, target, line]);
  const digest = await subtle.digest('SHA-256', new TextEncoder().encode(request));
  return `single:${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}
/** Something to translate: a line of only punctuation says the same in every language. */
const hasWords = (line: DialogueEntry): boolean => /\p{L}/u.test(textOf(line));

const missingLines = (chapter: ChapterData, reader: string): DialogueEntry[] =>
  linesOf(chapter).filter((line) => needsTranslation(line, reader) && hasWords(line));

/** The languages of the lines that this reader has no translation of yet. */
export const untranslatedLanguages = (chapter: ChapterData, reader: string): string[] => [
  ...new Set(missingLines(chapter, reader).map(lineLanguage)),
];

/** The original positions of the lines that are asked for together. */
function nextLines(chapter: ChapterData, reader: string, source: string, limit: number) {
  const lines: Array<{ panelIndex: number; panelId: string; position: number; text: string }> = [];
  for (const [panelIndex, panel] of chapter.panels.entries()) {
    for (const [position, line] of panel.dialogues.entries()) {
      if (lineLanguage(line) !== source || !needsTranslation(line, reader) || !hasWords(line)) continue;
      lines.push({ panelIndex, panelId: panel.panel_id, position, text: textOf(line) });
      if (lines.length === limit) return lines;
    }
  }
  return lines;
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
  const account = auth.currentUser?.uid;
  const lines = nextLines(chapter, reader, source, maker === 'kanapanel' ? MAX_LINES_TOGETHER : 4);
  if (!lines.length) return (current) => current;
  const texts = lines.map(({ text }) => text);
  // The chapter can change while the answer is on its way, which asks for the same lines again.
  const made: CachedWordTranslation[] = maker === 'kanapanel'
    ? (await linesFromServer(texts.map((text) => text.slice(0, 600)), source, reader, account))
        .map((translation) => ({ translation, kanji: '' }))
    : await Promise.all(texts.map((text) => translateText({ kind: 'sentence', text, sentenceJp: text, source, target: reader })));
  // An empty answer would be asked for again and again.
  if (!made.every((entry) => entry.translation.trim())) throw new MakerError('Translation unavailable right now.');
  if (maker !== 'kanapanel') {
    await Promise.all(texts.map(async (text, index) => {
      const key = await singleLineCacheKey(makers, source, reader, text, account);
      if (key) setLocalLineTranslation(key, made[index].translation);
    }));
  }
  const found = new Map(lines.map(({ panelIndex, panelId, position, text }, index) => [
    `${panelIndex}:${position}`, { panelId, text, made: made[index] },
  ]));
  return (current) => ({
    ...current,
    panels: current.panels.map((panel, panelIndex) => ({
      ...panel,
      dialogues: panel.dialogues.map((line, position) => {
        const answer = found.get(`${panelIndex}:${position}`);
        return answer && answer.panelId === panel.panel_id && lineLanguage(line) === source &&
          needsTranslation(line, reader) && answer.text === textOf(line)
          ? withTranslation(line, reader, answer.made.translation, answer.made.googleTranslate)
          : line;
      }),
    })),
  });
}
