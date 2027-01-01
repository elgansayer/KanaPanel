import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editImportMetadata, splitComicSelection } from './importQueue';

function fixture(path: string) {
  const file = new File(['fixture'], path.split('/').pop()!);
  Object.defineProperty(file, 'webkitRelativePath', { value: path.includes('/') ? path : '' });
  return file;
}

test('documents and image folders form separate comics in one selection', () => {
  const imports = splitComicSelection([
    fixture('Library/First/10.jpg'),
    fixture('Library/First/2.jpg'),
    fixture('Library/Second/2.jpg'),
    fixture('Library/Third.pdf'),
    fixture('Library/Fourth.epub'),
    fixture('Library/ignored.txt'),
    fixture('Library/.hidden/a.png'),
  ]);
  assert.deepEqual(imports.map(({ kind, name, files }) => [kind, name, files.map((file) => file.name)]), [
    ['pages', 'First', ['2.jpg', '10.jpg']],
    ['pages', 'Second', ['2.jpg']],
    ['pdf', 'Third.pdf', ['Third.pdf']],
    ['archive', 'Fourth.epub', ['Fourth.epub']],
    ['unsupported', 'ignored.txt', ['ignored.txt']],
  ]);
});

test('keeps processed chapters together and pairs Mokuro by unambiguous sibling name', () => {
  const imports = splitComicSelection([
    fixture('Library/Foo/manifest.json'),
    fixture('Library/Foo/chapter_0001/data.json'),
    fixture('Library/Foo/chapter_0001/page.png'),
    fixture('Library/Foo/chapter_0002/data.json'),
    fixture('Library/Foo/chapter_0002/page.png'),
    fixture('Library/Bar.CBZ'),
    fixture('Library/Ｂａｒ.mokuro'),
    fixture('Library/Raw/ComicInfo.xml'),
    fixture('Library/Raw/page.png'),
  ]);
  assert.deepEqual(imports.map((item) => [item.name, item.kind, item.files.length]), [
    ['Foo', 'processed', 5], ['Bar.CBZ', 'archive', 2], ['Raw', 'pages', 2],
  ]);
});

test('editing and clearing a suggestion protect the field as a manual choice', () => {
  let details = editImportMetadata({ metadata: {}, provenance: {} }, 'series', '오래된 집');
  assert.equal(details.metadata.series, '오래된 집');
  details = editImportMetadata(details, 'series', '');
  assert.equal(details.metadata.series, undefined);
  assert.deepEqual(details.provenance?.series, { source: 'manual', confidence: 1 });
});
