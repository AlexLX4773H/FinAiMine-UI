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

test('minimising panels shrinks them to heading height, persists across reload, isolates pages, and reopens charts/maps cleanly', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'desktop project covers 1440, 1100 and 390 widths');
  const errors = watchErrors(page);

  await page.goto('/');
  await expect(READY['/'](page)).toBeVisible();

  const marketNames = ['Nifty 50', 'Breadth', 'Movers', 'Nifty 50 map', 'News sentiment'];
  if (await page.getByRole('button', { name: 'Minimise Model' }).count()) marketNames.push('Model');

  for (const name of marketNames) {
    const closeBtn = page.getByRole('button', { name: `Minimise ${name}`, exact: true });
    await closeBtn.click();
    const openBtn = page.getByRole('button', { name: `Open ${name}`, exact: true });
    await expect(openBtn).toHaveAttribute('aria-expanded', 'false');
    await openBtn.click();
    await expect(page.getByRole('button', { name: `Minimise ${name}`, exact: true })).toHaveAttribute('aria-expanded', 'true');
  }

  // Reopened chart and map have real dimensions.
  const niftyBox = await page.getByRole('region', { name: 'Nifty 50', exact: true }).getByRole('img', { name: /^Nifty 50 close/ }).boundingBox();
  const mapBox = await page.getByRole('region', { name: /Nifty 50 map/ }).locator('ul').first().boundingBox();
  expect((niftyBox?.width ?? 0) > 100 && (niftyBox?.height ?? 0) > 80).toBe(true);
  expect((mapBox?.width ?? 0) > 100 && (mapBox?.height ?? 0) > 80).toBe(true);

  // Minimise Nifty 50 and Breadth check across 1440, 1100 and 390 px: minimised tile stays heading-bar height beside tall open neighbour.
  await page.getByRole('button', { name: 'Minimise Nifty 50', exact: true }).click();
  for (const width of [1440, 1100, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const closedBox = await page.getByRole('region', { name: 'Nifty 50', exact: true }).boundingBox();
    const openBox = await page.getByRole('region', { name: 'Breadth', exact: true }).boundingBox();
    expect(closedBox, `Nifty box at ${width}`).toBeTruthy();
    expect(openBox, `Breadth box at ${width}`).toBeTruthy();
    expect(closedBox!.height, `Minimised Nifty height at ${width}`).toBeLessThanOrEqual(72);
    expect(openBox!.height, `Open Breadth height at ${width}`).toBeGreaterThan(closedBox!.height + 20);
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  // Wait for prefs save, then reload and verify persistence.
  await page.waitForTimeout(700);
  await page.reload();
  await expect(READY['/'](page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open Nifty 50', exact: true })).toHaveAttribute('aria-expanded', 'false');
  await page.getByRole('button', { name: 'Open Nifty 50', exact: true }).click();

  // Top-right arrow stays at the exact same position relative to the tile when opened and closed across 1440, 960 and 390 px.
  const assertFixedTopRight = async (regionName: string | RegExp, label: string, width: number) => {
    const region = page.getByRole('region', { name: regionName, exact: typeof regionName === 'string' });
    await region.scrollIntoViewIfNeeded();
    const closeBtn = region.getByRole('button', { name: `Minimise ${label}`, exact: true });
    const openTileBox = await region.boundingBox();
    const openBtnBox = await closeBtn.boundingBox();
    expect(openTileBox && openBtnBox, `${label} open boxes at ${width}`).toBeTruthy();
    const openRightOffset = openTileBox!.x + openTileBox!.width - (openBtnBox!.x + openBtnBox!.width);
    const openTopOffset = openBtnBox!.y - openTileBox!.y;
    expect(openRightOffset, `${label} right-aligned at ${width}`).toBeLessThanOrEqual(24);
    expect(openTopOffset, `${label} top-aligned at ${width}`).toBeLessThanOrEqual(24);

    await closeBtn.click();
    const openBtn = region.getByRole('button', { name: `Open ${label}`, exact: true });
    const closedTileBox = await region.boundingBox();
    const closedBtnBox = await openBtn.boundingBox();
    expect(closedTileBox && closedBtnBox, `${label} closed boxes at ${width}`).toBeTruthy();
    const closedRightOffset = closedTileBox!.x + closedTileBox!.width - (closedBtnBox!.x + closedBtnBox!.width);
    const closedTopOffset = closedBtnBox!.y - closedTileBox!.y;
    expect(Math.abs(openRightOffset - closedRightOffset), `${label} x shift at ${width}`).toBeLessThanOrEqual(1);
    expect(Math.abs(openTopOffset - closedTopOffset), `${label} y shift at ${width}`).toBeLessThanOrEqual(1);
    await openBtn.click();
  };

  for (const width of [1440, 960, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await assertFixedTopRight('Nifty 50', 'Nifty 50', width);
    await assertFixedTopRight(/Nifty 50 map/, 'Nifty 50 map', width);
    if (process.env.SHOT_DIR) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `${process.env.SHOT_DIR}/markets-${width}.png`, fullPage: true });
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  // Cross-page isolation: Portfolio value stays open.
  await page.goto('/portfolio');
  await expect(READY['/portfolio'](page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Minimise Portfolio value', exact: true })).toHaveAttribute('aria-expanded', 'true');

  for (const width of [1440, 960, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await assertFixedTopRight('Portfolio value', 'Portfolio value', width);
    await assertFixedTopRight(/Map · size = value/, 'Map', width);
    if (process.env.SHOT_DIR) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `${process.env.SHOT_DIR}/portfolio-${width}.png`, fullPage: true });
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  // Minimise Portfolio value beside open Up and down at 1440, 1100, 390 px.
  await page.getByRole('button', { name: 'Minimise Portfolio value', exact: true }).click();
  for (const width of [1440, 1100, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const closedBox = await page.getByRole('region', { name: 'Portfolio value', exact: true }).boundingBox();
    const openBox = await page.getByRole('region', { name: 'Up and down', exact: true }).boundingBox();
    expect(closedBox!.height, `Minimised Portfolio value height at ${width}`).toBeLessThanOrEqual(72);
    expect(openBox!.height, `Open Up and down height at ${width}`).toBeGreaterThan(closedBox!.height + 20);
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  // Reopen Portfolio value and check all other portfolio panels collapse/reopen.
  const portfolioNames = ['Portfolio value', 'Up and down', 'Holdings', 'Movers', 'Map', 'News sentiment'];
  if (await page.getByRole('button', { name: 'Minimise Model' }).count()) portfolioNames.push('Model');
  await page.getByRole('button', { name: 'Open Portfolio value', exact: true }).click();
  for (const name of portfolioNames) {
    await page.getByRole('button', { name: `Minimise ${name}`, exact: true }).click();
    await expect(page.getByRole('button', { name: `Open ${name}`, exact: true })).toHaveAttribute('aria-expanded', 'false');
    await page.getByRole('button', { name: `Open ${name}`, exact: true }).click();
    await expect(page.getByRole('button', { name: `Minimise ${name}`, exact: true })).toHaveAttribute('aria-expanded', 'true');
  }

  const pChartBox = await page.getByRole('region', { name: 'Portfolio value', exact: true }).getByRole('img', { name: /^Your holdings/ }).boundingBox();
  const pMapBox = await page.getByRole('region', { name: /Map · size = value/ }).locator('ul').first().boundingBox();
  expect((pChartBox?.width ?? 0) > 100 && (pChartBox?.height ?? 0) > 80).toBe(true);
  expect((pMapBox?.width ?? 0) > 100 && (pMapBox?.height ?? 0) > 80).toBe(true);

  expect(errors).toEqual([]);
});

test('stock details dock renders Fundamentals, Financial performance (with losses below zero), and Shareholding tabs', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/stocks/ETERNAL');
  await expect(page.getByRole('heading', { level: 1, name: 'ETERNAL' })).toBeVisible();

  const fundSection = page.getByRole('region', { name: 'Fundamentals' });
  await expect(fundSection.getByText('ROE')).toBeVisible();
  await expect(fundSection.getByText('Book value')).toBeVisible();
  await expect(fundSection.getByText('Sector P/E')).toBeVisible();

  const finSection = page.getByRole('region', { name: 'Financial performance' });
  await expect(finSection.getByText('Values in ₹ Cr · Source: NSE filings')).toBeVisible();
  await finSection.getByRole('radio', { name: 'Profit' }).click();
  await expect(finSection.getByText(/Loss (narrowed|widened)/)).toBeVisible();
  await finSection.getByRole('radio', { name: 'Yearly' }).click();
  await expect(finSection.getByText(/Profit · FY '/)).toBeVisible();

  const shSection = page.getByRole('region', { name: 'Shareholding' });
  const tabs = shSection.getByRole('tablist', { name: 'Shareholding quarters' }).getByRole('tab');
  await expect(tabs).toHaveCount(5);
  await expect(shSection.getByText('Source: NSE filings')).toBeVisible();

  if (process.env.SHOT_DIR && page.viewportSize()?.width === 1440) {
    // Capture quarterly Profit loss bars + Shareholding + Fundamentals scrolled cleanly into view.
    await finSection.getByRole('radio', { name: 'Quarterly' }).click();
    await finSection.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env.SHOT_DIR}/stock-eternal-financials-1440.png` });
    await fundSection.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env.SHOT_DIR}/stock-eternal-fundamentals-1440.png` });
    await shSection.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env.SHOT_DIR}/stock-eternal-shareholding-1440.png` });
  }
  expect(errors).toEqual([]);
});
