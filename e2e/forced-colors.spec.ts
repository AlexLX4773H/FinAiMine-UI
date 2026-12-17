import { expect, test } from '@playwright/test';
import { READY } from './support';

// With forced colours on (Windows high contrast) the browser drops fills, gradients and shadows, so the hatch that tells a fall from
// a gain is gone. What is left must still tell them apart: system colours and borders. Read from the page's own computed style.
test.use({ forcedColors: 'active' });

test('up and down still differ on the Markets page when colours are forced', async ({ page }, testInfo) => {
  await page.goto('/');
  await expect(READY['/'](page)).toBeVisible();

  const look = (selector: string) =>
    page.locator(selector).first().evaluate((el) => {
      const s = getComputedStyle(el);
      return { fill: s.backgroundColor, border: s.borderTopStyle, borderWidth: s.borderTopWidth };
    });

  // The Breadth bar holds numbers, so it is told by its line, not by a fill the browser puts text-backing over: solid for up, dashed for down.
  await expect(page.locator('[data-segment][data-tone="down"]').first()).toBeVisible();
  const up = await look('[data-segment][data-tone="up"]');
  const down = await look('[data-segment][data-tone="down"]');
  expect(down.border).toBe('dashed');
  expect(up.border).toBe('solid');

  // The keys of its legend match the segments.
  const keyUp = await look('li > [data-tone="up"]');
  const keyDown = await look('li > [data-tone="down"]');
  expect(keyDown.border).toBe('dashed');
  expect(keyDown.fill).not.toBe(keyUp.fill);

  // The sentiment strip.
  const partUp = await look('[data-day] [data-tone="up"]');
  const partDown = await look('[data-day] [data-tone="down"]');
  expect(partDown.border).toBe('dashed');
  expect(partDown.fill).not.toBe(partUp.fill);

  // The map: a falling tile is outlined with a dashed line and a rising one has a solid line, labelled or not; the legend's swatches match.
  await expect(page.locator('a[data-pole="down"][data-label="none"]').first()).toBeVisible();
  const tileUp = await look('a[data-pole="up"][data-label="full"]');
  const tileDown = await look('a[data-pole="down"][data-label="full"]');
  const tileDownSmall = await look('a[data-pole="down"][data-label="none"]');
  expect(tileDown.border).toBe('dashed');
  expect(tileDownSmall.border).toBe('dashed');
  expect(tileUp.border).toBe('solid');
  const swatchUp = await look('[data-testid="swatch"][data-pole="up"]');
  const swatchDown = await look('[data-testid="swatch"][data-pole="down"]');
  expect(swatchDown.border).toBe('dashed');
  expect(swatchDown.fill).not.toBe(swatchUp.fill);

  await testInfo.attach('markets-forced-colors', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
});
