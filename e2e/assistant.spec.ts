import { expect, test, type Page } from '@playwright/test';
import { ASK, READY, ask, askAndWait, composer, turns, watchErrors } from './support';

// All of this runs against the sample chat (the build is `--mode sample`): the answers are scripted, nothing is a model. With
// `?sampleChat=slow` the sample thinks for five seconds and writes a word every quarter second, so a run lasts long enough to
// be watched. Sample chats live in the page's memory, so a reload starts with none.

const SLOW = '/assistant?sampleChat=slow';
const MAIN_NAV = (page: Page) => page.getByRole('navigation', { name: 'Main' });
const isMobile = (name: string) => name === 'mobile';

/** Goes to a stock without leaving the app (a reload would end a running answer): the search, as a person would. */
async function openStockFromSearch(page: Page, symbol: string) {
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').fill(symbol);
  await page.getByRole('option', { name: new RegExp(`^${symbol}`) }).first().click();
  await expect(page).toHaveURL(new RegExp(`/stocks/${symbol}$`));
}

test('ask a starting prompt and see steps, a streamed answer, sources and the advice line', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/assistant');
  await expect(READY['/assistant'](page)).toBeVisible();
  await expect(page.getByRole('button', { name: "Compare the tracked funds' 3-year returns." })).toBeVisible();

  await page.getByRole('button', { name: ASK.table }).click();
  // From the moment it is sent there is a row saying what is going on.
  await expect(page.getByText(ASK.table).first()).toBeVisible();
  await expect(page.locator('[data-step-id]').first()).toBeVisible();

  const turn = turns(page).last();
  await expect(turn).toHaveAttribute('data-run-phase', 'done', { timeout: 20_000 });
  await expect(page).toHaveURL(/\/assistant\/sample-chat-1$/);
  await expect(turn.getByRole('table')).toBeVisible();
  await expect(turn.getByText(/Over the sample year to/)).toBeVisible();
  await expect(turn.getByText('Sources')).toBeVisible();
  await expect(turn.getByText(/^gold_stock_features · /).first()).toBeVisible();
  await expect(turn.getByText('Not financial advice.')).toBeVisible();

  // The steps fold to one line, and open to the rows the assistant went through.
  await turn.getByRole('button', { name: /^Used 2 tools/ }).click();
  await expect(turn.getByText('Reading RELIANCE', { exact: true })).toBeVisible();
  await expect(turn.getByText('Reading RELIANCE and Nifty 50 prices, 1 year')).toBeVisible();
  expect(errors).toEqual([]);
});

test('something visible changes every second of a slow run', async ({ page }) => {
  await page.goto(SLOW);
  await expect(READY['/assistant'](page)).toBeVisible();
  await ask(page, ASK.generic);
  const turn = turns(page).last();
  await expect(turn).toBeVisible();

  // The turn's own text, not a picture: the running time on the row it is on, and the words once they come.
  const samples: Array<{ at: number; text: string }> = [];
  const began = Date.now();
  while (Date.now() - began < 8000) {
    samples.push({ at: Date.now(), text: await turn.innerText() });
    await page.waitForTimeout(500);
  }
  // It is still going: the run is as slow as it was meant to be, and the samples did not simply catch the end.
  await expect(turn).not.toHaveAttribute('data-run-phase', 'done');

  expect(samples.length).toBeGreaterThanOrEqual(15);
  for (const [index, sample] of samples.entries()) {
    const later = samples.slice(index + 1).find((other) => other.at - sample.at >= 1000);
    if (!later) continue;
    expect(later.text, `nothing changed between ${sample.at - began} ms and ${later.at - began} ms`).not.toBe(sample.text);
  }
});

