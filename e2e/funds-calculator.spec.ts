import { expect, test } from '@playwright/test';
import { watchErrors } from './support';

test('funds calculator works in Expected return and Past performance modes and fits 320px', async ({ page }) => {
  const errors = watchErrors(page);

  await page.goto('/funds');
  await page.getByRole('main').getByRole('link', { name: 'Funds Calculator' }).click();
  await expect(page).toHaveURL(/\/funds\/calculator$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Funds Calculator' })).toBeVisible();

  await page.getByRole('radio', { name: 'Expected return' }).click();
  await expect(page.getByText('₹11,61,695')).toBeVisible();
  await page.getByRole('radio', { name: 'Lump sum' }).click();
  await expect(page.getByText('₹3,10,585')).toBeVisible();

  await page.getByRole('radio', { name: 'Past performance' }).click();
  await page.getByRole('radio', { name: 'SIP' }).click();
  const search = page.getByRole('combobox', { name: 'Fund' });
  await search.fill('Parag');
  await page.getByRole('option', { name: /Parag Parikh Flexi Cap Fund.*Direct/i }).click();
  await expect(page.getByText('Direct vs Regular')).toBeVisible();

  // Check 320px mobile width has no horizontal page overflow once the shell transition settles.
  await page.setViewportSize({ width: 320, height: 800 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth))
    .toBeLessThanOrEqual(1);

  expect(errors).toEqual([]);
});
