/**
 * Synchronized Japanese Word-by-Word Speech Timing Engine.
 *
 * Combines:
 * 1. Real WAV PCM silence detection (trims leading/trailing silence and locates
 *    internal clause pauses directly from Gemini TTS WAV buffers in <2ms).
 * 2. Phonetic Japanese mora weighting (Japanese is mora-timed: digraphs like きゃ = 1 beat,
 *    small っ = 0.8 beat, ー = 0.9 beat, punctuation = pause beats).
 * 3. Pause-anchored clause alignment + browser SpeechSynthesis charIndex mapping.
 */

export interface SyncTokenInput {
  text: string;
  /** The word in the text that is spoken, where that is known to be written in another way: with kanji. */
  written?: string;
  isPunctuation: boolean;
  /** Whether the spoken text has a space after this word. Japanese is spoken without its spaces. */
  spaceAfter?: boolean;
}

export interface WordTimingSegment {
  tokenIndex: number;
  startSec: number;
  endSec: number;
  isPunctuation: boolean;
}

export interface WavSilenceGap {
  startSec: number;
  endSec: number;
  midSec: number;
  durationSec: number;
}

export interface WavSpeechBounds {
  durationSec: number;
  speechStartSec: number;
  speechEndSec: number;
  internalPauses: WavSilenceGap[];
}

const SMALL_YOOON_OR_VOWEL_RE = /^[ゃゅょぁぃぅぇぉャュョァィゥェォ]$/;
const KANJI_CHAR_RE = /[\u3400-\u9fff\u3005]/;
const STRONG_PAUSE_PUNCT_RE = /[。！？!?…\.]/;
const CLAUSE_PAUSE_PUNCT_RE = /[、,;；:：]/;

function toHiraganaChar(ch: string): string {
  const code = ch.charCodeAt(0);
  if (code >= 0x30a1 && code <= 0x30f6) {
    return String.fromCharCode(code - 0x60);
  }
  return ch;
}

/**
 * Estimates spoken phonetic mora weight for a Japanese word or punctuation token.
 */
export function countTokenMorae(text: string, isPunctuation: boolean): number {
  const trimmed = (text || '').trim();
  if (!trimmed) return 0;

  if (isPunctuation) {
    if (STRONG_PAUSE_PUNCT_RE.test(trimmed)) return 2.2;
    if (CLAUSE_PAUSE_PUNCT_RE.test(trimmed)) return 1.4;
    return 0.25;
  }

  let morae = 0;
  let lastHira = '';
  let repeatRun = 0;

  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    const hira = toHiraganaChar(ch);

    if (hira === lastHira) {
      repeatRun += 1;
    } else {
      lastHira = hira;
      repeatRun = 1;
    }

    // Ignore internal whitespace if any
    if (/\s/.test(ch)) continue;

    // Combining small yoon/vowel after a base kana belongs to the same mora (e.g. きゃ = 1 mora)
    if (i > 0 && SMALL_YOOON_OR_VOWEL_RE.test(ch) && !/[\sっッ]/.test(trimmed[i - 1])) {
      continue;
    }

    // Small tsu (gemination pause beat)
    if (hira === 'っ') {
      morae += 0.8;
      continue;
    }

    // Prolonged sound mark
    if (ch === 'ー' || ch === '〜' || ch === '～' || ch === '―') {
      morae += repeatRun > 2 ? 0.45 : 0.9;
      continue;
    }

    // Syllabic n
    if (hira === 'ん') {
      morae += 0.9;
      continue;
    }

    // Kanji average reading length (~1.9 morae per kanji when reading original_jp)
    if (KANJI_CHAR_RE.test(ch)) {
      morae += 1.9;
      continue;
    }

    // Hiragana / Katakana mora (gently compress very long scream vowel runs like あああああああ)
    if (/[\u3041-\u3096]/.test(hira)) {
      morae += repeatRun > 3 ? 0.45 : 1.0;
      continue;
    }

    // Latin letters / digits spoken in Japanese katakana cadence
    if (/[A-Za-z0-9]/.test(ch)) {
      morae += 1.25;
      continue;
    }

    morae += 0.5;
  }

  return Math.max(0.8, morae);
}

/**
 * Inspects a standard PCM WAV ArrayBuffer (16-bit signed LE) to locate exact speech
 * start/end timestamps (skipping leading/trailing TTS silence) and internal clause pauses.
 */
