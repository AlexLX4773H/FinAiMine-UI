import { expect, test, type Page } from '@playwright/test';
import { watchErrors } from './support';

const SAMPLE_503_KEY = 'finaimine:sample-us-stocks';
const ROUNDING = 0.5;

async function enable503Us(page: Page) {
  await page.addInitScript((key) => {
    window.sessionStorage.setItem(key, '503');
  }, SAMPLE_503_KEY);
}

async function openUsStocks(page: Page) {
  await enable503Us(page);
  await page.goto('/us/stocks');
  await expect(page.getByText('503 of 503 stocks')).toBeVisible();
  await expect(page.getByRole('table', { name: 'Stocks' })).toHaveAttribute('aria-rowcount', '504');
}

async function headerPositions(page: Page) {
  return page.evaluate(() => {
    const ths = [...document.querySelectorAll('main table thead th')];
    return ths.map((th) => {
      const r = th.getBoundingClientRect();
      return {
        col: th.getAttribute('data-col'),
        left: Math.round(r.left * 10) / 10,
        width: Math.round(r.width * 10) / 10,
      };
    });
  });
}

async function tableScrollerInfo(page: Page) {
  return page.evaluate(() => {
    const table = document.querySelector('main table') as HTMLElement;
    const scroller = table.parentElement as HTMLElement;
    return {
      scrollTop: scroller.scrollTop,
      scrollHeight: scroller.scrollHeight,
      clientHeight: scroller.clientHeight,
      rowCount: document.querySelectorAll('main table tr').length,
    };
  });
}

async function setScrollTop(page: Page, value: number) {
  await page.evaluate((top) => {
    const table = document.querySelector('main table') as HTMLElement;
    const scroller = table.parentElement as HTMLElement;
    scroller.scrollTop = top;
    scroller.dispatchEvent(new Event('scroll'));
  }, value);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

test('503 US stocks table keeps <=60 rows, stable column widths, focus on scroll, and keyboard navigation', async ({ page }) => {
  const errors = watchErrors(page);
  await openUsStocks(page);

  const topInfo = await tableScrollerInfo(page);
  expect(topInfo.rowCount).toBeLessThanOrEqual(60);
  const topHeaders = await headerPositions(page);

  // Scroll to middle.
  await setScrollTop(page, Math.round((topInfo.scrollHeight - topInfo.clientHeight) / 2));
  const midInfo = await tableScrollerInfo(page);
  expect(midInfo.rowCount).toBeLessThanOrEqual(60);
  const midHeaders = await headerPositions(page);
  expect(midHeaders.length).toBe(topHeaders.length);
  for (let i = 0; i < topHeaders.length; i += 1) {
    expect(Math.abs(midHeaders[i].left - topHeaders[i].left), `col ${topHeaders[i].col} left at middle`).toBeLessThanOrEqual(ROUNDING);
    expect(Math.abs(midHeaders[i].width - topHeaders[i].width), `col ${topHeaders[i].col} width at middle`).toBeLessThanOrEqual(ROUNDING);
  }

  // Non-last rows keep a bottom border while scrolling.
  const midBorder = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('main table tbody tr[data-row-key]:not([data-last])')];
    const lastVisible = rows[rows.length - 1];
    const td = lastVisible?.querySelector('td');
    return td ? getComputedStyle(td).borderBottomWidth : '';
  });
  expect(midBorder).toBe('1px');

  // Scroll to bottom and verify true last row has no bottom border.
  await setScrollTop(page, topInfo.scrollHeight);
  const endInfo = await tableScrollerInfo(page);
  expect(endInfo.rowCount).toBeLessThanOrEqual(60);
  const endHeaders = await headerPositions(page);
  for (let i = 0; i < topHeaders.length; i += 1) {
    expect(Math.abs(endHeaders[i].left - topHeaders[i].left), `col ${topHeaders[i].col} left at end`).toBeLessThanOrEqual(ROUNDING);
    expect(Math.abs(endHeaders[i].width - topHeaders[i].width), `col ${topHeaders[i].col} width at end`).toBeLessThanOrEqual(ROUNDING);
  }
  const lastRowBorder = await page.evaluate(() => {
    const lastRow = document.querySelector('main table tbody tr[data-last]');
    const td = lastRow?.querySelector('td');
    return td ? getComputedStyle(td).borderBottomWidth : '';
  });
  expect(lastRowBorder).toBe('0px');

  // Keyboard navigation back to top, then to row 503, ensuring row is not obscured by sticky header.
  await setScrollTop(page, 0);
  const firstRow = page.locator('main table tbody tr[data-row-key]').first();
  await firstRow.focus();
  const firstKey = await firstRow.getAttribute('data-row-key');
  await page.keyboard.press('ArrowDown');
  const secondActiveKey = await page.evaluate(() => document.activeElement?.getAttribute('data-row-key'));
  expect(secondActiveKey).not.toBe(firstKey);

  // Focus row 2 and scroll far away: focused row must stay mounted and focused.
  await setScrollTop(page, Math.round((topInfo.scrollHeight - topInfo.clientHeight) * 0.6));
  const stillFocusedKey = await page.evaluate(() => document.activeElement?.getAttribute('data-row-key'));
  expect(stillFocusedKey).toBe(secondActiveKey);
  expect((await tableScrollerInfo(page)).rowCount).toBeLessThanOrEqual(60);

  // Press End to reach row 503 and verify sticky header does not cover it.
  await page.keyboard.press('End');
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const endFocus = await page.evaluate(() => {
    const active = document.activeElement as HTMLElement;
    const thead = document.querySelector('main table thead') as HTMLElement;
    const ar = active.getBoundingClientRect();
    const hr = thead.getBoundingClientRect();
    return {
      rowIndex: active.getAttribute('aria-rowindex'),
      top: ar.top,
      headerBottom: hr.bottom,
    };
  });
  expect(endFocus.rowIndex).toBe('504');
  expect(endFocus.top).toBeGreaterThanOrEqual(endFocus.headerBottom - ROUNDING);

  // Press Home and verify first row sits below sticky header.
  await page.keyboard.press('Home');
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const homeFocus = await page.evaluate(() => {
    const active = document.activeElement as HTMLElement;
    const thead = document.querySelector('main table thead') as HTMLElement;
    const ar = active.getBoundingClientRect();
    const hr = thead.getBoundingClientRect();
    return {
      rowIndex: active.getAttribute('aria-rowindex'),
      top: ar.top,
      headerBottom: hr.bottom,
    };
  });
  expect(homeFocus.rowIndex).toBe('2');
  expect(homeFocus.top).toBeGreaterThanOrEqual(homeFocus.headerBottom - ROUNDING);

  expect(errors).toEqual([]);
});

