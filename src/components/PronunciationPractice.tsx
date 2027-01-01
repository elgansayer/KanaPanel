import { Capacitor } from '@capacitor/core';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { t } from '../i18n/messages';
import { hasNativeOfflineVoice, speakOnDevice, stopDeviceSpeech } from '../native/deviceSpeech';
import { cleanLanguage, speechLocale } from '../utils/languages';
import type { PronunciationGuideData, PronunciationPattern } from '../utils/pronunciation';

const RECORDING_LIMIT_MS = 30_000;
const isNativeApp = Capacitor.isNativePlatform();

type RecordingStatus = 'idle' | 'waiting' | 'recording' | 'stopping';

function usePracticeRecording() {
  const [status, setStatus] = useState<RecordingStatus>('idle');
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const active = useRef(true);
  const recorder = useRef<MediaRecorder | null>(null);
  const timeout = useRef<number | undefined>(undefined);
  const recordingUrl = useRef('');

  const supported = !isNativeApp && typeof MediaRecorder !== 'undefined' &&
    typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);

  function releaseUrl() {
    if (recordingUrl.current) URL.revokeObjectURL(recordingUrl.current);
    recordingUrl.current = '';
  }

  function stop() {
    window.clearTimeout(timeout.current);
    if (recorder.current && recorder.current.state !== 'inactive') {
      setStatus('stopping');
      recorder.current.stop();
    }
  }

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      window.clearTimeout(timeout.current);
      const recording = recorder.current;
      recorder.current = null;
      if (recording) {
        recording.ondataavailable = null;
        recording.onstop = null;
        recording.onerror = null;
        if (recording.state !== 'inactive') recording.stop();
        recording.stream.getTracks().forEach((track) => track.stop());
      }
      releaseUrl();
    };
  }, []);

  async function start() {
    if (!supported || status !== 'idle') return;
    setError('');
    setStatus('waiting');
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!active.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const recording = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      let failed = false;
      recording.ondataavailable = ({ data }) => {
        if (data.size) chunks.push(data);
      };
      recording.onerror = () => {
        failed = true;
        recording.stream.getTracks().forEach((track) => track.stop());
        if (active.current) setError(t('Recording stopped because the microphone had a problem.'));
      };
      recording.onstop = () => {
        window.clearTimeout(timeout.current);
        recording.stream.getTracks().forEach((track) => track.stop());
        recorder.current = null;
        if (!active.current) return;
        setStatus('idle');
        if (failed) return;
        if (!chunks.length) {
          setError(t('The recording is empty. Try saying the word again.'));
          return;
        }
        releaseUrl();
        recordingUrl.current = URL.createObjectURL(new Blob(chunks, { type: recording.mimeType || chunks[0].type }));
        setUrl(recordingUrl.current);
      };
      recording.start();
      recorder.current = recording;
      setStatus('recording');
      timeout.current = window.setTimeout(stop, RECORDING_LIMIT_MS);
    } catch {
      stream?.getTracks().forEach((track) => track.stop());
      if (!active.current) return;
      setStatus('idle');
      setError(t('Could not use the microphone. Check your browser settings and try again.'));
    }
  }

  function clear() {
    releaseUrl();
    setUrl('');
    setError('');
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
  const [assessment, setAssessment] = useState(false);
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
      {recording.supported && (
        <div className="space-y-2">
          <p>{t('Record up to 30 seconds. Your recording stays in this tab and is cleared when you close the guide.')}</p>
          <div className="flex flex-wrap gap-2">
            <button
              ref={recordButton} type="button" className="button" disabled={!canRecord && !recordingNow}
              onClick={() => {
                if (recordingNow) recording.stop();
                else {
                  stopPlayback();
                  setAssessment(false);
                  void recording.start();
                }
              }}
            >
              {recordingNow ? t('Stop recording') : t('Record my pronunciation')}
            </button>
            {recording.url && canRecord && (
              <button type="button" className="button" onClick={() => { recording.clear(); setAssessment(false); recordButton.current?.focus(); }}>
                {t('Delete recording')}
              </button>
            )}
          </div>
          <p role="status">
            {recording.error || (recordingNow ? t('Recording…') : recording.status === 'waiting' ? t('Waiting for microphone permission…') : '')}
          </p>
          {recording.url && canRecord && (
            <>
              <audio
                ref={attachPlayer} controls src={recording.url} className="max-w-full"
                aria-label={t('Your recorded pronunciation')} onPlay={() => { stopPitch(); voice.stop(); }}
              />
              <button type="button" className="button" aria-expanded={assessment} onClick={() => setAssessment(!assessment)}>
                {t('Check my pronunciation')}
              </button>
              {assessment && (
                <p>{guide?.kind === 'pitch'
                  ? t('Compare your recording with the example. Listen for where the pitch drops.')
                  : guide?.kind === 'tone'
                    ? t('Compare your recording with the example. Listen to how the pitch moves on each syllable.')
                    : guide?.kind === 'stress'
                      ? t('Compare your recording with the example. Listen for which syllables stand out.')
                      : t('Compare your recording with the example. Listen for differences in the sounds and rhythm.')}</p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