test('stop mid-answer', async ({ page }) => {
  await page.goto(SLOW);
  await ask(page, ASK.generic);
  const turn = turns(page).last();
  // Wait until the answer is being written, then stop it.
  await expect(turn.getByText(/^In the sample data/)).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Stop' }).click();

  await expect(turn).toHaveAttribute('data-run-phase', 'stopped');
  await expect(turn.getByRole('button', { name: /^Used \d+ tools? · \d+ s$/ })).toBeVisible();
  await expect(turn.getByText('Stopped', { exact: true })).toBeVisible();
  // What had been written stays.
  await expect(turn.getByText(/^In the sample data/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stop' })).toHaveCount(0);
  await expect(composer(page)).toBeEnabled();
  await composer(page).fill('And the funds?');
  await expect(page.getByRole('button', { name: 'Send' })).toBeEnabled();
});

test('leaving a running chat keeps it running', async ({ page }, testInfo) => {
  // A slow answer is about fifteen seconds, and the test waits it out away from the chat.
  test.setTimeout(90_000);
  await page.goto(SLOW);
  await ask(page, ASK.generic);
  await expect(turns(page).last()).toBeVisible();

  await openStockFromSearch(page, 'RELIANCE');
  await expect(READY['/stocks/RELIANCE'](page)).toBeVisible();

  // The sidebar says the assistant is still at it. (A phone has no sidebar: the toast below is all it has.)
  if (!isMobile(testInfo.project.name)) await expect(MAIN_NAV(page).getByText('WORKING')).toBeVisible();

  const ready = page.getByText(`Answer ready: ${ASK.generic}`);
  await expect(ready).toBeVisible({ timeout: 60_000 });
  if (!isMobile(testInfo.project.name)) await expect(MAIN_NAV(page).getByText('WORKING')).toHaveCount(0);

  // The toast leads back to a finished answer.
  await page.getByRole('button', { name: 'Open' }).click();
  await expect(page).toHaveURL(/\/assistant\/sample-chat-1$/);
  const turn = turns(page).last();
  await expect(turn).toHaveAttribute('data-run-phase', 'done');
  await expect(turn.getByText(/^In the sample data/)).toBeVisible();
  await expect(turn.getByText('Not financial advice.')).toBeVisible();
});

test('clicking Assistant in navigation while a run is active opens the running chat', async ({ page }) => {
  await page.goto(SLOW);
  await ask(page, ASK.generic);
  await expect(turns(page).last()).toBeVisible();

  await openStockFromSearch(page, 'RELIANCE');
  await expect(READY['/stocks/RELIANCE'](page)).toBeVisible();

  await MAIN_NAV(page).getByRole('link', { name: /^Assistant/ }).click();
  await expect(page).toHaveURL(/\/assistant\/sample-chat-1$/);
  await expect(turns(page).last()).toBeVisible();
});

test('reloading mid-answer stops it', async ({ page }, testInfo) => {
  // Sample chats live in the page's memory, so after a reload there is no chat to show `Stopped` on: that stored turn is the
  // server's (it keeps the partial answer when the connection drops) and is checked on the real stack in the final review.
  // What a browser can honestly show here is that the reload ends the run: nothing is left running, working or streaming.
  await page.goto(SLOW);
  await ask(page, ASK.generic);
  await expect(turns(page).last().getByText(/^In the sample data/)).toBeVisible({ timeout: 20_000 });

  await page.reload();
  await expect(page.getByText("There's no chat at this address.")).toBeVisible();
  await expect(turns(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Stop' })).toHaveCount(0);
  if (!isMobile(testInfo.project.name)) await expect(MAIN_NAV(page).getByText('WORKING')).toHaveCount(0);
  // Nothing comes back by itself a moment later.
  await page.waitForTimeout(1500);
  await expect(turns(page)).toHaveCount(0);

  // And the assistant is as usable as before.
  await page.getByRole('link', { name: 'Start a new chat' }).click();
  await expect(READY['/assistant'](page)).toBeVisible();
  await askAndWait(page, ASK.short);
});

test('rename and delete a chat from the dock', async ({ page }, testInfo) => {
  test.skip(isMobile(testInfo.project.name), 'A phone has no dock: the chat list is a desktop panel.');
  await page.goto('/assistant');
  await expect(READY['/assistant'](page)).toBeVisible();
  await askAndWait(page, ASK.short);

  const chats = page.getByRole('tabpanel', { name: 'Chats' });
  await expect(chats.getByRole('link', { name: ASK.short })).toBeVisible();

  await chats.getByRole('button', { name: `Actions for ${ASK.short}` }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  const field = chats.getByRole('textbox', { name: 'Chat title' });
  await field.fill('Delivery notes');
  await field.press('Enter');
  await expect(chats.getByRole('link', { name: 'Delivery notes' })).toBeVisible();
  // The tab's title follows the rename.
  await expect(page).toHaveTitle('Delivery notes \u00B7 Assistant \u00B7 FinAiMine');

  await chats.getByRole('button', { name: 'Actions for Delivery notes' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(page.getByText('Delete "Delivery notes"?')).toBeVisible();
  await page.getByRole('menuitem', { name: 'Delete chat' }).click();
  await expect(page).toHaveURL(/\/assistant$/);
  await expect(chats.getByText('No chats yet.')).toBeVisible();
  await expect(page).toHaveTitle('Assistant \u00B7 FinAiMine');
});

test('ask about a stock from its page', async ({ page }) => {
  await page.goto('/stocks/RELIANCE');
  await expect(READY['/stocks/RELIANCE'](page)).toBeVisible();
  await page.getByRole('link', { name: 'Ask about RELIANCE' }).click();

  await expect(page).toHaveURL(/\/assistant\?about=RELIANCE$/);
  await expect(READY['/assistant'](page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'About: RELIANCE' })).toHaveAttribute('aria-pressed', 'true');

  await askAndWait(page, ASK.generic);
  // The question went with the stock it was about, and the answer is about it.
  await expect(page.getByRole('article', { name: 'You asked' }).getByText('About: RELIANCE')).toBeVisible();
  await expect(turns(page).last().getByText(/Reliance Industries \(RELIANCE\) closed at/)).toBeVisible();
});

test('the palette sends what was typed as the first message of a new chat', async ({ page }) => {
  await page.goto('/stocks');
  await expect(READY['/stocks'](page)).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').fill(ASK.short);
  await page.getByRole('option', { name: `Ask the assistant: "${ASK.short}"` }).click();

  await expect(page).toHaveURL(/\/assistant\/sample-chat-1$/);
  await expect(page.getByRole('article', { name: 'You asked' }).getByText(ASK.short)).toBeVisible();
  await expect(turns(page).last()).toHaveAttribute('data-run-phase', 'done', { timeout: 20_000 });
  await expect(turns(page).last().getByText(/Delivery %/)).toBeVisible();
});

test('the conversation never scrolls the page sideways on a phone', async ({ page }) => {
  await page.goto('/assistant');
  await expect(READY['/assistant'](page)).toBeVisible();
  await askAndWait(page, ASK.table);
  await expect(turns(page).last().getByRole('table')).toBeVisible();

  const widths = await page.evaluate(() => ({
    page: [document.documentElement.scrollWidth, document.documentElement.clientWidth],
    main: [document.querySelector('main')!.scrollWidth, document.querySelector('main')!.clientWidth],
  }));
  expect(widths.page[0]).toBe(widths.page[1]);
  expect(widths.main[0]).toBe(widths.main[1]);
});

// A phone has no sidebar and no dock: the bottom bar is the way in, and the Chats list is a drawer on the page.
const BAR = (page: Page) => page.getByRole('navigation', { name: 'Main' });

/** Whether every cell of the bottom bar holds its icon and label whole: nothing is cut off, wrapped or pushed past the edge. */
const barFits = (page: Page) =>
  page.evaluate(() => {
    const bar = document.querySelector('nav[aria-label="Main"]') as HTMLElement;
    const viewport = document.documentElement.clientWidth;
    const cells = [...bar.querySelectorAll('li')].map((cell) => {
      const box = cell.getBoundingClientRect();
      const label = cell.querySelector('a > span:last-child') as HTMLElement;
      const text = document.createRange();
      text.selectNodeContents(label);
      const ink = text.getBoundingClientRect();
      return {
        name: label.textContent,
        cell: [Math.round(box.left), Math.round(box.right)],
        // The words must sit inside the cell they belong to, on one line.
        fits: ink.left >= box.left - 0.5 && ink.right <= box.right + 0.5,
        oneLine: text.getClientRects().length === 1,
        overflowing: label.scrollWidth > label.clientWidth,
      };
    });
    return { cells, count: cells.length, pageScrolls: document.documentElement.scrollWidth > viewport, barScrolls: bar.scrollWidth > bar.clientWidth };
  });

for (const width of [390, 320]) {
  test(`the phone bottom bar has seven whole cells at ${width}px, Assistant last`, async ({ page }, testInfo) => {
    test.skip(!isMobile(testInfo.project.name), 'The bottom bar is a phone control.');
    await page.setViewportSize({ width, height: 700 });
    await page.goto('/watchlist');
    await expect(READY['/watchlist'](page)).toBeVisible();

    const cells = BAR(page).getByRole('link');
    await expect(cells).toHaveText(['Markets', 'Portfolio', 'Stocks', 'Funds', 'News', 'Watchlist', 'Assistant']);
    const fit = await barFits(page);
    expect(fit.count).toBe(7);
    for (const cell of fit.cells) expect(cell, `${cell.name} at ${width}px`).toMatchObject({ fits: true, oneLine: true, overflowing: false });
    expect(fit.pageScrolls).toBe(false);
    expect(fit.barScrolls).toBe(false);
    await BAR(page).screenshot({ path: `test-results/phone-bottom-bar-${width}.png` });
  });
}

test('the phone bottom bar says working at 320px without crowding the cell', async ({ page }, testInfo) => {
  test.skip(!isMobile(testInfo.project.name), 'The bottom bar is a phone control.');
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto(SLOW);
  await ask(page, ASK.generic);
  await expect(turns(page).last()).toBeVisible();
  await openStockFromSearch(page, 'RELIANCE');

  const cell = BAR(page).getByRole('link', { name: 'Assistant \u00b7 working' });
  await expect(cell).toBeVisible();
  await expect(cell.getByTestId('assistant-working-mark')).toBeVisible();
  const fit = await barFits(page);
  for (const entry of fit.cells) expect(entry, `${entry.name} while working`).toMatchObject({ fits: true, oneLine: true, overflowing: false });
  await BAR(page).screenshot({ path: 'test-results/phone-bottom-bar-working-320.png' });
});

test('reach the assistant from the bottom bar, then open a chat from the Chats drawer', async ({ page }, testInfo) => {
  test.skip(!isMobile(testInfo.project.name), 'A phone has the bottom bar and the Chats drawer; a desktop has the sidebar and the dock.');
  await page.goto('/');
  await expect(READY['/'](page)).toBeVisible();
  await BAR(page).getByRole('link', { name: 'Assistant' }).click();
  await expect(page).toHaveURL(/\/assistant$/);
  await expect(READY['/assistant'](page)).toBeVisible();
  await expect(BAR(page).getByRole('link', { name: 'Assistant' })).toHaveAttribute('aria-current', 'page');

  await askAndWait(page, ASK.short);
  await expect(page).toHaveURL(/\/assistant\/sample-chat-1$/);
  await expect(BAR(page).getByRole('link', { name: 'Assistant' })).toHaveAttribute('aria-current', 'page');

  // A new, empty chat; the one just asked is then only in the list.
  await BAR(page).getByRole('link', { name: 'Assistant' }).click();
  await expect(page).toHaveURL(/\/assistant$/);
  await expect(turns(page)).toHaveCount(0);

  const chats = page.getByRole('button', { name: 'Chats' });
  await chats.click();
  const drawer = page.getByRole('dialog', { name: 'Chats' });
  await expect(drawer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(chats).toBeFocused();

  await chats.click();
  await drawer.getByRole('link', { name: ASK.short }).click();
  await expect(drawer).toHaveCount(0);
  await expect(page).toHaveURL(/\/assistant\/sample-chat-1$/);
  await expect(turns(page).last()).toHaveAttribute('data-run-phase', 'done');
  await expect(turns(page).last().getByText('Not financial advice.')).toBeVisible();
});
