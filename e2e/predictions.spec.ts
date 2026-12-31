import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { watchErrors } from './support';

test('predictions page renders leaderboard, latest guesses, stock history and no blocking a11y issues', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/predictions');
  await expect(page.getByRole('heading', { level: 1, name: 'Predictions' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Real guesses' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Tested on past prices' })).toBeVisible();
  await expect(page.getByText(/adjusts for the usual rise in share prices over time/)).toBeVisible();

  // ModelPicker lists active models first and historical models separately, updating URL & heading.
  const picker = page.getByRole('group', { name: 'Prediction model' });
  await expect(picker.getByRole('group', { name: 'Active models' }).getByRole('button')).toHaveCount(3);
  await expect(picker.getByRole('group', { name: 'Historical models' }).getByRole('button', { name: /Mean Reversion/ })).toBeVisible();
  await picker.getByRole('button', { name: 'Stock-specific' }).click();
  await expect(page).toHaveURL(/model=stock-gb/);
  await expect(page.getByRole('heading', { level: 2, name: /Latest guesses · Stock-specific · 1D/ })).toBeVisible();
  await picker.getByRole('button', { name: 'Market-wide' }).click();
  await expect(page).toHaveURL(/model=pooled-gb/);

  // Default 1D horizon is mixed (no concentration note); 3M is deterministically concentrated.
  await expect(page.getByText(/guesses shown point/)).toHaveCount(0);
  await page.getByRole('radio', { name: '3M' }).click();
  await expect(page.getByText(/of the \d+ guesses shown point up for this period\./)).toBeVisible();
  await page.getByRole('radio', { name: '1D' }).click();
  await expect(page.getByRole('heading', { level: 2, name: /Latest guesses · Market-wide · 1D/ })).toBeVisible();
  await expect(page.getByText(/guesses shown point/)).toHaveCount(0);

  // Open one stock's history: panel opens above Latest guesses, receives heading focus, and Close returns focus.
  const upList = page.getByRole('list', { name: 'Going up' });
  await expect(upList.getByText(/for about \d+ [A-Z][a-z]{2}/).first()).toBeVisible();
  const firstStockBtn = upList.getByRole('button').first();
  await firstStockBtn.click();
  const history = page.getByRole('region', { name: /guess history/i });
  await expect(history).toBeVisible();
  const historyHeading = history.getByRole('heading', { level: 2 });
  await expect(historyHeading).toHaveAttribute('tabindex', '-1');
  await expect(historyHeading).toBeFocused();
  await expect(history).toBeInViewport();
  await expect(page.getByText('A later run the same day; the first one counts')).toBeVisible();

  const liveBox = await page.getByRole('heading', { level: 2, name: /^Real guesses ·/ }).boundingBox();
  const btBox = await page.getByRole('heading', { level: 2, name: /^Tested on past prices ·/ }).boundingBox();
  const historyBox = await history.boundingBox();
  const latestBox = await page.getByRole('heading', { level: 2, name: /^Latest guesses ·/ }).boundingBox();
  expect(liveBox && btBox && historyBox && latestBox).toBeTruthy();
  expect(btBox!.y).toBeGreaterThan(liveBox!.y);
  expect(historyBox!.y).toBeGreaterThan(btBox!.y);
  expect(historyBox!.y).toBeLessThan(latestBox!.y);

  // Save screenshot of the opened history when SHOT_DIR is provided (desktop only).
  if (process.env.SHOT_DIR && page.viewportSize()?.width === 1440) {
    await page.screenshot({ path: `${process.env.SHOT_DIR}/predictions-history-1440.png` });
  }

  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => ({ id: v.id, targets: v.nodes.slice(0, 5).map((n) => n.target.join(' ')) })),
  ).toEqual([]);

  await history.getByRole('button', { name: 'Close' }).click();
  await expect(history).toBeHidden();
  await expect(firstStockBtn).toBeFocused();
  await expect(firstStockBtn).toBeInViewport();
  expect(errors).toEqual([]);
});

test('predictions page deep link ?stock= scrolls history into view without stealing focus', async ({ page }) => {
  await page.goto('/predictions?stock=RELIANCE');
  const history = page.getByRole('region', { name: /guess history/i });
  await expect(history).toBeVisible();
  await expect(history).toBeInViewport();
  await expect(history.getByRole('heading', { level: 2 })).not.toBeFocused();
});

test('predictions page has no horizontal overflow from 320px to 1600px', async ({ page }) => {
  await page.goto('/predictions');
  await expect(page.getByRole('heading', { level: 1, name: 'Predictions' })).toBeVisible();
  for (const width of [320, 390, 768, 1000, 1280, 1440, 1600]) {
    await page.setViewportSize({ width, height: 900 });
    await expect
      .poll(
        () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
        { message: `overflow at ${width}px` },
      )
      .toBeLessThanOrEqual(0);
  }
});

