import { speakOnDevice, stopDeviceSpeech } from '../native/deviceSpeech';
import { isNativeApp } from '../native/platform';
import type { VoiceId } from '../types/reader';
import {
  coalesceInFlight,
  getLruMapEntry,
  normalizeTtsCacheKey,
  setLruMapEntry,
} from './cacheKeys';
import { getCachedAudioBlob, setCachedAudioBlob } from './clientCache';
import { resolveApiUrl } from './profileStorage';
import { auth, getFirebaseAuthHeaders } from '../firebase';
import { DEFAULT_VOICE_URL, MakerError, speakWithLocalServer, speakWithOwnKey } from './makerClient';
import { loadMakers, voicePickId } from './makers';
import { findInstalledVoice } from './speechVoices';
import {
  computeWordSyncTimings,
  countTokenMorae,
  detectWavSpeechBounds,
  findActiveTokenIndex,
  mapCharIndexToTokenIndex,
  type SyncTokenInput,
  type WavSpeechBounds,
  type WordTimingSegment,
} from './speechSync';
import { menuLanguageName } from '../i18n/languageNames';
import { msg, t } from '../i18n/messages';

export interface VoiceOption {
  id: VoiceId;
  label: string;
  description: string;
  genderHint: 'female' | 'male';
}

export const VOICE_OPTIONS: VoiceOption[] = [
  { id: 'Kore', label: 'Kore', description: msg('Clear female voice'), genderHint: 'female' },
  { id: 'Zephyr', label: 'Zephyr', description: msg('Warm, calm female voice'), genderHint: 'female' },
  { id: 'Puck', label: 'Puck', description: msg('Energetic male voice'), genderHint: 'male' },
  { id: 'Charon', label: 'Charon', description: msg('Deep narrator male voice'), genderHint: 'male' },
  { id: 'Fenrir', label: 'Fenrir', description: msg('Bold hero male voice'), genderHint: 'male' },
];

// `firestore.rules` refuses a `ttsRate` outside these limits.
export const MIN_SPEECH_RATE = 0.6;
export const MAX_SPEECH_RATE = 1.5;

const VALID_VOICE_IDS = new Set<VoiceId>(['Kore', 'Zephyr', 'Puck', 'Charon', 'Fenrir']);

export function sanitizeVoiceId(raw: unknown): VoiceId {
  return VALID_VOICE_IDS.has(raw as VoiceId) ? (raw as VoiceId) : 'Kore';
}

export function sanitizeSpeechRate(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 1.0;
  return Math.min(MAX_SPEECH_RATE, Math.max(MIN_SPEECH_RATE, Math.round(raw * 100) / 100));
}

/**
 * Prepares text for natural speech synthesis: the original line if there is one, else the kana.
 * Removes artificial wakachigaki spaces between Japanese characters so pitch accent
 * and phrasing flow smoothly like real native Japanese speech.
 */
export function prepareSpeechText(kanaOrJp: string, originalJp?: string): string {
  const preferred = (originalJp && originalJp.trim()) || (kanaOrJp && kanaOrJp.trim()) || '';
  if (!preferred) return '';
  // Collapse wakachigaki spaces inserted between Japanese characters while keeping ASCII word spacing
  return preferred
    .replace(/([\u3040-\u30ff\u3400-\u9fff\uff01-\uff60])\s+(?=[\u3040-\u30ff\u3400-\u9fff\uff01-\uff60])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 600);
}


export interface SpeechPlaybackRequest {
  id: string;
  text: string;
  /** Language of the text, as in `languages.ts`. */
  language: string;
  voice: VoiceId;
  rate: number;
  kind: 'word' | 'sentence';
  syncTokens?: SyncTokenInput[];
  onStart?: (source: 'cloud' | 'browser') => void;
  onWordIndexChange?: (tokenIndex: number | null) => void;
  onEnd?: () => void;
  onError?: (message: string) => void;
  onAuthRequired?: (message: string) => void;
  onRateLimited?: (message: string) => void;
}

type AudioFetchOutcome =
  | { status: 'ok'; blobUrl: string; bounds: WavSpeechBounds | null }
  | { status: 'auth_required'; message: string }
  | { status: 'rate_limited'; message: string }
  | { status: 'fallback' };

