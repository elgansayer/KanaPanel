import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildAdminComics, buildAdminLinkComics } from './adminComics.ts';
import type { PublicListing } from './communityListings.ts';
import type { StoredUpload } from './uploadStore.ts';

const upload = (seriesKey: string, manifest: StoredUpload['manifest']): StoredUpload => ({
  location: { userKey: 'user', seriesKey },
  uploader: 'reader@example.com',
  manifest,
  changedAt: 5,
});
const listing = (seriesId: string, manifestUrl: string): PublicListing => ({
  seriesId, manifestUrl, ownerId: 'uid', uploaderName: 'Reader', title: seriesId, author: 'Author', sourceUrl: '', coverUrl: '',
});
const urlOf = ({ location }: StoredUpload) => `/data/uploads/${location.userKey}/${location.seriesKey}`;

test('administrators see private, shared and unfinished uploads, and shared comics without files', () => {
  const comics = buildAdminComics(
    [
      upload('one', { series_title: 'One', chapters: [{ title: 'Chapter 1', panel_count: 3, data_url: '/data/x.json' }] }),
      upload('one-more', { series_title: 'One more', chapters: [] }),
      upload('broken', null),
    ],
    [listing('shared-one', '/data/uploads/user/one/manifest.json'), listing('elsewhere', '/data/processed/x/manifest.json')],
    urlOf
  );
  assert.deepEqual(
    comics.map((comic) => [comic.id, comic.title, comic.author, comic.listings.map((l) => l.seriesId)]),
    [
      ['', 'elsewhere', 'Author', ['elsewhere']],
      ['user/one', 'One', 'Author', ['shared-one']],
      ['user/one-more', 'One more', '', []],
      ['user/broken', '', '', []],
    ]
  );
  assert.deepEqual(comics[1].chapters, [{ title: 'Chapter 1', panels: 3, dataUrl: '/data/x.json' }]);
  assert.equal(comics[1].uploader, 'reader@example.com');
});

test('comics from links are listed with the newest first, also damaged ones', () => {
  const comics = buildAdminLinkComics([
    { series_title: 'Old', generated_at: '2026-01-01', chapters: [{}], source_url: 'https://example.com/1' },
    { series_slug: 'no-title', generated_at: 'never', chapters: 'damaged' },
    { english_title: 'New', series_title: '新', generated_at: '2026-02-01', chapters: [{}, {}] },
  ]);
  assert.deepEqual(comics.map(({ title, chapters }) => [title, chapters]), [['New', 2], ['Old', 1], ['no-title', 0]]);
});
