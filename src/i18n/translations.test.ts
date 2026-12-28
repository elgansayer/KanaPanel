import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { collectTexts, MENUS_DIR, problemWith, type MenuText } from '../../scripts/menus/texts';
import { frontPageTexts } from '../utils/frontPage';
import { ENGLISH, MENU_LANGUAGES } from '../utils/languages';
import type { Message } from './messages';

const places: { dir: string; texts: MenuText[] }[] = [
  { dir: MENUS_DIR, texts: collectTexts() },
  { dir: 'site/text', texts: frontPageTexts('site').map((text) => ({ text, file: 'site/index.html' })) },
];

test('the texts of the menus are found in the code', () => {
  const found = new Map(places[0].texts.map((entry) => [entry.text, entry]));
  assert.ok(found.size > 700, `only ${found.size} texts were found`);
  assert.equal(found.get('{count} pages')?.one, '{count} page', 'a text with a number');
  assert.ok(found.has('Language and translation'), 'a text in t()');
  assert.ok(found.has('Girl'), 'who speaks in a free comic');
});

for (const { dir, texts } of places) {
  test(`${dir} has every text in every language. If not, run: npm run menus`, () => {
    const languages = MENU_LANGUAGES.filter((code) => code !== ENGLISH);
    assert.deepEqual(fs.readdirSync(dir).sort(), languages.map((code) => `${code}.json`).sort());
    const problems = languages.flatMap((code) => {
      const messages = JSON.parse(fs.readFileSync(`${dir}/${code}.json`, 'utf8')) as Record<string, Message>;
      return texts.flatMap((text) => {
        const problem = problemWith(text, messages[text.text], code);
        return problem ? [`${code}: "${text.text}": ${problem}`] : [];
      });
    });
    assert.deepEqual(problems.slice(0, 20), [], `${problems.length} texts`);
  });
}
