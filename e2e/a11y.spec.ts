import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ASK, READY, askAndWait } from './support';

const PATHS = ['/', '/portfolio', '/stocks', '/stocks/RELIANCE', '/stocks/XYZ', '/funds', '/funds/900101', '/news', '/tracking', '/assistant', '/watchlist', '/nope'];

// The one place the 24px target size (WCAG 2.5.8) is not met on purpose: a tile of the Nifty map or the holdings map too small to carry a label (data-label="none"), 19 to 25px on a
// wide screen. It relies on 2.5.8's "essential" exception: the tile's area is the stock's market cap (the holding's value), so its size is the information. (The "equivalent" exception
// does not apply: the Stocks list and the search give every stock a full-size link, but not on the same page.) On a phone such tiles are merged into one Others tile
// instead, so none is left. Only target-size nodes that are such a tile are set aside, found in the results and not excluded from the scan: a labelled tile, or
// any other undersized target, still fails, and every other rule still runs on the tiles.
const UNLABELLED_MAP_TILE = 'data-label="none"';

/** Scans the page as it is and fails on a serious or critical finding; the others are reported. */
async function expectNoBlockingViolations(page: Page, label: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
  const counted = violations
    .map((v) => (v.id === 'target-size' ? { ...v, nodes: v.nodes.filter((n) => !n.html.includes(UNLABELLED_MAP_TILE)) } : v))
    .filter((v) => v.nodes.length > 0);
  const blocking = counted.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(
    blocking.map((v) => ({ id: v.id, impact: v.impact, targets: v.nodes.slice(0, 5).map((n) => n.target.join(' ')) })),
  ).toEqual([]);
  // The moderate and minor ones are reported, not hidden, but they do not fail the run.
  const rest = counted.filter((v) => v.impact !== 'serious' && v.impact !== 'critical');
  if (rest.length > 0) console.log(`${label}: ${rest.map((v) => `${v.id} (${v.impact}) ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' ; ')}`).join(', ')}`);
}

for (const path of PATHS) {
  test(`${path} has no serious or critical accessibility violations`, async ({ page }) => {
    await page.goto(path);
    await expect(READY[path](page)).toBeVisible();
    await expectNoBlockingViolations(page, path);
  });
}

test('/assistant after an answer has no serious or critical accessibility violations', async ({ page }) => {
  await page.goto('/assistant');
  await expect(READY['/assistant'](page)).toBeVisible();
  // The answer has a table, sources and the advice line; its steps are folded, so open them too.
  await askAndWait(page, ASK.table);
  await page.getByRole('button', { name: /^Used \d+ tools?/ }).click();
  await expectNoBlockingViolations(page, '/assistant (answered)');
});

test('the phone Chats drawer, open, has no serious or critical accessibility violations', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'The Chats drawer is how a phone reaches its chats; a desktop has the dock.');
  await page.goto('/assistant');
  await expect(READY['/assistant'](page)).toBeVisible();
  await askAndWait(page, ASK.short);
  // Within the app, not a reload: the sample chats live in the page's memory.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Assistant' }).click();
  await expect(page).toHaveURL(/\/assistant$/);
  await page.getByRole('button', { name: 'Chats' }).click();
  await expect(page.getByRole('dialog', { name: 'Chats' }).getByRole('link', { name: ASK.short })).toBeVisible();
  await expectNoBlockingViolations(page, '/assistant (Chats drawer)');
});

test('a chat row menu, open and confirming delete, has no serious or critical accessibility violations', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'The Chats dock is on desktop; mobile scans the drawer separately.');
  await page.goto('/assistant');
  await expect(READY['/assistant'](page)).toBeVisible();
  await askAndWait(page, ASK.short);

  const chats = page.getByRole('tabpanel', { name: 'Chats' });
  const actions = chats.getByRole('button', { name: `Actions for ${ASK.short}` });
  await expect(actions).toBeVisible();
  await actions.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu')).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Rename' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Delete' })).toBeFocused();
  await expectNoBlockingViolations(page, '/assistant (chat row menu)');

  await page.keyboard.press('Enter');
  await expect(page.getByText(`Delete "${ASK.short}"?`)).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Delete chat' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Cancel' })).toBeFocused();
  await expectNoBlockingViolations(page, '/assistant (chat delete confirm)');

  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(actions).toBeFocused();
});

test('the user menu, open, has no serious or critical accessibility violations', async ({ page }) => {
  await page.goto('/');
  await expect(READY['/'](page)).toBeVisible();
  const trigger = page.getByRole('button', { name: /^User menu,/ });
  await trigger.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu')).toBeVisible();
  await expectNoBlockingViolations(page, '/ (user menu)');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('the first Tab stop is a skip link that lands focus on the page, and the title names the page', async ({ page }) => {
  await page.goto('/news');
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  await expect(page).toHaveTitle('News \u00B7 FinAiMine');
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  await expect(page).toHaveURL(/\/news$/);
});
