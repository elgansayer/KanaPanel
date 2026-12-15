import type { VoiceId } from '../types/reader';

export interface VoiceOption {
  id: VoiceId;
  label: string;
  description: string;
  genderHint: 'female' | 'male';
}

export const VOICE_OPTIONS: VoiceOption[] = [
  { id: 'Kore', label: 'Kore', description: 'Clear female Japanese voice', genderHint: 'female' },
  { id: 'Zephyr', label: 'Zephyr', description: 'Warm, calm female voice', genderHint: 'female' },
  { id: 'Puck', label: 'Puck', description: 'Energetic male voice', genderHint: 'male' },
  { id: 'Charon', label: 'Charon', description: 'Deep narrator male voice', genderHint: 'male' },
  { id: 'Fenrir', label: 'Fenrir', description: 'Bold hero male voice', genderHint: 'male' },
];

export const SPEECH_RATE_OPTIONS: { value: number; label: string }[] = [
  { value: 0.75, label: '0.75× Slow' },
  { value: 1.0, label: '1× Normal' },
  { value: 1.2, label: '1.2× Fast' },
];

const VALID_VOICE_IDS = new Set<VoiceId>(['Kore', 'Zephyr', 'Puck', 'Charon', 'Fenrir']);

export function sanitizeVoiceId(raw: unknown): VoiceId {
  return VALID_VOICE_IDS.has(raw as VoiceId) ? (raw as VoiceId) : 'Kore';
}

export function sanitizeSpeechRate(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 1.0;
  return Math.min(1.5, Math.max(0.6, Math.round(raw * 100) / 100));
}

/**
 * Prepares spaced-kana or original Japanese text for natural speech synthesis.
 * Removes artificial wakachigaki spaces between Japanese characters so pitch accent
 * and phrasing flow smoothly like real native Japanese speech.
 */
export function prepareJapaneseSpeechText(kanaOrJp: string, originalJp?: string): string {
  const preferred = (originalJp && originalJp.trim()) || (kanaOrJp && kanaOrJp.trim()) || '';
  if (!preferred) return '';
  // Collapse wakachigaki spaces inserted between Japanese characters while keeping ASCII word spacing
  return preferred
    .replace(/([\u3040-\u30ff\u3400-\u9fff\uff01-\uff60])\s+(?=[\u3040-\u30ff\u3400-\u9fff\uff01-\uff60])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 600);
}

export function buildTtsCacheKey(voice: VoiceId, kind: 'word' | 'sentence', text: string): string {
  return `${voice}|${kind}|${text}`;
}

export interface SpeechPlaybackRequest {
  id: string;
  text: string;
  voice: VoiceId;
  rate: number;
  kind: 'word' | 'sentence';
  onStart?: (source: 'cloud' | 'browser') => void;
  onEnd?: () => void;
  onError?: (message: string) => void;
}

const clientAudioUrlCache = new Map<string, string>();
let activeAudioEl: HTMLAudioElement | null = null;
let activeAbortController: AbortController | null = null;

export function stopJapaneseSpeech(): void {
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

function pickBrowserJapaneseVoice(voiceId: VoiceId): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  const jaVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('ja'));
  if (jaVoices.length === 0) return null;

  const preferMale = voiceId === 'Puck' || voiceId === 'Charon' || voiceId === 'Fenrir';
  const maleRe = /ichiro|keita|otoya|hattori|kenji|male|man/i;
  const femaleRe = /kyoko|haruka|nanami|ayumi|o-ren|female|woman/i;

  const matched = jaVoices.find((v) => (preferMale ? maleRe.test(v.name) : femaleRe.test(v.name)));
  return matched || jaVoices[0];
}

function playWithBrowserSpeech(req: SpeechPlaybackRequest): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return false;
  }
  try {
    const utterance = new SpeechSynthesisUtterance(req.text);
    utterance.lang = 'ja-JP';
    utterance.rate = sanitizeSpeechRate(req.rate);
    const chosen = pickBrowserJapaneseVoice(req.voice);
    if (chosen) {
      utterance.voice = chosen;
    }
    utterance.onstart = () => req.onStart?.('browser');
    utterance.onend = () => req.onEnd?.();
    utterance.onerror = () => req.onEnd?.();
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
    // Notify immediately in case headless/mobile browsers delay onstart
    req.onStart?.('browser');
    return true;
  } catch {
    return false;
  }
}

function playAudioUrl(url: string, req: SpeechPlaybackRequest): Promise<void> {
  return new Promise((resolve, reject) => {
    const audio = new Audio(url);
    audio.playbackRate = sanitizeSpeechRate(req.rate);
    activeAudioEl = audio;
    audio.onended = () => {
      if (activeAudioEl === audio) activeAudioEl = null;
      req.onEnd?.();
      resolve();
    };
    audio.onerror = () => {
      if (activeAudioEl === audio) activeAudioEl = null;
      reject(new Error('Audio element playback failed.'));
    };
    audio
      .play()
      .then(() => {
        req.onStart?.('cloud');
      })
      .catch((err) => {
        if (activeAudioEl === audio) activeAudioEl = null;
        reject(err);
      });
  });
}

export async function playJapaneseSpeech(req: SpeechPlaybackRequest): Promise<void> {
  stopJapaneseSpeech();

  const cleanText = req.text.trim();
  if (!cleanText) {
    req.onEnd?.();
    return;
  }

  const cacheKey = buildTtsCacheKey(req.voice, req.kind, cleanText);
  const cachedUrl = clientAudioUrlCache.get(cacheKey);
  if (cachedUrl) {
    try {
      await playAudioUrl(cachedUrl, req);
      return;
    } catch {
      // Fall through to browser speech synthesis
    }
  }

  // Try real studio-grade Japanese cloud TTS first when online
  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
  if (isOnline) {
    const controller = new AbortController();
    activeAbortController = controller;
    try {
      const res = await fetch('/api/tts/speak', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: cleanText,
          voice: req.voice,
          kind: req.kind,
        }),
        signal: controller.signal,
      });

      if (controller.signal.aborted) return;

      if (res.ok && (res.headers.get('content-type') || '').includes('audio/')) {
        const wavBlob = await res.blob();
        if (controller.signal.aborted) return;
        const blobUrl = URL.createObjectURL(wavBlob);
        if (clientAudioUrlCache.size >= 60) {
          const oldestKey = clientAudioUrlCache.keys().next().value;
          if (oldestKey) {
            const oldUrl = clientAudioUrlCache.get(oldestKey);
            if (oldUrl) URL.revokeObjectURL(oldUrl);
            clientAudioUrlCache.delete(oldestKey);
          }
        }
        clientAudioUrlCache.set(cacheKey, blobUrl);
        activeAbortController = null;
        await playAudioUrl(blobUrl, req);
        return;
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      // Fall through to native Japanese browser SpeechSynthesis fallback
      void err;
    } finally {
      if (activeAbortController === controller) {
        activeAbortController = null;
      }
    }
  }

  // Offline / fallback: native Japanese browser SpeechSynthesis (ja-JP)
  const startedBrowser = playWithBrowserSpeech(req);
  if (!startedBrowser) {
    req.onError?.('Japanese audio playback is unavailable on this browser.');
    req.onEnd?.();
  }
}
