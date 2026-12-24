import { expect, type Locator, type Page } from '@playwright/test';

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
  '/portfolio': (page) => page.getByRole('row', { name: /RELIANCE/ }).first(),
  '/stocks': (page) => page.getByRole('row', { name: /ADANIENT/ }),
  '/stocks/RELIANCE': (page) => page.getByRole('group', { name: 'RELIANCE price chart' }),
  '/stocks/XYZ': (page) => page.getByText("FinAiMine doesn't track XYZ. It tracks the Nifty 50."),
  '/funds': (page) => page.getByRole('row', { name: /Axis Bluechip Fund/ }),
  '/funds/900101': (page) => page.getByRole('group', { name: /NAV chart$/ }),
  '/news': (page) => page.locator('[data-article]').first(),
  '/tracking': (page) => page.getByRole('heading', { level: 2, name: 'Search symbols' }),
  // The box to ask in, not only the heading: the page is usable once it can be typed into.
  '/assistant': (page) => page.getByRole('textbox', { name: 'Ask the assistant' }),
  '/watchlist': (page) => page.getByRole('heading', { level: 1 }),
  '/nope': (page) => page.getByText("There's no page at /nope."),
};

/** Questions the sample assistant answers the same way every time. */
export const ASK = {
  /** One tool step, a table under the answer (Reading RELIANCE and Nifty 50 prices, then a three-row table). */
  table: 'How did RELIANCE do against the Nifty this year?',
  /** One tool step and a short answer. */
  short: 'What does delivery % tell me?',
  /** A question the sample has no script for: one step and a short answer from the market overview. */
  generic: 'What is the market doing today?',
} as const;

/** The box to ask in. */
export const composer = (page: Page) => page.getByRole('textbox', { name: 'Ask the assistant' });

/** The turns of the assistant on screen, newest last. */
export const turns = (page: Page) => page.locator('article[data-run-phase]');

/** Types a question and sends it with Enter. */
export async function ask(page: Page, question: string) {
  await composer(page).fill(question);
  await composer(page).press('Enter');
}

/** Asks, then waits until the last answer is finished (its sources and the advice line are what mark it). */
export async function askAndWait(page: Page, question: string) {
  await ask(page, question);
  await expect(turns(page).last()).toHaveAttribute('data-run-phase', 'done', { timeout: 20_000 });
  await expect(turns(page).last().getByText('Not financial advice.')).toBeVisible();
}
