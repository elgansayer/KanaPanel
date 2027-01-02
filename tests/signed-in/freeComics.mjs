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

/** Show KanaPanel’s free comics using the same filter that readers use. */
export async function showFreeComics(page) {
  await openComicFilters(page);
  const free = page.getByTestId('comic-free-filter');
  await free.waitFor();
  if ((await free.getAttribute('aria-pressed')) !== 'true') await free.click();
  await closeComicFilters(page);
}