export function detectWavSpeechBounds(buffer: ArrayBuffer): WavSpeechBounds | null {
  if (!buffer || buffer.byteLength < 44) return null;

  const view = new DataView(buffer);
  const readTag = (offset: number): string =>
    String.fromCharCode(
      view.getUint8(offset),
      view.getUint8(offset + 1),
      view.getUint8(offset + 2),
      view.getUint8(offset + 3)
    );

  if (readTag(0) !== 'RIFF' || readTag(8) !== 'WAVE') return null;

  let audioFormat = 0;
  let numChannels = 1;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataOffset = -1;
  let dataSize = 0;

  let offset = 12;
  while (offset + 8 <= buffer.byteLength) {
    const chunkId = readTag(offset);
    const chunkSize = view.getUint32(offset + 4, true);
    const payloadStart = offset + 8;

    if (chunkId === 'fmt ' && chunkSize >= 16 && payloadStart + 16 <= buffer.byteLength) {
      audioFormat = view.getUint16(payloadStart, true);
      numChannels = Math.max(1, view.getUint16(payloadStart + 2, true));
      sampleRate = view.getUint32(payloadStart + 4, true);
      bitsPerSample = view.getUint16(payloadStart + 14, true);
    } else if (chunkId === 'data') {
      dataOffset = payloadStart;
      dataSize = Math.min(chunkSize, buffer.byteLength - payloadStart);
      break;
    }

    // Chunks are word-aligned (padded to even byte size)
    offset = payloadStart + chunkSize + (chunkSize % 2);
  }

  if (audioFormat !== 1 || bitsPerSample !== 16 || sampleRate < 4000 || dataOffset < 0 || dataSize < 4) {
    return null;
  }

  const bytesPerFrame = numChannels * 2;
  const totalSampleFrames = Math.floor(dataSize / bytesPerFrame);
  if (totalSampleFrames <= 0) return null;

  const durationSec = totalSampleFrames / sampleRate;
  const windowSamples = Math.max(1, Math.floor(sampleRate * 0.015)); // 15ms analysis windows
  const numWindows = Math.ceil(totalSampleFrames / windowSamples);
  const windowRms = new Float32Array(numWindows);

  let peakRms = 0;
  for (let w = 0; w < numWindows; w += 1) {
    const startSample = w * windowSamples;
    const endSample = Math.min(totalSampleFrames, startSample + windowSamples);
    let sumSq = 0;
    let count = 0;
    // Subsample step for speed if stereo/high sample rate
    for (let s = startSample; s < endSample; s += 2) {
      const bytePos = dataOffset + s * bytesPerFrame;
      if (bytePos + 2 > buffer.byteLength) break;
      const sample = view.getInt16(bytePos, true) / 32768;
      sumSq += sample * sample;
      count += 1;
    }
    const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
    windowRms[w] = rms;
    if (rms > peakRms) peakRms = rms;
  }

  if (peakRms < 0.002) {
    return {
      durationSec,
      speechStartSec: 0,
      speechEndSec: durationSec,
      internalPauses: [],
    };
  }

  const threshold = Math.max(0.012, peakRms * 0.045);
  let firstVoiced = -1;
  let lastVoiced = -1;

  for (let w = 0; w < numWindows; w += 1) {
    if (windowRms[w] >= threshold) {
      if (firstVoiced === -1) firstVoiced = w;
      lastVoiced = w;
    }
  }

  if (firstVoiced === -1 || lastVoiced === -1) {
    return {
      durationSec,
      speechStartSec: 0,
      speechEndSec: durationSec,
      internalPauses: [],
    };
  }

  const windowSec = windowSamples / sampleRate;
  const speechStartSec = Math.max(0, firstVoiced * windowSec - 0.02);
  const speechEndSec = Math.min(durationSec, (lastVoiced + 1) * windowSec + 0.035);

  // Detect internal silent gaps (>= 120ms) between speechStart and speechEnd for clause anchoring
  const minPauseWindows = Math.max(2, Math.ceil(0.12 / windowSec));
  const internalPauses: WavSilenceGap[] = [];
  let silenceRunStart = -1;

  for (let w = firstVoiced; w <= lastVoiced; w += 1) {
    if (windowRms[w] < threshold) {
      if (silenceRunStart === -1) silenceRunStart = w;
    } else if (silenceRunStart !== -1) {
      const runLen = w - silenceRunStart;
      if (runLen >= minPauseWindows) {
        const startSec = silenceRunStart * windowSec;
        const endSec = w * windowSec;
        internalPauses.push({
          startSec,
          endSec,
          midSec: (startSec + endSec) * 0.5,
          durationSec: endSec - startSec,
        });
      }
      silenceRunStart = -1;
    }
  }

  return {
    durationSec,
    speechStartSec,
    speechEndSec: Math.max(speechStartSec + 0.05, speechEndSec),
    internalPauses,
  };
}

