import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { utils, write } from 'xlsx';
import { READY, watchErrors } from './support';

// These read real files through the real worker: a unit test calls the reader directly, so only here is the worker's own build exercised.

const KITE = [
  'Instrument,Qty.,Avg. cost,LTP,Invested,Cur. val,P&L,Net chg.,Day chg.',
  'RELIANCE,10,1200.50,1300.00,12005.00,13000.00,995.00,8.29,0.50',
  'TCS,4,3000.00,3100.00,12000.00,12400.00,400.00,3.33,0.10',
  'SGBAUG28,5,5000.00,6000.00,25000.00,30000.00,5000.00,20.00,0.00',
].join('\n');

const STATEMENT = 'src/features/holdings-file/fixtures/fund-statement.pdf';

const file = (page: Page) => page.getByLabel('Holdings file');

async function pickCsv(page: Page) {
  await file(page).setInputFiles({ name: 'Test_Person_1234567890_holdings.csv', mimeType: 'text/csv', buffer: Buffer.from(KITE) });
  await expect(page.getByText('3 holdings found in the file.')).toBeVisible();
}

async function expectNoBlockingViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).include('[role="dialog"]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => ({ id: v.id, targets: v.nodes.map((n) => n.target.join(' ')) }))).toEqual([]);
}

