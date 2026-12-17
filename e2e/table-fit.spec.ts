import { expect, test, type Page } from '@playwright/test';

// The screener's tables (stocks and funds): the 30-session line is drawn at 96px or the column is left out. Where it is left
// out the room goes to spacing, so text and figures never run together and the names are whole.

const ROUNDING = 0.5;

async function open(page: Page, path: string, width: number, dock: 'open' | 'closed') {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(path);
  await expect(page.locator('main table th').first()).toBeVisible();
  // The dock's state is remembered between visits, so say which one is wanted and put it there.
  const collapse = page.getByRole('button', { name: 'Collapse dock' });
  const reopen = page.getByRole('button', { name: 'Open dock' });
  if (dock === 'closed' && (await collapse.count()) > 0) await collapse.click();
  if (dock === 'open' && (await reopen.count()) > 0) await reopen.click();
  await expect(dock === 'closed' ? reopen : collapse).toBeVisible();
}

/** Whether the table is wider than the frame it sits in. */
const scrolls = (page: Page) =>
  page.evaluate(() => {
    const table = document.querySelector('main table') as HTMLElement;
    return [...document.querySelectorAll('main *')].some((el) => el.contains(table) && el.scrollWidth > el.clientWidth);
  });

/** The room, in px, between the ends of the words of each pair of neighbouring headers. */
const headerGaps = (page: Page) =>
  page.evaluate(() => {
    const ink = (el: Element) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const boxes = [...range.getClientRects()];
      return { left: Math.min(...boxes.map((b) => b.left)), right: Math.max(...boxes.map((b) => b.right)) };
    };
    const heads = [...document.querySelectorAll('main table th')].filter((th) => th.getBoundingClientRect().width > 0);
    return heads.slice(2).map((th, i) => ({
      between: `${heads[i + 1].textContent} / ${th.textContent}`,
      gap: ink(th).left - ink(heads[i + 1]).right,
    }));
  });

for (const path of ['/stocks', '/funds']) {
  test(`the ${path} table at 1440px with the dock open leaves out the sparkline, fits, and spaces its headers`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'the desktop project covers the widths');
    await open(page, path, 1440, 'open');
    await expect(page.getByRole('columnheader', { name: /30 sessions/ })).toHaveCount(0);
    expect(await scrolls(page)).toBe(false);
    // The last column is whole: its header's button ends inside the frame, with its padding after it.
    const room = await page.evaluate(() => {
      const table = document.querySelector('main table') as HTMLElement;
      const frame = table.closest('[class*="frame"]') as HTMLElement;
      const last = [...table.querySelectorAll('th')].filter((th) => th.getBoundingClientRect().width > 0).pop() as HTMLElement;
      return frame.getBoundingClientRect().right - (last.querySelector('button') as HTMLElement).getBoundingClientRect().right;
    });
    expect(room).toBeGreaterThanOrEqual(8);
    for (const { between, gap } of await headerGaps(page)) expect(gap, between).toBeGreaterThanOrEqual(16 - ROUNDING);
  });
}

test('the stocks table at 1440px with the dock open shows common names whole, with 16px before the Close figure', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'the desktop project covers the widths');
  await open(page, '/stocks', 1440, 'open');
  const names = ['Asian Paints', 'Bajaj Finserv', 'Bharti Airtel', 'Bharat Electronics', 'Adani Enterprises', 'HDFC Bank', 'Eicher Motors', 'Reliance Industries'];
  for (const name of names) {
    const cell = page.locator('main td span[title]', { hasText: new RegExp(`^${name}$`) }).first();
    await expect(cell, name).toBeVisible();
    const { cut, gap } = await cell.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const textEnd = Math.max(...[...range.getClientRects()].map((b) => b.right));
      const row = el.closest('tr') as HTMLElement;
      const close = row.querySelector('td[data-col="close"]') as HTMLElement;
      const figure = document.createRange();
      figure.selectNodeContents(close);
      const figureStart = Math.min(...[...figure.getClientRects()].map((b) => b.left));
      return { cut: el.scrollWidth > el.clientWidth, gap: figureStart - textEnd };
    });
    expect(cut, `${name} is cut`).toBe(false);
    expect(gap, `${name} to Close`).toBeGreaterThanOrEqual(16 - ROUNDING);
  }
});

