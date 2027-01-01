import assert from 'node:assert/strict';
import { test } from 'node:test';
import { identifiersFromLines, numberField, publicationDate, valuesFromLines } from './identificationEdits';
import { duplicateReviewEntries } from './importQueue';
import { findComicDuplicates } from './identificationLibrary';

test('reads Unicode lists and bounds identifiers without interpreting their contents', () => {
  assert.deepEqual(valuesFromLines(' 달\nقمر \n \n 달\n Étoile \r\n'), ['달', 'قمر', 'Étoile']);
  assert.equal(valuesFromLines(' \n \n'), undefined);
  assert.deepEqual(identifiersFromLines('wikidata: Q123\nunsafe key: a\nISRC: TEST\n'),
    { wikidata: 'Q123', ISRC: 'TEST' });
});

test('validates numeric and incomplete publication dates including local digits', () => {
  assert.equal(numberField('١١٢', 1, 100000), 112);
  assert.equal(numberField('0', 1, 100000), undefined);
  assert.equal(numberField('12.5', 1, 100000), undefined);
  assert.equal(publicationDate('٢٠٢٤-٠٢-٢٩'), '2024-02-29');
  assert.equal(publicationDate('2023-02-29'), undefined);
  assert.equal(publicationDate('2024-07'), '2024-07');
  assert.equal(publicationDate('2024'), '2024');
});

test('detects duplicates against earlier selected items without a library write', () => {
  const same = { metadata: { title: 'Rain' }, fingerprint: 'same' };
  const item = { id: 5, details: same };
  const entries = duplicateReviewEntries(item, [
    item,
    { id: 1, selected: true, state: 'ready', details: same },
    { id: 2, selected: false, state: 'ready', details: same },
    { id: 3, selected: true, state: 'skipped', details: same },
    { id: 4, selected: true, state: 'failed', details: same },
    { id: 6, selected: true, state: 'ready', details: same },
  ], [{ id: 'saved', metadata: { title: 'Other' } }]);
  assert.deepEqual(entries.map(({ id }) => id), ['saved', 'queue:1']);
  assert.deepEqual(findComicDuplicates(same, entries).map(({ exact, entry }) => [exact, entry.id]), [[true, 'queue:1']]);
});