const MAX_CLIENT_AUDIO_URLS = 120;
const clientAudioUrlCache = new Map<string, string>();
const clientAudioBoundsCache = new Map<string, WavSpeechBounds | null>();
const inFlightAudioFetches = new Map<string, Promise<AudioFetchOutcome>>();
let activeAudioEl: HTMLAudioElement | null = null;
let activeAbortController: AbortController | null = null;
let activeSyncRafId: number | null = null;
let activeBrowserFallbackTimer: number | null = null;
/** Goes up when a sound starts or stops, so that an older request that is still waiting stays silent. */
let playTurn = 0;

function stopActiveWordSync(): void {
  if (activeSyncRafId !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(activeSyncRafId);
    activeSyncRafId = null;
  }
  if (activeBrowserFallbackTimer !== null) {
    clearInterval(activeBrowserFallbackTimer);
    activeBrowserFallbackTimer = null;
  }
}

async function rememberAudioBlobWithBounds(
  cacheKey: string,
  blob: Blob
): Promise<{ blobUrl: string; bounds: WavSpeechBounds | null }> {
  let blobUrl = getLruMapEntry(clientAudioUrlCache, cacheKey);
  if (!blobUrl) {
    blobUrl = URL.createObjectURL(blob);
    setLruMapEntry(clientAudioUrlCache, cacheKey, blobUrl, MAX_CLIENT_AUDIO_URLS, (oldKey, oldUrl) => {
      URL.revokeObjectURL(oldUrl);
      clientAudioBoundsCache.delete(oldKey);
    });
  }

  let bounds = clientAudioBoundsCache.get(cacheKey);
  if (bounds === undefined) {
    try {
      const arrayBuf = await blob.arrayBuffer();
      bounds = detectWavSpeechBounds(arrayBuf);
    } catch {
      bounds = null;
    }
    setLruMapEntry(clientAudioBoundsCache, cacheKey, bounds, MAX_CLIENT_AUDIO_URLS);
  }

  return { blobUrl, bounds };
}

export function stopSpeech(): void {
  playTurn += 1;
  if (isNativeApp) stopDeviceSpeech();
  stopActiveWordSync();
  if (activeAbortController) {
    activeAbortController.abort();
    activeAbortController = null;
  }
  if (activeAudioEl) {
    try {
      activeAudioEl.pause();
      activeAudioEl.currentTime = 0;
    } catch {
      // Ignore media teardown errors
    }
    activeAudioEl = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore synthesis cancel errors
    }
  }
}

function pickBrowserVoice(voices: SpeechSynthesisVoice[], voiceId: VoiceId, language: string): SpeechSynthesisVoice | undefined {
  const preferMale = voiceId === 'Puck' || voiceId === 'Charon' || voiceId === 'Fenrir';
  const maleRe = /ichiro|keita|otoya|hattori|kenji|\b(?:male|man)\b/i;
  const femaleRe = /kyoko|haruka|nanami|ayumi|o-ren|\b(?:female|woman)\b/i;
  return findInstalledVoice(voices, language,
    (voice) => (preferMale ? maleRe : femaleRe).test(voice.name));
}

function waitForVoiceCatalog(speech: SpeechSynthesis, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timeout);
      speech.removeEventListener('voiceschanged', refresh);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const refresh = () => {
      try {
        if (speech.getVoices().length) finish();
      } catch {
        finish();
      }
    };
    const timeout = setTimeout(finish, 500);
    speech.addEventListener('voiceschanged', refresh);
    signal.addEventListener('abort', finish, { once: true });
    // The browser may have finished enumerating voices before the listener was installed.
    refresh();
  });
}

