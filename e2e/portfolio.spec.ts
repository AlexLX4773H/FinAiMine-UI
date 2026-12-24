import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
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
  await file(page).setInputFiles({ name: 'holdings.csv', mimeType: 'text/csv', buffer: Buffer.from(KITE) });
  await expect(page.getByText('3 holdings found in holdings.csv.')).toBeVisible();
}

async function expectNoBlockingViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).include('[role="dialog"]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => ({ id: v.id, targets: v.nodes.map((n) => n.target.join(' ')) }))).toEqual([]);
}

test('a broker file is read, checked and saved as a portfolio', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/portfolio');
  await expect(READY['/portfolio'](page)).toBeVisible();
  await page.getByRole('button', { name: 'Upload', exact: true }).click();
  await expectNoBlockingViolations(page);
  await pickCsv(page);
  await expect(page.getByText("1 row can't be used")).toBeVisible();
  await expectNoBlockingViolations(page);
  await page.getByLabel('Portfolio name').fill('Kite');
  await page.getByRole('button', { name: 'Save 2 holdings' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Portfolio' })).toContainText('Kite');
  await expect(page.getByText('Holdings · 2', { exact: true })).toBeVisible();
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
  await expect(page.getByText('2 holdings found in fund-statement.pdf.')).toBeVisible();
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

test('no page of the portfolio scrolls sideways on a phone', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'the mobile project covers the phone');
  await page.goto('/portfolio');
  await expect(READY['/portfolio'](page)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
