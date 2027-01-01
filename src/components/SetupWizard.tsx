import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { t } from '../i18n/messages';
import type { ThemeId } from '../types/reader';
import { Button } from '../ui/components';
import type { AppAppearance } from '../utils/appAppearance';
import { AccentControl, AppearancePresets, DisplaySizeControls, StudyLanguageControl, ThemeControl } from './AppAppearanceControls';
import { StudyPlanControls } from './StudyPlanControls';
import type { StudyPlan } from '../utils/studyPlan';

export interface SetupPreview {
  appearance: AppAppearance;
  theme: ThemeId;
}

export function SetupWizard({ appearance, theme, language, languages, plan, onPreview, onFinish, onSkip }: SetupPreview & {
  language: string;
  languages: readonly string[];
  plan: StudyPlan;
  onPreview: (preview: SetupPreview | null) => void;
  onFinish: (preview: SetupPreview, language: string, plan: StudyPlan) => void;
  onSkip: () => void;
}) {
  const [step, setStep] = useState<'language' | 'display'>('language');
  const [studyLanguage, setStudyLanguage] = useState(language);
  const [studyPlan, setStudyPlan] = useState(plan);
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
        <>
          <StudyLanguageControl languages={languages} language={studyLanguage} onChange={setStudyLanguage} />
          <details className="space-y-2" data-testid="setup-study-plan">
            <summary className="min-h-12 cursor-pointer py-3 font-bold">{t('Learning goals')}</summary>
            <StudyPlanControls plan={studyPlan} onChange={setStudyPlan} />
          </details>
        </>
      ) : (
        <>
          <AppearancePresets appearance={preview.appearance}
            onChange={next => changePreview({ ...preview, appearance: next })} />
          <div className="grid gap-3 sm:grid-cols-2">
            <DisplaySizeControls appearance={preview.appearance}
              onChange={next => changePreview({ ...preview, appearance: next })} />
            <ThemeControl theme={preview.theme} appearance={preview.appearance}
              onChange={(appearance, theme) => changePreview({ appearance, theme })} />
            <AccentControl appearance={preview.appearance}
              onChange={appearance => changePreview({ ...preview, appearance })} />
          </div>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        {step === 'display' && <Button type="button" onPress={() => setStep('language')}>{t('Previous page')}</Button>}
        {step === 'language'
          ? <Button variant="primary" type="button" onPress={() => setStep('display')}>{t('Next')}</Button>
          : <Button variant="primary" type="button" onPress={() => onFinish(preview, studyLanguage, studyPlan)}>{t('Done')}</Button>}
        <Button type="button" data-testid="skip-setup" onPress={onSkip}>{t('Skip')}</Button>
      </div>
    </section>
  );
}
