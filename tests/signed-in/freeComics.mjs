/** Show KanaPanel’s free comics using the same filter that readers use. */
export async function showFreeComics(page) {
  const free = page.getByTestId('comic-free-filter');
  await free.waitFor({ state: 'attached' });
  if (!(await free.isVisible())) await page.getByTestId('comic-filter-toggle').click();
  if ((await free.getAttribute('aria-pressed')) !== 'true') await free.click();
}