function playWithBrowserSpeech(req: SpeechPlaybackRequest, speech: SpeechSynthesis, voice: SpeechSynthesisVoice): boolean {
  try {
    const rate = sanitizeSpeechRate(req.rate);
    const utterance = new SpeechSynthesisUtterance(req.text);
    utterance.lang = voice.lang;
    utterance.rate = rate;
    utterance.voice = voice;

    const syncTokens = req.syncTokens && req.syncTokens.length > 0 ? req.syncTokens : null;
    let sawBoundary = false;
    let lastReportedIdx: number | null = null;
    const reportIdx = (idx: number | null) => {
      if (idx !== lastReportedIdx) {
        lastReportedIdx = idx;
        req.onWordIndexChange?.(idx);
      }
    };

    const startFallbackTimer = () => {
      if (!syncTokens || !req.onWordIndexChange) return;
      stopActiveWordSync();
      const totalMorae = syncTokens.reduce((sum, t) => sum + countTokenMorae(t.text, t.isPunctuation), 0);
      const estDurationSec = Math.max(0.45, totalMorae / (6.3 * rate));
      const timings = computeWordSyncTimings(syncTokens, estDurationSec, null);
      const startedAt = performance.now();
      activeBrowserFallbackTimer = window.setInterval(() => {
        if (sawBoundary) {
          stopActiveWordSync();
          return;
        }
        const elapsedSec = (performance.now() - startedAt) / 1000;
        const idx = findActiveTokenIndex(timings, elapsedSec);
        reportIdx(idx >= 0 ? idx : null);
      }, 45);
    };

    if (syncTokens && req.onWordIndexChange) {
      utterance.onboundary = (ev: SpeechSynthesisEvent) => {
        if (typeof ev.charIndex === 'number' && ev.charIndex >= 0) {
          sawBoundary = true;
          stopActiveWordSync();
          const idx = mapCharIndexToTokenIndex(syncTokens, ev.charIndex, utterance.text);
          reportIdx(idx >= 0 ? idx : null);
        }
      };
    }

    utterance.onstart = () => {
      req.onStart?.('browser');
      startFallbackTimer();
    };
    utterance.onend = () => {
      stopActiveWordSync();
      reportIdx(null);
      req.onEnd?.();
    };
    utterance.onerror = (event) => {
      stopActiveWordSync();
      reportIdx(null);
      if (event.error !== 'canceled' && event.error !== 'interrupted') {
        req.onError?.(t('This browser has no voice for this language: {language}. Choose another voice in the options.', {
          language: menuLanguageName(req.language),
        }));
      }
      req.onEnd?.();
    };
    speech.cancel();
    speech.speak(utterance);
    // Notify immediately in case headless/mobile browsers delay onstart
    req.onStart?.('browser');
    return true;
  } catch {
    return false;
  }
}

async function playWithDeviceVoice(req: SpeechPlaybackRequest): Promise<void> {
  const turn = playTurn;
  req.onStart?.('browser');
  try {
    await speakOnDevice(req.text, sanitizeSpeechRate(req.rate), req.language);
  } catch (err) {
    if (turn !== playTurn) return;
    req.onError?.(err instanceof Error ? err.message : msg('This phone could not play the sound.'));
  }
  if (turn === playTurn) req.onEnd?.();
}

function playAudioUrl(
  url: string,
  req: SpeechPlaybackRequest,
  wavBounds: WavSpeechBounds | null
): Promise<void> {
  return new Promise((resolve, reject) => {
    const audio = new Audio(url);
    audio.playbackRate = sanitizeSpeechRate(req.rate);
    activeAudioEl = audio;

    const syncTokens = req.syncTokens && req.syncTokens.length > 0 ? req.syncTokens : null;
    let timings: WordTimingSegment[] | null = null;
    let lastReportedIdx: number | null = null;

    const reportIdx = (idx: number | null) => {
      if (idx !== lastReportedIdx) {
        lastReportedIdx = idx;
        req.onWordIndexChange?.(idx);
      }
    };

    const ensureTimings = (): WordTimingSegment[] | null => {
      if (timings) return timings;
      if (!syncTokens) return null;
      const dur =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? audio.duration
          : wavBounds?.durationSec ?? 0;
      if (dur > 0) {
        timings = computeWordSyncTimings(syncTokens, dur, wavBounds);
      }
      return timings;
    };

    const startSyncLoop = () => {
      if (!syncTokens || !req.onWordIndexChange || typeof requestAnimationFrame !== 'function') {
        return;
      }
      stopActiveWordSync();
      const tick = () => {
        if (activeAudioEl !== audio || audio.paused || audio.ended) {
          activeSyncRafId = null;
          return;
        }
        const computed = ensureTimings();
        if (computed) {
          const idx = findActiveTokenIndex(computed, audio.currentTime);
          reportIdx(idx >= 0 ? idx : null);
        }
        activeSyncRafId = requestAnimationFrame(tick);
      };
      activeSyncRafId = requestAnimationFrame(tick);
    };

    audio.onloadedmetadata = () => {
      ensureTimings();
    };

    audio.onended = () => {
      stopActiveWordSync();
      reportIdx(null);
      if (activeAudioEl === audio) activeAudioEl = null;
      req.onEnd?.();
      resolve();
    };
    audio.onerror = () => {
      stopActiveWordSync();
      reportIdx(null);
      if (activeAudioEl === audio) activeAudioEl = null;
      reject(new Error('Audio element playback failed.'));
    };
    audio
      .play()
      .then(() => {
        req.onStart?.('cloud');
        startSyncLoop();
      })
      .catch((err) => {
        stopActiveWordSync();
        reportIdx(null);
        if (activeAudioEl === audio) activeAudioEl = null;
        reject(err);
      });
  });
}

