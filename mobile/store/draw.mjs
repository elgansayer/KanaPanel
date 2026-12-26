// Draws a picture from HTML, in the style of the front page.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const fonts = path.resolve(import.meta.dirname, '../../site/fonts');
export const dataUrl = (file, type = 'image/png') => `data:${type};base64,${fs.readFileSync(file).toString('base64')}`;

let browser;
export const closeDrawing = () => browser?.then((b) => b.close());
export async function draw(file, width, height, body) {
  browser ??= chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
  const tab = await (await browser).newPage({ viewport: { width, height } });
  await tab.setContent(`<style>
    @font-face{font-family:A;src:url(${dataUrl(path.join(fonts, 'atkinson-hyperlegible-next.woff2'), 'font/woff2')});font-weight:200 800}
    @font-face{font-family:B;src:url(${dataUrl(path.join(fonts, 'biz-udpgothic-700.woff2'), 'font/woff2')})}
    *{box-sizing:border-box;margin:0}
    body{width:${width}px;height:${height}px;overflow:hidden;font:800 60px/1.1 A,B;color:#000;background:#ffe600}</style>${body}`);
  await tab.evaluate(() => document.fonts.ready.then(() => Promise.all([...document.images].map((i) => i.decode()))));
  await tab.screenshot({ path: file });
  await tab.close();
}
