import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { t } from '../i18n/messages';
import type { ThemeId } from '../types/reader';
import { Button } from '../ui/components';
import type { AppAppearance } from '../utils/appAppearance';
import { AccentControl, DisplaySizeControls, StudyLanguageControl, ThemeControl } from './AppAppearanceControls';

export interface SetupPreview {
  appearance: AppAppearance;
  theme: ThemeId;
}

export function SetupWizard({ appearance, theme, language, languages, onPreview, onFinish, onSkip }: SetupPreview & {
  language: string;
  languages: readonly string[];
  onPreview: (preview: SetupPreview | null) => void;
  onFinish: (preview: SetupPreview, language: string) => void;
  onSkip: () => void;
}) {
  const [step, setStep] = useState<'language' | 'display'>('language');
  const [studyLanguage, setStudyLanguage] = useState(language);
  const [preview, setPreview] = useState({ appearance, theme });
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const previousStep = useRef(step);
  useLayoutEffect(() => {
    if (previousStep.current !== step) heading.current?.focus();
    previousStep.current = step;
  }, [step]);
  const changePreview = (next: SetupPreview) => {
    setPreview(next);
    onPreview(next);
  };

  useEffect(() => () => onPreview(null), [onPreview]);

  return (
    <section aria-labelledby={headingId} data-testid="setup-wizard"
      className="mx-auto w-full max-w-xl rounded-2xl border border-[var(--reader-border)] bg-[var(--reader-surface)] p-[var(--ui-card-padding)] space-y-4">
      <h2 ref={heading} id={headingId} tabIndex={-1} className="text-xl font-bold">{step === 'language' ? t('Set up KanaPanel') : t('Options')}</h2>
      {step === 'language' ? (
        <StudyLanguageControl languages={languages} language={studyLanguage} onChange={setStudyLanguage} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <DisplaySizeControls appearance={preview.appearance}
            onChange={next => changePreview({ ...preview, appearance: next })} />
          <ThemeControl theme={preview.theme} onChange={next => changePreview({ ...preview, theme: next })} />
          <AccentControl accent={preview.appearance.accent}
            onChange={accent => changePreview({ ...preview, appearance: { ...preview.appearance, accent } })} />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {step === 'display' && <Button type="button" onPress={() => setStep('language')}>{t('Previous page')}</Button>}
        {step === 'language'
          ? <Button variant="primary" type="button" onPress={() => setStep('display')}>{t('Next')}</Button>
          : <Button variant="primary" type="button" onPress={() => onFinish(preview, studyLanguage)}>{t('Done')}</Button>}
        <Button type="button" data-testid="skip-setup" onPress={onSkip}>{t('Skip')}</Button>
      </div>
    </section>
  );
}