/** Speaks with the maker the reader chose instead of KanaPanel. A failure is shown, not hidden by another voice. */
async function playWithChosenMaker(req: SpeechPlaybackRequest, maker: 'own' | 'local', text: string): Promise<void> {
  const makers = loadMakers();
  const address = makers.voiceUrl || DEFAULT_VOICE_URL;
  const pickKey = voicePickId(makers, req.language);
  const pick = makers.picks[pickKey]?.id ?? '';
  // The reader's own Gemini key gives the same voices as KanaPanel, so the saved sounds are shared
  const cacheKey =
    maker === 'own' && makers.voiceService === 'gemini'
      ? normalizeTtsCacheKey(req.voice, req.kind, text, req.language)
      : `${pickKey}|${maker === 'local' ? address : ''}|${pick}|${normalizeTtsCacheKey(req.voice, req.kind, text, req.language)}`;
  const controller = new AbortController();
  activeAbortController = controller;
  try {
    let blob = await getCachedAudioBlob(cacheKey);
    if (!blob || blob.size === 0) {
      const spoken = { text, kind: req.kind, language: req.language };
      blob =
        maker === 'own'
          ? await speakWithOwnKey(spoken, req.voice, controller.signal)
          : await speakWithLocalServer(spoken, address, pick, controller.signal);
      setCachedAudioBlob(cacheKey, blob);
    }
    if (controller.signal.aborted) return;
    const { blobUrl, bounds } = await rememberAudioBlobWithBounds(cacheKey, blob);
    if (controller.signal.aborted) return;
    await playAudioUrl(blobUrl, req, bounds);
  } catch (err) {
    if (controller.signal.aborted) return;
    req.onError?.(err instanceof MakerError ? err.message : msg('This sound could not be played. Please try again.'));
    req.onEnd?.();
  } finally {
    if (activeAbortController === controller) activeAbortController = null;
  }
}

async function playWithInstalledVoice(req: SpeechPlaybackRequest): Promise<void> {
  if (isNativeApp) {
    await playWithDeviceVoice(req);
    return;
  }
  const speech = typeof window === 'undefined' ? undefined : window.speechSynthesis;
  if (speech) {
    try {
      let voices = speech.getVoices();
      if (!voices.length) {
        const controller = new AbortController();
        activeAbortController = controller;
        try {
          await waitForVoiceCatalog(speech, controller.signal);
          if (controller.signal.aborted) return;
          voices = speech.getVoices();
        } finally {
          if (activeAbortController === controller) activeAbortController = null;
        }
      }
      const voice = pickBrowserVoice(voices, req.voice, req.language);
      if (voice && playWithBrowserSpeech(req, speech, voice)) return;
    } catch {
      // The browser may throw while accessing or starting its speech service.
    }
  }
  req.onError?.(t('This browser has no voice for this language: {language}. Choose another voice in the options.', { language: menuLanguageName(req.language) }));
  req.onEnd?.();
}

