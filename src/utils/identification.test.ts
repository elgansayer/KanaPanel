import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import {
  cleanIsbn, comicMetadataKey, findComicDuplicates, fingerprintComic, groupComicSeries, identifyComic,
  languageFromLocalText, mergeComicIdentification, parseComicFilename, resizeComicCover,
  type LibraryIdentificationEntry,
} from './identification';
import { openComicZip } from './identificationZip';

const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO5+NngAAAAASUVORK5CYII=', 'base64');
const image = () => new Uint8Array(pixel);
function archive(name: string, entries: Record<string, string | Uint8Array>): File {
  return new File([zipSync(Object.fromEntries(Object.entries(entries).map(([key, value]) =>
    [key, typeof value === 'string' ? strToU8(value) : value])))], name);
}

test('recognises multilingual numbering and metadata markers without assigning direction from language', () => {
  const chinese = parseComicFilename('星海 第０３卷 第12.5話 [zh-Hant-TW] [2020].cbz');
  assert.equal(chinese.series, '星海');
  assert.equal(chinese.volume, '3');
  assert.equal(chinese.chapter, '12.5');
  assert.equal(chinese.language, 'zh-Hant');
  assert.equal(chinese.region, 'TW');
  assert.equal(chinese.publicationYear, 2020);
  assert.equal(chinese.direction, undefined);
  assert.deepEqual(parseComicFilename('ยามฝนตก เล่ม ๑๐ [th-TH].cbz'), {
    language: 'th', region: 'TH', title: 'ยามฝนตก', series: 'ยามฝนตก', volume: '10',
  });
  assert.equal(parseComicFilename('سماء الفصل ٤٫٢ [ar] [rtl].pdf').chapter, '4.2');
  assert.equal(parseComicFilename('Rive v2 c10.5 by Lin.zip').chapter, '10.5');
  assert.equal(parseComicFilename('Rive = River Omnibus 1–3 [Deluxe] [by Lin].zip').volume, '1-3');
  assert.deepEqual(parseComicFilename('Rive = River Omnibus 1–3 [Deluxe] [by Lin].zip').alternativeTitles, ['River']);
  assert.deepEqual(parseComicFilename('الضحى [alt: Dawn] [artist: A. N.] [edition: Library].cbz'),
    { title: 'الضحى', alternativeTitles: ['Dawn'], artists: ['A. N.'], edition: 'Library' });
  assert.deepEqual(parseComicFilename('001.jpg'), {});
  assert.equal(languageFromLocalText(['นี่คือการ์ตูนของฉัน']), 'th');
  assert.equal(languageFromLocalText(['هذا هو المكان الذي رأيت فيه القطة']), 'ar');
  assert.equal(languageFromLocalText(['漢字詞彙']), undefined);
  assert.notEqual(comicMetadataKey('はな'), comicMetadataKey('ばな'));
});

test('selects ComicInfo cover in image order and keeps multilingual fields with provenance', async () => {
  const file = archive('Contradictory v9.cbz', {
    'z/010.png': image(),
    'z/002.png': new Uint8Array([0, 1, 2]),
    'ComicInfo.xml': '<?xml version="1.0"?><ComicInfo><Title>Les Étoiles &amp; la mer</Title>'
      + '<AlternateTitle>Étoiles,النجوم</AlternateTitle><Writer>N. Léon</Writer><Penciller>A. B.</Penciller>'
      + '<Series>Étoiles</Series><Volume>2</Volume><Number>10.5</Number><Year>2025</Year><Month>2</Month><Day>3</Day>'
      + '<Publisher>Éditeur</Publisher><Summary><![CDATA[<A>, not a tag.]]></Summary>'
      + '<LanguageISO>fr-FR</LanguageISO><Manga>YesAndRightToLeft</Manga><Genre>Adventure, Drama</Genre>'
      + '<ISBN>9780306406157</ISBN><Pages><Page Image="1" Type="FrontCover"/></Pages></ComicInfo>',
  });
  const result = await identifyComic([file]);
  assert.equal(result.metadata.title, 'Les Étoiles & la mer');
  assert.equal(result.metadata.volume, '2');
  assert.equal(result.metadata.chapter, '10.5');
  assert.equal(result.metadata.language, 'fr');
  assert.equal(result.metadata.direction, 'rtl');
  assert.equal(result.metadata.publicationDate, '2025-02-03');
  assert.equal(result.metadata.description, '<A>, not a tag.');
  assert.equal(result.metadata.isbn, '9780306406157');
  assert.deepEqual(result.metadata.alternativeTitles, ['Étoiles', 'النجوم']);
  assert.equal(result.metadata.pageCount, 2);
  assert.equal(result.provenance.author?.source, 'comicinfo');
  assert.equal(result.cover?.type, 'image/png');
});

