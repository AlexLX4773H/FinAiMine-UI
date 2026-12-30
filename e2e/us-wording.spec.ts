import { expect, test, type Page } from '@playwright/test';
import { watchErrors } from './support';

const DATA_NOTICE =
  'For research and education only. Not financial advice. Data may be delayed or wrong. FinAiMine is not affiliated with Yahoo, the SEC, Nasdaq, NYSE or S&P Dow Jones Indices.';

const FORBIDDEN: ReadonlyArray<{ label: string; regex: string; flags: string }> = [
  { label: '₹', regex: '₹', flags: '' },
  { label: 'Nifty', regex: '\\bNifty\\b', flags: 'i' },
  { label: 'NSE', regex: '\\bNSE\\b', flags: '' },
  { label: 'BSE', regex: '\\bBSE\\b', flags: '' },
  { label: 'AMFI', regex: '\\bAMFI\\b', flags: '' },
  { label: 'crore', regex: '\\bcrores?\\b', flags: 'i' },
  { label: 'Cr', regex: '\\bCr\\b', flags: '' },
  { label: 'lakh', regex: '\\blakhs?\\b', flags: 'i' },
  { label: 'L unit', regex: '\\d\\s+L\\b', flags: '' },
  { label: 'IST', regex: '\\bIST\\b', flags: '' },
  { label: 'rupee', regex: '\\brupees?\\b', flags: 'i' },
  { label: 'promoter', regex: '\\bpromoters?\\b', flags: 'i' },
  { label: 'DII', regex: '\\bDIIs?\\b', flags: '' },
  { label: 'FII', regex: '\\bFIIs?\\b', flags: '' },
  { label: 'delivery', regex: 'deliver(?:y|ed|ing|able|ables)', flags: 'i' },
];

async function scanForbidden(page: Page): Promise<string[]> {
  return page.evaluate((patterns) => {
    const regexes = patterns.map((p) => ({ label: p.label, re: new RegExp(p.regex, p.flags) }));
    const attrs = ['title', 'aria-label', 'aria-description', 'alt', 'placeholder'];
    const hits: string[] = [];
    const check = (where: string, value: string | null | undefined) => {
      if (!value) return;
      for (const { label, re } of regexes) {
        const m = re.exec(value);
        if (m) {
          hits.push(`${label} in ${where}: ${JSON.stringify(value.slice(Math.max(0, m.index - 20), m.index + m[0].length + 20))}`);
        }
      }
    };
    check('document.title', document.title);
    for (const el of document.querySelectorAll('*')) {
      if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE') continue;
      for (const attr of attrs) check(`@${attr} on <${el.tagName.toLowerCase()}>`, el.getAttribute(attr));
      if (el.getAttribute('role') === 'status' || el.hasAttribute('aria-live')) {
        check(`live <${el.tagName.toLowerCase()}>`, el.textContent);
      }
      for (const node of el.childNodes) {
        if (node.nodeType === Node.TEXT_NODE) check(`text in <${el.tagName.toLowerCase()}>`, node.textContent);
      }
    }
    return hits;
  }, FORBIDDEN);
}

const US_ROUTES: ReadonlyArray<{ path: string; ready: (p: Page) => ReturnType<Page['locator']>; phoneOnly?: boolean }> = [
  { path: '/us', ready: (p) => p.getByText(/^Close of /) },
  { path: '/us/stocks', ready: (p) => p.getByRole('row', { name: /AAPL/ }) },
  { path: '/us/stocks/AAPL', ready: (p) => p.getByRole('group', { name: 'AAPL price chart' }) },
  { path: '/us/news', ready: (p) => p.locator('[data-article]').first() },
  { path: '/us/predictions', ready: (p) => p.getByRole('heading', { level: 1, name: 'Predictions' }) },
  { path: '/us/tracking', ready: (p) => p.getByRole('heading', { level: 2, name: 'Search symbols' }) },
  { path: '/us/watchlist', ready: (p) => p.getByRole('heading', { level: 1, name: 'Watchlist' }), phoneOnly: true },
];

for (const route of US_ROUTES) {
  test(`US ${route.path} has no forbidden Indian words and shows the data notice`, async ({ page }, testInfo) => {
    const errors = watchErrors(page);
    await page.goto(route.path);
    await expect(route.ready(page)).toBeVisible();
    const notice = page.getByText(DATA_NOTICE);
    await expect(notice).toBeVisible();

    if (route.path === '/us/stocks/AAPL') {
      for (const name of ['Financial performance', 'Ownership']) {
        const btn = page.getByRole('button', { name });
        if ((await btn.getAttribute('aria-expanded')) === 'false') await btn.click();
      }
      await expect(page.getByText('Source: Yahoo Finance').last()).toBeVisible();
      await expect(page.getByText('Values in US dollars · Source: SEC filings')).toBeVisible();
    }

    if (testInfo.project.name === 'mobile') {
      await notice.scrollIntoViewIfNeeded();
      const bottomBar = page.getByRole('navigation', { name: 'Main' }).last();
      if (await bottomBar.isVisible()) {
        const noticeBox = await notice.boundingBox();
        const barBox = await bottomBar.boundingBox();
        if (noticeBox && barBox) {
          expect(noticeBox.y + noticeBox.height).toBeLessThanOrEqual(barBox.y + 1);
        }
      }
    }

    expect(await scanForbidden(page)).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test('India Markets page does not show the US data notice', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await expect(page.getByText(/^Close of /)).toBeVisible();
  await expect(page.getByText(DATA_NOTICE)).toHaveCount(0);
  expect(errors).toEqual([]);
});
