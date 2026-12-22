import { expect, test } from '@playwright/test';
import { ASK, READY, ask, askAndWait, turns } from './support';

// With forced colours on (Windows high contrast) the browser drops fills, gradients and shadows, so the hatch that tells a fall from
// a gain is gone. What is left must still tell them apart: system colours and borders. Read from the page's own computed style.
test.use({ forcedColors: 'active' });

test('up and down still differ on the Markets page when colours are forced', async ({ page }, testInfo) => {
  await page.goto('/');
  await expect(READY['/'](page)).toBeVisible();

  const look = (selector: string) =>
    page.locator(selector).first().evaluate((el) => {
      const s = getComputedStyle(el);
      return { fill: s.backgroundColor, border: s.borderTopStyle, borderWidth: s.borderTopWidth };
    });

  // The Breadth bar holds numbers, so it is told by its line, not by a fill the browser puts text-backing over: solid for up, dashed for down.
  await expect(page.locator('[data-segment][data-tone="down"]').first()).toBeVisible();
  const up = await look('[data-segment][data-tone="up"]');
  const down = await look('[data-segment][data-tone="down"]');
  expect(down.border).toBe('dashed');
  expect(up.border).toBe('solid');

  // The keys of its legend match the segments.
  const keyUp = await look('li > [data-tone="up"]');
  const keyDown = await look('li > [data-tone="down"]');
  expect(keyDown.border).toBe('dashed');
  expect(keyDown.fill).not.toBe(keyUp.fill);

  // The sentiment strip.
  const partUp = await look('[data-day] [data-tone="up"]');
  const partDown = await look('[data-day] [data-tone="down"]');
  expect(partDown.border).toBe('dashed');
  expect(partDown.fill).not.toBe(partUp.fill);

  // The map: a falling tile is outlined with a dashed line and a rising one has a solid line, labelled or not; the legend's swatches match.
  await expect(page.locator('a[data-pole="down"][data-label="none"]').first()).toBeVisible();
  const tileUp = await look('a[data-pole="up"][data-label="full"]');
  const tileDown = await look('a[data-pole="down"][data-label="full"]');
  const tileDownSmall = await look('a[data-pole="down"][data-label="none"]');
  expect(tileDown.border).toBe('dashed');
  expect(tileDownSmall.border).toBe('dashed');
  expect(tileUp.border).toBe('solid');
  const swatchUp = await look('[data-testid="swatch"][data-pole="up"]');
  const swatchDown = await look('[data-testid="swatch"][data-pole="down"]');
  expect(swatchDown.border).toBe('dashed');
  expect(swatchDown.fill).not.toBe(swatchUp.fill);

  await testInfo.attach('markets-forced-colors', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
});

interface MarkLook {
  mark: string;
  color: string;
  background: string;
  opacity: string;
  visibility: string;
  width: number;
  height: number;
  forced: boolean;
}
type Look = (el: Element) => MarkLook;

test("the assistant's step marks stay visible when colours are forced", async ({ page }) => {
  // How a mark looks to the person: its colour against the first background behind it that is not clear, and whether it has a box.
  await page.addInitScript(() => {
    const look: Look = (el) => {
      const style = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      let background = 'rgba(0, 0, 0, 0)';
      for (let node: Element | null = el; node; node = node.parentElement) {
        const own = getComputedStyle(node).backgroundColor;
        if (own !== 'rgba(0, 0, 0, 0)' && own !== 'transparent') {
          background = own;
          break;
        }
      }
      return {
        mark: el.textContent ?? '',
        color: style.color,
        background,
        opacity: style.opacity,
        visibility: style.visibility,
        width: box.width,
        height: box.height,
        forced: matchMedia('(forced-colors: active)').matches,
      };
    };
    (window as unknown as { __look: Look }).__look = look;
  });
  const shows = (look: MarkLook, mark: string) => {
    expect(look.mark).toBe(mark);
    expect(look.forced).toBe(true);
    expect(look.visibility).toBe('visible');
    expect(Number(look.opacity)).toBe(1);
    expect(look.width).toBeGreaterThan(0);
    expect(look.height).toBeGreaterThan(0);
    // Not drawn in the colour of what is behind it.
    expect(look.color).not.toBe(look.background);
  };

  await page.goto('/assistant?sampleChat=slow');
  await expect(READY['/assistant'](page)).toBeVisible();
  await ask(page, ASK.generic);

  // The tool step runs for half a second, after five seconds of thinking: take the look of its mark and stop the run inside it,
  // in the page itself, so the half second is not lost to a round trip. The step then ends as failed.
  const running = await page.waitForFunction(
    () => {
      const row = [...document.querySelectorAll('[data-step-state="running"]:not([data-phase])')].find((r) => /Running: Reading/.test(r.textContent ?? ''));
      const stop = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Stop');
      const mark = row?.querySelector('[aria-hidden="true"]');
      if (!mark || !stop) return null;
      const seen = (window as unknown as { __look: Look }).__look(mark);
      stop.click();
      return seen;
    },
    undefined,
    { polling: 'raf', timeout: 30_000 },
  );
  const seen = await running.jsonValue();
  if (seen === null) throw new Error('the running step was never seen');
  shows(seen, '\u25CF');

  const turn = turns(page).last();
  await expect(turn).toHaveAttribute('data-run-phase', 'stopped');
  await turn.getByRole('button', { name: /^Used 1 tool/ }).click();
  const marks = turn.locator('[data-step-state] > [aria-hidden="true"]');
  const done = turn.locator('[data-step-state="done"] > [aria-hidden="true"]').first();
  const failed = turn.locator('[data-step-state="failed"] > [aria-hidden="true"]').first();
  await expect(marks.first()).toBeVisible();
  shows(await done.evaluate((el) => (window as unknown as { __look: Look }).__look(el)), '\u2713');
  shows(await failed.evaluate((el) => (window as unknown as { __look: Look }).__look(el)), '\u2715');
});

test('the user question keeps a visible plate and only the active dock tab keeps its underline under forced colours', async ({
  page,
}, testInfo) => {
  await page.goto('/assistant');
  await expect(READY['/assistant'](page)).toBeVisible();
  await askAndWait(page, ASK.short);

  const userPlate = await page.getByRole('article', { name: 'You asked' }).evaluate((el) => {
    const s = getComputedStyle(el);
    return {
      borderStyle: s.borderTopStyle,
      borderWidth: parseFloat(s.borderTopWidth),
      borderColor: s.borderTopColor,
      background: s.backgroundColor,
    };
  });
  expect(userPlate.borderStyle).toBe('solid');
  expect(userPlate.borderWidth).toBeGreaterThanOrEqual(1);
  expect(userPlate.borderColor).not.toBe('rgba(0, 0, 0, 0)');
  expect(userPlate.borderColor).not.toBe('transparent');
  expect(userPlate.borderColor).not.toBe(userPlate.background);

  if (testInfo.project.name === 'desktop') {
    const tabLook = (name: string) =>
      page.getByRole('tab', { name }).evaluate((el) => {
        const s = getComputedStyle(el);
        return {
          selected: el.getAttribute('aria-selected'),
          borderBottomStyle: s.borderBottomStyle,
          borderBottomWidth: parseFloat(s.borderBottomWidth),
          borderBottomColor: s.borderBottomColor,
        };
      });

    const chats = await tabLook('Chats');
    const watchlist = await tabLook('Watchlist');
    expect(chats.selected).toBe('true');
    expect(chats.borderBottomStyle).toBe('solid');
    expect(chats.borderBottomWidth).toBeGreaterThanOrEqual(2);
    expect(chats.borderBottomColor).not.toBe('rgba(0, 0, 0, 0)');
    expect(watchlist.selected).toBe('false');
    expect(watchlist.borderBottomWidth).toBe(0);

    await page.getByRole('tab', { name: 'Watchlist' }).click();
    const chatsAfter = await tabLook('Chats');
    const watchlistAfter = await tabLook('Watchlist');
    expect(watchlistAfter.selected).toBe('true');
    expect(watchlistAfter.borderBottomStyle).toBe('solid');
    expect(watchlistAfter.borderBottomWidth).toBeGreaterThanOrEqual(2);
    expect(chatsAfter.selected).toBe('false');
    expect(chatsAfter.borderBottomWidth).toBe(0);
  }
});
