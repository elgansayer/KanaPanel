import assert from 'node:assert/strict';

const shots = process.env.SCREENSHOTS;

/** Large text as on a phone set to 200%. Android enlarges all text, also where only the page sets its size. */
export const enlargeText = (tab) =>
  tab.addStyleTag({
    content: `:root{--text-xs:1.5rem;--text-sm:1.75rem;--text-base:2rem;--text-lg:2.25rem;--text-xl:2.5rem;--text-2xl:3rem;--text-3xl:3.75rem}
      body{font-size:2rem}.text-\\[11px\\]{font-size:22px}`,
  });

/** Nothing is cut off or outside the screen. */
export async function fits(tab, name) {
  await tab.waitForTimeout(200);
  if (shots) await tab.screenshot({ path: `${shots}/big-${name}.png` });
  const { wide, cut, outside } = await tab.evaluate(() => {
    const controls = [...document.querySelectorAll('button:not([data-testid^="panel-bubble-hotspot"]), input, select, a[href]')].filter(
      (el) => el.checkVisibility() && !el.closest('[inert], [data-page-slide]')
    );
    const name = (el) => el.getAttribute('aria-label') ?? el.textContent;
    return {
      wide: document.documentElement.scrollWidth - innerWidth,
      cut: controls.filter((el) => el.tagName === 'BUTTON' && el.scrollWidth > el.clientWidth + 1).map(name),
      outside: controls.filter((el) => el.getBoundingClientRect().left < 0 || el.getBoundingClientRect().right > innerWidth).map(name),
    };
  });
  assert.deepEqual(cut, [], `labels that do not fit on ${name}`);
  assert.deepEqual(outside, [], `buttons outside the screen on ${name}`);
  assert.ok(wide <= 0, `${name} is ${wide}px too wide with large text`);
}
