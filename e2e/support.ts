import AxeBuilder from '@axe-core/playwright';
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

// The one place the 24px target size (WCAG 2.5.8) is not met on purpose: a tile of the Nifty map or the holdings map too small to carry a label (data-label="none"), 19 to 25px on a
// wide screen. It relies on 2.5.8's "essential" exception: the tile's area is the stock's market cap (the holding's value), so its size is the information. (The "equivalent" exception
// does not apply: the Stocks list and the search give every stock a full-size link, but not on the same page.) On a phone such tiles are merged into one Others tile
// instead, so none is left. Only target-size nodes that are such a tile are set aside, found in the results and not excluded from the scan: a labelled tile, or
// any other undersized target, still fails, and every other rule still runs on the tiles.
const UNLABELLED_MAP_TILE = 'data-label="none"';

/** The WCAG rules every scan runs. A page's own scan adds axe's best-practice rules to them. */
export const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** Scans the page as it is, or the part `within` names, and fails on a serious or critical finding; the others are reported. */
export async function expectNoBlockingViolations(
  page: Page,
  label: string,
  { tags = [...WCAG_TAGS, 'best-practice'], within }: { tags?: string[]; within?: string } = {},
) {
  const builder = new AxeBuilder({ page }).withTags(tags);
  const { violations } = await (within === undefined ? builder : builder.include(within)).analyze();
  const counted = violations
    .map((v) => (v.id === 'target-size' ? { ...v, nodes: v.nodes.filter((n) => !n.html.includes(UNLABELLED_MAP_TILE)) } : v))
    .filter((v) => v.nodes.length > 0);
  const blocking = counted.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(
    blocking.map((v) => ({ id: v.id, impact: v.impact, targets: v.nodes.slice(0, 5).map((n) => n.target.join(' ')) })),
    label,
  ).toEqual([]);
  // The moderate and minor ones are reported, not hidden, but they do not fail the run.
  const rest = counted.filter((v) => v.impact !== 'serious' && v.impact !== 'critical');
  if (rest.length > 0) console.log(`${label}: ${rest.map((v) => `${v.id} (${v.impact}) ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' ; ')}`).join(', ')}`);
}
