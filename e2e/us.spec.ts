import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { askAndWait, turns, watchErrors } from './support';

const SAMPLE_ROLE_KEY = 'finaimine:sample-role';
const DATA_NOTICE =
  'For research and education only. Not financial advice. Data may be delayed or wrong. FinAiMine is not affiliated with Yahoo, the SEC, Nasdaq, NYSE or S&P Dow Jones Indices.';
const CROSS_COUNTRY_DISCLAIMER =
  'Comparing stocks between countries is experimental and can give mixed results.';
const UNLABELLED_MAP_TILE = 'data-label="none"';

async function expectNoBlockingViolations(page: Page, label: string) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();
  const counted = violations
    .map((v) =>
      v.id === 'target-size' ? { ...v, nodes: v.nodes.filter((n) => !n.html.includes(UNLABELLED_MAP_TILE)) } : v,
    )
    .filter((v) => v.nodes.length > 0);
  const blocking = counted.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(
    blocking.map((v) => ({ id: v.id, impact: v.impact, targets: v.nodes.slice(0, 5).map((n) => n.target.join(' ')) })),
    label,
  ).toEqual([]);
}

async function switchCountry(page: Page, to: 'United States' | 'India') {
  const trigger = page.locator('[data-country-menu]');
  await trigger.click();
  await page.getByRole('menuitemradio', { name: to }).click();
}

test('full US journey: switch to US, open a stock, star it, compare with S&P 500, search, news, predictions, assistant, switch back', async ({
  page,
}, testInfo) => {
  const errors = watchErrors(page);
  const mobile = testInfo.project.name === 'mobile';

  await page.goto('/');
  await expect(page.getByText(/^Close of /)).toBeVisible();
  await expect(page.getByText(DATA_NOTICE)).toHaveCount(0);

  // Switch to US via the country dropdown.
  await switchCountry(page, 'United States');
  await expect(page).toHaveURL(/\/us$/);
  await expect(page.getByText(DATA_NOTICE)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'S&P 500' }).first()).toBeVisible();

  // Open AAPL from Stocks.
  await page.getByRole('navigation', { name: 'Main' }).last().getByRole('link', { name: 'Stocks' }).click();
  await expect(page).toHaveURL(/\/us\/stocks$/);
  await expect(page.getByRole('row', { name: /AAPL/ })).toBeVisible();
  await page.getByRole('row', { name: /AAPL/ }).click();
  await expect(page).toHaveURL(/\/us\/stocks\/AAPL$/);
  await expect(page.getByRole('group', { name: 'AAPL price chart' })).toBeVisible();

  // Star AAPL.
  const starButton = page.getByRole('button', { name: /watchlist/i }).first();
  await starButton.click();

  // Compare with S&P 500.
  await page.getByRole('button', { name: /^Compare/ }).click();
  const spButton = page.getByRole('list', { name: 'Quick add' }).getByRole('button', { name: 'S&P 500' });
  await spButton.click();
  await expect(spButton).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  const compareLegend = page.getByTestId('compare-legend');
  await expect(compareLegend).toBeVisible();
  await expect(compareLegend.getByRole('group', { name: /^S&P 500/ })).toBeVisible();

  // Search returns US stocks and S&P 500, and never funds.
  await page.keyboard.press('Control+k');
  const searchBox = page.getByRole('combobox');
  await expect(searchBox).toBeVisible();
  await searchBox.fill('MSFT');
  await expect(page.getByRole('option', { name: /^MSFT/ }).first()).toBeVisible();
  await searchBox.fill('fund');
  await expect(page.getByRole('option', { name: /Bluechip|Mutual Fund/i })).toHaveCount(0);
  await searchBox.fill('S&P');
  await expect(page.getByRole('option', { name: /S&P 500/ }).first()).toBeVisible();
  await page.keyboard.press('Escape');

  // Open News.
  await page.getByRole('navigation', { name: 'Main' }).last().getByRole('link', { name: 'News' }).click();
  await expect(page).toHaveURL(/\/us\/news$/);
  await expect(page.locator('[data-article]').first()).toBeVisible();
  await expect(page.getByText(/\bET\b/).first()).toBeVisible();

  // Open Predictions.
  await page.goto('/us/predictions');
  await expect(page.getByRole('heading', { level: 1, name: 'Predictions' })).toBeVisible();
  await expect(page.getByText(DATA_NOTICE)).toBeVisible();

  // Open Assistant, verify US prompts & no funds chip, ask a US question, check a11y.
  await page.getByRole('navigation', { name: 'Main' }).last().getByRole('link', { name: 'Assistant' }).click();
  await expect(page).toHaveURL(/\/us\/assistant$/);
  await expect(page.getByRole('textbox', { name: 'Ask the assistant' })).toHaveAttribute(
    'placeholder',
    'Ask about a stock or the market…',
  );
  await expect(page.getByRole('button', { name: 'About: funds' })).toHaveCount(0);
  await expectNoBlockingViolations(page, '/us/assistant (empty)');

  await askAndWait(page, 'How did AAPL do against the S&P 500 this year?');
  await expect(page).toHaveURL(/\/us\/assistant\/sample-chat-1$/);
  await expect(turns(page).last().getByRole('table')).toBeVisible();
  await expect(turns(page).last().getByText(CROSS_COUNTRY_DISCLAIMER)).toHaveCount(0);
  await expectNoBlockingViolations(page, '/us/assistant (answered)');

  // Verify no horizontal overflow on phone.
  if (mobile) {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    expect(overflow).toBe(false);
  }

  // Switch back to India.
  await switchCountry(page, 'India');
  await expect(page).toHaveURL(/\/assistant$/);
  await expect(page.getByText(DATA_NOTICE)).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Ask the assistant' })).toHaveAttribute(
    'placeholder',
    'Ask about a stock, a fund or the market…',
  );
  expect(errors).toEqual([]);
});

test('Reader finds no way to the US screen and /us links open India', async ({ page }) => {
  const errors = watchErrors(page);
  await page.addInitScript((key) => {
    window.sessionStorage.setItem(key, 'reader');
  }, SAMPLE_ROLE_KEY);

  await page.goto('/');
  await expect(page.getByText(/^Close of /)).toBeVisible();
  await expect(page.locator('[data-country-menu]')).toHaveCount(0);
  await expect(page.getByText(DATA_NOTICE)).toHaveCount(0);
  await expect(page.getByText('United States')).toHaveCount(0);
  await expectNoBlockingViolations(page, 'Reader /');

  for (const usPath of ['/us', '/us/stocks/AAPL', '/us/assistant']) {
    await page.goto(usPath);
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('[data-country-menu]')).toHaveCount(0);
    await expect(page.getByText(DATA_NOTICE)).toHaveCount(0);
  }

  expect(errors).toEqual([]);
});

test('Reader+ sees the US screen and country dropdown in sample mode', async ({ page }) => {
  const errors = watchErrors(page);
  await page.addInitScript((key) => {
    window.sessionStorage.setItem(key, 'reader_plus');
  }, SAMPLE_ROLE_KEY);

  await page.goto('/us');
  await expect(page).toHaveURL(/\/us$/);
  await expect(page.locator('[data-country-menu]')).toBeVisible();
  await expect(page.getByText(DATA_NOTICE)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'S&P 500' }).first()).toBeVisible();
  expect(errors).toEqual([]);
});
