import assert from 'node:assert/strict';
import test from 'node:test';
import type { SeriesEntry } from '../types/reader';
import { changeEditionPreference, forReplacementEdition, groupComicEditions } from './comicEditions';
import { cleanIdentification, decodeIdentification, encodeIdentification, mergeStoredIdentification, withIdentification } from './libraryIdentification';

function comic(slug: string): SeriesEntry {
  return {
    series_slug: slug, english_title: 'River Cats', series_title: 'River Cats', series_title_kana: 'River Cats',
    original_author: 'Reader corrected artist', cover_image_url: '', source_site: 'upload', start_url: '',
    manifest_url: `/data/uploads/${slug}/manifest.json`, chapter_count: 1, source_type: 'uploaded',
    identification: {
      metadata: { series: 'My series name' }, manual: ['series'], fingerprint: 'kp-file:original-content-000',
    },
  };
}

test('replacement uses distinct filenames and preserves manually approved metadata', () => {
  const old = comic('older');
  const preference = forReplacementEdition(old, {
    metadata: { title: 'Other title', author: 'Other artist', series: 'Wrong series name' },
    fingerprint: 'kp-file:alternate-content-1',
  }, 50);
  assert.equal(preference.metadata.title, 'River Cats');
  assert.equal(preference.metadata.author, 'Reader corrected artist');
  assert.equal(preference.metadata.series, 'My series name');
  assert.equal(preference.fingerprint, 'kp-file:alternate-content-1');
  assert.deepEqual(decodeIdentification(encodeIdentification(preference)), cleanIdentification(preference));
  assert.equal(old.identification?.fingerprint, 'kp-file:original-content-000');
  assert.equal(old.manifest_url, '/data/uploads/older/manifest.json');
});

test('preferred layout survives private sync and an undo keeps both independently addressable', () => {
  const old = comic('older');
  const replacement = forReplacementEdition(old, { metadata: { pageCount: 42 }, fingerprint: 'kp-file:replacement-abcdef' }, 50);
  const newer = withIdentification(comic('newer'), decodeIdentification(encodeIdentification(replacement)));
  const next = groupComicEditions([old, newer]);
  assert.deepEqual([...next.archived], ['older']);
  assert.equal(next.groups[0].active.series_slug, 'newer');
  assert.equal(next.groups[0].earlier[0], old);

  const undo = changeEditionPreference(newer.identification, false);
  const restored = withIdentification(newer, mergeStoredIdentification(undo, replacement));
  assert.equal(restored.manifest_url, newer.manifest_url);
  const prior = groupComicEditions([restored, old]);
  assert.deepEqual([...prior.archived], ['newer']);
  assert.equal(prior.groups[0].active, old);
  assert.equal(prior.groups[0].earlier[0].series_slug, 'newer');
});

test('concurrent replacements, out-of-order chains, and malformed links keep the earlier comics available', () => {
  const base = comic('base');
  const first = withIdentification(comic('first'), forReplacementEdition(base, { metadata: {} }, 100));
  const other = withIdentification(comic('other'), forReplacementEdition(base, { metadata: {} }, 101));
  const newest = withIdentification(comic('newest'), forReplacementEdition(first, { metadata: {} }, 102));
  const group = groupComicEditions([newest, first, base, other]).groups[0];
  assert.equal(group.active.series_slug, 'newest');
  assert.deepEqual(group.earlier.map((copy) => copy.series_slug).sort(), ['base', 'first', 'other']);
  const revived = withIdentification(first, changeEditionPreference(first.identification, true));
  assert.equal(groupComicEditions([newest, revived, base, other]).groups[0].active.series_slug, 'first');

  const broken = withIdentification(first, { metadata: {}, editionPreference: { previousSlug: 'unknown', preferred: true, updatedAt: 100 } });
  assert.equal(groupComicEditions([broken, base]).archived.size, 0);
  const cyclicA = withIdentification(base, { metadata: {}, editionPreference: { previousSlug: 'first', preferred: true, updatedAt: 1 } });
  assert.equal(groupComicEditions([cyclicA, first]).archived.size, 0);
});
