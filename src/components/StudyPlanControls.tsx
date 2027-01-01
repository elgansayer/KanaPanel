import { t } from '../i18n/messages';
import { Select, TextField } from '../ui/components';
import { STUDY_GOALS, STUDY_LEVELS, type StudyPlan } from '../utils/studyPlan';

export function StudyPlanControls({ plan, onChange }: { plan: StudyPlan; onChange: (plan: StudyPlan) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Select label={t('Level')} value={plan.level} data-testid="study-level"
        onChange={event => onChange({ ...plan, level: STUDY_LEVELS.find(({ id }) => id === event.currentTarget.value)?.id ?? '' })}>
        <option value="">{t('Optional')}</option>
        {STUDY_LEVELS.map(({ id, label }) => <option key={id} value={id}>{t(label)}</option>)}
      </Select>
      <Select label={t('Learning goal')} value={plan.goal} data-testid="study-goal"
        onChange={event => onChange({ ...plan, goal: STUDY_GOALS.find(({ id }) => id === event.currentTarget.value)?.id ?? '' })}>
        <option value="">{t('Optional')}</option>
        {STUDY_GOALS.map(({ id, label }) => <option key={id} value={id}>{t(label)}</option>)}
      </Select>
      <TextField label={t('Minutes per day')} type="number" min="0" max="120" step="1" value={plan.minutes || ''} data-testid="study-minutes"
        placeholder={t('Optional')} onChange={event => {
          const minutes = Number(event.currentTarget.value);
          if (Number.isInteger(minutes) && minutes >= 0 && minutes <= 120) onChange({ ...plan, minutes });
        }} />
    </div>
  );
}