test('reads EPUB OPF titles, roles, collection, page progression and local cover', async () => {
  const file = archive('Imported.epub', {
    'META-INF/container.xml': '<container><rootfiles><rootfile full-path="OPS/book.opf" /></rootfiles></container>',
    'OPS/book.opf': '<package><metadata><dc:title id="title">Le lac</dc:title><dc:title id="original">水</dc:title>'
      + '<meta refines="#title" property="title-type">main</meta>'
      + '<dc:creator id="writer">Writer</dc:creator><dc:creator id="artist">Artist</dc:creator>'
      + '<meta refines="#artist" property="role">ill</meta><dc:language>fr-CA</dc:language><dc:date>2021-03-05</dc:date>'
      + '<dc:identifier>urn:isbn:9780306406157</dc:identifier><dc:subject>Water</dc:subject>'
      + '<meta id="collection" property="belongs-to-collection">Lake stories</meta>'
      + '<meta refines="#collection" property="collection-type">series</meta>'
      + '<meta refines="#collection" property="group-position">3.5</meta>'
      + '</metadata><manifest><item id="pic" href="../art/cover.png" properties="cover-image" media-type="image/png" />'
      + '<item id="page" href="page.xhtml" media-type="application/xhtml+xml" /></manifest>'
      + '<spine page-progression-direction="rtl"><itemref idref="page" /></spine></package>',
    'OPS/page.xhtml': '<html><img src="../art/cover.png" /><img src="https://example.invalid/remote.png" /></html>',
    'art/cover.png': image(),
  });
  const result = await identifyComic([file]);
  assert.equal(result.metadata.title, 'Le lac');
  assert.deepEqual(result.metadata.alternativeTitles, ['水']);
  assert.equal(result.metadata.author, 'Writer');
  assert.deepEqual(result.metadata.artists, ['Artist']);
  assert.equal(result.metadata.series, 'Lake stories');
  assert.equal(result.metadata.volume, '3.5');
  assert.equal(result.metadata.direction, 'rtl');
  assert.equal(result.metadata.pageCount, 1);
  assert.equal(result.provenance.title?.source, 'epub');
  assert.equal(result.cover?.type, 'image/png');
});

test('reads PDF Info and explicit page layout and preserves absent publication date', async () => {
  const pdf = new File(['%PDF-1.5\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R /Lang (th-TH) '
    + '/ViewerPreferences << /Direction /R2L >> >>\nendobj\n'
    + '2 0 obj\n<< /Type /Pages /Count 8 >>\nendobj\n'
    + '3 0 obj\n<< /Title <FEFF0E190E340E170E320E19> /Author (A\\050B\\051) /Subject (Sample)'
    + ' /CreationDate (D:20201231220000Z) >>\nendobj\ntrailer\n<< /Root 1 0 R /Info 3 0 R >>\n%%EOF\n'], 'Scan.pdf');
  const result = await identifyComic([pdf]);
  assert.equal(result.metadata.title, 'นิทาน');
  assert.equal(result.metadata.author, 'A(B)');
  assert.equal(result.metadata.direction, 'rtl');
  assert.equal(result.metadata.language, 'th');
  assert.equal(result.metadata.pageCount, 8);
  assert.equal(result.metadata.publicationYear, undefined);
});

