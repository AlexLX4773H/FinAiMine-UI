import { expect, test, type Locator, type Page } from '@playwright/test';
import { READY, watchErrors } from './support';

async function dragByX(page: Page, handle: Locator, deltaX: number) {
  const box = await handle.boundingBox();
  if (!box) throw new Error('Resize handle has no bounding box');
  const startX = box.x + box.width / 2;
  const startY = box.y + Math.min(120, box.height / 2);
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + deltaX, startY, { steps: 6 });
  await page.mouse.up();
}

async function widthOf(locator: Locator): Promise<number> {
  const box = await locator.boundingBox();
  if (!box) throw new Error('Element has no bounding box');
  return Math.round(box.width);
}

async function waitForSavedWidths(page: Page, expected: { sidebar?: number; dock?: number }) {
  await expect
    .poll(async () =>
      page.evaluate(() => {
        for (let i = 0; i < window.localStorage.length; i += 1) {
          const key = window.localStorage.key(i);
          if (key && key.endsWith(':prefs')) {
            const raw = window.localStorage.getItem(key);
            if (!raw) return null;
            const parsed = JSON.parse(raw) as { value?: { panelWidths?: Record<string, number> } };
            return parsed.value?.panelWidths ?? null;
          }
        }
        return null;
      }),
    )
    .toEqual(expected);
}

test('side bars can be dragged wider, persist across reload, and reset cleanly', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'Resizable side bars only apply above the mobile band.');
  const errors = watchErrors(page);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(READY['/'](page)).toBeVisible();

  const sidebar = page.getByRole('navigation', { name: 'Main' });
  const main = page.getByRole('main');
  // The dock column div owns the 1px left border (the inner <aside> is 1px narrower).
  const dock = page.getByRole('complementary', { name: 'Dock' }).locator('..');
  const leftHandle = page.getByRole('separator', { name: 'Resize left bar' });
  const rightHandle = page.getByRole('separator', { name: 'Resize right bar' });
  const reset = page.getByRole('button', { name: 'Reset widths' });

  await expect(reset).toHaveAttribute('aria-disabled', 'true');
  expect(await widthOf(sidebar)).toBe(220);
  expect(await widthOf(dock)).toBe(320);

  // The dock hit area stays on the dock side so it never covers the page scrollbar.
  const mainBox = await main.boundingBox();
  const rightHandleBox = await rightHandle.boundingBox();
  expect(mainBox && rightHandleBox && rightHandleBox.x >= mainBox.x + mainBox.width - 1).toBe(true);

  await dragByX(page, leftHandle, 80);
  await dragByX(page, rightHandle, -100);
  await expect.poll(() => widthOf(sidebar)).toBe(300);
  await expect.poll(() => widthOf(dock)).toBe(420);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await waitForSavedWidths(page, { sidebar: 300, dock: 420 });
  await page.reload();
  await expect(READY['/'](page)).toBeVisible();
  await expect.poll(() => widthOf(sidebar)).toBe(300);
  await expect.poll(() => widthOf(dock)).toBe(420);

  await expect(reset).not.toHaveAttribute('aria-disabled');
  await reset.focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => widthOf(sidebar)).toBe(220);
  await expect.poll(() => widthOf(dock)).toBe(320);
  await expect(reset).toHaveAttribute('aria-disabled', 'true');
  await expect(reset).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('page keeps at least 480px at 1200px and the top bar does not overflow at 960px', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'Desktop viewport check.');
  const errors = watchErrors(page);

  await page.setViewportSize({ width: 1500, height: 900 });
  await page.goto('/');
  await expect(READY['/'](page)).toBeVisible();

  const leftHandle = page.getByRole('separator', { name: 'Resize left bar' });
  const rightHandle = page.getByRole('separator', { name: 'Resize right bar' });
  const main = page.getByRole('main');

  // Make both side bars wide at 1500px (400 + 620 leaves 480px for the page).
  await dragByX(page, leftHandle, 220);
  await dragByX(page, rightHandle, -340);
  await expect.poll(() => widthOf(main)).toBeGreaterThanOrEqual(480);

  // Shrink to 1200px: page still keeps at least 480px and never scrolls sideways.
  await page.setViewportSize({ width: 1200, height: 800 });
  await expect.poll(() => widthOf(main)).toBeGreaterThanOrEqual(480);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // Shrink to 960px: top bar does not overflow and Reset widths keeps its accessible name.
  await page.setViewportSize({ width: 960, height: 800 });
  const header = page.locator('header').first();
  await expect(page.getByRole('button', { name: 'Reset widths' })).toBeVisible();
  expect(
    await header.evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});