function isClauseBreakToken(tok: SyncTokenInput): boolean {
  return tok.isPunctuation && (STRONG_PAUSE_PUNCT_RE.test(tok.text) || CLAUSE_PAUSE_PUNCT_RE.test(tok.text));
}

function distributeTimingsProportionally(
  indexedTokens: Array<{ tokenIndex: number; token: SyncTokenInput }>,
  startSec: number,
  endSec: number
): WordTimingSegment[] {
  if (indexedTokens.length === 0) return [];
  const safeStart = Math.max(0, startSec);
  const safeEnd = Math.max(safeStart + 0.02, endSec);
  const span = safeEnd - safeStart;

  const weights = indexedTokens.map(({ token }) => countTokenMorae(token.text, token.isPunctuation));
  const totalWeight = weights.reduce((acc, w) => acc + w, 0) || indexedTokens.length;

  const segments: WordTimingSegment[] = [];
  let cursor = safeStart;

  for (let i = 0; i < indexedTokens.length; i += 1) {
    const share = (weights[i] / totalWeight) * span;
    const segEnd = i === indexedTokens.length - 1 ? safeEnd : cursor + share;
    segments.push({
      tokenIndex: indexedTokens[i].tokenIndex,
      startSec: cursor,
      endSec: segEnd,
      isPunctuation: indexedTokens[i].token.isPunctuation,
    });
    cursor = segEnd;
  }

  return segments;
}

/**
 * Computes per-token playback timing windows across a spoken Japanese sentence.
 * Anchors internal punctuation clauses to actual WAV silence gaps when available.
 */
export function computeWordSyncTimings(
  tokens: ReadonlyArray<SyncTokenInput>,
  durationSec: number,
  wavBounds?: WavSpeechBounds | null
): WordTimingSegment[] {
  if (!tokens.length || !Number.isFinite(durationSec) || durationSec <= 0) {
    return [];
  }

  const hasValidBounds =
    wavBounds &&
    Number.isFinite(wavBounds.speechStartSec) &&
    Number.isFinite(wavBounds.speechEndSec) &&
    wavBounds.speechEndSec > wavBounds.speechStartSec;

  // Rescale WAV bounds cleanly if HTMLAudioElement duration differs slightly from WAV header
  const scale =
    hasValidBounds && wavBounds.durationSec > 0
      ? durationSec / wavBounds.durationSec
      : 1;

  const speechStart = hasValidBounds
    ? Math.max(0, Math.min(durationSec * 0.5, wavBounds.speechStartSec * scale))
    : Math.min(0.06, durationSec * 0.04);

  const speechEnd = hasValidBounds
    ? Math.max(speechStart + 0.05, Math.min(durationSec, wavBounds.speechEndSec * scale))
    : Math.max(speechStart + 0.05, durationSec - Math.min(0.08, durationSec * 0.05));

  const indexed = tokens.map((token, tokenIndex) => ({ tokenIndex, token }));

  // Partition into spoken clauses separated by internal punctuation (excluding trailing punctuation at end)
  const clauses: Array<{
    items: Array<{ tokenIndex: number; token: SyncTokenInput }>;
    breakToken?: { tokenIndex: number; token: SyncTokenInput };
  }> = [];

  let currentItems: Array<{ tokenIndex: number; token: SyncTokenInput }> = [];
  for (let i = 0; i < indexed.length; i += 1) {
    const entry = indexed[i];
    const hasSpokenAfter = indexed.slice(i + 1).some((e) => !e.token.isPunctuation);
    if (isClauseBreakToken(entry.token) && currentItems.some((e) => !e.token.isPunctuation) && hasSpokenAfter) {
      clauses.push({ items: currentItems, breakToken: entry });
      currentItems = [];
    } else {
      currentItems.push(entry);
    }
  }
  if (currentItems.length > 0) {
    clauses.push({ items: currentItems });
  }

  // If we have multiple clauses AND enough real WAV internal pauses, anchor clauses directly to real silence!
  const neededPauses = clauses.length - 1;
  if (hasValidBounds && neededPauses > 0 && wavBounds.internalPauses.length >= neededPauses) {
    // Pick the N longest pauses, then sort chronologically
    const chosenPauses = [...wavBounds.internalPauses]
      .sort((a, b) => b.durationSec - a.durationSec)
      .slice(0, neededPauses)
      .sort((a, b) => a.startSec - b.startSec)
      .map((p) => ({
        startSec: Math.max(speechStart, Math.min(speechEnd, p.startSec * scale)),
        endSec: Math.max(speechStart, Math.min(speechEnd, p.endSec * scale)),
      }));

    // Verify monotonicity before anchoring
    let monotonic = true;
    let cursor = speechStart;
    for (const p of chosenPauses) {
      if (p.startSec <= cursor + 0.03 || p.endSec >= speechEnd - 0.03) {
        monotonic = false;
        break;
      }
      cursor = p.endSec;
    }

    if (monotonic) {
      const anchored: WordTimingSegment[] = [];
      let clauseStart = speechStart;
      for (let c = 0; c < clauses.length; c += 1) {
        const clause = clauses[c];
        const pauseAfter = c < chosenPauses.length ? chosenPauses[c] : null;
        const clauseEnd = pauseAfter ? pauseAfter.startSec : speechEnd;
        anchored.push(...distributeTimingsProportionally(clause.items, clauseStart, clauseEnd));
        if (clause.breakToken && pauseAfter) {
          anchored.push({
            tokenIndex: clause.breakToken.tokenIndex,
            startSec: pauseAfter.startSec,
            endSec: pauseAfter.endSec,
            isPunctuation: true,
          });
          clauseStart = pauseAfter.endSec;
        }
      }
      return anchored.sort((a, b) => a.tokenIndex - b.tokenIndex);
    }
  }

  return distributeTimingsProportionally(indexed, speechStart, speechEnd);
}

