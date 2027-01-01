import React, { useEffect, useId, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Contrast,
  Eye,
  EyeOff,
  HeartHandshake,
  Languages,
  Minus,
  PanelsTopLeft,
  Plus,
  RotateCcw,
  Shield,
  Type,
  Volume2,
  type LucideIcon,
} from 'lucide-react';
import type {
  FontFamilyId,
  LetterSpacingId,
  LineHeightId,
  ReaderSettings,
  ThemeId,
  VoiceId,
} from '../types/reader';
import { MAX_SPEECH_RATE, MIN_SPEECH_RATE, sanitizeSpeechRate, VOICE_OPTIONS } from '../utils/speech';
import {
  clampFontSize,
  clampTranslationScale,
  DEFAULT_SETTINGS,
  FONT_OPTIONS,
  MAX_FONT_SIZE,
  MAX_TRANSLATION_SCALE,
  MIN_FONT_SIZE,
  MIN_TRANSLATION_SCALE,
  THEME_OPTIONS,
} from '../utils/readerState';
import { ENGLISH, inLatinLetters, JAPANESE, lettersJoin, MENU_LANGUAGES, readerLanguages, UNKNOWN_LANGUAGE } from '../utils/languages';
import { letterChoices, lettersShown, withLetters } from '../utils/letters';
import { hasPitchOrToneGuide, hasPronunciationGuide } from '../utils/pronunciation';
import { isWordColour, WORD_COLOURS, WORD_TYPES, WORD_TYPE_IDS, wordTypeColour } from '../utils/wordTypes';
import { languageLabel, menuLanguageName } from '../i18n/languageNames';
import { STORE_BUILD } from '../native/storeBuild';
import { ConfirmButton } from './ConfirmButton';
import { ImproveChoices, improveNow } from './ImproveKanaPanel';
import { MakerChoice, makerLabel, usesKanaPanelVoices } from './MakerChoice';
import { PWAInstallButton } from './PWAInstallButton';
import { ReportProblem } from './ReportProblem';
import { CAN_REPORT, count, useConsent } from '../utils/improve';
import { useMakers } from '../utils/makers';
import { menuLanguage, msg, t } from '../i18n/messages';

export type OptionsPage = 'text' | 'colours' | 'voice' | 'translation' | 'panels' | 'improve';

interface AccessibilityControlsProps {
  /** The page to open first instead of the menu. */
  startPage?: OptionsPage;
  /** Shown in a window that Escape closes, not beside the comic. */
  inWindow?: boolean;
  settings: ReaderSettings;
  /** Language of the open comic. */
  comicLanguage: string;
  /** Every language in the open chapter. */
  chapterLanguages?: string[];
  onChange: (next: ReaderSettings) => void;
  onPreviewVoice?: (voice: VoiceId, rate: number) => void;
  onOpenAccountLegal?: (tab?: 'account' | 'privacy' | 'terms') => void;
}

const LINE_HEIGHT_CHOICES: { id: LineHeightId; label: string }[] = [
  { id: 'normal', label: msg('Compact') },
  { id: 'relaxed', label: msg('Comfort') },
  { id: 'loose', label: msg('Extra') },
];

const LETTER_SPACING_CHOICES: { id: LetterSpacingId; label: string }[] = [
  { id: 'normal', label: msg('Normal') },
  { id: 'wide', label: msg('Wide') },
  { id: 'wider', label: msg('Extra wide') },
];

interface SliderControlProps {
  valueTestId: string;
  label: string;
  valueText: string;
  decreaseLabel: string;
  increaseLabel: string;
  min: number;
  max: number;
  step: number;
  /** How far one press of the minus or plus button moves the value. */
  buttonStep: number;
  value: number;
  onChange: (value: number) => void;
}