test('sorting 503 US stocks takes under 300ms (median of 5)', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'sort speed check runs on desktop');
  await openUsStocks(page);
  const sortBtn = page.getByRole('button', { name: 'Sort by Close' });
  const times: number[] = [];
  for (let i = 0; i < 5; i += 1) {
    const elapsed = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const btn = document.querySelector('main table thead th[data-col="close"] button[aria-label="Sort by Close"]') as HTMLButtonElement;
          const th = btn.closest('th') as HTMLElement;
          const before = th.getAttribute('aria-sort');
          const start = performance.now();
          btn.click();
          // The new order comes with the address, maybe a frame later: wait until it is drawn, then for the next frame.
          const check = () => {
            if (th.getAttribute('aria-sort') === before) requestAnimationFrame(check);
            else requestAnimationFrame(() => resolve(performance.now() - start));
          };
          requestAnimationFrame(check);
        }),
    );
    times.push(elapsed);
    // Let URL transition settle before next click.
    await page.waitForTimeout(50);
  }
  await expect(sortBtn).toBeVisible();
  const sorted = [...times].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  console.log(`SORT_503_MS times=${times.map((t) => t.toFixed(1)).join(',')} median=${median.toFixed(1)}`);
  expect(median).toBeLessThan(300);
});

test('503 US stocks market map defaults to 100 largest and leads to all 503', async ({ page }, testInfo) => {
  const errors = watchErrors(page);
  await enable503Us(page);
  await page.goto('/us');
  const mapRegion = page.getByRole('region', { name: /S&P 500 map/ });
  await expect(mapRegion).toBeVisible();
  await expect(mapRegion.getByText('The 100 largest of 503 stocks')).toBeVisible();

  // Every tile stays inside its cell and the map, however thin.
  const spilled = () =>
    mapRegion.getByRole('list').evaluate((list) => {
      const map = list.getBoundingClientRect();
      return [...list.querySelectorAll('li')].filter((li) => {
        const cell = li.getBoundingClientRect();
        const tile = (li.firstElementChild as HTMLElement).getBoundingClientRect();
        return tile.right > Math.max(cell.right, cell.left + 1) + 0.5 || tile.right > map.right + 1 || tile.bottom > map.bottom + 1;
      }).length;
    });
  expect(await spilled()).toBe(0);

  if (testInfo.project.name === 'mobile') {
    // No room for 503 tiles a finger can hit: the full list is a page away.
    await expect(mapRegion.getByRole('button', { name: 'Show all' })).toHaveCount(0);
    await mapRegion.getByRole('link', { name: 'See all stocks' }).click();
    await expect(page).toHaveURL(/\/us\/stocks$/);
    expect(errors).toEqual([]);
    return;
  }

  const toggle = mapRegion.getByRole('button', { name: 'Show all' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(mapRegion.getByRole('link')).toHaveCount(100);

  await toggle.click();
  const collapseToggle = mapRegion.getByRole('button', { name: 'Show the 100 largest' });
  await expect(collapseToggle).toBeFocused();
  await expect(collapseToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(mapRegion.getByText('All 503 stocks')).toBeVisible();
  await expect(mapRegion.getByRole('link')).toHaveCount(503);
  expect(await spilled()).toBe(0);

  expect(errors).toEqual([]);
});

test('503 US stocks predictions lists show 50 per column over 100 and expand', async ({ page }) => {
  const errors = watchErrors(page);
  await enable503Us(page);
  await page.goto('/us/predictions');
  const upList = page.getByRole('list', { name: 'Going up' });
  await expect(upList).toBeVisible();
  await expect(upList.getByRole('listitem')).toHaveCount(50);

  const showAllBtn = page.getByRole('button', { name: /^Show all \d+$/ }).first();
  await expect(showAllBtn).toHaveAttribute('aria-expanded', 'false');
  await showAllBtn.click();
  const fewerBtn = page.getByRole('button', { name: 'Show fewer' }).first();
  await expect(fewerBtn).toBeFocused();
  await expect(fewerBtn).toHaveAttribute('aria-expanded', 'true');
  expect(await upList.getByRole('listitem').count()).toBeGreaterThan(100);

  expect(errors).toEqual([]);
});
