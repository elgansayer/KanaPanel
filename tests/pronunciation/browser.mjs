import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import tailwind from '@tailwindcss/vite';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

// Run with node tests/pronunciation/browser.mjs. Chrome uses a synthetic microphone.
const root = fileURLToPath(new URL('../..', import.meta.url));
async function simulateBackgrounding(page) {
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
    delete document.hidden;
  });
}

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
    window.micRequests = 0;
    window.micStreams = [];
    window.revoked = [];
    window.pitchSounds = 0;
    const get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      window.micRequests += 1;
      if (window.denyMic) throw new DOMException('denied', 'NotAllowedError');
      if (window.deferMic) await new Promise((resolve) => { window.releaseMic = resolve; });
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
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.setDefaultTimeout(10000);
  const fixtureUrl = new URL('guide.html', server.resolvedUrls.local[0]).href;
  await page.goto(fixtureUrl);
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
  const answers = guide.getByRole('button', { name: /^\p{Script=Han}+$/u });
  const correct = guide.getByText('Correct.', { exact: true });
  const tryAgain = guide.getByText('Try again.', { exact: true });
  await answers.first().click();
  await correct.or(tryAgain).waitFor();
  if (await correct.isVisible()) {
    // The next question uses a different pitch pattern, so the first choice now misses.
    await guide.getByRole('button', { name: 'Next question' }).click();
    await answers.first().click();
  }
  await tryAgain.waitFor();
  for (const answer of (await answers.all()).slice(1)) {
    await answer.click();
    if (await correct.isVisible()) break;
  }
  await correct.waitFor();

  assert.equal(await page.evaluate(() => window.micRequests), 0);
  const record = guide.getByRole('button', { name: 'Record my pronunciation' });
  const stop = guide.getByRole('button', { name: 'Stop recording' });
  await record.click();
  await stop.waitFor();
  await page.waitForTimeout(500);
  await stop.click();
  const playback = guide.locator('audio');
  await playback.waitFor();
  await guide.getByRole('status').filter({ hasText: 'Your recorded pronunciation' }).waitFor();
  const blob = await playback.getAttribute('src');
  assert.match(blob, /^blob:/);
  await playback.evaluate((player) => player.play());
  assert.equal(await playback.evaluate((player) => player.error), null);
  assert.equal(await page.evaluate(() => window.micStreams[0].getTracks()[0].readyState), 'ended');
  await guide.getByText('Compare your recording with the example. Listen for where the pitch drops.').waitFor();
  await guide.getByRole('button', { name: 'Delete recording' }).click();
  assert.ok(await page.evaluate((url) => window.revoked.includes(url), blob));
  assert.ok(await record.evaluate((button) => button === document.activeElement));

  await record.click();
  await stop.waitFor();
  await practice.click();
  await page.waitForFunction(() => window.micStreams[1].getTracks()[0].readyState === 'ended');
  await page.evaluate(() => { window.denyMic = true; });
  await practice.click();
  await record.click();
  await guide.getByText('Could not use the microphone. Check your browser settings and try again.').waitFor();

  await page.evaluate(() => { window.denyMic = false; window.deferMic = true; });
  await record.click();
  await guide.getByText('Waiting for microphone permission…').waitFor();
  await guide.getByRole('button', { name: 'Cancel', exact: true }).click();
  await record.waitFor();
  await page.evaluate(() => { window.deferMic = false; });
  await record.click();
  await stop.waitFor();
  await page.evaluate(() => window.releaseMic());
  await page.waitForFunction(() => window.micStreams.length === 4 && window.micStreams[3].getTracks()[0].readyState === 'ended');
  assert.equal(await page.evaluate(() => window.micStreams[2].getTracks()[0].readyState), 'live');
  await stop.click();
  await playback.waitFor();
  const retryBlob = await playback.getAttribute('src');
  await playback.dispatchEvent('error', { bubbles: false });
  await guide.getByRole('status').filter({ hasText: 'This sound could not be played. Please try again.' }).waitFor();
  await playback.waitFor({ state: 'detached' });
  await record.click();
  await stop.waitFor();
  await page.waitForFunction((url) => window.revoked.includes(url), retryBlob);
  await page.waitForTimeout(500);
  await stop.click();
  await playback.waitFor();
  const backgroundBlob = await playback.getAttribute('src');
  await simulateBackgrounding(page);
  await playback.waitFor({ state: 'detached' });
  await page.waitForFunction((url) => window.revoked.includes(url), backgroundBlob);
  assert.equal(await guide.getByRole('button', { name: 'Delete recording' }).count(), 0);

  await record.click();
  await stop.waitFor();
  await simulateBackgrounding(page);
  await record.waitFor();
  await page.waitForFunction(() => window.micStreams[5].getTracks()[0].readyState === 'ended');
  assert.equal(await playback.count(), 0);

  await page.evaluate(() => { window.deferMic = true; });
  await record.click();
  await guide.getByText('Waiting for microphone permission…').waitFor();
  await practice.click();
  await page.evaluate(() => window.releaseMic());
  await page.waitForFunction(() => window.micStreams.length === 7 && window.micStreams[6].getTracks()[0].readyState === 'ended');
  assert.deepEqual(pageErrors, []);

  const unsupported = await browser.newPage();
  await unsupported.addInitScript(() => { Object.defineProperty(window, 'MediaRecorder', { value: undefined }); });
  await unsupported.goto(fixtureUrl);
  const unsupportedGuide = unsupported.getByTestId('pronunciation-guide').first();
  await unsupportedGuide.getByText('Practise pronunciation', { exact: true }).click();
  await unsupportedGuide.getByText('Microphone recording is unavailable here.').waitFor();
  assert.equal(await unsupportedGuide.getByRole('button', { name: 'Record my pronunciation' }).count(), 0);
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
  console.log('PASS: multilingual guides, quiz and flashcard, explicit microphone opt-in, record/replay/delete, late permission after cancellation and closure, retry, background cleanup, denial, unavailable capture and playback errors, 360px layout.');
} finally {
  await browser?.close();
  await server.close();
}
