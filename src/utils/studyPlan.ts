import { msg } from '../i18n/messages';
import { readScopedStorage, type StorageLike } from './profileStorage';
import { boundedAppearanceValue } from './appearanceModel';

export const STUDY_PLAN_KEY = 'kanapanel.study_plan.v1';
export const STUDY_LEVELS = [
  { id: 'beginner', label: msg('Beginner') },
  { id: 'intermediate', label: msg('Intermediate') },
  { id: 'advanced', label: msg('Advanced') },
] as const;
export const STUDY_GOALS = [
  { id: 'enjoy', label: msg('Read for fun') },
  { id: 'vocabulary', label: msg('Build vocabulary') },
  { id: 'habit', label: msg('Build a reading habit') },
] as const;

export interface StudyPlan {
  level: typeof STUDY_LEVELS[number]['id'] | '';
  goal: typeof STUDY_GOALS[number]['id'] | '';
  minutes: number;
}

export function sanitizeStudyPlan(raw: unknown): StudyPlan {
  const saved = raw && typeof raw === 'object' ? raw as Partial<StudyPlan> : {};
  return {
    level: STUDY_LEVELS.find(({ id }) => id === saved.level)?.id ?? '',
    goal: STUDY_GOALS.find(({ id }) => id === saved.goal)?.id ?? '',
    minutes: boundedAppearanceValue(saved.minutes, 0, 120, 0),
  };
}

export function loadStudyPlan(storage: StorageLike, profileId: string): StudyPlan {
  try {
    return sanitizeStudyPlan(JSON.parse(readScopedStorage(storage, STUDY_PLAN_KEY, profileId) ?? 'null'));
  } catch {
    return sanitizeStudyPlan(null);
  }
}
