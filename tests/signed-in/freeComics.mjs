/** Open the comic search and filter drawer if it is not already open. */
export async function openComicFilters(page) {
  const sheet = page.getByTestId('comic-filter-sheet');
  if (!(await sheet.isVisible())) {
    await page.getByTestId('comic-filter-toggle').click();
    await sheet.waitFor();
  }
  return sheet;
}

/** Close the comic search and filter drawer if it is open. */
export async function closeComicFilters(page) {
  const sheet = page.getByTestId('comic-filter-sheet');
  if (await sheet.isVisible()) {
    await sheet.getByTestId('comic-filter-done').click();
    await sheet.waitFor({ state: 'detached' });
  }
}

/**
 * The Library holds KanaPanel's free comics and the comics other readers shared, in the reader's
 * menu language, which is the page's language.
 */
export async function showFreeComics(page) {
  if (new URL(page.url()).pathname !== '/app/library') {
    await closeComicFilters(page);
    const lang = await page.evaluate(() => document.documentElement.lang || 'en');
    const label = lang === 'en'
      ? 'Library'
      : JSON.parse(await page.evaluate((code) => fetch(`/menus/${code}.json`).then((r) => r.text()), lang)).Library;
    await page.getByRole('navigation').last().getByRole('button', { name: label, exact: true }).click();
    await page.waitForURL((url) => url.pathname === '/app/library');
  }
  await page.getByTestId('free-comics').waitFor();
}
