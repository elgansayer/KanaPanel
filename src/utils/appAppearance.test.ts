import assert from 'node:assert/strict';
import test from 'node:test';
import { APPEARANCE_KEY, DEFAULT_APPEARANCE, SETUP_KEY, STUDY_LANGUAGE_KEY, loadAppearance, loadStudyLanguage, needsSetup } from './appAppearance';
import { scopedStorageKey } from './profileStorage';
import { SETTINGS_STORAGE_KEY } from './readerState';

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
    accent: 'purple', density: 'large', menuScale: 135,
  });
  assert.deepEqual(loadAppearance(storage({ [APPEARANCE_KEY]: '{"accent":1,"density":"giant","menuScale":50}' })), DEFAULT_APPEARANCE);
});

test('study language stays separate for each local profile', () => {
  const device = storage({ [scopedStorageKey(STUDY_LANGUAGE_KEY, 'guest')]: 'zh-Hant' });
  assert.equal(loadStudyLanguage(device, 'guest'), 'zh-Hant');
  assert.equal(loadStudyLanguage(device, 'alice'), '');
});
