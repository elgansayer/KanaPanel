import assert from 'node:assert/strict';
import { test } from 'node:test';
import { splitComicSelection } from './importQueue';
import { conversionFiles, isUnprocessedImport } from './prepareComicImport';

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


test('unprocessed media needs processing while processed archives, Mokuro and processed folders do not', () => {
  const archive = { kind: 'archive' as const, name: 'book.cbz', files: [new File(['zip'], 'book.cbz')] };
  assert.equal(isUnprocessedImport(archive), true);
  assert.equal(isUnprocessedImport({ ...archive, processedArchive: true }), false);
  assert.equal(isUnprocessedImport({ ...archive, files: [new File(['mokuro'], 'book.mokuro')] }), false);

  const pdf = { kind: 'pdf' as const, name: 'book.pdf', files: [new File(['pdf'], 'book.pdf')] };
  assert.equal(isUnprocessedImport(pdf), true);
  const pages = { kind: 'pages' as const, name: 'pages', files: [new File(['img'], '1.png')] };
  assert.equal(isUnprocessedImport(pages), true);
  assert.equal(isUnprocessedImport({ ...pages, files: [...pages.files, new File(['{}'], 'book.mokuro')] }), false);
  assert.equal(isUnprocessedImport({ kind: 'processed' as const, name: 'processed', files: [] }), false);
});
