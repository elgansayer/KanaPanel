import { Capacitor } from '@capacitor/core';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { t } from '../i18n/messages';
import { hasNativeOfflineVoice, speakOnDevice, stopDeviceSpeech } from '../native/deviceSpeech';
import { cleanLanguage, speechLocale } from '../utils/languages';
import type { PronunciationGuideData, PronunciationPattern } from '../utils/pronunciation';

const RECORDING_LIMIT_MS = 30_000;
const isNativeApp = Capacitor.isNativePlatform();

type RecordingStatus = 'idle' | 'waiting' | 'recording' | 'stopping';
type RecordingAttempt = { stop: () => void; cancel: () => void };

function usePracticeRecording() {
  const [status, setStatus] = useState<RecordingStatus>('idle');
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const currentAttempt = useRef<RecordingAttempt | null>(null);
  const recordingUrl = useRef('');

  const supported = !isNativeApp && typeof MediaRecorder !== 'undefined' &&
    typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);

  const discard = useCallback(() => {
    const attempt = currentAttempt.current;
    currentAttempt.current = null;
    attempt?.cancel();
    if (recordingUrl.current) URL.revokeObjectURL(recordingUrl.current);
    recordingUrl.current = '';
  }, []);

  const clear = useCallback(() => {
    discard();
    setStatus('idle');
    setUrl('');
    setError('');
  }, [discard]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden) clear();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', clear);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', clear);
      discard();
    };
  }, [clear, discard]);

  async function start() {
    if (!supported || currentAttempt.current || document.hidden) return;
    clear();
    setStatus('waiting');
    let stream: MediaStream | undefined;
    let recording: MediaRecorder | undefined;
    let timeout: number | undefined;
    let stopping = false;
    const chunks: Blob[] = [];

    function fail() {
      if (currentAttempt.current !== attempt) return;
      clear();
      setError(t('Recording stopped because the microphone had a problem.'));
    }

    function releaseMicrophone() {
      stream?.getTracks().forEach((track) => {
        track.removeEventListener('ended', fail);
        track.stop();
      });
      stream = undefined;
    }

    const attempt: RecordingAttempt = {
      stop() {
        if (!recording || stopping) return;
        if (recording.state === 'inactive') {
          fail();
          return;
        }
        stopping = true;
        window.clearTimeout(timeout);
        setStatus('stopping');
        try {
          recording.stop();
        } catch {
          fail();
        } finally {
          releaseMicrophone();
        }
      },
      cancel() {
        window.clearTimeout(timeout);
        releaseMicrophone();
        if (recording) {
          recording.ondataavailable = null;
          recording.onstop = null;
          recording.onerror = null;
          try {
            if (recording.state !== 'inactive') recording.stop();
          } catch {
            // The microphone has already been released.
          }
          recording = undefined;
        }
        chunks.length = 0;
      },
    };
    currentAttempt.current = attempt;

    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      if (currentAttempt.current !== attempt) return;
      clear();
      setError(t('Could not use the microphone. Check your browser settings and try again.'));
      return;
    }
    if (currentAttempt.current !== attempt) {
      // A permission prompt can finish after cancellation or unmount.
      releaseMicrophone();
      return;
    }
    if (document.hidden) {
      clear();
      return;
    }

    try {
      const mediaRecorder = new MediaRecorder(stream);
      recording = mediaRecorder;
      stream.getTracks().forEach((track) => track.addEventListener('ended', fail));
      mediaRecorder.ondataavailable = ({ data }) => {
        if (data.size) chunks.push(data);
      };
      mediaRecorder.onerror = fail;
      mediaRecorder.onstop = () => {
        if (currentAttempt.current !== attempt) return;
        if (!stopping) {
          fail();
          return;
        }
        if (!chunks.length) {
          clear();
          setError(t('The recording is empty. Try saying the word again.'));
          return;
        }
        try {
          const blob = new Blob(chunks, { type: mediaRecorder.mimeType || chunks[0].type });
          const url = URL.createObjectURL(blob);
          clear();
          recordingUrl.current = url;
          setUrl(url);
        } catch {
          fail();
        }
      };
      mediaRecorder.start();
      setStatus('recording');
      timeout = window.setTimeout(attempt.stop, RECORDING_LIMIT_MS);
    } catch {
      fail();
    }
  }

  function stop() {
    currentAttempt.current?.stop();
  }

  return { supported, status, url, error, start, stop, clear };
}

