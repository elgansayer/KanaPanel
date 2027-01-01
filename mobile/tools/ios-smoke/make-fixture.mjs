import { readFileSync, writeFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';

const destination = process.argv[2];
if (!destination) throw new Error('Pass the path for the simulator comic fixture.');

// These panels come from KanaPanel's own free comic, The Lost Hat.
const panels = new URL('../../../public/gallery/free-lost-hat-en/', import.meta.url);
const metadata = `<?xml version="1.0" encoding="UTF-8"?>
<ComicInfo>
  <Title>The Lost Hat Smoke Test</Title>
  <Writer>KanaPanel</Writer>
  <LanguageISO>en</LanguageISO>
  <PageCount>2</PageCount>
  <Pages><Page Image="0" Type="FrontCover"/></Pages>
</ComicInfo>`;

writeFileSync(destination, zipSync({
  'ComicInfo.xml': strToU8(metadata),
  '001.webp': readFileSync(new URL('panel_1.webp', panels)),
  '002.webp': readFileSync(new URL('panel_2.webp', panels)),
}, { mtime: new Date('2020-01-01T00:00:00') }));
