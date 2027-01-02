import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localLinesToDialogues, localPageReading, localReadingDirection, localReadingNeedsAi, ServerLocalOcr, type ServerLocalLine } from '../server/localOcr';

const line = (text: string, bbox: ServerLocalLine['bbox'], confidence = 80): ServerLocalLine =>
  ({ text, bbox, confidence });

test('server local OCR skips worker creation for empty pages and can be closed safely', async () => {
  const ocr = new ServerLocalOcr('en');
  assert.deepEqual(await ocr.recognize([]), new Map());
  await ocr.close();
  await ocr.close();
});

test('local lines become dialogues in horizontal, right-to-left and vertical reading order', () => {
  const lines = [
    line('bottom-left', [600, 100, 700, 400], 92),
    line('top-left', [100, 100, 200, 400], 88),
    line('top-right', [100, 600, 200, 900], 95),
    line('bottom-right', [600, 600, 700, 900], 70),
  ];
  const horizontal = localLinesToDialogues(lines, 'en', 'horizontal');
  assert.deepEqual(horizontal.map((entry) => entry.original_jp), ['top-left', 'top-right', 'bottom-left', 'bottom-right']);
  assert.deepEqual(horizontal.map((entry) => entry.speaker_id), ['ocr_1', 'ocr_2', 'ocr_3', 'ocr_4']);
  assert.equal(horizontal[0].lang, 'en');
  assert.deepEqual(horizontal[0].bbox, [100, 100, 200, 400]);
  assert.equal(horizontal.some((entry) => entry.vertical), false);

  const rtl = localLinesToDialogues(lines, 'ar', 'rtl');
  assert.deepEqual(rtl.map((entry) => entry.original_jp), ['top-right', 'top-left', 'bottom-right', 'bottom-left']);

  const vertical = localLinesToDialogues(lines, 'ja', 'vertical');
  assert.deepEqual(vertical.map((entry) => entry.original_jp), ['top-right', 'bottom-right', 'top-left', 'bottom-left']);
  assert.equal(vertical.every((entry) => entry.vertical === true), true);
  assert.equal(vertical.every((entry) => entry.lang === 'ja'), true);
});

test('local lines keep caller order for ties and return no dialogues for an empty page', () => {
  const samePosition = [
    line('first', [100, 100, 200, 200], 90),
    line('second', [100, 100, 200, 200], 80),
  ];
  assert.deepEqual(localLinesToDialogues(samePosition, 'th', 'horizontal').map((entry) => entry.original_jp), ['first', 'second']);
  assert.deepEqual(localLinesToDialogues([], 'th', 'horizontal'), []);
});

test('a page needs AI when local OCR is missing, empty or below the confidence floor', () => {
  assert.equal(localReadingNeedsAi(undefined), true);
  assert.equal(localReadingNeedsAi([]), true);
  assert.equal(localReadingNeedsAi([line('cat', [100, 100, 200, 200], 64)]), true);
  assert.equal(localReadingNeedsAi([line('cat', [100, 100, 200, 200], 65)]), false);
  assert.equal(localReadingNeedsAi([line('cat', [100, 100, 200, 200], 95), line('dog', [300, 100, 400, 400], 64)]), true);
  assert.equal(localReadingNeedsAi([line('cat', [100, 100, 200, 200], 80)], 60), false);
});

test('a confident local reading becomes a page reading with matching direction and no AI panel boxes', () => {
  const lines = [line('猫', [100, 600, 300, 800], 90), line('犬', [400, 600, 600, 800], 90)];
  assert.equal(localReadingDirection('ja', 'vertical'), 'rtl');
  assert.equal(localReadingDirection('ja', 'horizontal'), 'ltr');
  assert.equal(localReadingDirection('ar', 'horizontal'), 'rtl');
  assert.equal(localReadingDirection('th', 'horizontal'), 'ltr');
  const reading = localPageReading(lines, 'ja', 'vertical');
  assert.deepEqual(reading.panelBoxes, []);
  assert.equal(reading.direction, 'rtl');
  assert.deepEqual(reading.dialogues.map((dialogue) => dialogue.original_jp), ['猫', '犬']);
  assert.equal(reading.dialogues.every((dialogue) => dialogue.vertical === true), true);
});
