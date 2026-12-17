import { type Locator, type Page } from '@playwright/test';

/** Every console error and uncaught exception the page raises while it is used. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  return errors;
}

/**
 * What shows a route has its data and is drawn, not only its heading: the as-of line, the first row, the chart. Waiting on
 * these (web-first, so they retry) is the settle, instead of waiting for the network to go quiet. A stock that is not tracked
 * opens the search by itself, which hides the page's own heading from the accessibility tree, so that one waits on its text.
 */
export const READY: Readonly<Record<string, (page: Page) => Locator>> = {
  '/': (page) => page.getByText(/^Close of /),
  '/stocks': (page) => page.getByRole('row', { name: /ADANIENT/ }),
  '/stocks/RELIANCE': (page) => page.getByRole('group', { name: 'RELIANCE price chart' }),
  '/stocks/XYZ': (page) => page.getByText("FinAiMine doesn't track XYZ. It tracks the Nifty 50."),
  '/funds': (page) => page.getByRole('row', { name: /Axis Bluechip Fund/ }),
  '/funds/900101': (page) => page.getByRole('group', { name: /NAV chart$/ }),
  '/news': (page) => page.locator('[data-article]').first(),
  '/assistant': (page) => page.getByRole('heading', { level: 1 }),
  '/watchlist': (page) => page.getByRole('heading', { level: 1 }),
  '/nope': (page) => page.getByText("There's no page at /nope."),
};