export async function playSpeech(req: SpeechPlaybackRequest): Promise<void> {
  stopSpeech();
  const turn = playTurn;
  const isOver = () => turn !== playTurn;

  const cleanText = req.text.trim();
  if (!cleanText) {
    req.onWordIndexChange?.(null);
    req.onEnd?.();
    return;
  }

  const maker = loadMakers().voice;
  if (maker === 'device') {
    await playWithInstalledVoice(req);
    return;
  }
  if (maker !== 'kanapanel') {
    await playWithChosenMaker(req, maker, cleanText);
    return;
  }

  const offline = navigator.onLine === false;
  const authHeaders = offline ? {} : await getFirebaseAuthHeaders();
  if (isOver()) return;
  // A signed-in reader can still hear saved audio when disconnected.
  if (offline ? !auth.currentUser : !authHeaders.Authorization) {
    if (offline) {
      await playWithInstalledVoice(req);
      return;
    }
    if (isNativeApp) {
      await playWithDeviceVoice(req);
      return;
    }
    const authMessage = msg('Sign in with Google to listen.');
    if (req.onAuthRequired) {
      req.onAuthRequired(authMessage);
    } else {
      req.onError?.(authMessage);
    }
    req.onWordIndexChange?.(null);
    req.onEnd?.();
    return;
  }

  const cacheKey = normalizeTtsCacheKey(req.voice, req.kind, cleanText, req.language);

  // 1. Instant in-memory ObjectURL cache hit (0ms)
  const cachedUrl = getLruMapEntry(clientAudioUrlCache, cacheKey);
  if (cachedUrl) {
    try {
      const cachedBounds = clientAudioBoundsCache.get(cacheKey) ?? null;
      await playAudioUrl(cachedUrl, req, cachedBounds);
      return;
    } catch {
      if (isOver()) return;
      // Fall through to persistent cache / network
    }
  }

  // 2. Persistent IndexedDB audio blob cache hit (survives page reloads & restarts, 0 network calls)
  const idbBlob = await getCachedAudioBlob(cacheKey);
  if (isOver()) return;
  if (idbBlob && idbBlob.size > 0) {
    const { blobUrl, bounds } = await rememberAudioBlobWithBounds(cacheKey, idbBlob);
    if (isOver()) return;
    try {
      await playAudioUrl(blobUrl, req, bounds);
      return;
    } catch {
      if (isOver()) return;
      // Fall through to network / browser speech
    }
  }

  if (offline) {
    await playWithInstalledVoice(req);
    return;
  }

  // 3. Authenticated server cache hit ($0) or rate-limited Gemini TTS
  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
  if (isOnline) {
    const controller = new AbortController();
    activeAbortController = controller;
    try {
      const requestKey = `${cacheKey}|auth`;
      const outcome = await coalesceInFlight(inFlightAudioFetches, requestKey, async (): Promise<AudioFetchOutcome> => {
        const res = await fetch(resolveApiUrl('/api/tts/speak'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...authHeaders,
          },
          body: JSON.stringify({
            text: cleanText,
            voice: req.voice,
            kind: req.kind,
            language: req.language,
          }),
          signal: controller.signal,
        });

        if (res.status === 401) {
          let message = msg('Sign in with Google to play audio for uncached lines.');
          try {
            const payload = (await res.json()) as { error?: string };
            if (payload.error) message = payload.error;
          } catch {
            // default message
          }
          return { status: 'auth_required', message };
        }

        if (res.status === 429) {
          let message = msg('Audio generation limit reached. Cached clips still play freely.');
          try {
            const payload = (await res.json()) as { error?: string };
            if (payload.error) message = payload.error;
          } catch {
            // default message
          }
          return { status: 'rate_limited', message: `${t(message)} ${t('You can choose another voice in the options.')}` };
        }

        if (!res.ok || !(res.headers.get('content-type') || '').includes('audio/')) {
          return { status: 'fallback' };
        }
        const wavBlob = await res.blob();
        if (wavBlob.size === 0) return { status: 'fallback' };
        setCachedAudioBlob(cacheKey, wavBlob);
        const { blobUrl, bounds } = await rememberAudioBlobWithBounds(cacheKey, wavBlob);
        return { status: 'ok', blobUrl, bounds };
      });

      if (isOver()) return;

      if (outcome.status === 'ok') {
        activeAbortController = null;
        await playAudioUrl(outcome.blobUrl, req, outcome.bounds);
        return;
      }

      if (outcome.status === 'auth_required') {
        activeAbortController = null;
        if (req.onAuthRequired) {
          req.onAuthRequired(outcome.message);
        } else {
          req.onError?.(outcome.message);
        }
        req.onEnd?.();
        return;
      }

      if (outcome.status === 'rate_limited') {
        activeAbortController = null;
        if (req.onRateLimited) {
          req.onRateLimited(outcome.message);
        } else {
          req.onError?.(outcome.message);
        }
        req.onEnd?.();
        return;
      }
    } catch (err) {
      if (isOver()) return;
      void err;
    } finally {
      if (activeAbortController === controller) {
        activeAbortController = null;
      }
    }
  }

  // Without a connection or a key on the server, the device's own voice speaks
  await playWithInstalledVoice(req);
}
