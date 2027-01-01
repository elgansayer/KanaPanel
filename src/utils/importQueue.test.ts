import { identifyComic, mergeComicIdentification } from './identification';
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

test('OPF pairing is local and independent of selection order', () => {
  const paths = [
    'Lib/Ｃａｆé.OPF', 'Lib/Cafe\u0301.pdf', 'Lib/B.cbz', 'Lib/B.opf', 'Lib/水.opf', 'Lib/水/1.png',
    'Lib/Other/metadata.opf', 'Lib/Other/1.jpg', 'Lib/metadata.opf', 'Lib/Elsewhere/B.opf',
  ];
  for (const order of [paths, [...paths].reverse()]) {
    const sources = splitComicSelection(order.map(fixture));
    assert.deepEqual(Object.fromEntries(sources.map(({ name, files }) => [name, files.map(f => f.name)])), {
      'Cafe\u0301.pdf': ['Cafe\u0301.pdf', 'Ｃａｆé.OPF'], 'B.cbz': ['B.cbz', 'B.opf'],
      水: ['1.png', '水.opf'], Other: ['1.jpg', 'metadata.opf'],
    });
  }
});

test('orphan and conflicting OPFs never create comics or choose a winner', () => {
  assert.deepEqual(splitComicSelection([fixture('alone.opf')]), []);
  for (const paths of [
    ['A.pdf', 'A.cbz', 'A.opf'], ['A.pdf', 'A.opf', 'a.OPF'],
    ['A.pdf', 'A/1.png', 'A.opf'], ['A.opf', 'A/metadata.opf', 'A/1.png'],
    ['A.pdf', '1.jpg', 'metadata.opf'],
  ]) assert.ok(splitComicSelection(paths.map(fixture)).every(source => source.files.length === 1));
});

test('OPF adds local evidence while preserving stronger fields, manual edits and identity', async () => {
  const page = fixture('1.jpg');
  const info = new File(['<ComicInfo><Writer>Writer</Writer></ComicInfo>'], 'ComicInfo.xml');
  const opf = new File(['<package><metadata><dc:title>水 &amp; ไทย</dc:title><dc:creator>Other</dc:creator></metadata>' +
    '<manifest><item id="a" href="https://example.invalid/x"/></manifest><spine><itemref idref="a"/></spine></package>'], 'metadata.opf');
  const before = await identifyComic([page, info]);
  const result = await identifyComic(splitComicSelection([opf, page, info])[0].files);
  assert.equal(result.fingerprint, before.fingerprint);
  assert.equal(result.metadata.title, '水 & ไทย');
  assert.equal(result.provenance.title?.provider, 'OPF');
  assert.equal(result.metadata.author, 'Writer');
  assert.deepEqual(result.provenance.author, before.provenance.author);
  const edited = editImportMetadata(before, 'title', 'Mine');
  assert.equal(mergeComicIdentification(edited, result).metadata.title, 'Mine');
});

test('malformed, unsafe and oversized OPFs leave filename evidence unchanged', async () => {
  const page = fixture('Library/Book/1.jpg');
  const expected = await identifyComic([page]);
  const xml = '<package><metadata><title>Wrong</title></metadata></package>';
  for (const input of [xml.slice(0, -1), xml.replace('</metadata>', '</bad>'),
    '<!DOCTYPE package [<!ENTITY ext SYSTEM "file:///private">]>' + xml,
    xml.replace('Wrong', '&ext;'), xml + ' '.repeat(2 ** 21)]) {
    assert.deepEqual(await identifyComic([page, new File([input], 'metadata.opf')]), expected);
  }
});