/** A labelled slider with large minus and plus buttons. */
const SliderControl: React.FC<SliderControlProps> = ({
  valueTestId,
  label,
  valueText,
  decreaseLabel,
  increaseLabel,
  min,
  max,
  step,
  buttonStep,
  value,
  onChange,
}) => {
  // These controls can be on the page twice (sidebar and drawer), so a fixed id would name only one.
  const sliderId = useId();
  const buttonClass =
    'min-h-[48px] min-w-[48px] rounded-xl border flex items-center justify-center disabled:opacity-40 shrink-0';
  const buttonStyle = {
    borderColor: 'var(--reader-border)',
    backgroundColor: 'var(--reader-surface-elevated)',
    color: 'var(--reader-text)',
  };

  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-3">
        <label
          htmlFor={sliderId}
          className="text-sm font-bold"
          style={{ color: 'var(--reader-text-muted)' }}
        >
          {label}
        </label>
        <span
          data-testid={valueTestId}
          className="text-base font-bold tabular-nums"
          style={{ color: 'var(--reader-text)' }}
        >
          {valueText}
        </span>
      </div>

      <div className="flex items-center gap-3">
        <button
          type="button"
          aria-label={decreaseLabel}
          disabled={value <= min}
          onClick={() => onChange(value - buttonStep)}
          className={buttonClass}
          style={buttonStyle}
        >
          <Minus className="w-5 h-5" aria-hidden="true" />
        </button>

        <input
          id={sliderId}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          aria-valuetext={valueText}
          onChange={(e) => onChange(Number(e.target.value))}
          className="flex-1 min-w-0 h-10 cursor-pointer accent-current"
        />

        <button
          type="button"
          aria-label={increaseLabel}
          disabled={value >= max}
          onClick={() => onChange(value + buttonStep)}
          className={buttonClass}
          style={buttonStyle}
        >
          <Plus className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};