test('a broker file is read, checked, requires a name, and is saved as a new portfolio', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/portfolio');
  await expect(READY['/portfolio'](page)).toBeVisible();
  await page.getByRole('button', { name: 'Upload', exact: true }).click();
  await expect(page.getByLabel('Portfolio name')).toHaveValue('');
  await expectNoBlockingViolations(page);
  await pickCsv(page);
  await expect(page.getByText("1 row can't be used")).toBeVisible();
  await expect(page.getByText(/Test_Person_1234567890/)).toHaveCount(0);
  await expectNoBlockingViolations(page);

  await page.getByRole('button', { name: 'Save 2 holdings' }).click();
  await expect(page.getByRole('alert')).toContainText('Give this portfolio a name.');
  await expect(page.getByLabel('Portfolio name')).toBeFocused();

  await page.getByLabel('Portfolio name').fill('Kite');
  await page.getByRole('button', { name: 'Save 2 holdings' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: 'Kite' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Portfolio: Kite' })).toBeVisible();
  await expect(page.getByText('Holdings · 2', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('a Groww-style workbook is read in the worker without leaking holder details or the file name', async ({ page }) => {
  const errors = watchErrors(page);
  const requests: string[] = [];
  const consoleLines: string[] = [];
  page.on('request', (req) => requests.push(`${req.url()} ${req.postData() ?? ''}`));
  page.on('console', (msg) => consoleLines.push(msg.text()));

  const wb = utils.book_new();
  const rows = [
    ['Name', 'Test Person'],
    ['Unique Client Code', '1234567890'],
    [],
    ['Holdings statement for stocks as on 26-12-2026'],
    [],
    ['Summary'],
    ['Invested Value', 100000],
    ['Closing Value', 112500],
    ['Unrealised P&L', 12500],
    [],
    ['Stock Name', 'ISIN', 'Quantity', 'Average buy price', 'Buy value', 'Closing price', 'Closing value', 'Unrealised P&L'],
    ['RELIANCE INDUSTRIES LTD', 'INE002A01018', 10, 1200, 12000, 1300, 13000, 1000],
    ['NIPPON INDIA ETF NIFTY BEES', 'INF204KB14I2', 200, 300, 60000, 347.5, 69500, 9500],
  ];
  utils.book_append_sheet(wb, utils.aoa_to_sheet(rows), 'Holdings');
  const buf = Buffer.from(write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer);
  const filename = 'Test_Person_1234567890_holdings.xlsx';

  await page.goto('/portfolio');
  await expect(READY['/portfolio'](page)).toBeVisible();
  await page.getByRole('button', { name: 'Upload', exact: true }).click();
  await file(page).setInputFiles({
    name: filename,
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: buf,
  });
  await expect(page.getByText('2 holdings found in the file.')).toBeVisible();
  await expect(page.getByText(/Test_Person_1234567890/)).toHaveCount(0);

  const storage = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }));
  const all = `${requests.join('\n')}\n${storage}\n${consoleLines.join('\n')}\n${page.url()}`;
  for (const secret of ['Test Person', '1234567890', filename]) {
    expect(all).not.toContain(secret);
  }
  expect(errors).toEqual([]);
});

test('the portfolio switcher switches with radio semantics, keeps ?p=, and remembers the choice', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'sidebar return flow runs on desktop');
  const errors = watchErrors(page);
  await page.goto('/portfolio');
  await expect(READY['/portfolio'](page)).toBeVisible();

  const trigger = page.getByRole('button', { name: 'Portfolio: All portfolios' });
  await expect(page.getByRole('heading', { level: 1, name: 'All portfolios' })).toBeVisible();
  await trigger.click();
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitemradio', { name: /All portfolios/ })).toHaveAttribute('aria-checked', 'true');
  await menu.getByRole('menuitemradio', { name: /Long term/ }).click();
  await expect(page).toHaveURL(/\?p=sample-2$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Long term' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Portfolio: Long term' })).toBeVisible();

  // Leave via sidebar and come back: remembered portfolio stays selected.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Markets' }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'My Portfolio' }).click();
  await expect(page.getByRole('button', { name: 'Portfolio: Long term' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('a protected PDF asks for its password, and says when it is wrong', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/portfolio');
  await expect(READY['/portfolio'](page)).toBeVisible();
  await page.getByRole('button', { name: 'Upload', exact: true }).click();
  await file(page).setInputFiles(STATEMENT);
  const password = page.getByLabel('fund-statement.pdf needs its password');
  await password.fill('WRONG');
  await page.getByRole('button', { name: 'Open' }).click();
  await expect(password).toHaveAttribute('aria-invalid', 'true');
  await password.fill('TEST1234');
  await page.getByRole('button', { name: 'Open' }).click();
  await expect(page.getByText('2 holdings found in the file.')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Tracking reads the same files, without quantities', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/tracking');
  await page.getByRole('button', { name: 'Upload a file' }).click();
  await pickCsv(page);
  await expect(page.getByRole('textbox', { name: /^Quantity of/ })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the holdings table at 1440px with the dock open shows every figure without scrolling sideways', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'the desktop project covers the widths');
  await page.goto('/portfolio');
  await expect(READY['/portfolio'](page)).toBeVisible();
  const table = page.getByRole('table', { name: 'Holdings', exact: true });
  await expect(table.getByRole('columnheader', { name: 'Profit or loss' })).toBeVisible();
  const { wide, room } = await table.evaluate((el) => ({ wide: el.scrollWidth, room: (el.parentElement as HTMLElement).clientWidth }));
  expect(wide).toBeLessThanOrEqual(room);
});

test('no page or open switcher scrolls sideways at 360px wide', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'the mobile project covers the phone');
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/portfolio');
  await expect(READY['/portfolio'](page)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Portfolio: All portfolios' }).click();
  await expect(page.getByRole('menu')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('maps switch timeframes cleanly without horizontal overflow', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  const niftyMap = page.getByRole('region', { name: /Nifty 50 map/ });
  await expect(niftyMap).toBeVisible();
  const niftyRange = niftyMap.getByRole('radiogroup', { name: 'Range' }).or(niftyMap.getByRole('button', { name: /^Range:/ }));
  await expect(niftyRange).toBeVisible();
  if (await niftyMap.getByRole('button', { name: /^Range:/ }).isVisible()) {
    await niftyMap.getByRole('button', { name: /^Range:/ }).click();
    await page.getByRole('menuitemradio', { name: '1Y' }).click();
  } else {
    await niftyMap.getByRole('radio', { name: '1Y' }).click();
  }
  await expect(niftyMap.getByRole('heading', { level: 2 })).toContainText('colour = 1-year change');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  await page.goto('/portfolio');
  await expect(READY['/portfolio'](page)).toBeVisible();
  const holdingsMap = page.getByRole('region', { name: /Map · size = value/ });
  await expect(holdingsMap).toBeVisible();
  await expect(holdingsMap.getByText('Shows the price change over the chosen time, not your own profit or loss.')).toBeVisible();
  if (await holdingsMap.getByRole('button', { name: /^Range:/ }).isVisible()) {
    await holdingsMap.getByRole('button', { name: /^Range:/ }).click();
    await page.getByRole('menuitemradio', { name: '1Y' }).click();
  } else {
    await holdingsMap.getByRole('radio', { name: '1Y' }).click();
  }
  await expect(holdingsMap.getByRole('heading', { level: 2 })).toContainText('colour = 1-year change');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  // Switch to My profit or loss (range hidden), verify tooltip/heading/Invested/axe, then switch back (1Y restored).
  const modeGroup = holdingsMap.getByRole('radiogroup', { name: 'Colour by' });
  await modeGroup.getByRole('radio', { name: 'My profit or loss' }).click();
  await expect(holdingsMap.getByRole('heading', { level: 2 })).toContainText('colour = my profit or loss');
  await expect(holdingsMap.getByRole('radiogroup', { name: 'Range' })).toHaveCount(0);
  await expect(holdingsMap.getByRole('button', { name: /^Range:/ })).toHaveCount(0);
  await expect(holdingsMap.getByRole('group', { name: 'Colour scale' })).toContainText('Steps at 2%, 10%, 25% and 50% (my profit or loss).');
  await expect(holdingsMap.getByText('Each tile compares what your holding is worth now with what you paid for it.')).toBeVisible();

  const valuePanel = page.getByRole('region', { name: 'Portfolio value' });
  await expect(valuePanel.getByText('Invested', { exact: true })).toBeVisible();
  await expect(valuePanel.getByText(/Invested and profit or loss cover /)).toBeVisible();

  const firstTile = holdingsMap.getByRole('link').first();
  await firstTile.focus();
  await expect(firstTile).toBeFocused();
  await firstTile.hover();
  await expect(page.getByRole('tooltip').first()).toBeVisible();

  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  // Same rule as a11y.spec.ts: unlabelled desktop treemap tiles are exempt under WCAG 2.5.8 (essential layout).
  const counted = violations
    .map((v) => (v.id === 'target-size' ? { ...v, nodes: v.nodes.filter((n) => !n.html.includes('data-label="none"')) } : v))
    .filter((v) => v.nodes.length > 0);
  expect(
    counted
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => ({ id: v.id, targets: v.nodes.slice(0, 5).map((n) => n.target.join(' ')) })),
  ).toEqual([]);

  await modeGroup.getByRole('radio', { name: 'Price change' }).click();
  await expect(holdingsMap.getByRole('heading', { level: 2 })).toContainText('colour = 1-year change');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test('a second tab masks the page, open upload dialog portal and toasts during a sibling switch, and keeps the draft when confirmed', async ({ context }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'two-tab switch test runs on desktop');
  const tab1 = await context.newPage();
  const tab2 = await context.newPage();
  const errors = watchErrors(tab1);
  try {
    await tab1.goto('/portfolio');
    await expect(READY['/portfolio'](tab1)).toBeVisible();
    await tab1.getByRole('button', { name: 'Upload', exact: true }).click();
    await tab1.getByLabel('Portfolio name').fill('OpenDraft');
    await pickCsv(tab1);

    await tab2.goto('/portfolio');
    await expect(READY['/portfolio'](tab2)).toBeVisible();

    // Simulate Tab 2 starting Switch account / Sign out immediately.
    await tab2.evaluate(() => {
      const ch = new BroadcastChannel('finaimine:ui-auth');
      ch.postMessage(`pending:${Date.now()}:test`);
      ch.close();
    });

    await expect(tab1.locator('html')).toHaveAttribute('data-auth-masked', 'true');
    const dialogHidden = await tab1.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]');
      const root = document.getElementById('root');
      return {
        rootInert: root?.hasAttribute('inert') ?? false,
        dialogInert: dialog?.closest('body > *')?.hasAttribute('inert') ?? false,
        dialogVisibility: dialog ? getComputedStyle(dialog).visibility : 'missing',
      };
    });
    expect(dialogHidden).toEqual({ rootInert: true, dialogInert: true, dialogVisibility: 'hidden' });

    // Confirm same account completed: mask lifts and draft remains intact.
    await tab2.evaluate(() => {
      const ch = new BroadcastChannel('finaimine:ui-auth');
      ch.postMessage(`changed:${Date.now()}:test`);
      ch.close();
    });
    await expect(tab1.locator('html')).not.toHaveAttribute('data-auth-masked', 'true');
    await expect(tab1.getByLabel('Portfolio name')).toHaveValue('OpenDraft');
    await expect(tab1.getByRole('dialog')).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await tab1.close();
    await tab2.close();
  }
});
