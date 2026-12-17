import { expect, test } from '@playwright/test';

// Design 8.3: the chart's toolbar is one row from 1200px wide; below that it may wrap.
for (const width of [1440, 1280, 1200]) {
  test(`the stock chart toolbar is one row at ${width}px`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'the desktop project covers the widths');
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/stocks/RELIANCE');
    const bar = page.locator('[data-chart-toolbar]');
    await expect(bar).toBeVisible();
    await expect(bar.getByRole('radiogroup', { name: 'Range' })).toBeVisible();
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