test('uses existing processed dialogue evidence without converting vertical speech to vertical scrolling', async () => {
  const annotation = new File([JSON.stringify({ title: 'Rain', volume: '2', volume_uuid: 'abc',
    pages: [{ img_path: '01.png', blocks: [{ vertical: true, lines: ['안녕하세요'] }] }],
  })], 'rain.mokuro');
  const result = await identifyComic([annotation, new File([image()], '01.png')]);
  assert.equal(result.metadata.series, 'Rain');
  assert.equal(result.metadata.language, 'ko');
  assert.equal(result.metadata.direction, undefined);
  assert.equal(result.cover?.type, 'image/png');
  const processed = await identifyComic([archive('sample.kanapanel.zip', {
    'manifest.json': JSON.stringify({ series_title: 'القمر', english_title: 'Moon', original_author: 'T. K.',
      chapters: [{ chapter_number: 12.5 }], cover_image_url: 'chapter_0012/01.png' }),
    'chapter_0012/data.json': JSON.stringify({ chapter_number: 12.5, panel_order: 'rtl',
      panels: [{ page_number: 1, dialogues: [{ original_jp: 'مرحبا بالقمر', lang: 'ar' }] }, { page_number: 1 }] }),
    'chapter_0012/01.png': image(),
  })]);
  assert.equal(processed.metadata.title, 'Moon');
  assert.deepEqual(processed.metadata.alternativeTitles, ['القمر']);
  assert.equal(processed.metadata.pageCount, 1);
  assert.equal(processed.metadata.chapter, '12.5');
  assert.equal(processed.provenance.language?.source, 'text');
});

test('keeps inference offline and rejects unsafe archive names, counts and oversized covers', async () => {
  const unsafe = archive('Safe v2.zip', { '../cover.png': image(), 'ComicInfo.xml': '<ComicInfo><Title>bad</Title></ComicInfo>' });
  await assert.rejects(openComicZip(unsafe), /Unreadable archive/);
  const result = await identifyComic([unsafe]);
  assert.equal(result.metadata.title, 'Safe');
  assert.equal(result.cover, undefined);
  const largePng = image();
  new DataView(largePng.buffer, largePng.byteOffset).setUint32(16, 900000);
  assert.equal(await resizeComicCover(new Blob([largePng])), undefined);
  assert.equal(await resizeComicCover(new Blob(['<svg></svg>'], { type: 'image/png' })), undefined);
});

test('fingerprints every byte, stays stable after renaming and obeys cancellation', async () => {
  const pages = [new File(['a'], '001.png'), new File(['b'], '002.png')];
  const expected = await fingerprintComic(pages);
  assert.match(expected, /^sha256-v1:[a-f\d]{64}$/);
  assert.equal(await fingerprintComic([new File(['b'], '10.png'), new File(['a'], '1.png')]), expected);
  assert.notEqual(await fingerprintComic([new File(['a'], '10.png'), new File(['b'], '1.png')]), expected);
  const controller = new AbortController();
  const work = identifyComic([new File([new Uint8Array(9 * 1024 * 1024)], 'comic.pdf')], { signal: controller.signal });
  controller.abort();
  await assert.rejects(work, { name: 'AbortError' });
});

test('flags exact files and potential aliases while keeping separate volumes', () => {
  const entries: LibraryIdentificationEntry[] = [
    { id: 'exact', metadata: { title: 'Different title' }, fingerprint: 'same' },
    { id: 'other', metadata: { title: 'Etoile', volume: '3' } },
    { id: 'potential', metadata: { title: '星星', alternativeTitles: ['Etoile'], volume: '2', pageCount: 300 } },
  ];
  const result = findComicDuplicates({ metadata: { title: 'Étoile', volume: '02', pageCount: 300 }, fingerprint: 'same' }, entries);
  assert.deepEqual(result.map((match) => match.entry.id), ['exact', 'potential']);
  assert.equal(result[0].exact, true);
  assert.ok(result[1].reasons.includes('pages'));
  assert.equal(cleanIsbn('0-306-40615-2'), '9780306406157');
  assert.equal(cleanIsbn('9780306406158'), undefined);
});