function usePracticeVoice(lang: string) {
  const request = useRef(0);
  const utterance = useRef<SpeechSynthesisUtterance | null>(null);
  const nativePlaying = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState('');

  function cancel() {
    request.current += 1;
    if (utterance.current) {
      utterance.current = null;
      window.speechSynthesis.cancel();
    }
    if (nativePlaying.current) {
      nativePlaying.current = false;
      stopDeviceSpeech();
    }
  }

  function stop() {
    cancel();
    setPlaying(false);
  }

  useEffect(() => {
    if (!isNativeApp && typeof window !== 'undefined') window.speechSynthesis?.getVoices();
    return cancel;
  }, []);

  async function speak(text: string, rate: number) {
    cancel();
    const current = request.current;
    const finish = (failed = false) => {
      if (request.current !== current) return;
      nativePlaying.current = false;
      utterance.current = null;
      setPlaying(false);
      if (failed) setError(t('No device voice could play this example.'));
    };
    setError('');
    setPlaying(true);
    try {
      if (isNativeApp) {
        const ready = await hasNativeOfflineVoice(lang);
        if (request.current !== current) return;
        if (!ready) {
          finish(true);
          return;
        }
        nativePlaying.current = true;
        await speakOnDevice(text, rate, lang);
        finish();
        return;
      }
      const locale = speechLocale(lang);
      const voices = window.speechSynthesis?.getVoices().filter((voice) => voice.localService &&
        cleanLanguage(voice.lang) === cleanLanguage(lang));
      const voice = voices?.find((item) => item.lang.toLowerCase() === locale.toLowerCase()) ?? voices?.[0];
      if (!voice) {
        finish(true);
        return;
      }
      const next = new SpeechSynthesisUtterance(text);
      next.lang = voice.lang;
      next.voice = voice;
      next.rate = rate;
      next.onend = () => finish();
      next.onerror = () => finish(true);
      utterance.current = next;
      window.speechSynthesis.speak(next);
    } catch {
      finish(true);
    }
  }

  return { playing, error, stop, speak };
}

function pitches(pattern: PronunciationPattern): number[][] {
  const units = pattern.particle ? [...pattern.units, pattern.particle] : pattern.units;
  return units.flatMap((unit) => unit.contour?.length ? [unit.contour] : []);
}

/** Play a relative pitch exercise from dictionary data, with one sound for each unit. */
function playPitchPattern(audio: AudioContext, pattern: PronunciationPattern) {
  const duration = 0.27;
  const gap = 0.02;
  const start = audio.currentTime + 0.02;
  pitches(pattern).forEach((contour, i) => {
    const time = start + i * (duration + gap);
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.connect(volume).connect(audio.destination);
    const frequency = (pitch: number) => 330 * 2 ** (pitch / 8);
    tone.frequency.setValueAtTime(frequency(contour[0]), time);
    contour.slice(1).forEach((pitch, j) => {
      tone.frequency.linearRampToValueAtTime(frequency(pitch), time + duration * (j + 1) / (contour.length - 1));
    });
    volume.gain.setValueAtTime(0, time);
    volume.gain.linearRampToValueAtTime(0.09, time + 0.02);
    volume.gain.setValueAtTime(0.09, time + duration - 0.04);
    volume.gain.linearRampToValueAtTime(0, time + duration);
    tone.start(time);
    tone.stop(time + duration);
  });
}

