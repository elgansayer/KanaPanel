import assert from 'node:assert/strict';
import test from 'node:test';
import { readingGuide, type GallerySampleChapter } from './readingGuide';

const panel = (over: Partial<GallerySampleChapter['panels'][number]> = {}): GallerySampleChapter['panels'][number] => ({
  alt: 'A cat in the rain.',
  image_url: '/gallery/rain/panel_1.webp',
  dialogues: [{ original_jp: '雨だ。', translation_en: 'It is raining.' }],
  ...over,
});

test('a chapter without panels has no reading guide', () => {
  assert.equal(readingGuide(null, 'en'), null);
  assert.equal(readingGuide({ panels: [] }, 'en'), null);
});

test('the first dialogue with text is chosen and textless ones are skipped', () => {
  const chapter: GallerySampleChapter = {
    panels: [
      panel({
        dialogues: [
          {},
          { translations: {} },
          { speaker_id: 'Cat', original_jp: 'こんにちは。', translation_en: 'Hello.' },
        ],
      }),
    ],
  };
  const guide = readingGuide(chapter, 'en');
  assert.ok(guide);
  assert.equal(guide.panel, chapter.panels[0]);
  assert.equal(guide.speakerId, 'Cat');
  assert.equal(guide.sourceText, 'こんにちは。');
  assert.equal(guide.translation, 'Hello.');
});

test('the reader language translation wins over English and sets its language', () => {
  const chapter: GallerySampleChapter = {
    panels: [
      panel({
        dialogues: [
          {
            original_jp: '雨だ。',
            translation_en: 'It is raining.',
            translations: { fr: 'Il pleut.', th: 'ฝนตก' },
          },
        ],
      }),
    ],
  };
  const thai = readingGuide(chapter, 'th');
  assert.ok(thai);
  assert.equal(thai.translation, 'ฝนตก');
  assert.equal(thai.translationLanguage, 'th');
  const french = readingGuide(chapter, 'fr');
  assert.equal(french?.translation, 'Il pleut.');
  assert.equal(french?.translationLanguage, 'fr');
  const unknown = readingGuide(chapter, 'de');
  assert.equal(unknown?.translation, 'It is raining.');
  assert.equal(unknown?.translationLanguage, 'en');
});

test('reading aids are reported when spaced kana or romaji exist', () => {
  const withKana = readingGuide(
    { panels: [panel({ dialogues: [{ original_jp: '雨だ。', spaced_kana: 'あめ だ。' }] })] },
    'en'
  );
  const withRomaji = readingGuide(
    { panels: [panel({ dialogues: [{ original_jp: '雨だ。', romaji: 'ame da.' }] })] },
    'en'
  );
  const without = readingGuide({ panels: [panel()] }, 'en');
  assert.equal(withKana?.hasAid, true);
  assert.equal(withRomaji?.hasAid, true);
  assert.equal(without?.hasAid, false);
});

test('the reading time estimate rounds panels up in threes and stays at least a minute', () => {
  const five = readingGuide({ panels: [panel(), panel(), panel(), panel(), panel()] }, 'en');
  const one = readingGuide({ panels: [panel()] }, 'en');
  assert.equal(five?.panelCount, 5);
  assert.equal(five?.minutes, 2);
  assert.equal(one?.panelCount, 1);
  assert.equal(one?.minutes, 1);
});
