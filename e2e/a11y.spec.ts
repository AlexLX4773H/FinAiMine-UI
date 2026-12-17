import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

// What shows the page is ready. A stock that is not tracked opens the search by itself, which hides the page's own heading from the accessibility tree, so that one waits on its text.
const ROUTES: ReadonlyArray<{ path: string; ready: (page: Page) => Locator }> = [
  ...['/', '/stocks', '/stocks/RELIANCE', '/funds', '/funds/900101', '/news', '/assistant', '/watchlist', '/nope'].map((path) => ({
    path,
    ready: (page: Page) => page.getByRole('heading', { level: 1 }).first(),
  })),
  { path: '/stocks/XYZ', ready: (page) => page.getByText("FinAiMine doesn't track XYZ. It tracks the Nifty 50.") },
];

// The one place the 24px target size (WCAG 2.5.8) is not met on purpose: a Nifty map tile too small to carry a label (data-label="none"). Its area is the
// stock's market cap, so the size is the data (an essential presentation), and every stock has a full-size link of its own in the Stocks list and the search.
// On a phone such tiles are merged into one Others tile instead, so none is left. Labelled tiles, and everything else, are still checked.
const UNLABELLED_MAP_TILE = 'a[data-label="none"]';

for (const { path, ready } of ROUTES) {
  test(`${path} has no serious or critical accessibility violations`, async ({ page }) => {
    await page.goto(path);
    await expect(ready(page)).toBeVisible();
    await page.waitForLoadState('networkidle');
    const { violations } = await new AxeBuilder({ page }).exclude(UNLABELLED_MAP_TILE).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
    const blocking = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(
      blocking.map((v) => ({ id: v.id, impact: v.impact, targets: v.nodes.slice(0, 5).map((n) => n.target.join(' ')) })),
    ).toEqual([]);
    // The moderate and minor ones are reported, not hidden, but they do not fail the run.
    const rest = violations.filter((v) => v.impact !== 'serious' && v.impact !== 'critical');
    if (rest.length > 0) console.log(`${path}: ${rest.map((v) => `${v.id} (${v.impact}) ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' ; ')}`).join(', ')}`);
  });
}

test('the first Tab stop is a skip link that lands focus on the page, and the title names the page', async ({ page }) => {
  await page.goto('/news');
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  await expect(page).toHaveTitle('News \u00B7 FinAiMine');
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  await expect(page).toHaveURL(/\/news$/);
});