test('groups translated volumes, decimal chapters and ranges while preserving manual groups', () => {
  const result = groupComicSeries([
    { id: '10', metadata: { series: 'Sommer', volume: '10' } },
    { id: '2.10', metadata: { series: '夏', alternativeTitles: ['Sommer'], volume: '2', chapter: '2.10' } },
    { id: '2.5', metadata: { series: 'Sommer', volume: '2', chapter: '2.5' } },
    { id: '1', metadata: { series: 'Sommer', volume: '1' }, read: true },
    { id: 'omnibus', metadata: { series: 'Sommer', volume: '1-3' }, read: true },
    { id: 'manual', groupId: 'favorites', metadata: { series: 'Sommer', volume: '4' } },
  ]);
  assert.equal(result.length, 2);
  const automatic = result.find((group) => group.id === 'series:sommer')!;
  assert.deepEqual(automatic.entries.map((entry) => entry.id), ['1', 'omnibus', '2.10', '2.5', '10']);
  assert.equal(automatic.nextUnread?.id, '2.10');
  assert.equal(result.find((group) => group.id === 'manual:favorites')?.entries[0].id, 'manual');
});

test('protects edited and explicitly cleared fields during refresh', () => {
  const base = {
    metadata: { title: 'My title', author: 'Old author' },
    provenance: { title: { source: 'manual' as const, confidence: 1 }, author: { source: 'filename' as const, confidence: 0.40 } },
    manual: ['series'] as ('series')[],
    fingerprint: 'my fingerprint',
  };
  const result = mergeComicIdentification(base, {
    metadata: { title: 'Online title', author: 'New author', series: 'Online series' },
    provenance: {
      author: { source: 'catalogue', provider: 'Wikidata', confidence: 0.95 },
      title: { source: 'catalogue', provider: 'Wikidata', confidence: 0.95 },
    },
    fingerprint: 'other fingerprint',
  });
  assert.deepEqual(result.metadata, { title: 'My title', author: 'New author' });
  assert.equal(result.provenance?.author?.source, 'catalogue');
  assert.equal(result.fingerprint, 'my fingerprint');
});


test('groups declared installments after creator correction while protecting standalone titles', () => {
  const groups = groupComicSeries([
    { id: 'v2', metadata: { series: 'Oceans', author: 'First creator', volume: '2' } },
    { id: 'v10', metadata: { series: 'Oceans', author: 'Revised creator', volume: '10' } },
    { id: 'standalone1', metadata: { title: 'Rain', author: 'Author One' } },
    { id: 'standalone2', metadata: { title: 'Rain', author: 'Author Two' } },
  ]);
  assert.deepEqual(groups.find((group) => group.title === 'Oceans')?.entries.map(({ id }) => id), ['v2', 'v10']);
  assert.deepEqual(groups.filter((group) => group.title === 'Rain').map((group) => group.entries.length), [1, 1]);
});

test('extracts a loose KanaPanel manifest and suggests a uniquely named existing series', async () => {
  const file = new File([JSON.stringify({ english_title: 'The Sun', series_title: 'Soleil',
    chapters: [{ chapter_number: 2 }], language: 'fr' })], 'manifest.json');
  const chapter = new File([JSON.stringify({ chapter_number: 2, panels: [
    { page_number: 1 }, { page_number: 1 }, { page_number: 2 },
  ] })], 'data.json');
  const saved = await identifyComic([file, chapter, new File([image()], '01.png')], { folder: 'Sunset' });
  assert.equal(saved.metadata.title, 'The Sun');
  assert.equal(saved.metadata.chapter, '2');
  assert.equal(saved.metadata.pageCount, 2);
  const suggestion = await identifyComic([new File(['data'], 'Moonlight Vol 5.pdf')], {
    library: [{ id: 'night', metadata: { series: 'Lune', author: 'Rami', alternativeTitles: ['Moonlight'] } }],
  });
  assert.equal(suggestion.metadata.series, 'Lune');
  assert.equal(suggestion.metadata.author, 'Rami');
  assert.equal(suggestion.provenance.series?.source, 'existing');
});