test('predictions cards minimise persistently, have no overflow at 320px and 1440px, and pass axe with search active', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/predictions');
  await expect(page.getByRole('table', { name: 'Real guesses' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Tested on past prices' })).toBeVisible();

  // Open history so all four section cards are present.
  const shotWidth = page.viewportSize()?.width;
  if (process.env.SHOT_DIR && (shotWidth === 1440 || shotWidth === 390)) {
    await page.screenshot({ path: `${process.env.SHOT_DIR}/predictions-open-top-${shotWidth}.png`, fullPage: true });
  }
  const firstStockBtn = page.getByRole('list', { name: 'Going up' }).getByRole('button').first();
  const firstSymbol = (await firstStockBtn.textContent())?.trim() ?? '';
  await firstStockBtn.click();
  await expect(page.getByRole('region', { name: /guess history/i })).toBeVisible();

  if (process.env.SHOT_DIR && (shotWidth === 1440 || shotWidth === 390)) {
    await page.screenshot({ path: `${process.env.SHOT_DIR}/predictions-open-${shotWidth}.png` });
  }

  // Search active: run axe check and verify overflow at 320px and 1440px while open.
  const latestRegion = page.getByRole('region', { name: /^Latest guesses ·/ });
  const search = latestRegion.getByRole('searchbox', { name: 'Search guesses' });
  await search.fill(firstSymbol);
  await expect(latestRegion.getByRole('status')).toHaveText(/of \d+ guesses match/);

  if (process.env.SHOT_DIR && (shotWidth === 1440 || shotWidth === 390)) {
    await latestRegion.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env.SHOT_DIR}/predictions-search-${shotWidth}.png`, fullPage: true });
  }

  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect
      .poll(
        () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
        { message: `open overflow at ${width}px` },
      )
      .toBeLessThanOrEqual(0);
  }

  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => ({ id: v.id, targets: v.nodes.slice(0, 5).map((n) => n.target.join(' ')) })),
  ).toEqual([]);

  // Minimise every section card, reload, and verify all stay minimised.
  await page.getByRole('button', { name: 'Minimise Real guesses' }).click();
  await page.getByRole('button', { name: 'Minimise Tested on past prices' }).click();
  await page.getByRole('button', { name: 'Minimise Guess history' }).click();
  await page.getByRole('button', { name: 'Minimise Latest guesses' }).click();

  await expect(page.getByRole('button', { name: 'Open Real guesses' })).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', { name: 'Open Tested on past prices' })).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', { name: 'Open Guess history' })).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', { name: 'Open Latest guesses' })).toHaveAttribute('aria-expanded', 'false');

  // Every minimised card stays full width (no flex-column shrink from align-self: start).
  if (process.env.SHOT_DIR && (shotWidth === 1440 || shotWidth === 390)) {
    await page.setViewportSize({ width: shotWidth, height: 900 });
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${process.env.SHOT_DIR}/predictions-minimised-${shotWidth}.png` });
  }
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect
      .poll(
        () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
        { message: `minimised overflow at ${width}px` },
      )
      .toBeLessThanOrEqual(0);
    for (const name of [/^Real guesses ·/, /^Tested on past prices ·/, /guess history/i, /^Latest guesses ·/]) {
      await expect
        .poll(
          async () => (await page.getByRole('region', { name }).boundingBox())?.width ?? 0,
          { message: `minimised card width for ${name} at ${width}px` },
        )
        .toBeGreaterThan(240);
    }
  }

  // Wait for the debounced preference save (500ms) before reloading.
  await page.waitForTimeout(800);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Predictions' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open Real guesses' })).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', { name: 'Open Tested on past prices' })).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', { name: 'Open Guess history' })).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', { name: 'Open Latest guesses' })).toHaveAttribute('aria-expanded', 'false');
  expect(errors).toEqual([]);
});

test('stock chart switches to 1D intraday view without errors or overflow', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/stocks/RELIANCE');
  const bar = page.locator('[data-chart-toolbar]');
  await expect(bar).toBeVisible();
  const rangeBtn = bar.getByRole('button', { name: /^Range:/ });
  if (await rangeBtn.isVisible()) {
    await rangeBtn.click();
    await page.getByRole('menuitemradio', { name: '1D' }).click();
  } else {
    await bar.getByRole('radio', { name: '1D' }).click();
  }
  await expect(page.getByTestId('intraday-status')).toBeVisible();
  await expect(page.getByTestId('intraday-skipped-indicators')).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});
