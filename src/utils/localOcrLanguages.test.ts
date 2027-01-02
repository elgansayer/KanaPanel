import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALL_LANGUAGES } from './languages';
import { languageCodes, ocrModelForLanguage } from './localOcrLanguages';

test('every KanaPanel language has a local OCR model', () => {
  for (const code of ALL_LANGUAGES) {
    assert.ok(languageCodes[code], `${code} has no OCR model`);
    assert.ok(ocrModelForLanguage(code), `${code} has no resolved OCR model`);
  }
  assert.equal(ocrModelForLanguage('ja'), 'jpn');
  assert.equal(ocrModelForLanguage('th'), 'tha');
  assert.equal(ocrModelForLanguage('ar'), 'ara');
  assert.equal(ocrModelForLanguage('zh-Hant'), 'chi_tra');
  assert.equal(ocrModelForLanguage('en'), 'eng');
});

test('languages without a direct Tesseract model fall back by script', () => {
  assert.equal(ocrModelForLanguage('ab'), 'rus');
  assert.equal(ocrModelForLanguage('aa'), 'eng');
});