// A scheme's plan and option come last in its name and are what tells it from its neighbours: the cell runs to two lines.
for (const dock of ['open', 'closed'] as const) {
  test(`the funds table at 1440px with the dock ${dock} shows the plan and option of a scheme, and does not scroll sideways`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'the desktop project covers the widths');
    await open(page, '/funds', 1440, dock);
    expect(await scrolls(page)).toBe(false);
    const cell = page.locator('main td[data-col="name"] span[title^="Axis Bluechip"]');
    await expect(cell).toBeVisible();
    const shown = await cell.evaluate((el) => {
      // What the two lines hold: the words whose boxes are inside the clipped box.
      const box = el.getBoundingClientRect();
      const range = document.createRange();
      const words: string[] = [];
      const text = el.firstChild as Text;
      const pattern = /\S+/g;
      for (let match = pattern.exec(text.data); match; match = pattern.exec(text.data)) {
        range.setStart(text, match.index);
        range.setEnd(text, match.index + match[0].length);
        const at = range.getBoundingClientRect();
        if (at.bottom <= box.bottom + 0.5 && at.right <= box.right + 0.5) words.push(match[0]);
      }
      const lineHeight = parseFloat(getComputedStyle(el).lineHeight);
      return { words: words.join(' '), lines: Math.round(box.height / lineHeight), cut: el.scrollHeight > el.clientHeight };
    });
    expect(shown.words).toContain('Direct');
    expect(shown.words).toContain('Growth');
    expect(shown.lines).toBeLessThanOrEqual(2);
    expect(shown.cut, 'the name is cut').toBe(false);
    // The rows stay one height for every other cell: the figures sit in the middle of a row that grew.
    const middles = await page.evaluate(() => {
      const row = [...document.querySelectorAll('main table tbody tr')].find((r) => r.querySelector('td[data-col="name"] span[title^="Axis Bluechip"]')) as HTMLElement;
      const box = row.getBoundingClientRect();
      return [...row.querySelectorAll('td[data-col="nav"], td[data-col="code"]')].map((td) => {
        const range = document.createRange();
        range.selectNodeContents(td);
        const at = range.getBoundingClientRect();
        return Math.abs((at.top + at.bottom) / 2 - (box.top + box.bottom) / 2);
      });
    });
    for (const off of middles) expect(off).toBeLessThan(2);
  });
}

for (const path of ['/stocks', '/funds']) {
  test(`the ${path} table at 1440px with the dock closed shows the sparkline at 96px or more, whole`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'the desktop project covers the widths');
    await open(page, path, 1440, 'closed');
    await expect(page.getByRole('columnheader', { name: /30 sessions/ })).toBeVisible();
    expect(await scrolls(page)).toBe(false);
    const line = await page.evaluate(() => {
      const svg = document.querySelector('main td[data-col="spark_30"] svg') as SVGElement;
      return svg.getBoundingClientRect().width;
    });
    expect(line).toBeGreaterThanOrEqual(96);
    for (const { between, gap } of await headerGaps(page)) expect(gap, between).toBeGreaterThanOrEqual(16 - ROUNDING);
  });

  // Wherever the column is drawn the table fits its frame: the container query's width is held to the columns' own.
  test(`the ${path} table never scrolls sideways with the sparkline drawn, at any width from 1200 to 1920px`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'the desktop project covers the widths');
    for (const width of [1200, 1280, 1366, 1440, 1536, 1680, 1920]) {
      for (const dock of ['open', 'closed'] as const) {
        await open(page, path, width, dock);
        const drawn = (await page.getByRole('columnheader', { name: /30 sessions/ }).count()) > 0;
        if (drawn) expect(await scrolls(page), `${width}px, dock ${dock}`).toBe(false);
      }
    }
  });
}

// At 1200px the table may scroll sideways; the end of it is whole all the same.
test('the stocks table at 1200px scrolls to a whole last column', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'the desktop project covers the widths');
  await open(page, '/stocks', 1200, 'open');
  const room = await page.evaluate(() => {
    const table = document.querySelector('main table') as HTMLElement;
    const scroller = [...document.querySelectorAll('main *')].find((el) => el.contains(table) && el.scrollWidth > el.clientWidth) as HTMLElement;
    scroller.scrollLeft = scroller.scrollWidth;
    const last = [...table.querySelectorAll('th')].filter((th) => th.getBoundingClientRect().width > 0).pop() as HTMLElement;
    return scroller.getBoundingClientRect().right - (last.querySelector('button') as HTMLElement).getBoundingClientRect().right;
  });
  expect(room).toBeGreaterThanOrEqual(8);
});