function PitchQuiz({ guide, lang, word, stopVoice, audio, disabled }: {
  guide: PronunciationGuideData;
  lang: string;
  word: string;
  stopVoice: () => void;
  audio: RefObject<AudioContext | null>;
  disabled: boolean;
}) {
  const [question, setQuestion] = useState(-1);
  const [answer, setAnswer] = useState(-1);
  const [error, setError] = useState('');

  const example = guide.patterns[0];
  if (!example || !pitches(example).length || typeof AudioContext === 'undefined') return null;
  const options = [{ text: word, pattern: example }];
  const used = new Set([JSON.stringify(pitches(example))]);
  for (const comparison of guide.comparisons ?? []) {
    const contour = pitches(comparison.pattern);
    const key = JSON.stringify(contour);
    if (contour.length && !used.has(key) && options.every((option) => option.text !== comparison.text)) {
      options.push(comparison);
      used.add(key);
    }
  }
  if (options.length < 2) return null;

  async function play(index: number) {
    if (index < 0) return;
    setError('');
    stopVoice();
    try {
      const previous = audio.current;
      if (previous) void previous.close().catch(() => {});
      const current = new AudioContext();
      audio.current = current;
      await current.resume();
      if (audio.current === current) playPitchPattern(current, options[index].pattern);
    } catch {
      setError(t('Could not play the pitch exercise.'));
    }
  }

  function next() {
    const offset = 1 + Math.floor(Math.random() * (options.length - 1));
    const index = question < 0 ? Math.floor(Math.random() * options.length) : (question + offset) % options.length;
    setQuestion(index);
    setAnswer(-1);
    void play(index);
  }

  return (
    <div className="space-y-2">
      <p>{t('Listen to the pitch tones and pick the matching word.')}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="button" disabled={disabled} onClick={next}>
          {question < 0 ? t('Start listening quiz') : t('Next question')}
        </button>
        {question >= 0 && (
          <button type="button" className="button" disabled={disabled} onClick={() => void play(question)}>{t('Replay pitch tones')}</button>
        )}
      </div>
      {question >= 0 && (
        <div className="flex flex-wrap gap-2">
          {options.map((option, i) => (
            <button key={option.text} type="button" className="button" onClick={() => setAnswer(i)} lang={lang}>
              {option.text}
            </button>
          ))}
        </div>
      )}
      <div role="status">
        {error || (answer >= 0 && (answer === question ? t('Correct.') : t('Try again.')))}
      </div>
    </div>
  );
}

function Flashcard({ guide, lang, word }: { guide: PronunciationGuideData; lang: string; word: string }) {
  const [revealed, setRevealed] = useState(false);
  const pattern = guide.patterns[0];
  if (!pattern) return null;
  const answer = pattern.pitchPattern
    ? t('Accent {number}', { number: String(pattern.accent) })
    : pattern.units.map((unit) => {
      if (unit.tone !== undefined) return t('Tone {number}', { number: String(unit.tone) });
      if (unit.stress === 'primary') return t('Primary stress');
      if (unit.stress === 'secondary') return t('Secondary stress');
      if (guide.kind === 'stress') return t('Unstressed');
      return unit.text;
    }).join(' · ');
  return (
    <div className="space-y-2">
      <p><bdi lang={lang}>{word}</bdi></p>
      <button type="button" className="button" aria-expanded={revealed} onClick={() => setRevealed(!revealed)}>
        {revealed ? t('Hide answer') : t('Reveal answer')}
      </button>
      <p role="status">{revealed && answer}</p>
    </div>
  );
}

interface Props {
  lang: string;
  text: string;
  word: string;
  guide?: PronunciationGuideData;
}

export function PronunciationPractice(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <details className="space-y-2" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer font-semibold">{t('Practise pronunciation')}</summary>
      {open && <PracticeContent {...props} />}
    </details>
  );
}

