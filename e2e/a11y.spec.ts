import { expect, test } from '@playwright/test';
import { ASK, READY, askAndWait, expectNoBlockingViolations } from './support';

const PATHS = ['/', '/portfolio', '/stocks', '/stocks/RELIANCE', '/stocks/XYZ', '/funds', '/funds/900101', '/news', '/tracking', '/assistant', '/watchlist', '/nope'];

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
