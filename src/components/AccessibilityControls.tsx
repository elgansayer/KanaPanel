import React from 'react';
import { Minus, Plus, RotateCcw, Shield, Volume2 } from 'lucide-react';
import type {
  FontFamilyId,
  LetterSpacingId,
  LineHeightId,
  ReaderSettings,
  ThemeId,
  VoiceId,
} from '../types/reader';
import { SPEECH_RATE_OPTIONS, VOICE_OPTIONS } from '../utils/japaneseAudio';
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
import { STORE_BUILD } from '../native/storeBuild';
import { PWAInstallButton } from './PWAInstallButton';

interface AccessibilityControlsProps {
  settings: ReaderSettings;
  onChange: (next: ReaderSettings) => void;
  onPreviewVoice?: (voice: VoiceId, rate: number) => void;
  onOpenAccountLegal?: (tab?: 'account' | 'privacy' | 'terms') => void;
}

const LINE_HEIGHT_CHOICES: { id: LineHeightId; label: string }[] = [
  { id: 'normal', label: 'Compact' },
  { id: 'relaxed', label: 'Comfort' },
  { id: 'loose', label: 'Extra' },
];

const LETTER_SPACING_CHOICES: { id: LetterSpacingId; label: string }[] = [
  { id: 'normal', label: 'Normal' },
  { id: 'wide', label: 'Wide' },
  { id: 'wider', label: 'Extra Wide' },
];

