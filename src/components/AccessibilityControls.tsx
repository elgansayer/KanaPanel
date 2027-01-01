import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Contrast,
  Eye,
  EyeOff,
  HeartHandshake,
  Languages,
  Minus,
  Monitor,
  PanelsTopLeft,
  Plus,
  RotateCcw,
  Shield,
  Type,
  Volume2,
  type LucideIcon,
} from 'lucide-react';
import type {
  DialogueEntry,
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
import { OfflineDictionaries } from './OfflineDictionaries';
import { ReportProblem } from './ReportProblem';
import { CAN_REPORT, count, useConsent } from '../utils/improve';
import { useMakers } from '../utils/makers';
import { menuLanguage, msg, t } from '../i18n/messages';
import { Button, IconButton, Select, Switch } from '../ui/components';
import { ReadingPreview } from './ReadingPreview';
import { AccentControl, AppearanceDetails, AppearancePresets, AppearanceSizing, DisplaySizeControls, LayoutControls, StudyLanguageControl, ThemeControl } from './AppAppearanceControls';
import { AppearanceTransfer } from './AppearanceTransfer';
import { StudyPlanControls } from './StudyPlanControls';
import type { StudyPlan } from '../utils/studyPlan';
import { DENSITY_OPTIONS, THEME_PALETTES, type AppAppearance } from '../utils/appearanceModel';
import { setReaderReduceMotion, useReaderReduceMotion } from '../utils/readerMotion';

export type OptionsPage = 'quick-text' | 'text' | 'display' | 'colours' | 'voice' | 'translation' | 'dictionaries' | 'panels' | 'improve';

export interface AppOptionsProps {
  signedIn: boolean;
  online: boolean;
  appearance: AppAppearance;
  onAppearanceChange: (appearance: AppAppearance) => void;
  studyLanguage: string;
  studyLanguages: readonly string[];
  onStudyLanguageChange: (language: string) => void;
  studyPlan: StudyPlan;
  onStudyPlanChange: (plan: StudyPlan) => void;
}

interface AccessibilityControlsProps extends AppOptionsProps {
  /** The page to open first instead of the menu. */
  startPage?: OptionsPage;
  /** Shown in a window that Escape closes, not beside the comic. */
  inWindow?: boolean;
  settings: ReaderSettings;
  /** Language of the open comic. */
  comicLanguage: string;
  /** Every language in the open chapter. */
  chapterLanguages?: string[];
  previewLine?: DialogueEntry;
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
    'min-h-[var(--ui-control-min-size)] min-w-[48px] rounded-xl border flex items-center justify-center disabled:opacity-40 shrink-0';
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
        <IconButton variant="unstyled"
          type="button"
          aria-label={decreaseLabel}
          disabled={value <= min}
          onPress={() => onChange(value - buttonStep)}
          className={buttonClass}
          style={buttonStyle}
        >
          <Minus className="w-5 h-5" aria-hidden="true" />
        </IconButton>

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

        <IconButton variant="unstyled"
          type="button"
          aria-label={increaseLabel}
          disabled={value >= max}
          onPress={() => onChange(value + buttonStep)}
          className={buttonClass}
          style={buttonStyle}
        >
          <Plus className="w-5 h-5" aria-hidden="true" />
        </IconButton>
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
  previewLine,
  onChange,
  onPreviewVoice,
  onOpenAccountLegal,
  signedIn,
  online,
  appearance,
  onAppearanceChange,
  studyLanguage,
  studyLanguages,
  onStudyLanguageChange,
  studyPlan,
  onStudyPlanChange,
}) => {
  const makers = useMakers();
  const consent = useConsent();
  const [reporting, setReporting] = useState(false);
  const languageId = useId();
  const reduceMotion = useReaderReduceMotion();
  const headingId = useId();
  const letters = letterChoices(comicLanguage);
  const lettersNow = lettersShown(comicLanguage, settings);
  const otherLetters = lettersNow === 'latin' || lettersNow === 'zhuyin';
  const lettersName = (id: string) => t(letters.find((choice) => choice.id === id)?.label ?? '');
  const languagesInComic = [comicLanguage, ...(chapterLanguages ?? [])];
  const hasJapanese = languagesInComic.includes(JAPANESE);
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
    { id: 'display', title: t('Display size'), now: t(DENSITY_OPTIONS.find(({ id }) => id === appearance.density)!.label), Icon: Monitor },
    { id: 'colours', title: t('Colours'), now: t(
      THEME_PALETTES.find(theme => theme.id === appearance.theme)?.label ??
      THEME_OPTIONS.find(theme => theme.id === settings.theme)?.label ?? '',
    ), Icon: Contrast },
    { id: 'voice', title: t('Voice'), now: makerLabel('voice', makers), Icon: Volume2 },
    { id: 'translation', title: t('Language and translation'), now: t('{language}, by {maker}', { language: menuLanguageName(reader), maker: makerLabel('translation', makers) }), Icon: Languages },
    { id: 'dictionaries', title: t('Offline dictionaries'), now: t('On this device'), Icon: BookOpen },
    { id: 'panels', title: t('Panel Lab'), now: settings.panelSwipeNext === 'left' ? t('Swipe left for next') : t('Swipe right for next'), Icon: PanelsTopLeft },
    ...(CAN_REPORT ? [{ id: 'improve' as const, title: t('Help improve KanaPanel'), now: improveNow(consent), Icon: HeartHandshake }] : []),
  ];

  // Escape and the phone's back button return to the menu, if the reader came from there
  const [sawMenu, setSawMenu] = useState(!startPage);
  const controlsRef = useRef<HTMLDivElement>(null);
  const previousPage = useRef(page);
  useLayoutEffect(() => {
    if (previousPage.current === page) return;
    const target = page ? 'options-back' : `options-${previousPage.current}`;
    (controlsRef.current?.querySelector<HTMLButtonElement>(`[data-testid="${target}"]`)
      ?? controlsRef.current?.querySelector<HTMLButtonElement>('[data-testid="options-text"]'))?.focus();
    previousPage.current = page;
  }, [page]);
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
    <div ref={controlsRef} className="space-y-[var(--ui-section-space)]">
      {page ? (
        <Button variant="unstyled"
          type="button"
          data-testid="options-back"
          onPress={() => {
            setPage(null);
            setSawMenu(true);
          }}
          className="w-full min-h-[var(--ui-control-min-size)] px-3 rounded-xl border text-base font-bold flex items-center gap-2 text-start"
          style={{ borderColor: 'var(--reader-border)' }}
        >
          <ChevronLeft className="w-5 h-5 shrink-0 rtl:rotate-180" aria-hidden="true" />
          <span>{page === 'quick-text' ? t('Text size') : pages.find((p) => p.id === page)?.title}</span>
        </Button>
      ) : (
        <nav aria-label={t('Options')} className="space-y-2">
          {pages.map(({ id, title, now, Icon }) => (
            <Button variant="unstyled"
              key={id}
              type="button"
              data-testid={`options-${id}`}
              onPress={() => setPage(id)}
              className="w-full min-h-[var(--ui-row-height)] px-[var(--ui-card-padding)] py-[var(--ui-space-small)] rounded-xl border flex items-center gap-3 text-start"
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
            </Button>
          ))}
        </nav>
      )}

      {!page && (
        <Switch checked={reduceMotion} onChange={setReaderReduceMotion} data-testid="reduce-motion">
          {t('Reduce motion')}
        </Switch>
      )}

      {page === 'quick-text' && (
        <>
          <ReadingPreview language={comicLanguage} settings={settings} line={previewLine} testId="quick-reading-preview" />
          <AppearanceSizing appearance={appearance} onChange={onAppearanceChange} readerOnly
            onReset={() => onChange({
              ...settings, fontSize: DEFAULT_SETTINGS.fontSize, pronunciationSize: DEFAULT_SETTINGS.pronunciationSize,
              translationScale: DEFAULT_SETTINGS.translationScale, lineHeight: DEFAULT_SETTINGS.lineHeight,
            })} />
          <Button type="button" data-testid="quick-text-more" onPress={() => setPage('text')}>{t('Advanced options')}</Button>
        </>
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
            if (key === 'kanaReading' && !hasJapanese) return null;
            return (
              <fieldset key={key} className="min-w-0">
                <legend className="text-sm font-bold mb-3">{label}</legend>
                <div className="flex flex-wrap gap-2">
                  {choices.map(([value, name]) => (
                    <Button
                      key={value}
                      type="button"
                      aria-pressed={settings[key] === value}
                      className="flex-1 min-h-[var(--ui-control-min-size)] px-3 py-2 rounded-xl border"
                      style={{
                        ...(settings[key] === value ? {
                          backgroundColor: 'var(--reader-accent)',
                          color: 'var(--reader-accent-fg)',
                        } : { borderColor: 'var(--reader-border)' }),
                        fontWeight: key === 'fontWeight' && typeof value === 'number' ? value : undefined,
                      }}
                      onPress={() => update(key, value)}
                    >
                      {name}
                    </Button>
                  ))}
                </div>
                {key === 'fontWeight' && (
                  <div className="mt-3 rounded-xl border border-[var(--reader-border)] bg-[var(--reader-surface)] p-3">
                    <ReadingPreview language={comicLanguage} line={previewLine} settings={settings} />
                  </div>
                )}
              </fieldset>
            );
          })}

          {settings.wordBoundaries === 'type' && (
            <details className="min-w-0">
              <summary className="min-h-12 py-3 cursor-pointer text-sm font-bold">{t('Word type colours')}</summary>
              <p className="mb-3 text-sm" style={{ color: 'var(--reader-text-muted)' }}>{t('Only words with a known type are coloured.')}</p>
              <div className="mb-3 rounded-xl border border-[var(--reader-border)] bg-[var(--reader-surface)] p-3">
                <ReadingPreview language={comicLanguage === UNKNOWN_LANGUAGE ? ENGLISH : comicLanguage} settings={settings} testId="word-type-preview" />
              </div>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,20ch),1fr))] gap-3">
                {WORD_TYPE_IDS.map((type) => (
                  <label key={type} className="flex min-w-0 flex-col gap-1 text-sm">
                    <span className="font-bold" style={{ color: wordTypeColour(type, settings.wordTypeColours) }}>
                      {t(WORD_TYPES[type].label)}
                    </span>
                    <Select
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
                    </Select>
                  </label>
                ))}
              </div>
            </details>
          )}

          <Switch
            indicator={false}
            data-testid="show-selectableText"
            checked={settings.selectableText}
            onChange={(checked) => update('selectableText', checked)}
            className="min-h-[var(--ui-control-min-size)] w-full px-3 py-2 rounded-xl border text-start text-sm font-bold flex items-center gap-2.5"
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
          </Switch>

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

          {letters.length > 0 && <section aria-labelledby={`${headingId}-letters`}>
            <h3
              id={`${headingId}-letters`}
              className="text-sm font-bold mb-3"
              style={{ color: 'var(--reader-text-muted)' }}
            >
              {t('Letters')}
            </h3>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10ch),1fr))] gap-2">
              {letters.map(({ id, label }) => {
                const active = lettersNow === id;
                return (
                  <Button variant="unstyled"
                    key={id}
                    type="button"
                    data-testid={`letters-${id}`}
                    aria-pressed={active}
                    onPress={() => {
                      count('feature used', { feature: 'letters' });
                      onChange({ ...settings, ...withLetters(id) });
                    }}
                    className="min-h-[var(--ui-control-min-size)] px-3 py-2 rounded-xl border text-sm font-bold"
                    style={{
                      borderColor: active ? 'var(--reader-accent)' : 'var(--reader-border)',
                      backgroundColor: active ? 'var(--reader-accent)' : 'var(--reader-surface-elevated)',
                      color: active ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                    }}
                  >
                    {t(label)}
                  </Button>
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
                  <Switch
                    indicator={false}
                    key={key}
                    data-testid={`show-${key}`}
                    checked={settings[key]}
                    onChange={(checked) => update(key, checked)}
                    className="min-h-[var(--ui-control-min-size)] px-3 py-2 rounded-xl border text-start text-sm font-bold flex items-center gap-2.5"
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
                  </Switch>
                ))}
              </div>
              {translation === 'showTranslation' && settings.showTranslation && (
                <Switch
                  data-testid="show-hideTranslationUntilTapped"
                  checked={settings.hideTranslationUntilTapped}
                  onChange={(checked) => update('hideTranslationUntilTapped', checked)}
                  className="mt-2.5 w-full min-h-[var(--ui-control-min-size)] px-3 py-2 rounded-xl border flex items-center gap-2.5 text-start text-sm font-semibold"
                >
                  {t('Hide translation until tapped')}
                </Switch>
              )}
            </section>
          ))}

          {/* 6. Font Family (Japanese UD Fonts) */}
          {hasJapanese && <section aria-labelledby={`${headingId}-font`}>
            <h3
              id={`${headingId}-font`}
              className="text-sm font-bold mb-3"
              style={{ color: 'var(--reader-text-muted)' }}
            >
              {t('Font Family')}
            </h3>
            <div className="space-y-2">
              {FONT_OPTIONS.map((f) => {
                const active = settings.fontFamily === f.id;
                return (
                  <Button variant="unstyled"
                    key={f.id}
                    type="button"
                    aria-pressed={active}
                    onPress={() => update('fontFamily', f.id as FontFamilyId)}
                    className="w-full min-h-[var(--ui-row-height)] px-4 py-2.5 rounded-xl border text-start flex flex-col justify-center"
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
                  </Button>
                );
              })}
            </div>
          </section>}

          {/* 4. Line Height */}
          <section aria-labelledby={`${headingId}-lineheight`}>
            <h3
              id={`${headingId}-lineheight`}
              className="text-sm font-bold mb-3"
              style={{ color: 'var(--reader-text-muted)' }}
            >
              {t('Line Height')}
            </h3>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10ch),1fr))] gap-2">
              {LINE_HEIGHT_CHOICES.map((opt) => {
                const active = settings.lineHeight === opt.id;
                return (
                  <Button variant="unstyled"
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onPress={() => update('lineHeight', opt.id)}
                    className="min-h-[var(--ui-control-min-size)] px-2 rounded-xl border text-sm font-semibold en:whitespace-nowrap"
                    style={{
                      borderColor: active ? 'var(--reader-accent)' : 'var(--reader-border)',
                      backgroundColor: active ? 'var(--reader-accent)' : 'var(--reader-surface-elevated)',
                      color: active ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                    }}
                  >
                    {t(opt.label)}
                  </Button>
                );
              })}
            </div>
          </section>

          {/* 5. Letter Spacing */}
          {!lettersJoin(otherLetters ? inLatinLetters(comicLanguage) : comicLanguage) && <section aria-labelledby={`${headingId}-spacing`}>
            <h3
              id={`${headingId}-spacing`}
              className="text-sm font-bold mb-3"
              style={{ color: 'var(--reader-text-muted)' }}
            >
              {t('Letter Spacing')}
            </h3>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10ch),1fr))] gap-2">
              {LETTER_SPACING_CHOICES.map((opt) => {
                const active = settings.letterSpacing === opt.id;
                return (
                  <Button variant="unstyled"
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onPress={() => update('letterSpacing', opt.id)}
                    className="min-h-[var(--ui-control-min-size)] px-2 rounded-xl border text-sm font-semibold en:whitespace-nowrap"
                    style={{
                      borderColor: active ? 'var(--reader-accent)' : 'var(--reader-border)',
                      backgroundColor: active ? 'var(--reader-accent)' : 'var(--reader-surface-elevated)',
                      color: active ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                    }}
                  >
                    {t(opt.label)}
                  </Button>
                );
              })}
            </div>
          </section>}

          <Switch
              indicator={false}
              checked={settings.showSpeakerLabels}
              onChange={(checked) => update('showSpeakerLabels', checked)}
              className="w-full min-h-[var(--ui-control-min-size)] px-4 py-2.5 rounded-xl border flex items-center justify-between text-sm font-semibold"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-surface-elevated)',
                color: 'var(--reader-text)',
              }}
            >
              <span>{t('Speaker names')}</span>
              <span aria-hidden="true">{settings.showSpeakerLabels ? t('On') : t('Off')}</span>
            </Switch>
        </>
      )}
      {page === 'display' && (
        <>
          <AppearancePresets appearance={appearance} onChange={onAppearanceChange} />
          <DisplaySizeControls appearance={appearance} onChange={onAppearanceChange} />
          <AppearanceDetails name="layout" title={t('Layout')}>
            <LayoutControls appearance={appearance} onChange={onAppearanceChange} />
          </AppearanceDetails>
          <AppearanceDetails name="transfer" title={t('Import and export')}>
            <AppearanceTransfer appearance={appearance} theme={settings.theme} onChange={onAppearanceChange} />
          </AppearanceDetails>
        </>
      )}
      {page === 'colours' && (
        <>
          <ThemeControl appearance={appearance} theme={settings.theme}
            onChange={(next, theme) => { onAppearanceChange(next); if (theme !== settings.theme) update('theme', theme); }} />
          <AccentControl appearance={appearance} onChange={onAppearanceChange} />
          {/* High-Contrast Themes */}
          <section aria-labelledby={`${headingId}-theme`}>
            <h3
              id={`${headingId}-theme`}
              className="text-sm font-bold mb-3"
              style={{ color: 'var(--reader-text-muted)' }}
            >
              {t('High-Contrast Theme')}
            </h3>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15ch),1fr))] gap-2.5">
              {THEME_OPTIONS.map((theme) => {
                const active = appearance.theme === 'default' && settings.theme === theme.id;
                return (
                  <Button variant="unstyled"
                    key={theme.id}
                    type="button"
                    aria-pressed={active}
                    onPress={() => { onAppearanceChange({ ...appearance, theme: 'default' }); update('theme', theme.id as ThemeId); }}
                    className="min-h-[var(--ui-row-height)] p-[var(--ui-card-padding)] rounded-xl border-2 text-start flex flex-col justify-between transition-transform active:scale-[0.98]"
                    style={{
                      backgroundColor: theme.previewBg,
                      color: theme.previewText,
                      borderColor: active ? 'var(--reader-focus)' : 'var(--reader-border)',
                    }}
                  >
                    <span className="text-sm font-bold leading-tight">{t(theme.label)}</span>
                    <span className="text-sm opacity-90 mt-1" aria-hidden="true">
                      <bdi lang="ja">あいう</bdi> / <bdi lang="en">Aa</bdi>
                    </span>
                  </Button>
                );
              })}
            </div>
          </section>
        </>
      )}
      {page === 'voice' && (
        <>
          {/* 6b. Voice */}
          <section aria-labelledby={`${headingId}-voice`} className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3
                id={`${headingId}-voice`}
                className="text-sm font-bold"
                style={{ color: 'var(--reader-text-muted)' }}
              >
                {t('Who reads aloud')}
              </h3>
              {onPreviewVoice && (
                <Button variant="unstyled"
                  type="button"
                  onPress={() => onPreviewVoice(settings.ttsVoice, settings.ttsRate)}
                  data-testid="preview-voice-btn"
                  className="min-h-[var(--ui-control-min-size)] px-3 rounded-lg border text-sm font-bold inline-flex items-center gap-1.5"
                  style={{
                    borderColor: 'var(--reader-border)',
                    backgroundColor: 'var(--reader-surface-elevated)',
                    color: 'var(--reader-text)',
                  }}
                >
                  <Volume2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{t('Try')}</span>
                </Button>
              )}
            </div>

            <MakerChoice kind="voice" language={comicLanguage} reader={reader} />

            {/* Other makers have voices of their own */}
            {usesKanaPanelVoices(makers) && (
              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15ch),1fr))] gap-2">
                {VOICE_OPTIONS.map((v) => {
                  const active = settings.ttsVoice === v.id;
                  return (
                    <Button variant="unstyled"
                      key={v.id}
                      type="button"
                      aria-pressed={active}
                      data-testid={`voice-option-${v.id}`}
                      onPress={() => {
                        update('ttsVoice', v.id);
                        onPreviewVoice?.(v.id, settings.ttsRate);
                      }}
                      className="min-h-[var(--ui-control-min-size)] px-3 py-2 rounded-xl border text-start flex flex-col justify-center"
                      style={{
                        borderColor: active ? 'var(--reader-accent)' : 'var(--reader-border)',
                        backgroundColor: active ? 'var(--reader-accent)' : 'var(--reader-surface-elevated)',
                        color: active ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                      }}
                    >
                      <span className="text-sm font-bold leading-tight">{v.label}</span>
                      <span className="text-sm opacity-85 leading-tight mt-0.5">{t(v.description)}</span>
                    </Button>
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
      {page === 'dictionaries' && <OfflineDictionaries signedIn={signedIn} online={online} />}

      {page === 'translation' && (
        <>
          <StudyLanguageControl languages={studyLanguages} language={studyLanguage} onChange={onStudyLanguageChange} />
          <AppearanceDetails name="study" title={t('Learning goals')}>
            <StudyPlanControls plan={studyPlan} onChange={onStudyPlanChange} />
          </AppearanceDetails>
          <section className="space-y-3">
            <label htmlFor={languageId} className="block text-sm font-bold" style={{ color: 'var(--reader-text-muted)' }}>
              {t('My language')}
            </label>
            <Select
              id={languageId}
              data-testid="reader-language"
              value={reader}
              onChange={(e) => update('readerLanguage', e.target.value)}
              className="w-full min-h-[var(--ui-control-min-size)] px-3 rounded-xl border text-base font-bold"
              style={{ backgroundColor: 'var(--reader-bg)', borderColor: 'var(--reader-text-muted)', color: 'var(--reader-text)' }}
            >
              {languages.mine.map(languageOption)}
              <optgroup label={t('More languages')}>{languages.withMenus.map(languageOption)}</optgroup>
              <optgroup label={t('For comics, not for menus yet')}>{languages.withoutMenus.map(languageOption)}</optgroup>
            </Select>
            <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
              {MENU_LANGUAGES.includes(reader)
                ? t('KanaPanel’s menus use this language, and comics in other languages are translated into it. Comics in your own language are not translated.')
                : t('Comics in other languages are translated into this language. There are no menus in it yet.')}
            </p>
            {reader !== ENGLISH && (
              <Switch
                indicator={false}
                data-testid="menus-in-english"
                checked={settings.menusInEnglish}
                onChange={(checked) => update('menusInEnglish', checked)}
                className="w-full min-h-[var(--ui-control-min-size)] px-4 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-start text-sm font-semibold"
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
                <span aria-hidden="true">{settings.menusInEnglish ? t('On') : t('Off')}</span>
              </Switch>
            )}
            <Switch
              indicator={false}
              data-testid="translate-under-comic"
              checked={settings.showTranslation}
              onChange={(checked) => update('showTranslation', checked)}
              className="w-full min-h-[var(--ui-control-min-size)] px-4 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-start text-sm font-semibold"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-surface-elevated)',
                color: 'var(--reader-text)',
              }}
            >
              <span>{menuLanguageName(reader)}</span>
              <span aria-hidden="true">{settings.showTranslation ? t('On') : t('Off')}</span>
            </Switch>
            {settings.showTranslation && (
              <Switch
                data-testid="hide-translation-until-tapped"
                checked={settings.hideTranslationUntilTapped}
                onChange={(checked) => update('hideTranslationUntilTapped', checked)}
              >
                {t('Hide translation until tapped')}
              </Switch>
            )}
          </section>
          <section aria-labelledby={`${headingId}-translation`} className="space-y-3">
            <h3
              id={`${headingId}-translation`}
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
          <section aria-labelledby={`${headingId}-swipe`}>
            <h3
              id={`${headingId}-swipe`}
              className="text-sm font-bold mb-2.5"
              style={{ color: 'var(--reader-text)' }}
            >
              {t('Next panel')}
            </h3>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15ch),1fr))] gap-2">
              {(['left', 'right'] as const).map((direction) => {
                const selected = settings.panelSwipeNext === direction;
                return (
                  <Button variant="unstyled"
                    key={direction}
                    type="button"
                    aria-pressed={selected}
                    data-testid={`panel-swipe-next-${direction}`}
                    onPress={() => update('panelSwipeNext', direction)}
                    className="min-h-[var(--ui-control-min-size)] px-3 rounded-xl border text-sm font-bold"
                    style={{
                      borderColor: selected ? 'var(--reader-accent)' : 'var(--reader-border)',
                      backgroundColor: selected ? 'var(--reader-accent)' : 'var(--reader-surface-elevated)',
                      color: selected ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                    }}
                  >
                    {direction === 'left' ? t('Swipe left') : t('Swipe right (manga)')}
                  </Button>
                );
              })}
            </div>
            <Switch
              indicator={false}
              checked={settings.panelZoomToBubble}
              data-testid="panel-zoom-to-bubble"
              onChange={(checked) => update('panelZoomToBubble', checked)}
              className="mt-2 w-full min-h-[var(--ui-control-min-size)] px-4 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-start text-sm font-semibold"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-surface-elevated)',
                color: 'var(--reader-text)',
              }}
            >
              <span>{t('Enlarge the bubble you tap')}</span>
              <span aria-hidden="true">{settings.panelZoomToBubble ? t('On') : t('Off')}</span>
            </Switch>
            <Switch
              indicator={false}
              checked={settings.panelKeepControls}
              data-testid="panel-keep-controls"
              onChange={(checked) => update('panelKeepControls', checked)}
              className="mt-2 w-full min-h-[var(--ui-control-min-size)] px-4 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-start text-sm font-semibold"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-surface-elevated)',
                color: 'var(--reader-text)',
              }}
            >
              <span>{t('Keep controls visible')}</span>
              <span aria-hidden="true">{settings.panelKeepControls ? t('On') : t('Off')}</span>
            </Switch>
          </section>

          {/* 8. The order of panels that were cut without AI */}
          <section aria-labelledby={`${headingId}-order`}>
            <h3 id={`${headingId}-order`} className="text-sm font-bold mb-2.5" style={{ color: 'var(--reader-text)' }}>
              {t('Pages are read from')}
            </h3>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15ch),1fr))] gap-2">
              {(['rtl', 'ltr'] as const).map((order) => {
                const selected = settings.panelOrder === order;
                return (
                  <Button variant="unstyled"
                    key={order}
                    type="button"
                    aria-pressed={selected}
                    data-testid={`panel-order-${order}`}
                    onPress={() => update('panelOrder', order)}
                    className="min-h-[var(--ui-control-min-size)] px-3 rounded-xl border text-sm font-bold"
                    style={{
                      borderColor: selected ? 'var(--reader-accent)' : 'var(--reader-border)',
                      backgroundColor: selected ? 'var(--reader-accent)' : 'var(--reader-surface-elevated)',
                      color: selected ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                    }}
                  >
                    {order === 'rtl' ? t('The right (manga)') : t('The left')}
                  </Button>
                );
              })}
            </div>
            <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
              {t('For comics without AI. The AI finds this out by itself.')}
            </p>
          </section>

          {/* 9. One page or two pages side by side */}
          <section aria-labelledby={`${headingId}-page-layout`}>
            <h3 id={`${headingId}-page-layout`} className="text-sm font-bold mb-2.5" style={{ color: 'var(--reader-text)' }}>
              {t('Page layout')}
            </h3>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15ch),1fr))] gap-2">
              {(['single', 'spread'] as const).map((layout) => {
                const selected = settings.pageLayout === layout;
                return (
                  <Button variant="unstyled"
                    key={layout}
                    type="button"
                    aria-pressed={selected}
                    data-testid={layout === 'single' ? 'page-layout-single' : 'page-layout-spread'}
                    onPress={() => update('pageLayout', layout)}
                    className="min-h-[var(--ui-control-min-size)] px-3 rounded-xl border text-sm font-bold"
                    style={{
                      borderColor: selected ? 'var(--reader-accent)' : 'var(--reader-border)',
                      backgroundColor: selected ? 'var(--reader-accent)' : 'var(--reader-surface-elevated)',
                      color: selected ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                    }}
                  >
                    {layout === 'single' ? t('One page') : t('Two pages')}
                  </Button>
                );
              })}
            </div>
          </section>

          {/* 10. Whole page or page width */}
          <section aria-labelledby={`${headingId}-page-fit`}>
            <h3 id={`${headingId}-page-fit`} className="text-sm font-bold mb-2.5" style={{ color: 'var(--reader-text)' }}>
              {t('Zoom')}
            </h3>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15ch),1fr))] gap-2">
              {(['page', 'width'] as const).map((fit) => {
                const selected = settings.pageFit === fit;
                return (
                  <Button variant="unstyled"
                    key={fit}
                    type="button"
                    aria-pressed={selected}
                    data-testid={`options-page-fit-${fit}`}
                    onPress={() => update('pageFit', fit)}
                    className="min-h-[var(--ui-control-min-size)] px-3 rounded-xl border text-sm font-bold"
                    style={{
                      borderColor: selected ? 'var(--reader-accent)' : 'var(--reader-border)',
                      backgroundColor: selected ? 'var(--reader-accent)' : 'var(--reader-surface-elevated)',
                      color: selected ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                    }}
                  >
                    {fit === 'page' ? t('Whole picture') : t('Wide')}
                  </Button>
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
            <Button
              type="button"
              onPress={() => onOpenAccountLegal('account')}
              data-testid="open-account-legal-btn"
              className="w-full"
            >
              <Shield aria-hidden="true" />
              <span>{t('Account and privacy')}</span>
            </Button>
          )}

          {CAN_REPORT && (
            <Button type="button" onPress={() => setReporting(true)} data-testid="report-problem-btn" className="w-full">
              <CircleHelp aria-hidden="true" />
              <span>{t('Report a problem')}</span>
            </Button>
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
