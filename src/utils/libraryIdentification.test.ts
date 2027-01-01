import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import type { SeriesEntry } from '../types/reader';
import {
  cleanIdentification, decodeIdentification, encodeIdentification, identifyExistingDuplicate, librarySeriesItem,
  manualIdentification, mergeStoredIdentification, previewLibraryIdentification, seriesCover, validCoverDataUrl,
} from './libraryIdentification';
import { groupComicSeries } from './identificationLibrary';
import { findComics } from './gallery';

const comic: SeriesEntry = {
  series_slug: 'cat-comic', english_title: 'Cat comic', series_title: 'Cat comic', series_title_kana: 'Cat comic',
  cover_image_url: '/data/uploads/cat/panel1.webp', source_site: 'upload', start_url: '',
  manifest_url: '/data/uploads/cat/manifest.json', chapter_count: 1, source_type: 'uploaded',
  language: 'en', original_author: 'Original artist',
};
const first = 'sha256:' + 'a'.repeat(64);
const second = 'sha256:' + 'b'.repeat(64);

test('account metadata round trips with provenance, numeric chapter text and a separate bounded cover', () => {
  const cover = 'data:image/webp;base64,Y2F0';
  const identification = cleanIdentification({
    metadata: { title: 'แมว', artists: ['ليلى'], volume: '2–4', chapter: '1.5', direction: 'rtl', identifiers: { comicinfo: 'reader-10' }, unrelated: 'ignored' },
    provenance: { title: { source: 'catalogue', confidence: 0.8, provider: 'Wikidata' } },
    manual: ['volume'], fingerprint: first, coverDataUrl: cover,
  });
  const encoded = encodeIdentification(identification);
  assert.ok(encoded);
  assert.equal(encoded.includes('data:image'), false);
  assert.deepEqual(decodeIdentification(encoded, cover), identification);
  assert.equal(decodeIdentification('<not json>'), undefined);
  assert.equal(validCoverDataUrl('data:image/svg+xml;base64,Y2F0'), false);
  assert.equal(validCoverDataUrl('https://example.com/photo.jpg'), false);
  assert.equal(validCoverDataUrl('data:image/webp;base64,' + 'A'.repeat(100_020)), false);
  assert.equal(seriesCover({ ...comic, identification }), cover);
});

test('adding chapters preserves manual values, explicitly cleared fields and all recent fingerprints', () => {
  const initial = { ...comic, identification: { metadata: { series: '別の話', volume: '3', author: 'Editor' }, fingerprint: first } };
  const edited = manualIdentification(initial, { series: '', volume: '2.5', author: '' });
  const merged = mergeStoredIdentification(edited, {
    metadata: { title: 'Cat comic', series: 'Different series', volume: '8', author: 'New suggestion', chapter: '1.5' },
    provenance: { series: { source: 'comicinfo', confidence: 1 }, author: { source: 'epub', confidence: 1 } },
    fingerprint: second,
  });
  assert.equal(merged?.metadata.series, '');
  assert.equal(merged?.metadata.volume, '2.5');
  assert.equal(merged?.metadata.author, '');
  assert.equal(merged?.metadata.chapter, '1.5');
  assert.deepEqual(merged?.fingerprints, [second, first]);
});

test('catalogue enrichment leaves legacy and manual fields intact and applies only available details', () => {
  const legacy = previewLibraryIdentification(comic, { title: 'Other title', author: 'Other creator', originalLanguage: 'zh-Hant', edition: 'New edition' });
  assert.equal(legacy.english_title, 'Cat comic');
  assert.equal(legacy.original_author, 'Original artist');
  assert.equal(legacy.identification?.metadata.originalLanguage, 'zh-Hant');
  assert.equal(legacy.identification?.metadata.edition, 'New edition');
  assert.equal(legacy.identification?.provenance?.edition?.source, 'catalogue');
  assert.equal(legacy.series_slug, comic.series_slug);
  assert.equal(legacy.manifest_url, comic.manifest_url);

  const identified = { ...legacy, identification: manualIdentification(legacy, { edition: '' }) };
  assert.equal(previewLibraryIdentification(identified, { edition: 'Other edition' }), identified);
  const local = { ...comic, identification: { metadata: { title: comic.english_title }, fingerprint: first } };
  const duplicate = identifyExistingDuplicate(local, { metadata: { language: 'ja', chapter: '9' }, fingerprint: second });
  assert.equal(duplicate.language, 'en');
  assert.equal(duplicate.identification?.fingerprint, first);
  assert.equal(duplicate.identification?.metadata.chapter, '9');
});

test('library groups honour existing collections and locate the first unread installment', () => {
  const item = (volume: string, collection?: string): SeriesEntry => ({
    ...comic, series_slug: 'comic-' + volume, english_title: 'قطط النهر ' + volume, collection,
    identification: { metadata: { series: 'قطط النهر', volume, alternativeTitles: ['River Cats'] } },
  });
  const a = librarySeriesItem(item('2'), { seriesSlug: 'comic-2', lastChapterId: 'chapter1', scrollY: 0, readChapters: ['chapter1'] });
  const b = librarySeriesItem(item('10'));
  const c = librarySeriesItem(item('1', 'My arrangement'));
  assert.equal(c.metadata.series, undefined);
  const [group] = groupComicSeries([b, a]);
  assert.deepEqual(group.entries.map((entry) => entry.id), ['comic-2', 'comic-10']);
  assert.equal(group.nextUnread?.id, 'comic-10');
  assert.deepEqual(findComics([a.series, b.series], ['en'], 'Ｒｉｖｅｒ cats'), [a.series, b.series]);
});

test('Firestore reserves private identification fields for private owner series documents', () => {
  const rules = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8');
  const privateRules = rules.match(/function isValidUserSeries\([\s\S]*?(?=\n    \})/)?.[0];
  const communityRules = rules.match(/function isValidCommunitySeries\([\s\S]*?(?=\n    \})/)?.[0];
  assert.ok(privateRules);
  assert.ok(communityRules);
  assert.match(privateRules, /identificationCover\.size\(\) <= 100000/);
  assert.match(privateRules, /identification\.size\(\) <= 16000/);
  assert.doesNotMatch(communityRules, /identification(?:Cover)?/);
  assert.match(rules, /affectedKeys\(\)\.hasOnly\(\[[^\]]*'identification', 'identificationCover'/);
});
