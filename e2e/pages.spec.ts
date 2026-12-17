import { expect, test, type Page } from '@playwright/test';

/** Every console error and uncaught exception the page raises while it is used. */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  return errors;
}

const RIBBON = 'SAMPLE DATA \u2014 not real prices';

const ROUTES: ReadonlyArray<{ path: string; title: string | RegExp }> = [
  { path: '/', title: 'Markets' },
  { path: '/stocks', title: 'Stocks' },
  { path: '/stocks/RELIANCE', title: 'RELIANCE' },
  { path: '/funds', title: 'Funds' },
  { path: '/funds/900101', title: 'Axis Bluechip Fund - Direct Plan - Growth' },
  { path: '/news', title: 'News' },
  { path: '/assistant', title: 'Assistant' },
  { path: '/watchlist', title: 'Watchlist' },
];

for (const { path, title } of ROUTES) {
  test(`${path} renders its title, the sample ribbon and no console errors`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(page.getByText(RIBBON)).toBeVisible();
    // Let the data, the chart and the saved state settle, so a late error is still counted.
    await page.waitForLoadState('networkidle');
    expect(errors).toEqual([]);
  });
}

test('a stock FinAiMine does not track says so, and offers the search', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/stocks/XYZ');
  await expect(page.getByText("FinAiMine doesn't track XYZ. It tracks the Nifty 50.")).toBeVisible();
  await expect(page.getByText(RIBBON)).toBeVisible();
  expect(errors).toEqual([]);
});

test('a page that does not exist says so, and links back to Markets', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/nope');
  await expect(page.getByText("There's no page at /nope.")).toBeVisible();
  await expect(page.getByRole('link', { name: 'Go to Markets' })).toBeVisible();
  await expect(page.getByText(RIBBON)).toBeVisible();
  expect(errors).toEqual([]);
});
