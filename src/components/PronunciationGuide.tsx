import { useEffect, useReducer } from 'react';
import { msg, t } from '../i18n/messages';
import { textDirection, UNKNOWN_LANGUAGE } from '../utils/languages';
import {
  loadPronunciation,
  pronunciationGuide,
  type PronunciationGuideData,
  type PronunciationPattern,
  type PronunciationUnit,
} from '../utils/pronunciation';
import { PronunciationPractice } from './PronunciationPractice';

interface PronunciationGuideProps {
  lang: string;
  text: string;
  reading?: string;
  romanization?: string;
  ipa?: string;
  scope?: 'word' | 'sentence';
  compact?: boolean;
  hidePractice?: boolean;
  size?: number;
  stroke?: number;
}

const JAPANESE_PATTERNS = {
  heiban: { name: 'Heiban', explanation: msg('The pitch stays high on the following particle.') },
  atamadaka: { name: 'Atamadaka', explanation: msg('The pitch drops after the first mora.') },
  nakadaka: { name: 'Nakadaka', explanation: msg('The pitch drops within the word.') },
  odaka: { name: 'Odaka', explanation: msg('The pitch drops on the following particle.') },
};

const GUIDE_LABELS = {
  pitch: msg('Tokyo pitch accent'),
  tone: msg('Dictionary tones'),
  stress: msg('Word stress'),
  reading: msg('Sound guide'),
};

type GuideKind = PronunciationGuideData['kind'];

const THAI_TONES = new Map<string, string>([
  ['mid', msg('Mid tone')],
  ['low', msg('Low tone')],
  ['falling', msg('Falling tone')],
  ['high', msg('High tone')],
  ['rising', msg('Rising tone')],
]);

function soundLabel(unit: PronunciationUnit, kind: GuideKind): string {
  if (typeof unit.tone === 'number') return t('Tone {number}', { number: unit.tone });
  if (typeof unit.tone === 'string') {
    const thai = THAI_TONES.get(unit.tone);
    if (thai) return t(thai);
    if (unit.voice === 'glottalized') return t('Tight or creaky voice');
  }
  if (unit.vowelLength === 'long') return t('Long vowel');
  if (unit.vowelLength === 'short') return t('Short vowel');
  if (unit.stress === 'primary') return t('Primary stress');
  if (unit.stress === 'secondary') return t('Secondary stress');
  if (kind === 'stress') return t('Unstressed');
  const pitches = unit.contour ?? [];
  if (kind === 'pitch' && pitches.length) return pitches[0] >= 2 ? t('High pitch') : t('Low pitch');
  return '';
}

function contourLabel(contour?: number[]): string {
  if (!contour?.length) return t('Neutral tone');
  const rising = contour.some((pitch, i) => i > 0 && pitch > contour[i - 1]);
  const falling = contour.some((pitch, i) => i > 0 && pitch < contour[i - 1]);
  if (rising && falling) return contour[1] > contour[0] ? t('Rises then falls') : t('Falls then rises');
  if (rising) return t('Rises');
  if (falling) return t('Falls');
  return contour[0] >= 3 ? t('High and level') : contour[0] <= 1 ? t('Low and level') : t('Mid and level');
}

function chartY(pitch: number): number {
  return 24 - pitch * 5;
}

function Contour({ unit, next, joined, stroke }: {
  unit: PronunciationUnit;
  next?: PronunciationUnit;
  joined: boolean;
  stroke: number;
}) {
  const pitches = unit.contour;
  if (!pitches?.length) return <span className="block h-[1.5em]" />;
  const start = joined ? 0 : 9;
  const end = joined ? 100 : 91;
  const nextPitch = next?.contour?.[0];
  const points = pitches.length === 1
    ? [[start, chartY(pitches[0])], [end, chartY(pitches[0])]]
    : pitches.map((pitch, i) => [start + i * (end - start) / (pitches.length - 1), chartY(pitch)]);
  if (joined && nextPitch !== undefined) points.push([end, chartY(nextPitch)]);

  return (
    <span className="relative block h-[1.5em]" aria-hidden="true">
      <svg viewBox="0 0 100 28" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
        <polyline
          points={points.map((point) => point.join(',')).join(' ')}
          fill="none"
          stroke="currentColor"
          strokeWidth={stroke}
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </span>
  );
}

