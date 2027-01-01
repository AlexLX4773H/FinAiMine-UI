import { expect, test, type Page } from '@playwright/test';
import { watchErrors } from './support';

// The chart is drawn on a canvas, so these specs act the way a person does (keyboard and pointer) and read the result
// from the page's own text: the legend, the compare legend, the drawing bar and what was saved.

/** Opens a stock and waits for the chart and its saved drawings, which the drawing bar enables once they are on it. */
async function openStock(page: Page, symbol = 'RELIANCE') {
  await page.goto(`/stocks/${symbol}`);
  const stage = page.getByRole('group', { name: `${symbol} price chart` });
  await expect(stage).toBeVisible();
  return stage;
}

/** The saved drawings of a stock, whichever user the build signs in as: the key ends `drawings:<SYMBOL>`. */
async function savedDrawings(page: Page, symbol: string): Promise<unknown> {
  return page.evaluate((suffix) => {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key !== null && key.endsWith(suffix)) return JSON.parse(localStorage.getItem(key) ?? 'null');
    }
    return null;
  }, `:drawings:${symbol}`);
}

test('RSI is added from the Indicators menu and appears in the legend', async ({ page }) => {
  const errors = watchErrors(page);
  const stage = await openStock(page);
  await expect(page.getByRole('group', { name: /^RSI/ })).toHaveCount(0);

  await page.getByRole('button', { name: 'Indicators' }).click();
  const search = page.getByRole('combobox', { name: 'Search indicators' });
  await expect(search).toBeFocused();
  await search.fill('RSI');
  await page.getByRole('option', { name: /^RSI/ }).first().click();

  const legend = page.getByRole('group', { name: 'RSI 14' });
  await expect(legend).toBeVisible();
  await expect(legend).toContainText('RSI');
  // The menu says it is on the chart, and Hide and Remove are on the legend row.
  await expect(page.getByRole('option', { name: /^RSI/ }).first()).toContainText('On chart');
  await expect(legend.getByRole('button', { name: 'Remove RSI 14' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(stage).toBeVisible();
  expect(errors).toEqual([]);
});

test('a trend line is drawn with Alt+T and two clicks, and survives a reload', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'Drawing tools need a larger screen.');
  const errors = watchErrors(page);
  const stage = await openStock(page);
  const remove = page.getByRole('button', { name: 'Remove all drawings' });
  // Nothing to remove yet, which the bar says by switching the button off. It is off while the saved ones load, too.
  await expect(remove).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByRole('button', { name: /^Trend line/ })).not.toHaveAttribute('aria-disabled', 'true');

  await stage.focus();
  await page.keyboard.press('Alt+t');
  await expect(page.getByRole('button', { name: /^Trend line/ })).toHaveAttribute('aria-pressed', 'true');

  const box = await stage.boundingBox();
  if (box === null) throw new Error('the chart has no box');
  await page.mouse.click(box.x + box.width * 0.35, box.y + box.height * 0.3);
  await page.mouse.click(box.x + box.width * 0.65, box.y + box.height * 0.4);

  // Placed: the tool goes back to the cursor, and there is now a drawing to remove.
  await expect(page.getByRole('button', { name: /^Trend line/ })).toHaveAttribute('aria-pressed', 'false');
  await expect(remove).not.toHaveAttribute('aria-disabled', 'true');
  // Saved under this stock's key after the saving pause.
  await expect.poll(() => savedDrawings(page, 'RELIANCE'), { timeout: 10_000 }).not.toBeNull();

  await page.reload();
  await expect(page.getByRole('group', { name: 'RELIANCE price chart' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove all drawings' })).not.toHaveAttribute('aria-disabled', 'true');
  // A different stock does not get it.
  await openStock(page, 'TCS');
  await expect(page.getByRole('button', { name: 'Remove all drawings' })).toHaveAttribute('aria-disabled', 'true');
  expect(errors).toEqual([]);
});

test('a drawing is selected and deleted from the keyboard: ] to select, Escape to let go, Delete to remove', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'Drawing tools need a larger screen.');
  const errors = watchErrors(page);
  const stage = await openStock(page);
  const remove = page.getByRole('button', { name: 'Remove all drawings' });
  const styleBar = page.getByRole('toolbar', { name: 'Selected drawing' });
  // Placing a new drawing needs a pointer; everything after that is the keyboard's.
  await stage.focus();
  await page.keyboard.press('Alt+t');
  const box = await stage.boundingBox();
  if (box === null) throw new Error('the chart has no box');
  await page.mouse.click(box.x + box.width * 0.35, box.y + box.height * 0.3);
  await page.mouse.click(box.x + box.width * 0.65, box.y + box.height * 0.4);
  await expect(remove).not.toHaveAttribute('aria-disabled', 'true');

  // A drawing that has just been placed is selected; Esc lets it go and the drawing stays.
  await expect(styleBar).toBeVisible();
  await stage.focus();
  await page.keyboard.press('Escape');
  await expect(styleBar).toHaveCount(0);
  await expect(remove).not.toHaveAttribute('aria-disabled', 'true');

  // ] selects it again: the style bar is back, and the chart says which drawing of how many.
  await page.keyboard.press(']');
  await expect(styleBar).toBeVisible();
  await expect(stage.getByRole('status')).toHaveText('Trend line selected, 1 of 1');

  await page.keyboard.press('Delete');
  await expect(styleBar).toHaveCount(0);
  await expect(remove).toHaveAttribute('aria-disabled', 'true');
  await expect(stage.getByRole('status')).toHaveText('Trend line deleted');
  expect(errors).toEqual([]);
});

test('a formula plots and shows in the legend', async ({ page }) => {
  const errors = watchErrors(page);
  await openStock(page);
  await page.getByRole('button', { name: 'Formula', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Formula editor' });
  await expect(panel).toBeVisible();
  const expression = 'close - sma(close, 20)';
  await panel.getByRole('combobox', { name: 'Formula expression' }).fill(expression);
  // It is previewed while it is typed.
  await expect(page.getByRole('group', { name: `${expression} (preview)` })).toBeVisible();
  await panel.getByRole('button', { name: 'Apply once' }).click();
  await expect(panel).toHaveCount(0);
  // Plotted: it is in the legend under its expression, no longer a preview.
  await expect(page.getByRole('group', { name: expression, exact: true })).toBeVisible();
  await expect(page.getByRole('group', { name: `${expression} (preview)` })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Compare with the Nifty 50 puts the chart on a percent scale', async ({ page }) => {
  const errors = watchErrors(page);
  await openStock(page);
  await expect(page.getByTestId('compare-legend')).toHaveCount(0);
  await page.getByRole('button', { name: /^Compare/ }).click();
  const nifty = page.getByRole('list', { name: 'Quick add' }).getByRole('button', { name: 'Nifty 50' });
  await nifty.click();
  await expect(nifty).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');

  const legend = page.getByTestId('compare-legend');
  await expect(legend).toBeVisible();
  await expect(legend).toContainText('% change from');
  const row = legend.getByRole('group', { name: /^Nifty 50/ });
  await expect(row).toBeVisible();
  // A real signed percentage, not a dash.
  await expect(row).toContainText(/[+\u2212]\d[\d,]*\.\d{2}%|0\.00%/);
  expect(errors).toEqual([]);
});

test('on a phone the drawing tools are left out and the menu says why', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'the desktop project has the drawing column');
  await openStock(page);
  await expect(page.getByRole('toolbar', { name: 'Drawing tools' })).toHaveCount(0);
  await page.getByRole('button', { name: 'More' }).click();
  await expect(page.getByText('Drawing tools need a larger screen.')).toBeVisible();
});