/**
 * Returns the index of the non-punctuation word currently being spoken at `currentTimeSec`.
 * Holds smoothly across brief punctuation pauses so the highlight never flickers off mid-sentence.
 */
export function findActiveTokenIndex(
  timings: ReadonlyArray<WordTimingSegment>,
  currentTimeSec: number
): number {
  if (!timings.length || !Number.isFinite(currentTimeSec) || currentTimeSec < 0) {
    return -1;
  }

  const firstSpoken = timings.find((t) => !t.isPunctuation);
  if (!firstSpoken) return -1;

  // Before speech begins, highlight first word once we're within 40ms of attack
  if (currentTimeSec < firstSpoken.startSec) {
    return firstSpoken.startSec - currentTimeSec <= 0.04 ? firstSpoken.tokenIndex : -1;
  }

  let lastSpokenIdx = firstSpoken.tokenIndex;
  for (let i = 0; i < timings.length; i += 1) {
    const seg = timings[i];
    if (!seg.isPunctuation) {
      lastSpokenIdx = seg.tokenIndex;
    }
    if (currentTimeSec >= seg.startSec && currentTimeSec < seg.endSec) {
      return seg.isPunctuation ? lastSpokenIdx : seg.tokenIndex;
    }
  }

  const lastSeg = timings[timings.length - 1];
  if (currentTimeSec <= lastSeg.endSec + 0.15) {
    return lastSpokenIdx;
  }
  return -1;
}

/**
 * Maps a character offset from browser SpeechSynthesis `onboundary` events
 * back to the corresponding token index. Kana on the screen is spoken from text with kanji, which is shorter:
 * where nobody knows which characters are which word, `spokenText` gives the word at about the same place.
 */
export function mapCharIndexToTokenIndex(
  tokens: ReadonlyArray<SyncTokenInput>,
  spokenIndex: number,
  spokenText = ''
): number {
  if (!tokens.length || !Number.isFinite(spokenIndex) || spokenIndex < 0) return -1;

  const lengthOf = (tok: SyncTokenInput) => (tok.written ?? tok.text).replace(/\s+/g, '').length;
  const length = tokens.reduce((sum, tok, i) => sum + lengthOf(tok) + (tok.spaceAfter && i < tokens.length - 1 ? 1 : 0), 0);
  // One kanji is about two kana
  const inKana = (text: string) => Array.from(text).reduce((sum, ch) => sum + (KANJI_CHAR_RE.test(ch) ? 2 : 1), 0);
  const charIndex =
    spokenText && spokenText.length !== length
      ? Math.round((inKana(spokenText.slice(0, spokenIndex)) * length) / inKana(spokenText))
      : spokenIndex;
  let offset = 0;
  let lastSpoken = -1;
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    const cleanLen = lengthOf(tok);
    if (!tok.isPunctuation) {
      lastSpoken = i;
    }
    const end = offset + cleanLen;
    if (charIndex < end) {
      return tok.isPunctuation ? (lastSpoken >= 0 ? lastSpoken : i) : i;
    }
    offset = end + (tok.spaceAfter ? 1 : 0);
  }
  return lastSpoken;
}
