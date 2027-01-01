import assert from 'node:assert/strict';
import test from 'node:test';
import { APPEARANCE_KEY, DEFAULT_APPEARANCE, SETUP_KEY, STUDY_LANGUAGE_KEY, loadAppearance, loadStudyLanguage, needsSetup } from './appAppearance';
import { scopedStorageKey } from './profileStorage';
import { SETTINGS_STORAGE_KEY } from './readerState';
import { accessibleAccent, accentForeground, contrastRatio, appearancePreset, applyPreset } from './appearanceModel';
import { exportAppearance, importAppearance } from './portableAppearance';
import { STUDY_PLAN_KEY, loadStudyPlan, sanitizeStudyPlan } from './studyPlan';

function storage(entries: Record<string, string> = {}) {
  const values = new Map(Object.entries(entries));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

test('setup remains available after interruption and skips existing installs or a completed setup', () => {
  const device = storage();
  assert.equal(needsSetup(device, 'guest'), true);
  device.setItem(scopedStorageKey(SETTINGS_STORAGE_KEY, 'guest'), '{}');
  assert.equal(needsSetup(device, 'guest'), false);
  device.setItem(SETUP_KEY, 'pending');
  assert.equal(needsSetup(device, 'guest'), true);
  device.setItem(SETUP_KEY, 'done');
  assert.equal(needsSetup(device, 'guest'), false);
  assert.equal(needsSetup(storage({ [SETTINGS_STORAGE_KEY]: '{}' }), 'guest'), false);
});

test('appearance defaults to standard at the device text size and preserves explicit sizes', () => {
  assert.equal(DEFAULT_APPEARANCE.density, 'standard');
  assert.equal(DEFAULT_APPEARANCE.menuScale, 100);
  assert.equal(loadAppearance(storage({ [APPEARANCE_KEY]: '{"density":"compact"}' })).density, 'compact');
  assert.deepEqual(loadAppearance(storage()), DEFAULT_APPEARANCE);
  assert.deepEqual(loadAppearance(storage({ [APPEARANCE_KEY]: 'malformed' })), DEFAULT_APPEARANCE);
  assert.deepEqual(loadAppearance(storage({ [APPEARANCE_KEY]: '{"accent":"purple","density":"large","menuScale":135}' })), {
    ...DEFAULT_APPEARANCE, accent: 'purple', density: 'large', menuScale: 135,
  });
  assert.equal(loadAppearance(storage({ [APPEARANCE_KEY]: '{"textScale":135}' })).menuScale, 135);
  assert.deepEqual(loadAppearance(storage({ [APPEARANCE_KEY]: '{"accent":1,"density":"giant","menuScale":50}' })), DEFAULT_APPEARANCE);
});

test('study language stays separate for each local profile', () => {
  const device = storage({ [scopedStorageKey(STUDY_LANGUAGE_KEY, 'guest')]: 'zh-Hant' });
  assert.equal(loadStudyLanguage(device, 'guest'), 'zh-Hant');
  assert.equal(loadStudyLanguage(device, 'alice'), '');
});

test('presets write only appearance sizes and custom changes do not couple text scales', () => {
  const existing = { ...DEFAULT_APPEARANCE, accent: 'green' as const, theme: 'ocean' as const };
  const easy = applyPreset(existing, 'easy-reading');
  assert.equal(appearancePreset(easy), 'easy-reading');
  assert.equal(easy.accent, 'green');
  assert.equal(easy.theme, 'ocean');
  const edited = { ...easy, studyScale: 234 };
  assert.equal(appearancePreset(edited), 'custom');
  assert.equal(edited.menuScale, easy.menuScale);
  assert.equal(edited.translationScale, easy.translationScale);
  assert.equal(edited.furiganaScale, easy.furiganaScale);
  assert.deepEqual(applyPreset(edited, 'comfortable'), existing);
  assert.equal(accentForeground('#000000'), '#ffffff');
  assert.equal(accentForeground('#ffffff'), '#000000');
});

const portable = {
  format: 'language-apps-appearance', version: 1, theme: 'ocean', accent: '#2563EB',
  density: 'standard', uiScale: 100, menuScale: 115, studyScale: 125, translationScale: 110,
  furiganaScale: 90, lineSpacing: 'normal', cardSpacing: 'tight', icons: 'small',
};

test('the shared appearance fixture round-trips and partial imports retain local choices', () => {
  const initial = { ...DEFAULT_APPEARANCE, tabletSplit: true };
  const result = importAppearance(JSON.stringify(portable), initial);
  assert.ok(result);
  assert.equal(result.tabletSplit, true);
  assert.deepEqual(JSON.parse(exportAppearance(result, 'dark-hc')), portable);
  assert.deepEqual(importAppearance(JSON.stringify({ format: portable.format, version: 1, studyScale: 200 }), result),
    { ...result, studyScale: 200 });
  assert.equal(importAppearance(JSON.stringify({ format: portable.format, version: 1, other: 'ignored' }), initial), null);
  for (const invalid of [{ version: 2 }, { studyScale: 251 }, { menuScale: 100.5 }, { accent: 'red' }, { lineSpacing: null }, { theme: 'unknown' }, { icons: [] }]) {
    assert.equal(importAppearance(JSON.stringify({ ...portable, ...invalid }), initial), null);
  }
});

test('optional study plans validate and stay within the current profile', () => {
  const plan = { level: 'beginner', goal: 'habit', minutes: 15 };
  const device = storage({ [scopedStorageKey(STUDY_PLAN_KEY, 'guest')]: JSON.stringify(plan) });
  assert.deepEqual(loadStudyPlan(device, 'guest'), plan);
  assert.deepEqual(loadStudyPlan(device, 'alice'), { level: '', goal: '', minutes: 0 });
  assert.deepEqual(sanitizeStudyPlan({ ...plan, minutes: -1 }), { ...plan, minutes: 0 });
});

test('custom accents keep visible text and indicators on light and dark surfaces', () => {
  for (const [selected, surfaces] of [
    ['#ffffff', ['#fff', '#f4f4f5', '#e4e4e7']],
    ['#000000', ['#000', '#080808', '#171717']],
  ] as const) {
    const accent = accessibleAccent(selected, surfaces);
    assert.notEqual(accent, selected);
    for (const surface of surfaces) assert.ok(contrastRatio(accent, surface) >= 4.5);
    assert.ok(contrastRatio(accent, accentForeground(accent)) >= 4.5);
  }
});