export const AccessibilityControls: React.FC<AccessibilityControlsProps> = ({
  startPage,
  inWindow,
  settings,
  comicLanguage,
  chapterLanguages,
  onChange,
  onPreviewVoice,
  onOpenAccountLegal,
}) => {
  const makers = useMakers();
  const consent = useConsent();
  const [reporting, setReporting] = useState(false);
  const languageId = useId();
  const japanese = comicLanguage === JAPANESE;
  const letters = letterChoices(comicLanguage);
  const lettersNow = lettersShown(comicLanguage, settings);
  const otherLetters = lettersNow === 'latin' || lettersNow === 'zhuyin';
  const lettersName = (id: string) => t(letters.find((choice) => choice.id === id)?.label ?? '');
  const languagesInComic = [comicLanguage, ...(chapterLanguages ?? [])];
  const canShowGuide = languagesInComic.some(hasPronunciationGuide);
  const canAdjustPitchLine = languagesInComic.some((language) => language === UNKNOWN_LANGUAGE || hasPitchOrToneGuide(language));
  const canShowAlternateLetters = languagesInComic.some((language) => letterChoices(language).length > 0);
  const mixedLanguages = new Set(languagesInComic).size > 1;
  const romanizationLabel = mixedLanguages ? t('Romanization') : lettersName('latin');
  const underLabel = mixedLanguages
    ? t('Alternate letters')
    : lettersNow === 'latin' ? lettersName(lettersShown(comicLanguage, { ...settings, letters: 'own' })) : romanizationLabel;
  const reader = settings.readerLanguage;
  const languages = readerLanguages(reader, menuLanguageName, menuLanguage());
  const languageOption = (code: string) => (
    <option key={code} value={code}>
      {languageLabel(code)}
    </option>
  );
  const [page, setPage] = useState<OptionsPage | null>(startPage ?? null);
  const pages: { id: OptionsPage; title: string; now: string; Icon: LucideIcon }[] = [
    { id: 'text', title: t('Text'), now: `${settings.fontSize}px${letters.length > 0 ? `, ${lettersName(lettersNow)}` : ''}`, Icon: Type },
    { id: 'colours', title: t('Colours'), now: t(THEME_OPTIONS.find((theme) => theme.id === settings.theme)?.label ?? ''), Icon: Contrast },
    { id: 'voice', title: t('Voice'), now: makerLabel('voice', makers), Icon: Volume2 },
    { id: 'translation', title: t('Language and translation'), now: t('{language}, by {maker}', { language: menuLanguageName(reader), maker: makerLabel('translation', makers) }), Icon: Languages },
    { id: 'panels', title: t('Panel Lab'), now: settings.panelSwipeNext === 'left' ? t('Swipe left for next') : t('Swipe right for next'), Icon: PanelsTopLeft },
    ...(CAN_REPORT ? [{ id: 'improve' as const, title: t('Help improve KanaPanel'), now: improveNow(consent), Icon: HeartHandshake }] : []),
  ];

  // Escape and the phone's back button return to the menu, if the reader came from there
  const [sawMenu, setSawMenu] = useState(!startPage);
  useEffect(() => {
    if (!inWindow || !page || !sawMenu) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      setPage(null);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [inWindow, page, sawMenu]);

  const update = <K extends keyof ReaderSettings>(key: K, value: ReaderSettings[K]) => {
    onChange({ ...settings, [key]: value });
  };

  return (
    <div className="space-y-7">
      {page ? (
        <button
          type="button"
          data-testid="options-back"
          onClick={() => {
            setPage(null);
            setSawMenu(true);
          }}
          className="w-full min-h-[48px] px-3 rounded-xl border text-base font-bold flex items-center gap-2 text-start"
          style={{ borderColor: 'var(--reader-border)' }}
        >
          <ChevronLeft className="w-5 h-5 shrink-0 rtl:rotate-180" aria-hidden="true" />
          <span>{pages.find((p) => p.id === page)!.title}</span>
        </button>
      ) : (
        <nav aria-label={t('Options')} className="space-y-2">
          {pages.map(({ id, title, now, Icon }) => (
            <button
              key={id}
              type="button"
              data-testid={`options-${id}`}
              onClick={() => setPage(id)}
              className="w-full min-h-[60px] px-4 py-2.5 rounded-xl border flex items-center gap-3 text-start"
              style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface-elevated)' }}
            >
              <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="flex-1 min-w-0">
                <span className="block text-base font-bold leading-tight">{title}</span>
                <span className="block text-sm leading-tight mt-0.5" style={{ color: 'var(--reader-text-muted)' }}>
                  {now}
                </span>
              </span>
              <ChevronRight className="w-5 h-5 shrink-0 rtl:rotate-180" aria-hidden="true" />
            </button>
          ))}
        </nav>
      )}

      {page === 'text' && (
        <>
          {/* 2. Text size */}
          <SliderControl
            valueTestId="font-size-value"
            label={t('Text size')}
            valueText={`${settings.fontSize}px`}
            decreaseLabel={t('Decrease text size')}
            increaseLabel={t('Increase text size')}
            min={MIN_FONT_SIZE}
            max={MAX_FONT_SIZE}
            step={1}
            buttonStep={2}
            value={settings.fontSize}
            onChange={(size) => update('fontSize', clampFontSize(size))}
          />

          <SliderControl
            valueTestId="pronunciation-size-value"
            label={t('Reading aid text size')}
            valueText={`${settings.pronunciationSize}px`}
            decreaseLabel={t('Decrease reading aid text size')}
            increaseLabel={t('Increase reading aid text size')}
            min={13}
            max={64}
            step={1}
            buttonStep={2}
            value={settings.pronunciationSize}
            onChange={(size) => update('pronunciationSize', Math.max(13, Math.min(64, size)))}
          />

          {canAdjustPitchLine && (
            <SliderControl
              valueTestId="pronunciation-stroke-value"
              label={t('Pitch line thickness')}
              valueText={String(settings.pronunciationStroke)}
              decreaseLabel={t('Thin the pitch line')}
              increaseLabel={t('Thicken the pitch line')}
              min={1}
              max={5}
              step={1}
              buttonStep={1}
              value={settings.pronunciationStroke}
              onChange={(stroke) => update('pronunciationStroke', stroke)}
            />
          )}

          {([
            ['fontWeight', t('Font weight'), [[400, t('Regular')], [700, t('Bold')]]],
            ['kanaReading', t('Kana reading'), [['above', t('Above kanji')], ['below', t('Below the line')], ['off', t('Off')]]],
            ['wordSpacing', t('Word spacing'), [['original', t('Original')], ['small', t('Small')], ['wide', t('Wide')]]],
            ['wordBoundaries', t('Word boundaries'), [
              ['off', t('Off')], ['alternate', t('Alternating colours')], ['colour', t('Colour each word')],
              ['type', t('Colour by word type')], ['underline', t('Underline')],
            ]],
          ] as const).map(([key, label, choices]) => {
            if (key === 'kanaReading' && !japanese && !chapterLanguages?.includes(JAPANESE)) return null;
            return (
              <fieldset key={key} className="min-w-0">
                <legend className="text-sm font-bold mb-3">{label}</legend>
                <div className="flex flex-wrap gap-2">
                  {choices.map(([value, name]) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={settings[key] === value}
                      className="button flex-1 min-h-[48px] px-3 py-2 rounded-xl border"
                      style={{
                        ...(settings[key] === value ? {
                          backgroundColor: 'var(--reader-accent)',
                          color: 'var(--reader-accent-fg)',
                        } : { borderColor: 'var(--reader-border)' }),
                        fontWeight: key === 'fontWeight' && typeof value === 'number' ? value : undefined,
                      }}
                      onClick={() => update(key, value)}
                    >
                      {name}
                    </button>
                  ))}
                </div>
              </fieldset>
            );
          })}

          {settings.wordBoundaries === 'type' && (
            <details className="min-w-0">
              <summary className="min-h-12 py-3 cursor-pointer text-sm font-bold">{t('Word type colours')}</summary>
              <p className="mb-3 text-sm" style={{ color: 'var(--reader-text-muted)' }}>{t('Only words with a known type are coloured.')}</p>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,20ch),1fr))] gap-3">
                {WORD_TYPE_IDS.map((type) => (
                  <label key={type} className="flex min-w-0 flex-col gap-1 text-sm">
                    <span className="font-bold" style={{ color: wordTypeColour(type, settings.wordTypeColours) }}>
                      {t(WORD_TYPES[type].label)}
                    </span>
                    <select
                      className="button min-h-12 w-full rounded-xl border px-3 py-2"
                      style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface-elevated)' }}
                      value={settings.wordTypeColours[type] ?? ''}
                      onChange={(event) => {
                        const colour = event.currentTarget.value;
                        const choices = { ...settings.wordTypeColours };
                        if (isWordColour(colour)) choices[type] = colour;
                        else delete choices[type];
                        update('wordTypeColours', choices);
                      }}
                    >
                      <option value="">{t('Default')}</option>
                      {Object.entries(WORD_COLOURS).map(([colour, label]) => (
                        <option key={colour} value={colour}>{t(label)}</option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            </details>
          )}

          <button
            type="button"
            role="switch"
            data-testid="show-selectableText"
            aria-checked={settings.selectableText}
            onClick={() => update('selectableText', !settings.selectableText)}
            className="min-h-[52px] w-full px-3 py-2 rounded-xl border text-start text-sm font-bold flex items-center gap-2.5"
            style={{
              borderColor: settings.selectableText ? 'var(--reader-accent)' : 'var(--reader-border)',
              backgroundColor: settings.selectableText ? 'var(--reader-accent)' : 'var(--reader-surface-elevated)',
              color: settings.selectableText ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
            }}
          >
            {settings.selectableText ? (
              <Eye className="w-5 h-5 shrink-0" aria-hidden="true" />
            ) : (
              <EyeOff className="w-5 h-5 shrink-0" aria-hidden="true" />
            )}
            {t('Text you can select')}
          </button>

          {/* 2b. Translation & Popup Font Scale (80% - 200%) */}
          <SliderControl
            valueTestId="translation-scale-value"
            label={t('Translation size')}
            valueText={`${Math.round(settings.translationScale * 100)}%`}
            decreaseLabel={t('Decrease translation text size')}
            increaseLabel={t('Increase translation text size')}
            min={Math.round(MIN_TRANSLATION_SCALE * 100)}
            max={Math.round(MAX_TRANSLATION_SCALE * 100)}
            step={5}
            buttonStep={10}
            value={Math.round(settings.translationScale * 100)}
            onChange={(percent) => update('translationScale', clampTranslationScale(percent / 100))}
          />

          {letters.length > 0 && <section aria-labelledby="ctrl-letters-heading">
            <h3
              id="ctrl-letters-heading"
              className="text-sm font-bold mb-3"
              style={{ color: 'var(--reader-text-muted)' }}
            >
              {t('Letters')}
            </h3>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10ch),1fr))] gap-2">
              {letters.map(({ id, label }) => {
                const active = lettersNow === id;
                return (
                  <button
                    key={id}
                    type="button"
                    data-testid={`letters-${id}`}
                    aria-pressed={active}
                    onClick={() => {
                      count('feature used', { feature: 'letters' });
                      onChange({ ...settings, ...withLetters(id) });
                    }}
                    className="min-h-[52px] px-3 py-2 rounded-xl border text-sm font-bold"
                    style={{
                      borderColor: active ? 'var(--reader-accent)' : 'var(--reader-border)',
                      backgroundColor: active ? 'var(--reader-accent)' : 'var(--reader-surface-elevated)',
                      color: active ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                    }}
                  >
                    {t(label)}
                  </button>
                );
              })}
            </div>
          </section>}

          {/* What each place shows besides the text of the comic */}
          {(
            [
              [t('Under the comic'), 'showRomaji', 'showPronunciationGuide', 'showIpa', 'showTranslation'],
              [t('When you tap a word'), 'wordRomaji', 'wordPronunciationGuide', 'wordIpa', 'wordEnglish'],
              [t('When you tap a sentence'), 'sentenceRomaji', 'sentencePronunciationGuide', 'sentenceIpa', 'sentenceEnglish'],
            ] as const
          ).map(([place, romaji, guide, ipa, translation]) => (
            <section key={place} role="group" aria-label={place}>
              <h3 className="text-sm font-bold mb-3" style={{ color: 'var(--reader-text-muted)' }}>
                {place}
              </h3>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,12ch),1fr))] gap-2.5">
                {([
                  ...(canShowAlternateLetters ? [[romaji, romaji === 'showRomaji' ? underLabel : romanizationLabel] as const] : []),
                  ...(canShowGuide ? [[guide, t('Pronunciation guide')] as const] : []),
                  [ipa, t('International Phonetic Alphabet (IPA)')],
                  [translation, menuLanguageName(reader)],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="switch"
                    data-testid={`show-${key}`}
                    aria-checked={settings[key]}
                    onClick={() => update(key, !settings[key])}
                    className="min-h-[52px] px-3 py-2 rounded-xl border text-start text-sm font-bold flex items-center gap-2.5"
                    style={{
                      borderColor: settings[key] ? 'var(--reader-accent)' : 'var(--reader-border)',
                      backgroundColor: settings[key] ? 'var(--reader-accent)' : 'var(--reader-surface-elevated)',
                      color: settings[key] ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                    }}
                  >
                    {settings[key] ? (
                      <Eye className="w-5 h-5 shrink-0" aria-hidden="true" />
                    ) : (
                      <EyeOff className="w-5 h-5 shrink-0" aria-hidden="true" />
                    )}
                    {label}
                  </button>
                ))}
              </div>
            </section>
          ))}

          {/* 6. Font Family (Japanese UD Fonts) */}
          {japanese && <section aria-labelledby="ctrl-font-heading">
            <h3
              id="ctrl-font-heading"
              className="text-sm font-bold mb-3"
              style={{ color: 'var(--reader-text-muted)' }}
            >
              {t('Font Family')}
            </h3>
            <div className="space-y-2">
              {FONT_OPTIONS.map((f) => {
                const active = settings.fontFamily === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => update('fontFamily', f.id as FontFamilyId)}
                    className="w-full min-h-[56px] px-4 py-2.5 rounded-xl border text-start flex flex-col justify-center"
                    style={{
                      borderColor: active ? 'var(--reader-accent)' : 'var(--reader-border)',
                      backgroundColor: active ? 'var(--reader-accent)' : 'var(--reader-surface-elevated)',
                      color: active ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                      fontFamily: f.cssFamily,
                    }}
                  >
                    <span className="text-sm font-bold">{t(f.label)}</span>
                    <span className="text-sm opacity-90" lang="ja">
                      {f.sample}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>}

          {/* 4. Line Height */}
          <section aria-labelledby="ctrl-lineheight-heading">
            <h3
              id="ctrl-lineheight-heading"
              className="text-sm font-bold mb-3"
              style={{ color: 'var(--reader-text-muted)' }}
            >
              {t('Line Height')}
            </h3>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10ch),1fr))] gap-2">
              {LINE_HEIGHT_CHOICES.map((opt) => {
                const active = settings.lineHeight === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => update('lineHeight', opt.id)}
                    className="min-h-[48px] px-2 rounded-xl border text-sm font-semibold en:whitespace-nowrap"
                    style={{
                      borderColor: active ? 'var(--reader-accent)' : 'var(--reader-border)',
                      backgroundColor: active ? 'var(--reader-accent)' : 'var(--reader-surface-elevated)',
                      color: active ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                    }}
                  >
                    {t(opt.label)}
                  </button>
                );
              })}
            </div>
          </section>

          {/* 5. Letter Spacing */}
          {!lettersJoin(otherLetters ? inLatinLetters(comicLanguage) : comicLanguage) && <section aria-labelledby="ctrl-spacing-heading">
            <h3
              id="ctrl-spacing-heading"
              className="text-sm font-bold mb-3"
              style={{ color: 'var(--reader-text-muted)' }}
            >
              {t('Letter Spacing')}
            </h3>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10ch),1fr))] gap-2">
              {LETTER_SPACING_CHOICES.map((opt) => {
                const active = settings.letterSpacing === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => update('letterSpacing', opt.id)}
                    className="min-h-[48px] px-2 rounded-xl border text-sm font-semibold en:whitespace-nowrap"
                    style={{
                      borderColor: active ? 'var(--reader-accent)' : 'var(--reader-border)',
                      backgroundColor: active ? 'var(--reader-accent)' : 'var(--reader-surface-elevated)',
                      color: active ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                    }}
                  >
                    {t(opt.label)}
                  </button>
                );
              })}
            </div>
          </section>}

          <button
              type="button"
              role="switch"
              aria-checked={settings.showSpeakerLabels}
              onClick={() => update('showSpeakerLabels', !settings.showSpeakerLabels)}
              className="w-full min-h-[48px] px-4 py-2.5 rounded-xl border flex items-center justify-between text-sm font-semibold"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-surface-elevated)',
                color: 'var(--reader-text)',
              }}
            >
              <span>{t('Speaker names')}</span>
              <span>{settings.showSpeakerLabels ? t('On') : t('Off')}</span>
            </button>
        </>
      )}
      {page === 'colours' && (
        <>
          {/* 3. High-Contrast Themes */}
          <section aria-labelledby="ctrl-theme-heading">
            <h3
              id="ctrl-theme-heading"
              className="text-sm font-bold mb-3"
              style={{ color: 'var(--reader-text-muted)' }}
            >
              {t('High-Contrast Theme')}
            </h3>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15ch),1fr))] gap-2.5">
              {THEME_OPTIONS.map((theme) => {
                const active = settings.theme === theme.id;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => update('theme', theme.id as ThemeId)}
                    className="min-h-[60px] p-3 rounded-xl border-2 text-start flex flex-col justify-between transition-transform active:scale-[0.98]"
                    style={{
                      backgroundColor: theme.previewBg,
                      color: theme.previewText,
                      borderColor: active ? 'var(--reader-focus)' : 'var(--reader-border)',
                    }}
                  >
                    <span className="text-sm font-bold leading-tight">{t(theme.label)}</span>
                    <span className="text-sm opacity-90 mt-1" lang="ja">
                      あいう / Aa
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        </>
      )}
      {page === 'voice' && (
        <>
          {/* 6b. Voice */}
          <section aria-labelledby="ctrl-voice-heading" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3
                id="ctrl-voice-heading"
                className="text-sm font-bold"
                style={{ color: 'var(--reader-text-muted)' }}
              >
                {t('Who reads aloud')}
              </h3>
              {onPreviewVoice && (
                <button
                  type="button"
                  onClick={() => onPreviewVoice(settings.ttsVoice, settings.ttsRate)}
                  data-testid="preview-voice-btn"
                  className="min-h-[48px] px-3 rounded-lg border text-sm font-bold inline-flex items-center gap-1.5"
                  style={{
                    borderColor: 'var(--reader-border)',
                    backgroundColor: 'var(--reader-surface-elevated)',
                    color: 'var(--reader-text)',
                  }}
                >
                  <Volume2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{t('Try')}</span>
                </button>
              )}
            </div>

            <MakerChoice kind="voice" language={comicLanguage} reader={reader} />

            {/* Other makers have voices of their own */}
            {usesKanaPanelVoices(makers) && (
              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15ch),1fr))] gap-2">
                {VOICE_OPTIONS.map((v) => {
                  const active = settings.ttsVoice === v.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      aria-pressed={active}
                      data-testid={`voice-option-${v.id}`}
                      onClick={() => {
                        update('ttsVoice', v.id);
                        onPreviewVoice?.(v.id, settings.ttsRate);
                      }}
                      className="min-h-[52px] px-3 py-2 rounded-xl border text-start flex flex-col justify-center"
                      style={{
                        borderColor: active ? 'var(--reader-accent)' : 'var(--reader-border)',
                        backgroundColor: active ? 'var(--reader-accent)' : 'var(--reader-surface-elevated)',
                        color: active ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                      }}
                    >
                      <span className="text-sm font-bold leading-tight">{v.label}</span>
                      <span className="text-sm opacity-85 leading-tight mt-0.5">{t(v.description)}</span>
                    </button>
                  );
                })}
              </div>
            )}

            <SliderControl
              valueTestId="voice-speed-value"
              label={t('Voice speed')}
              valueText={`${settings.ttsRate.toFixed(2)}×`}
              decreaseLabel={t('Slower voice')}
              increaseLabel={t('Faster voice')}
              min={Math.round(MIN_SPEECH_RATE * 100)}
              max={Math.round(MAX_SPEECH_RATE * 100)}
              step={5}
              buttonStep={5}
              value={Math.round(settings.ttsRate * 100)}
              onChange={(percent) => update('ttsRate', sanitizeSpeechRate(percent / 100))}
            />
          </section>
        </>
      )}
      {page === 'translation' && (
        <>
          <section className="space-y-3">
            <label htmlFor={languageId} className="block text-sm font-bold" style={{ color: 'var(--reader-text-muted)' }}>
              {t('My language')}
            </label>
            <select
              id={languageId}
              data-testid="reader-language"
              value={reader}
              onChange={(e) => update('readerLanguage', e.target.value)}
              className="w-full min-h-[52px] px-3 rounded-xl border text-base font-bold"
              style={{ backgroundColor: 'var(--reader-bg)', borderColor: 'var(--reader-text-muted)', color: 'var(--reader-text)' }}
            >
              {languages.mine.map(languageOption)}
              <optgroup label={t('More languages')}>{languages.withMenus.map(languageOption)}</optgroup>
              <optgroup label={t('For comics, not for menus yet')}>{languages.withoutMenus.map(languageOption)}</optgroup>
            </select>
            <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
              {MENU_LANGUAGES.includes(reader)
                ? t('KanaPanel’s menus use this language, and comics in other languages are translated into it. Comics in your own language are not translated.')
                : t('Comics in other languages are translated into this language. There are no menus in it yet.')}
            </p>
            {reader !== ENGLISH && (
              <button
                type="button"
                role="switch"
                data-testid="menus-in-english"
                aria-checked={settings.menusInEnglish}
                onClick={() => update('menusInEnglish', !settings.menusInEnglish)}
                className="w-full min-h-[52px] px-4 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-start text-sm font-semibold"
                style={{
                  borderColor: 'var(--reader-border)',
                  backgroundColor: 'var(--reader-surface-elevated)',
                  color: 'var(--reader-text)',
                }}
              >
                {/* Also in English, for a reader who cannot read a bad translation of it */}
                <span>
                  {t('Menus in English')}
                  {menuLanguage() !== ENGLISH && <span lang="en" dir="ltr"> (Menus in English)</span>}
                </span>
                <span>{settings.menusInEnglish ? t('On') : t('Off')}</span>
              </button>
            )}
            <button
              type="button"
              role="switch"
              data-testid="translate-under-comic"
              aria-checked={settings.showTranslation}
              onClick={() => update('showTranslation', !settings.showTranslation)}
              className="w-full min-h-[52px] px-4 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-start text-sm font-semibold"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-surface-elevated)',
                color: 'var(--reader-text)',
              }}
            >
              <span>{t('Show it under every line')}</span>
              <span>{settings.showTranslation ? t('On') : t('Off')}</span>
            </button>
          </section>
          <section aria-labelledby="ctrl-translation-heading" className="space-y-3">
            <h3
              id="ctrl-translation-heading"
              className="text-sm font-bold"
              style={{ color: 'var(--reader-text-muted)' }}
            >
              {t('Who translates')}
            </h3>
            <MakerChoice kind="translation" language={comicLanguage} languages={chapterLanguages} reader={reader} />
          </section>
        </>
      )}
      {page === 'panels' && (
        <>
          {/* 7. Panel Lab swipe direction */}
          <section aria-labelledby="ctrl-swipe-heading">
            <h3
              id="ctrl-swipe-heading"
              className="text-sm font-bold mb-2.5"
              style={{ color: 'var(--reader-text)' }}
            >
              {t('Next panel')}
            </h3>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15ch),1fr))] gap-2">
              {(['left', 'right'] as const).map((direction) => {
                const selected = settings.panelSwipeNext === direction;
                return (
                  <button
                    key={direction}
                    type="button"
                    aria-pressed={selected}
                    data-testid={`panel-swipe-next-${direction}`}
                    onClick={() => update('panelSwipeNext', direction)}
                    className="min-h-[48px] px-3 rounded-xl border text-sm font-bold"
                    style={{
                      borderColor: selected ? 'var(--reader-accent)' : 'var(--reader-border)',
                      backgroundColor: selected ? 'var(--reader-accent)' : 'var(--reader-surface-elevated)',
                      color: selected ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                    }}
                  >
                    {direction === 'left' ? t('Swipe left') : t('Swipe right (manga)')}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.panelZoomToBubble}
              data-testid="panel-zoom-to-bubble"
              onClick={() => update('panelZoomToBubble', !settings.panelZoomToBubble)}
              className="mt-2 w-full min-h-[48px] px-4 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-start text-sm font-semibold"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-surface-elevated)',
                color: 'var(--reader-text)',
              }}
            >
              <span>{t('Enlarge the bubble you tap')}</span>
              <span>{settings.panelZoomToBubble ? t('On') : t('Off')}</span>
            </button>
            <button
              type="button"
              role="switch"
              aria-checked={settings.panelKeepControls}
              data-testid="panel-keep-controls"
              onClick={() => update('panelKeepControls', !settings.panelKeepControls)}
              className="mt-2 w-full min-h-[48px] px-4 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-start text-sm font-semibold"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-surface-elevated)',
                color: 'var(--reader-text)',
              }}
            >
              <span>{t('Keep controls visible')}</span>
              <span>{settings.panelKeepControls ? t('On') : t('Off')}</span>
            </button>
          </section>

          {/* 8. The order of panels that were cut without AI */}
          <section aria-labelledby="ctrl-order-heading">
            <h3 id="ctrl-order-heading" className="text-sm font-bold mb-2.5" style={{ color: 'var(--reader-text)' }}>
              {t('Pages are read from')}
            </h3>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15ch),1fr))] gap-2">
              {(['rtl', 'ltr'] as const).map((order) => {
                const selected = settings.panelOrder === order;
                return (
                  <button
                    key={order}
                    type="button"
                    aria-pressed={selected}
                    data-testid={`panel-order-${order}`}
                    onClick={() => update('panelOrder', order)}
                    className="min-h-[48px] px-3 rounded-xl border text-sm font-bold"
                    style={{
                      borderColor: selected ? 'var(--reader-accent)' : 'var(--reader-border)',
                      backgroundColor: selected ? 'var(--reader-accent)' : 'var(--reader-surface-elevated)',
                      color: selected ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                    }}
                  >
                    {order === 'rtl' ? t('The right (manga)') : t('The left')}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
              {t('For comics without AI. The AI finds this out by itself.')}
            </p>
          </section>

          {/* 9. One page or two pages side by side */}
          <section aria-labelledby="ctrl-page-layout-heading">
            <h3 id="ctrl-page-layout-heading" className="text-sm font-bold mb-2.5" style={{ color: 'var(--reader-text)' }}>
              {t('Page layout')}
            </h3>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15ch),1fr))] gap-2">
              {(['single', 'spread'] as const).map((layout) => {
                const selected = settings.pageLayout === layout;
                return (
                  <button
                    key={layout}
                    type="button"
                    aria-pressed={selected}
                    data-testid={layout === 'single' ? 'page-layout-single' : 'page-layout-spread'}
                    onClick={() => update('pageLayout', layout)}
                    className="min-h-[48px] px-3 rounded-xl border text-sm font-bold"
                    style={{
                      borderColor: selected ? 'var(--reader-accent)' : 'var(--reader-border)',
                      backgroundColor: selected ? 'var(--reader-accent)' : 'var(--reader-surface-elevated)',
                      color: selected ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                    }}
                  >
                    {layout === 'single' ? t('One page') : t('Two pages')}
                  </button>
                );
              })}
            </div>
          </section>

          {/* 10. Whole page or page width */}
          <section aria-labelledby="ctrl-page-fit-heading">
            <h3 id="ctrl-page-fit-heading" className="text-sm font-bold mb-2.5" style={{ color: 'var(--reader-text)' }}>
              {t('Zoom')}
            </h3>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15ch),1fr))] gap-2">
              {(['page', 'width'] as const).map((fit) => {
                const selected = settings.pageFit === fit;
                return (
                  <button
                    key={fit}
                    type="button"
                    aria-pressed={selected}
                    data-testid={`options-page-fit-${fit}`}
                    onClick={() => update('pageFit', fit)}
                    className="min-h-[48px] px-3 rounded-xl border text-sm font-bold"
                    style={{
                      borderColor: selected ? 'var(--reader-accent)' : 'var(--reader-border)',
                      backgroundColor: selected ? 'var(--reader-accent)' : 'var(--reader-surface-elevated)',
                      color: selected ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                    }}
                  >
                    {fit === 'page' ? t('Whole picture') : t('Wide')}
                  </button>
                );
              })}
            </div>
          </section>
        </>
      )}
      {page === 'improve' && <ImproveChoices />}
      {!page && (
        <section className="space-y-3 pt-3 border-t [&>button]:w-full [&>button]:justify-center" style={{ borderColor: 'var(--reader-border)' }}>
          {!STORE_BUILD && <PWAInstallButton />}

          {onOpenAccountLegal && (
            <button
              type="button"
              onClick={() => onOpenAccountLegal('account')}
              data-testid="open-account-legal-btn"
              className="button w-full"
            >
              <Shield aria-hidden="true" />
              <span>{t('Account and privacy')}</span>
            </button>
          )}

          {CAN_REPORT && (
            <button type="button" onClick={() => setReporting(true)} data-testid="report-problem-btn" className="button w-full">
              <CircleHelp aria-hidden="true" />
              <span>{t('Report a problem')}</span>
            </button>
          )}
          {reporting && <ReportProblem onClose={() => setReporting(false)} />}

          <ConfirmButton
            icon={RotateCcw}
            label={t('Reset all options')}
            question={t('Set text, colours, voice speed and Panel Lab back to how they were at first?')}
            yes={t('Reset')}
            testId="reset-options"
            onConfirm={() => onChange({ ...DEFAULT_SETTINGS, readerLanguage: reader })}
          />
        </section>
      )}
    </div>
  );
};
