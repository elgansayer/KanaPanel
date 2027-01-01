import assert from 'node:assert/strict';
import test from 'node:test';
import { canAutoTranslatePrivateOcr } from './privateComicTranslation';

test('private local OCR chapters auto-translate only through the selected device translator', () => {
  assert.equal(canAutoTranslatePrivateOcr('device'), true);
  assert.equal(canAutoTranslatePrivateOcr('kanapanel'), false);
  assert.equal(canAutoTranslatePrivateOcr('own'), false);
  assert.equal(canAutoTranslatePrivateOcr('local'), false);
});