function Diagram({ lang, kind, pattern, stroke, compact }: {
  lang: string;
  kind: GuideKind;
  pattern: PronunciationPattern;
  stroke: number;
  compact?: boolean;
}) {
  const units = pattern.particle ? [...pattern.units, pattern.particle] : pattern.units;
  const accent = pattern.pitchPattern && JAPANESE_PATTERNS[pattern.pitchPattern];
  const plotted = units.some((unit) => unit.contour?.length);
  return (
    <figure className="m-0 min-w-0 max-w-full">
      <div
        className={compact ? 'max-w-full overflow-x-auto' : 'max-w-full overflow-x-auto py-1 focus-visible:outline focus-visible:outline-2'}
        tabIndex={units.length > 3 ? 0 : undefined}
        aria-label={t(GUIDE_LABELS[kind])}
      >
        <ul
          role="list"
          className={`relative m-0 flex w-max list-none p-0 font-semibold ${kind === 'pitch' ? '' : 'gap-1.5'}`}
          dir={plotted ? 'ltr' : textDirection(lang)}
        >
          {units.map((unit, i) => {
            const particle = Boolean(pattern.particle && i === units.length - 1);
            const label = soundLabel(unit, kind);
            const thaiTone = typeof unit.tone === 'string' ? THAI_TONES.get(unit.tone) : undefined;
            const mark = unit.stress === 'primary' ? 'ˈ' : unit.stress === 'secondary' ? 'ˌ' : unit.voice ? 'ˀ' : '';
            return (
              <li key={i} className="min-w-[1.45em] text-center">
                {plotted && <Contour unit={unit} next={units[i + 1]} joined={kind === 'pitch'} stroke={stroke} />}
                <span lang={lang} className={particle ? 'border-b border-dashed border-current' : ''}>
                  {mark && <span aria-hidden="true">{mark}</span>}
                  {unit.text}
                </span>
                {unit.sound && <span dir="ltr" className="ms-1 text-[0.8em]" aria-hidden="true">[{unit.sound}]</span>}
                {typeof unit.tone === 'number' && <span className="ms-1 text-[0.8em]" aria-hidden="true">{unit.tone}</span>}
                {typeof unit.tone === 'string' && (
                  <span lang={thaiTone ? undefined : lang} className="ms-1 text-[0.8em]" aria-hidden={Boolean(thaiTone)}>
                    {thaiTone ? t(thaiTone) : unit.tone}
                  </span>
                )}
                {label && <span className="sr-only"> {label}</span>}
                {kind === 'tone' && <span className="sr-only"> {contourLabel(unit.contour)}</span>}
                {particle && <span className="sr-only"> {t('Example particle')}</span>}
              </li>
            );
          })}
        </ul>
      </div>
      {!compact && accent && (
        <figcaption className="leading-snug">
          <span lang="ja-Latn">{accent.name}</span>
          {pattern.accent !== undefined && <span aria-hidden="true"> [{pattern.accent}]</span>}
          {' '}{t(accent.explanation)}
        </figcaption>
      )}
    </figure>
  );
}

export function usePronunciationGuide(
  { lang, text, reading, romanization, ipa, scope = 'word' }: PronunciationGuideProps,
  enabled = true,
) {
  const [, refresh] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    if (!enabled || scope === 'sentence') return;
    let mounted = true;
    void loadPronunciation(lang).then(() => { if (mounted) refresh(); }).catch(() => {});
    return () => { mounted = false; };
  }, [enabled, lang, scope]);
  return enabled ? pronunciationGuide({ lang, text, reading, romanization, ipa, scope }) : undefined;
}

export function PronunciationGuide({
  lang, text, reading, romanization, ipa, scope = 'word', compact, hidePractice, size, stroke = 2,
}: PronunciationGuideProps) {
  const guide = usePronunciationGuide({ lang, text, reading, romanization, ipa, scope });
  const weight = Number.isFinite(stroke) ? Math.max(1, Math.min(5, stroke)) : 2;
  const pattern = guide?.patterns[0];

  if (compact) {
    return guide && pattern ? (
      <div data-testid="pronunciation-guide-inline" className="min-w-0 max-w-full leading-tight" style={{ fontSize: size }}>
        <Diagram lang={lang} kind={guide.kind} pattern={pattern} stroke={weight} compact />
        {guide.source && (
          <a className="text-[0.7em] underline" href={guide.source.href} target="_blank" rel="noreferrer" lang="en" dir="ltr">
            {guide.source.name}
          </a>
        )}
      </div>
    ) : null;
  }

  if (lang === UNKNOWN_LANGUAGE || !/\p{L}/u.test(text) || (hidePractice && !pattern)) return null;

  const practiceText = pattern?.spokenExample ?? text;
  return (
    <section data-testid="pronunciation-guide" aria-label={t('Pronunciation guide')} className="min-w-0 space-y-2" style={{ fontSize: size }}>
      {guide && pattern && (
        <>
          <p className="font-semibold">
            {t(GUIDE_LABELS[guide.kind])}
            {guide.locale === 'en-US' && <> · {t('US English')}</>}
            {guide.locale === 'vi-VN' && <> · {t('Northern Vietnamese')}</>}
          </p>
          <Diagram lang={lang} kind={guide.kind} pattern={pattern} stroke={weight} />
          {guide.patterns.length > 1 && (
            <details className="space-y-2">
              <summary className="cursor-pointer font-semibold">{t('Other pronunciations')}</summary>
              {guide.patterns.slice(1).map((variant, i) => (
                <Diagram key={i} lang={lang} kind={guide.kind} pattern={variant} stroke={weight} />
              ))}
            </details>
          )}
          {guide.source && (
            <p className="text-[0.8em]">
              <a className="underline" href={guide.source.href} target="_blank" rel="noreferrer" lang="en" dir="ltr">{guide.source.name}</a>
              {' · '}
              <a className="underline" href={guide.source.licenseUrl} target="_blank" rel="noreferrer" lang="en" dir="ltr">{guide.source.license}</a>
            </p>
          )}
          {!!guide.comparisons?.length && (
            <details className="space-y-2">
              <summary className="cursor-pointer font-semibold">{t('Compare similar words')}</summary>
              <ul role="list" className="space-y-2">
                {guide.comparisons.map((comparison, i) => (
                  <li key={i} className="space-y-1 rounded-lg border border-current p-2">
                    <bdi lang={lang} className="font-semibold">{comparison.text}</bdi>
                    <Diagram lang={lang} kind={guide.kind} pattern={comparison.pattern} stroke={weight} />
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
      {!hidePractice && <PronunciationPractice
        key={JSON.stringify([lang, scope, text, reading])}
        lang={lang}
        text={practiceText}
        word={text}
        guide={guide}
      />}
    </section>
  );
}
