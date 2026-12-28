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

  const boardBox = await page.getByRole('heading', { level: 2, name: /Models ·/ }).boundingBox();
  const historyBox = await history.boundingBox();
  const latestBox = await page.getByRole('heading', { level: 2, name: /Latest guesses ·/ }).boundingBox();
  expect(boardBox && historyBox && latestBox).toBeTruthy();
  expect(historyBox!.y).toBeGreaterThan(boardBox!.y);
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