export const AccessibilityControls: React.FC<AccessibilityControlsProps> = ({
  settings,
  onChange,
  onPreviewVoice,
  onOpenAccountLegal,
}) => {
  const update = <K extends keyof ReaderSettings>(key: K, value: ReaderSettings[K]) => {
    onChange({ ...settings, [key]: value });
  };

  return (
    <div className="space-y-7">
      {/* 1. Script Toggle: Spaced Kana (default) vs Original Japanese */}
      <section aria-labelledby="ctrl-script-heading">
        <h3
          id="ctrl-script-heading"
          className="text-sm font-bold mb-3"
          style={{ color: 'var(--reader-text-muted)' }}
        >
          Japanese Script
        </h3>
        <button
          type="button"
          role="switch"
          aria-checked={settings.showOriginalJp}
          onClick={() => update('showOriginalJp', !settings.showOriginalJp)}
          className="w-full min-h-[56px] px-4 py-3 rounded-xl border flex items-center justify-between gap-3 text-left transition-colors"
          style={{
            borderColor: 'var(--reader-border)',
            backgroundColor: settings.showOriginalJp
              ? 'var(--reader-accent)'
              : 'var(--reader-surface-elevated)',
            color: settings.showOriginalJp
              ? 'var(--reader-accent-fg)'
              : 'var(--reader-text)',
          }}
        >
          <span className="flex flex-col leading-tight">
            <span className="text-sm font-bold">
              {settings.showOriginalJp ? 'Original Japanese' : 'Spaced Kana'}
            </span>
            <span className="text-xs opacity-85 mt-0.5">
              {settings.showOriginalJp ? 'Showing kanji' : 'Pure kana · no kanji'}
            </span>
          </span>
          <span className="text-xs font-bold shrink-0 whitespace-nowrap">
            {settings.showOriginalJp ? 'Use Kana' : 'Show Kanji'}
          </span>
        </button>

        {/* Romaji & Translation toggles (hidden by default) */}
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15ch),1fr))] gap-2.5 mt-2.5">
          <button
            type="button"
            role="switch"
            aria-checked={settings.showRomaji}
            onClick={() => update('showRomaji', !settings.showRomaji)}
            className="min-h-[52px] px-3 py-2.5 rounded-xl border text-left flex flex-col justify-center transition-colors"
            style={{
              borderColor: settings.showRomaji ? 'var(--reader-accent)' : 'var(--reader-border)',
              backgroundColor: settings.showRomaji
                ? 'var(--reader-accent)'
                : 'var(--reader-surface-elevated)',
              color: settings.showRomaji ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
            }}
          >
            <span className="text-sm font-bold leading-tight">Romaji</span>
            <span className="text-xs opacity-85 mt-0.5">
              {settings.showRomaji ? 'Shown' : 'Hidden'}
            </span>
          </button>

          <button
            type="button"
            role="switch"
            aria-checked={settings.showTranslation}
            onClick={() => update('showTranslation', !settings.showTranslation)}
            className="min-h-[52px] px-3 py-2.5 rounded-xl border text-left flex flex-col justify-center transition-colors"
            style={{
              borderColor: settings.showTranslation ? 'var(--reader-accent)' : 'var(--reader-border)',
              backgroundColor: settings.showTranslation
                ? 'var(--reader-accent)'
                : 'var(--reader-surface-elevated)',
              color: settings.showTranslation ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
            }}
          >
            <span className="text-sm font-bold leading-tight">Translations</span>
            <span className="text-xs opacity-85 mt-0.5">
              {settings.showTranslation ? 'Shown' : 'Hidden'}
            </span>
          </button>
        </div>
      </section>

      {/* 2. Font Size Slider (18px - 56px) */}
      <section aria-labelledby="ctrl-fontsize-heading">
        <div className="flex items-center justify-between mb-3">
          <label
            id="ctrl-fontsize-heading"
            htmlFor="reader-font-size-slider"
            className="text-sm font-bold"
            style={{ color: 'var(--reader-text-muted)' }}
          >
            Text Size
          </label>
          <span
            data-testid="font-size-value"
            className="text-base font-bold tabular-nums"
            style={{ color: 'var(--reader-text)' }}
          >
            {settings.fontSize}px
          </span>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-label="Decrease text size"
            disabled={settings.fontSize <= MIN_FONT_SIZE}
            onClick={() => update('fontSize', clampFontSize(settings.fontSize - 2))}
            className="min-h-[48px] min-w-[48px] rounded-xl border flex items-center justify-center disabled:opacity-40 shrink-0"
            style={{
              borderColor: 'var(--reader-border)',
              backgroundColor: 'var(--reader-surface-elevated)',
              color: 'var(--reader-text)',
            }}
          >
            <Minus className="w-5 h-5" aria-hidden="true" />
          </button>

          <input
            id="reader-font-size-slider"
            type="range"
            min={MIN_FONT_SIZE}
            max={MAX_FONT_SIZE}
            step={1}
            value={settings.fontSize}
            onChange={(e) => update('fontSize', clampFontSize(Number(e.target.value)))}
            className="flex-1 h-10 cursor-pointer accent-current"
          />

          <button
            type="button"
            aria-label="Increase text size"
            disabled={settings.fontSize >= MAX_FONT_SIZE}
            onClick={() => update('fontSize', clampFontSize(settings.fontSize + 2))}
            className="min-h-[48px] min-w-[48px] rounded-xl border flex items-center justify-center disabled:opacity-40 shrink-0"
            style={{
              borderColor: 'var(--reader-border)',
              backgroundColor: 'var(--reader-surface-elevated)',
              color: 'var(--reader-text)',
            }}
          >
            <Plus className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
      </section>

      {/* 2b. Translation & Popup Font Scale (80% - 200%) */}
      <section aria-labelledby="ctrl-translationscale-heading">
        <div className="flex items-center justify-between mb-3">
          <label
            id="ctrl-translationscale-heading"
            htmlFor="reader-translation-scale-slider"
            className="text-sm font-bold"
            style={{ color: 'var(--reader-text-muted)' }}
          >
            Translation &amp; Popup Size
          </label>
          <span
            data-testid="translation-scale-value"
            className="text-base font-bold tabular-nums"
            style={{ color: 'var(--reader-text)' }}
          >
            {Math.round(settings.translationScale * 100)}%
          </span>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-label="Decrease translation text size"
            disabled={settings.translationScale <= MIN_TRANSLATION_SCALE}
            onClick={() =>
              update('translationScale', clampTranslationScale(settings.translationScale - 0.1))
            }
            className="min-h-[48px] min-w-[48px] rounded-xl border flex items-center justify-center disabled:opacity-40 shrink-0"
            style={{
              borderColor: 'var(--reader-border)',
              backgroundColor: 'var(--reader-surface-elevated)',
              color: 'var(--reader-text)',
            }}
          >
            <Minus className="w-5 h-5" aria-hidden="true" />
          </button>

          <input
            id="reader-translation-scale-slider"
            type="range"
            min={Math.round(MIN_TRANSLATION_SCALE * 100)}
            max={Math.round(MAX_TRANSLATION_SCALE * 100)}
            step={5}
            value={Math.round(settings.translationScale * 100)}
            onChange={(e) =>
              update('translationScale', clampTranslationScale(Number(e.target.value) / 100))
            }
            className="flex-1 h-10 cursor-pointer accent-current"
          />

          <button
            type="button"
            aria-label="Increase translation text size"
            disabled={settings.translationScale >= MAX_TRANSLATION_SCALE}
            onClick={() =>
              update('translationScale', clampTranslationScale(settings.translationScale + 0.1))
            }
            className="min-h-[48px] min-w-[48px] rounded-xl border flex items-center justify-center disabled:opacity-40 shrink-0"
            style={{
              borderColor: 'var(--reader-border)',
              backgroundColor: 'var(--reader-surface-elevated)',
              color: 'var(--reader-text)',
            }}
          >
            <Plus className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
      </section>

      {/* 3. High-Contrast Themes */}
      <section aria-labelledby="ctrl-theme-heading">
        <h3
          id="ctrl-theme-heading"
          className="text-sm font-bold mb-3"
          style={{ color: 'var(--reader-text-muted)' }}
        >
          High-Contrast Theme
        </h3>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15ch),1fr))] gap-2.5">
          {THEME_OPTIONS.map((t) => {
            const active = settings.theme === t.id;
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={active}
                onClick={() => update('theme', t.id as ThemeId)}
                className="min-h-[60px] p-3 rounded-xl border-2 text-left flex flex-col justify-between transition-transform active:scale-[0.98]"
                style={{
                  backgroundColor: t.previewBg,
                  color: t.previewText,
                  borderColor: active ? 'var(--reader-focus)' : 'var(--reader-border)',
                }}
              >
                <span className="text-sm font-bold leading-tight">{t.label}</span>
                <span className="text-xs opacity-90 mt-1" lang="ja">
                  あいう / Aa
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 4. Line Height */}
      <section aria-labelledby="ctrl-lineheight-heading">
        <h3
          id="ctrl-lineheight-heading"
          className="text-sm font-bold mb-3"
          style={{ color: 'var(--reader-text-muted)' }}
        >
          Line Height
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
                className="min-h-[48px] px-2 rounded-xl border text-sm font-semibold whitespace-nowrap"
                style={{
                  borderColor: active ? 'var(--reader-accent)' : 'var(--reader-border)',
                  backgroundColor: active ? 'var(--reader-accent)' : 'var(--reader-surface-elevated)',
                  color: active ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* 5. Letter Spacing */}
      <section aria-labelledby="ctrl-spacing-heading">
        <h3
          id="ctrl-spacing-heading"
          className="text-sm font-bold mb-3"
          style={{ color: 'var(--reader-text-muted)' }}
        >
          Letter Spacing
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
                className="min-h-[48px] px-2 rounded-xl border text-sm font-semibold whitespace-nowrap"
                style={{
                  borderColor: active ? 'var(--reader-accent)' : 'var(--reader-border)',
                  backgroundColor: active ? 'var(--reader-accent)' : 'var(--reader-surface-elevated)',
                  color: active ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* 6. Font Family (Japanese UD Fonts) */}
      <section aria-labelledby="ctrl-font-heading">
        <h3
          id="ctrl-font-heading"
          className="text-sm font-bold mb-3"
          style={{ color: 'var(--reader-text-muted)' }}
        >
          Font Family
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
                className="w-full min-h-[56px] px-4 py-2.5 rounded-xl border text-left flex flex-col justify-center"
                style={{
                  borderColor: active ? 'var(--reader-accent)' : 'var(--reader-border)',
                  backgroundColor: active ? 'var(--reader-accent)' : 'var(--reader-surface-elevated)',
                  color: active ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                  fontFamily: f.cssFamily,
                }}
              >
                <span className="text-sm font-bold">{f.label}</span>
                <span className="text-xs opacity-90" lang="ja">
                  {f.sample}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 6b. Japanese Voice Pronunciation */}
      <section aria-labelledby="ctrl-voice-heading" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3
            id="ctrl-voice-heading"
            className="text-sm font-bold"
            style={{ color: 'var(--reader-text-muted)' }}
          >
            Japanese Voice
          </h3>
          {onPreviewVoice && (
            <button
              type="button"
              onClick={() => onPreviewVoice(settings.ttsVoice, settings.ttsRate)}
              data-testid="preview-voice-btn"
              className="min-h-[36px] px-3 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-surface-elevated)',
                color: 'var(--reader-text)',
              }}
            >
              <Volume2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Test Voice</span>
            </button>
          )}
        </div>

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
                className="min-h-[52px] px-3 py-2 rounded-xl border text-left flex flex-col justify-center"
                style={{
                  borderColor: active ? 'var(--reader-accent)' : 'var(--reader-border)',
                  backgroundColor: active ? 'var(--reader-accent)' : 'var(--reader-surface-elevated)',
                  color: active ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                }}
              >
                <span className="text-sm font-bold leading-tight">{v.label}</span>
                <span className="text-[11px] opacity-85 leading-tight mt-0.5">{v.description}</span>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10ch),1fr))] gap-2">
          {SPEECH_RATE_OPTIONS.map((opt) => {
            const active = Math.abs(settings.ttsRate - opt.value) < 0.05;
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={active}
                onClick={() => update('ttsRate', opt.value)}
                className="min-h-[44px] px-2 rounded-xl border text-xs font-bold whitespace-nowrap"
                style={{
                  borderColor: active ? 'var(--reader-accent)' : 'var(--reader-border)',
                  backgroundColor: active ? 'var(--reader-accent)' : 'var(--reader-surface-elevated)',
                  color: active ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* 7. Panel Lab swipe direction */}
      <section aria-labelledby="ctrl-swipe-heading">
        <h3
          id="ctrl-swipe-heading"
          className="text-sm font-bold mb-2.5"
          style={{ color: 'var(--reader-text)' }}
        >
          Panel Lab: Next Panel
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
                {direction === 'left' ? 'Swipe left' : 'Swipe right (manga)'}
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
          className="mt-2 w-full min-h-[48px] px-4 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-left text-sm font-semibold"
          style={{
            borderColor: 'var(--reader-border)',
            backgroundColor: 'var(--reader-surface-elevated)',
            color: 'var(--reader-text)',
          }}
        >
          <span>Panel Lab: enlarge the bubble you tap</span>
          <span>{settings.panelZoomToBubble ? 'On' : 'Off'}</span>
        </button>
        <button
          type="button"
          role="switch"
          aria-checked={settings.panelKeepControls}
          data-testid="panel-keep-controls"
          onClick={() => update('panelKeepControls', !settings.panelKeepControls)}
          className="mt-2 w-full min-h-[48px] px-4 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-left text-sm font-semibold"
          style={{
            borderColor: 'var(--reader-border)',
            backgroundColor: 'var(--reader-surface-elevated)',
            color: 'var(--reader-text)',
          }}
        >
          <span>Panel Lab: keep controls visible</span>
          <span>{settings.panelKeepControls ? 'On' : 'Off'}</span>
        </button>
      </section>

      {/* 8. Speaker Labels & Reset */}
      <section className="space-y-3 pt-2 border-t" style={{ borderColor: 'var(--reader-border)' }}>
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
          <span>Speaker Labels (Speaker 1, 2)</span>
          <span>{settings.showSpeakerLabels ? 'On' : 'Off'}</span>
        </button>

        {!STORE_BUILD && <PWAInstallButton />}

        {onOpenAccountLegal && (
          <button
            type="button"
            onClick={() => onOpenAccountLegal('account')}
            data-testid="open-account-legal-btn"
            className="w-full min-h-[48px] px-4 py-2 rounded-xl border text-sm font-semibold flex items-center justify-center gap-2"
            style={{
              borderColor: 'var(--reader-border)',
              backgroundColor: 'var(--reader-surface-elevated)',
              color: 'var(--reader-text)',
            }}
          >
            <Shield className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Account, Privacy &amp; Terms</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => onChange({ ...DEFAULT_SETTINGS })}
          className="w-full min-h-[44px] px-4 py-2 rounded-xl border text-sm font-semibold flex items-center justify-center gap-2"
          style={{
            borderColor: 'var(--reader-border)',
            color: 'var(--reader-text-muted)',
          }}
        >
          <RotateCcw className="w-4 h-4" aria-hidden="true" />
          <span>Reset Display Settings</span>
        </button>
      </section>
    </div>
  );
};