function PracticeContent({ lang, text, word, guide }: Props) {
  const audio = useRef<AudioContext | null>(null);
  function stopPitch() {
    const current = audio.current;
    audio.current = null;
    if (current) void current.close().catch(() => {});
  }
  useEffect(() => stopPitch, []);
  const recording = usePracticeRecording();
  const voice = usePracticeVoice(lang);
  const canRecord = recording.status === 'idle';
  const recordingNow = recording.status === 'recording';
  const waiting = recording.status === 'waiting';
  const stopping = recording.status === 'stopping';
  const [failedPlaybackUrl, setFailedPlaybackUrl] = useState('');
  const playbackFailed = Boolean(recording.url) && failedPlaybackUrl === recording.url;
  const recordButton = useRef<HTMLButtonElement>(null);
  const player = useRef<HTMLAudioElement | null>(null);
  const attachPlayer = useCallback((element: HTMLAudioElement | null) => {
    if (!element) player.current?.pause();
    player.current = element;
  }, []);

  function stopPlayback() {
    stopPitch();
    voice.stop();
    player.current?.pause();
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <button type="button" className="button" disabled={!canRecord} onClick={() => { stopPlayback(); void voice.speak(text, 1); }}>
          {t('Play the example')}
        </button>
        <button type="button" className="button" disabled={!canRecord} onClick={() => { stopPlayback(); void voice.speak(text, 0.65); }}>
          {t('Play the example slowly')}
        </button>
        {voice.playing && <button type="button" className="button" onClick={voice.stop}>{t('Stop example')}</button>}
      </div>
      {voice.error && <p role="status">{voice.error}</p>}
      {guide && (
        <>
          <details className="space-y-2">
            <summary className="cursor-pointer font-semibold">{t('Pronunciation flashcard')}</summary>
            <Flashcard guide={guide} lang={lang} word={word} />
          </details>
          {!!guide.comparisons?.length && <PitchQuiz guide={guide} lang={lang} word={word} stopVoice={stopPlayback} audio={audio} disabled={!canRecord} />}
        </>
      )}
      {recording.supported ? (
        <div className="space-y-2">
          <p>{t('Record up to 30 seconds. Your recording stays in this tab and is cleared when you close the guide.')}</p>
          <div className="flex flex-wrap gap-2">
            <button
              ref={recordButton} type="button" className="button" aria-disabled={stopping || undefined}
              onClick={() => {
                if (stopping) return;
                if (recordingNow) recording.stop();
                else if (waiting) recording.clear();
                else {
                  stopPlayback();
                  setFailedPlaybackUrl('');
                  void recording.start();
                }
              }}
            >
              {recordingNow || stopping ? t('Stop recording') : waiting ? t('Cancel') : t('Record my pronunciation')}
            </button>
            {recording.url && canRecord && (
              <button type="button" className="button" onClick={() => { recording.clear(); recordButton.current?.focus(); }}>
                {t('Delete recording')}
              </button>
            )}
          </div>
          <p role="status">
            {recording.error || (recordingNow ? t('Recording…')
              : waiting ? t('Waiting for microphone permission…')
                : playbackFailed ? t('This sound could not be played. Please try again.')
                  : recording.url ? t('Your recorded pronunciation') : '')}
          </p>
          {recording.url && canRecord && !playbackFailed && (
            <>
              <audio
                ref={attachPlayer} controls src={recording.url} className="max-w-full"
                aria-label={t('Your recorded pronunciation')} onPlay={() => { stopPitch(); voice.stop(); }}
                onError={() => setFailedPlaybackUrl(recording.url)}
              />
              <p>{guide?.kind === 'pitch'
                ? t('Compare your recording with the example. Listen for where the pitch drops.')
                : guide?.kind === 'tone'
                  ? t('Compare your recording with the example. Listen to how the pitch moves on each syllable.')
                  : guide?.kind === 'stress'
                    ? t('Compare your recording with the example. Listen for which syllables stand out.')
                    : t('Compare your recording with the example. Listen for differences in the sounds and rhythm.')}</p>
            </>
          )}
        </div>
      ) : (
        <p>{t('Microphone recording is unavailable here.')}</p>
      )}
    </div>
  );
}
