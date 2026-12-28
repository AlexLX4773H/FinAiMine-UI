import { expect, test, type Locator } from '@playwright/test';

// Design 8.3: the chart's toolbar is one row from 1200px wide; below that it may wrap. With the dock open or closed.
const rangeControl = (bar: Locator) =>
  bar.getByRole('radiogroup', { name: 'Range' }).or(bar.getByRole('button', { name: /^Range:/ }));

for (const dock of ['open', 'closed'] as const) {
  for (const width of [1440, 1280, 1200]) {
    test(`the stock chart toolbar is one row at ${width}px with the dock ${dock}`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop', 'the desktop project covers the widths');
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/stocks/RELIANCE');
      const bar = page.locator('[data-chart-toolbar]');
      await expect(bar).toBeVisible();
      await expect(rangeControl(bar)).toBeVisible();
      if (dock === 'closed') {
        await page.getByRole('button', { name: 'Collapse dock' }).click();
        await expect(page.getByRole('button', { name: 'Open dock' })).toBeVisible();
      }
      // Every child of the bar is centred on one line: a wrapped row would sit a button's height lower.
      const centres = await bar.locator(':scope > *').evaluateAll((els) =>
        els.map((el) => {
          const box = el.getBoundingClientRect();
          return box.top + box.height / 2;
        }),
      );
      expect(centres.length).toBeGreaterThanOrEqual(7);
      expect(Math.max(...centres) - Math.min(...centres)).toBeLessThan(4);
      // And nothing is pushed out of the bar.
      const fits = await bar.evaluate((el) => el.scrollWidth <= el.clientWidth);
      expect(fits).toBe(true);
    });
  }
}

test('no horizontal overflow on stock toolbar from 320px up', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'mobile checks narrow widths');
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/stocks/RELIANCE');
    const bar = page.locator('[data-chart-toolbar]');
    await expect(bar).toBeVisible();
    await expect(bar.getByRole('button', { name: /^Range:/ })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  }
});

// Formula and Compare are what make the chart the user's own: at the default desktop width, with the dock open, they have
// their words. The layout button and undo and redo give up their place on the bar to make the room, and are in "More".
test('Formula and Compare show their words at 1440px with the dock open, and Layout, Undo and Redo are in More', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'the desktop project covers the widths');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/stocks/RELIANCE');
  const bar = page.locator('[data-chart-toolbar]');
  await expect(bar).toBeVisible();
  for (const name of ['Formula', 'Compare']) {
    const button = bar.getByRole('button', { name, exact: true });
    await expect(button).toBeVisible();
    // The words are painted, not only in the page: the button is wider than an icon and its text has a box.
    const painted = await button.evaluate((el) => {
      const label = el.querySelector('span');
      const box = label?.getBoundingClientRect();
      return el.getBoundingClientRect().width > 40 && box !== undefined && box.width > 20 && box.height > 8;
    });
    expect(painted).toBe(true);
  }
  await expect(bar.getByRole('button', { name: 'Layout' })).toHaveCount(0);
  await expect(bar.getByRole('button', { name: 'Undo' })).toHaveCount(0);
  const more = bar.getByRole('button', { name: 'More' });
  await more.click();
  await expect(page.getByRole('menuitem', { name: /^Undo/ })).toContainText('Ctrl Z');
  await expect(page.getByRole('menuitem', { name: /^Redo/ })).toBeVisible();
  await page.getByRole('menuitem', { name: /^Layout/ }).click();
  // The layout menu opens from the same place, and Escape puts focus back on More.
  await expect(page.getByRole('menuitem', { name: 'Reset this chart' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
});

// With the dock closed there is room for every word: Layout stays on the bar.
test('with the dock closed at 1440px the layout button is back on the bar', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'the desktop project covers the widths');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/stocks/RELIANCE');
  await page.getByRole('button', { name: 'Collapse dock' }).click();
  await expect(page.locator('[data-chart-toolbar]').getByRole('button', { name: 'Layout' })).toBeVisible();
});

// Design 8.5: a fund's toolbar is reduced to the ranges, the formula, Compare and Layout, and is one row from 1200px wide.
for (const width of [1440, 1280, 1200]) {
  test(`the fund chart toolbar is one row at ${width}px`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'the desktop project covers the widths');
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/funds/900108');
    const bar = page.locator('[data-chart-toolbar]');
    await expect(bar).toBeVisible();
    await expect(rangeControl(bar)).toBeVisible();
    await expect(bar.getByRole('radiogroup', { name: 'Interval' })).toHaveCount(0);
    await expect(bar.getByRole('button', { name: /Indicators/ })).toHaveCount(0);
    const centres = await bar.locator(':scope > *').evaluateAll((els) =>
      els.map((el) => {
        const box = el.getBoundingClientRect();
        return box.top + box.height / 2;
      }),
    );
    expect(centres.length).toBeGreaterThanOrEqual(4);
    expect(Math.max(...centres) - Math.min(...centres)).toBeLessThan(4);
    const fits = await bar.evaluate((el) => el.scrollWidth <= el.clientWidth);
    expect(fits).toBe(true);
    // The page itself does not scroll (design 8.3, which the fund page follows).
    const scrolls = await page.evaluate(() => document.documentElement.scrollHeight > document.documentElement.clientHeight);
    expect(scrolls).toBe(false);
  });
}
