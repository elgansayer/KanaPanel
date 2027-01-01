import assert from 'node:assert/strict';
import { test } from 'node:test';
import { splitComicSelection } from './importQueue';
import { conversionFiles } from './prepareComicImport';

test('PDF conversion excludes private OPF bytes and preserves the local pairing', () => {
  const pdf = new File(['comic'], 'Book.PDF');
  const opf = new File(['private'], 'Book.opf');
  const [source] = splitComicSelection([opf, pdf]);
  assert.deepEqual(conversionFiles(source), [pdf]);
  assert.deepEqual(source.files, [pdf, opf]);
  assert.deepEqual(conversionFiles({ ...source, files: [opf] }), []);
});

test('page conversion includes only images from a paired folder', () => {
  const page = new File(['page'], '1.jpg');
  const opf = new File(['private'], 'metadata.opf');
  const [source] = splitComicSelection([page, opf]);
  assert.deepEqual(source.files, [page, opf]);
  assert.deepEqual(conversionFiles(source), [page]);
});
