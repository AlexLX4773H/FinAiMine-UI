import { expect, test } from '@playwright/test';

// At 1440px the default columns of the stock and fund tables fit beside the sidebar and the dock: no sideways scroll, the last
// column's header whole (its sort icon too) and its cells padded off the frame.
for (const path of ['/stocks', '/funds']) {
  test(`the ${path} table fits its frame at 1440px, with the last column whole`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'the desktop project covers the widths');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(path);
    const head = page.getByRole('columnheader', { name: /30 sessions/ });
    await expect(head).toBeVisible();
    const fit = await page.evaluate(() => {
      const table = document.querySelector('main table') as HTMLElement;
      const frame = table.closest('[class*="frame"]') as HTMLElement;
      const scroller = [...document.querySelectorAll('main *')].find((el) => el.contains(table) && el.scrollWidth > el.clientWidth + 1);
      const th = [...table.querySelectorAll('th')].pop() as HTMLElement;
      const button = th.querySelector('button') as HTMLElement;
      const cell = [...table.querySelectorAll('tbody tr')][1].querySelector('td:last-child') as HTMLElement;
      const mark = cell.querySelector('svg') as SVGElement;
      const edge = frame.getBoundingClientRect().right;
      return {
        scrolls: scroller !== undefined,
        headRoom: edge - button.getBoundingClientRect().right,
        sparkRoom: edge - mark.getBoundingClientRect().right,
      };
    });
    expect(fit.scrolls).toBe(false);
    // The sort button (icon and all) sits inside the frame with the cell's padding after it, and so does the line.
    expect(fit.headRoom).toBeGreaterThanOrEqual(8);
    expect(fit.sparkRoom).toBeGreaterThanOrEqual(8);
  });
}

// At 1200px the table may scroll sideways; the end of it is whole all the same.
test('the stocks table at 1200px scrolls to a whole last column', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'the desktop project covers the widths');
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.goto('/stocks');
  const head = page.getByRole('columnheader', { name: /30 sessions/ });
  await head.scrollIntoViewIfNeeded();
  await expect(head).toBeVisible();
  const room = await page.evaluate(() => {
    const table = document.querySelector('main table') as HTMLElement;
    const scroller = [...document.querySelectorAll('main *')].find((el) => el.contains(table) && el.scrollWidth > el.clientWidth + 1) as HTMLElement;
    scroller.scrollLeft = scroller.scrollWidth;
    const button = ([...table.querySelectorAll('th')].pop() as HTMLElement).querySelector('button') as HTMLElement;
    return scroller.getBoundingClientRect().right - button.getBoundingClientRect().right;
  });
  expect(room).toBeGreaterThanOrEqual(8);
});

// The names outrank the padding: at 1440px with the dock open the common names are not cut.
test('the stocks table shows common company names whole at 1440px with the dock open', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'the desktop project covers the widths');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/stocks');
  await expect(page.getByRole('columnheader', { name: /30 sessions/ })).toBeVisible();
  for (const name of ['Asian Paints', 'Bajaj Finserv', 'Bharti Airtel', 'Bharat Electronics', 'Adani Enterprises', 'HDFC Bank', 'Eicher Motors']) {
    const cell = page.locator('main td span[title]', { hasText: new RegExp(`^${name}$`) }).first();
    await expect(cell, name).toBeVisible();
    const cut = await cell.evaluate((el) => el.scrollWidth > el.clientWidth);
    expect(cut, `${name} is cut`).toBe(false);
  }
});
