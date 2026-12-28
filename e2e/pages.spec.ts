import { expect, test } from '@playwright/test';
import { READY, watchErrors } from './support';

const RIBBON = 'SAMPLE DATA \u2014 not real prices';

const ROUTES: ReadonlyArray<{ path: string; title: string | RegExp }> = [
  { path: '/', title: 'Markets' },
  { path: '/portfolio', title: /^(My Portfolio|All portfolios)$/ },
  { path: '/stocks', title: 'Stocks' },
  { path: '/stocks/RELIANCE', title: 'RELIANCE' },
  { path: '/funds', title: 'Funds' },
  { path: '/funds/900101', title: 'Axis Bluechip Fund - Direct Plan - Growth' },
  { path: '/news', title: 'News' },
  { path: '/tracking', title: 'Tracking' },
  { path: '/assistant', title: 'Assistant' },
  { path: '/watchlist', title: 'Watchlist' },
];

for (const { path, title } of ROUTES) {
  test(`${path} renders its title, the sample ribbon and no console errors`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(page.getByText(RIBBON)).toBeVisible();
    // Let the data and the chart arrive, so an error they raise is still counted.
    await expect(READY[path](page)).toBeVisible();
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

test('opening a stock row with Enter lands focus on the stock page heading', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/stocks');
  const row = page.getByRole('row', { name: /RELIANCE/ });
  await expect(row).toBeVisible();
  await row.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/stocks\/RELIANCE$/);
  await expect(page.getByRole('heading', { level: 1, name: 'RELIANCE' })).toBeFocused();
  expect(errors).toEqual([]);
});

test('going to a stock from the search lands focus on its heading too', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/stocks');
  await expect(page.getByRole('row', { name: /ADANIENT/ })).toBeVisible();
  await page.keyboard.press('Control+k');
  const search = page.getByRole('combobox');
  await search.fill('RELIANCE');
  await page.getByRole('option', { name: /RELIANCE/ }).first().click();
  await expect(page).toHaveURL(/\/stocks\/RELIANCE$/);
  await expect(page.getByRole('heading', { level: 1, name: 'RELIANCE' })).toBeFocused();
  expect(errors).toEqual([]);
});
