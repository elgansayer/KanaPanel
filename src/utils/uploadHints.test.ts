import test from 'node:test';
import assert from 'node:assert/strict';
import { uploadHints, comicTags, cleanTags, languageTag, tagLabel, uploadLanguageTags, autoUploadTags } from './comicTags.ts';
import { backgroundUploadHints } from './uploadTagging.ts';

test('derive topics from titles or repeated lines, and prefer explicit fixes', () => {
  const hints = uploadHints('School', [{ dialogues: [{ original_jp: '猫です' }, { original_jp: 'ねこ' }] }]);
  assert.equal(hints.language, 'ja');
  assert.deepEqual(hints.tags, ['school', 'cats', 'animals']);
  assert.deepEqual(comicTags({ tag_suggestions: hints.tags }), hints.tags);
  assert.deepEqual(comicTags({ tags: [], tag_suggestions: hints.tags }), []);
});

test('language votes use OCR codes and abstain on ties or empty pages', () => {
  assert.equal(uploadHints('', []).language, undefined);
  assert.equal(uploadHints('', [{ dialogues: [{ lang: 'fr' }, { lang: 'es' }] }]).language, undefined);
  assert.equal(uploadHints('', [{ dialogues: [{ lang: 'fr', original_jp: 'は' }] }]).language, 'fr');
  assert.equal(uploadHints('', [{ dialogues: [{ original_jp: 'What are you doing?' }] }]).language, 'en');
});

test('language tags accept canonical languages, display their names, and ignore unknown languages', () => {
  assert.equal(languageTag('zh_TW'), 'language:zh-Hant');
  assert.deepEqual(cleanTags(['language:zh-Hant', 'language:und', 'language:bad value', 'cats']), ['language:zh-Hant', 'cats']);
  assert.match(tagLabel('language:th'), /Thai/);
  assert.deepEqual(uploadLanguageTags('fr'), ['language:fr']);
  assert.deepEqual(uploadLanguageTags('und'), []);
  assert.deepEqual(autoUploadTags(['school'], ['cats', 'language:fr'], 'fr'), ['school', 'cats', 'language:fr']);
  assert.deepEqual(autoUploadTags([], ['food'], 'und'), ['food']);
});

test('background tagging defers work and sends only imported dialogue to the worker', async (t) => {
  type TagRequest = { title: string; dialogues: { original_jp?: string; lang?: string }[] };
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
  let request: TagRequest | undefined;
  let terminated = false;
  class TagWorker {
    onmessage?: (event: { data: ReturnType<typeof uploadHints> }) => void;
    postMessage(message: TagRequest) {
      request = message;
      queueMicrotask(() => this.onmessage?.({ data: uploadHints(message.title, [message]) }));
    }
    terminate() { terminated = true; }
  }

  Object.defineProperty(globalThis, 'Worker', { configurable: true, value: TagWorker });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'Worker', descriptor);
    else Reflect.deleteProperty(globalThis, 'Worker');
  });

  const chapters = [
    { panels: [{ image_url: 'page1.webp', dialogues: [{ original_jp: 'receta', lang: 'es', tokens: ['receta'] }] }] },
    { panels: [{ image_url: 'page2.webp', dialogues: [{ original_jp: 'receta', lang: 'es' }] }, { dialogues: [] }] },
  ];
  const tags = backgroundUploadHints('A day out', chapters);
  assert.equal(request, undefined);
  assert.deepEqual(await tags, { language: 'es', tags: ['food'] });
  assert.deepEqual(request, { title: 'A day out', dialogues: [
    { original_jp: 'receta', lang: 'es' }, { original_jp: 'receta', lang: 'es' },
  ] });
  assert.equal(terminated, true);
});

test('background tagging handles an imported comic without dialogue', async () => {
  assert.deepEqual(await backgroundUploadHints('School', [{ panels: [{ dialogues: [] }] }]), {
    language: undefined,
    tags: ['school'],
  });
});

test('a stalled tagging worker falls back without holding up the save indefinitely', async (t) => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
  let terminated = false;
  class StalledWorker {
    postMessage() {}
    terminate() { terminated = true; }
  }
  Object.defineProperty(globalThis, 'Worker', { configurable: true, value: StalledWorker });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'Worker', descriptor);
    else Reflect.deleteProperty(globalThis, 'Worker');
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });

  const tags = backgroundUploadHints('School', [{ panels: [{ dialogues: [{ original_jp: 'hola', lang: 'es' }] }] }]);
  t.mock.timers.tick(1);
  assert.equal(terminated, false);
  t.mock.timers.tick(5_000);
  assert.deepEqual(await tags, { language: undefined, tags: ['school'] });
  assert.equal(terminated, true);
});
