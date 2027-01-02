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
 * menu language. `en` is the test's own window; a localized window passes its language code.
 */
export async function showFreeComics(page, language = 'en') {
  if (new URL(page.url()).pathname !== '/app/library') {
    const { Library } = JSON.parse(await page.evaluate((code) => fetch(`/menus/${code}.json`).then((r) => r.text()), language));
    await page.getByRole('navigation').last().getByRole('button', { name: Library, exact: true }).click();
    await page.waitForURL((url) => url.pathname === '/app/library');
  }
  await page.getByTestId('free-comics').waitFor();
}
