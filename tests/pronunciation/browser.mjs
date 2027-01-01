import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import tailwind from '@tailwindcss/vite';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

// Run with node tests/pronunciation/browser.mjs. Chrome uses a synthetic microphone.
const root = fileURLToPath(new URL('../..', import.meta.url));
const server = await createServer({
  root,
  configFile: false,
  server: { host: '127.0.0.1', port: 0, watch: null },
  plugins: [
    tailwind(),
    {
      name: 'pronunciation-browser-test',
      configureServer(server) {
        server.middlewares.use('/guide.html', (_req, res) => {
          res.setHeader('Content-Type', 'text/html');
          res.end('<!doctype html><html lang="en"><main id="fixture"></main><script type="module" src="/fixture.tsx"></script>');
        });
      },
      resolveId(id) {
        if (id === '/fixture.tsx') return '/fixture.tsx';
      },
      load(id) {
        if (id !== '/fixture.tsx') return;
        return `
          import { createRoot } from 'react-dom/client';
          import { PronunciationGuide } from '/src/components/PronunciationGuide.tsx';
          import '/src/index.css';
          createRoot(document.querySelector('#fixture')).render(<>
            <PronunciationGuide lang="ja" text="橋" reading="はし" size={42} stroke={5} />
            <PronunciationGuide lang="zh" text="馬" romanization="mǎ" size={26} compact />
            <div id="sentence"><PronunciationGuide lang="ja" text="橋を渡る" reading="はしをわたる" scope="sentence" /></div>
            <div dir="rtl" id="rtl"><PronunciationGuide lang="ar" text="كِتَاب" size={36} /></div>
            <PronunciationGuide lang="en" text="unbelievable" size={30} compact />
            <PronunciationGuide lang="th" text="ภาษา" size={36} compact />
          </>);
        `;
      },
    },
  ],
});
await server.listen();
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROME || '/usr/bin/google-chrome',
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  });
  const page = await browser.newPage({ viewport: { width: 360, height: 660 } });
  await page.addInitScript(() => {
    window.micStreams = [];
    window.revoked = [];
    window.pitchSounds = 0;
    Math.random = () => 0;
    const get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      if (window.denyMic) throw new DOMException('denied', 'NotAllowedError');
      const stream = await get(constraints);
      window.micStreams.push(stream);
      return stream;
    };
    const revoke = URL.revokeObjectURL;
    URL.revokeObjectURL = (url) => {
      window.revoked.push(url);
      revoke(url);
    };
    const create = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () {
      window.pitchSounds += 1;
      return create.call(this);
    };
  });
  page.on('pageerror', (err) => console.error('Page error', err));
  page.setDefaultTimeout(10000);
  await page.goto(new URL('guide.html', server.resolvedUrls.local[0]).href);
  const guide = page.getByTestId('pronunciation-guide').first();
  await guide.getByText('Tokyo pitch accent', { exact: true }).waitFor();
  assert.equal(await guide.locator('figure').first().locator('svg polyline').count(), 3);
  assert.equal(await guide.locator('polyline').first().getAttribute('stroke-width'), '5');
  assert.equal(await guide.locator('polyline').nth(1).getAttribute('points'), '0,4 100,4 100,24');
  assert.equal(await guide.evaluate((el) => getComputedStyle(el).fontSize), '42px');
  assert.equal(await guide.locator('figure').filter({ visible: true }).first().getByText('Example particle').count(), 1);
  assert.equal(await page.locator('#sentence svg polyline').count(), 0);
  assert.equal(await page.getByTestId('pronunciation-guide-inline').getByText('Tone 3', { exact: true }).count(), 1);
  assert.equal(await page.locator('#rtl').getByText('Long vowel', { exact: true }).count(), 1);
  await page.getByTestId('pronunciation-guide-inline').getByText('Primary stress', { exact: true }).waitFor();
  assert.equal(await page.getByTestId('pronunciation-guide-inline').getByText('Rising tone', { exact: true }).count(), 2);
  await guide.getByText('Compare similar words', { exact: true }).click();
  await guide.getByText('箸', { exact: true }).first().waitFor();
  const practice = guide.getByText('Practise pronunciation', { exact: true });
  await practice.click();
  await guide.getByText('Pronunciation flashcard', { exact: true }).click();
  await guide.getByRole('button', { name: 'Reveal answer' }).click();
  await guide.getByText('Accent 2', { exact: true }).waitFor();
  await guide.getByRole('button', { name: 'Start listening quiz' }).click();
  await page.waitForFunction(() => window.pitchSounds >= 3);
  await guide.getByRole('button', { name: '箸', exact: true }).click();
  await guide.getByText('Try again.', { exact: true }).waitFor();
  await guide.getByRole('button', { name: '橋', exact: true }).click();
  await guide.getByText('Correct.', { exact: true }).waitFor();

  await guide.getByRole('button', { name: 'Record my pronunciation' }).click();
  await guide.getByRole('button', { name: 'Stop recording' }).waitFor();
  await page.waitForTimeout(500);
  await guide.getByRole('button', { name: 'Stop recording' }).click();
  const playback = guide.locator('audio');
  await playback.waitFor();
  const blob = await playback.getAttribute('src');
  assert.match(blob, /^blob:/);
  await playback.evaluate((player) => player.play());
  assert.equal(await playback.evaluate((player) => player.error), null);
  assert.equal(await page.evaluate(() => window.micStreams[0].getTracks()[0].readyState), 'ended');
  await guide.getByRole('button', { name: 'Check my pronunciation' }).click();
  await guide.getByText('Compare your recording with the example. Listen for where the pitch drops.').waitFor();
  await guide.getByRole('button', { name: 'Delete recording' }).click();
  assert.ok(await page.evaluate((url) => window.revoked.includes(url), blob));

  await guide.getByRole('button', { name: 'Record my pronunciation' }).click();
  await guide.getByRole('button', { name: 'Stop recording' }).waitFor();
  await practice.click();
  await page.waitForFunction(() => window.micStreams[1].getTracks()[0].readyState === 'ended');
  await page.evaluate(() => { window.denyMic = true; });
  await practice.click();
  await guide.getByRole('button', { name: 'Record my pronunciation' }).click();
  await guide.getByText('Could not use the microphone. Check your browser settings and try again.').waitFor();
  const overflow = await page.evaluate(() => ({
    viewport: window.innerWidth,
    document: document.documentElement.scrollWidth,
    graph: [...document.querySelector('[data-testid="pronunciation-guide"] figure').querySelectorAll('div,ul,li,svg')].slice(0, 5).map(el => [
      el.tagName, getComputedStyle(el).width, getComputedStyle(el).height, getComputedStyle(el).maxWidth, getComputedStyle(el).overflowX
    ]),
    overflows: [...document.querySelectorAll('main *')].filter((el) =>
      el.getClientRects().length && el.getBoundingClientRect().right > window.innerWidth
    ).slice(0, 10).map(el => [el.tagName, el.className.baseVal ?? el.className, el.getBoundingClientRect().right]),
  }));
  assert.ok(overflow.document <= 360, JSON.stringify(overflow));
  console.log('PASS: Tokyo particle and stroke, Mandarin tone, US stress, Thai tone, Arabic RTL vowel length, lexical scope, quiz and flashcard, microphone record/replay/delete, close cleanup and denial, 360px layout.');
} finally {
  await browser?.close();
  await server.close();
}
