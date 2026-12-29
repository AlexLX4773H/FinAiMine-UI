import { expect, test, type Page } from '@playwright/test';
import type { IndexBar, StockBar, StockDetail, StockIntraday } from '../src/data/contract';

const SYNTH_DATE = '2026-12-09';

const SYNTH_DETAIL: StockDetail = {
  as_of: SYNTH_DATE,
  source: 'fixture',
  symbol: 'SYNTHCO',
  ticker: 'SYNTHCO.NS',
  name: 'Synthetic Corp',
  quote: {
    date: SYNTH_DATE,
    close: 1200,
    change: 15,
    change_pct: 1.27,
    excess_1d_pts: 0.4,
    prev_close: 1185,
    open: 1190,
    high: 1205,
    low: 1186,
    volume: 1_000_000,
    delivery_qty: 500_000,
    delivery_pct: 50,
    delivery_avg_20_pct: 45,
    delivery_spike: false,
    week_52_high: 1300,
    week_52_low: 950,
    pos_52w: 0.71,
  },
  technicals: {
    rsi_14: 58,
    macd: 2.1,
    macd_signal: 1.4,
    macd_hist: 0.7,
    sma_20: 1170,
    sma_50: 1140,
    sma_200: 1090,
    atr_14: 18,
    volatility_20d_pct: 19,
  },
  model: null,
  fundamentals: null,
  sentiment_daily: [],
};

function makeDailyBars(): StockBar[] {
  const out: StockBar[] = [];
  const start = Date.UTC(2026, 9, 1);
  for (let i = 0; i < 45; i += 1) {
    const d = new Date(start + i * 86_400_000);
    const wd = d.getUTCDay();
    if (wd === 0 || wd === 6) continue;
    const date = d.toISOString().slice(0, 10);
    const close = 1100 + i * 2.5;
    out.push({
      date,
      open: close - 3,
      high: close + 4,
      low: close - 5,
      close,
      volume: 800_000,
      delivery_pct: 48,
      delivery_spike: false,
      avg_sentiment: null,
      news_count: null,
    });
  }
  out[out.length - 1] = {
    ...out[out.length - 1],
    date: SYNTH_DATE,
    open: 1190,
    high: 1205,
    low: 1186,
    close: 1200,
  };
  return out;
}

const DAILY_BARS = makeDailyBars();
const NIFTY_BARS: IndexBar[] = DAILY_BARS.map((b, i) => ({ date: b.date, close: 24_000 + i * 20 }));

const INTRADAY_OK: StockIntraday = {
  symbol: 'SYNTHCO',
  source: 'fixture',
  interval_min: 5,
  sessions: [SYNTH_DATE],
  prev_close: 1185,
  bars: [
    { t: Date.parse('2026-12-09T03:45:00Z') / 1000, open: 1186, high: 1191, low: 1185, close: 1190, volume: 120_000 },
    { t: Date.parse('2026-12-09T03:50:00Z') / 1000, open: 1190, high: 1194, low: 1189, close: 1193.5, volume: 95_000 },
    { t: Date.parse('2026-12-09T03:55:00Z') / 1000, open: 1193.5, high: 1196, low: 1192, close: 1195.25, volume: 110_000 },
  ],
  market: 'closed',
  status: 'final',
  updated_at: '2026-12-09T15:30:00+05:30',
  next_refresh_at: null,
};

async function stubBaseApi(page: Page) {
  await page.route('**/health/**', (route) => route.fulfill({ json: { ok: true } }));
  await page.route('**/api/me', (route) =>
    route.fulfill({ json: { username: 'reader', role: 'reader', predictions: false, workspace_url: null } }),
  );
  await page.route('**/api/stocks/SYNTHCO', (route) => route.fulfill({ json: SYNTH_DETAIL }));
  await page.route('**/api/stocks/SYNTHCO/history**', (route) =>
    route.fulfill({ json: { as_of: SYNTH_DATE, source: 'fixture', symbol: 'SYNTHCO', bars: DAILY_BARS } }),
  );
  await page.route('**/api/index/nifty50/history**', (route) =>
    route.fulfill({ json: { as_of: SYNTH_DATE, source: 'fixture', bars: NIFTY_BARS } }),
  );
  await page.route('**/api/news**', (route) =>
    route.fulfill({
      json: {
        as_of: SYNTH_DATE,
        source: 'fixture',
        items: [],
        next_cursor: null,
        summary: { bullish: 0, bearish: 0, neutral: 0, total: 0, daily_14: [], sources: [] },
      },
    }),
  );
  await page.route('**/api/search**', (route) => route.fulfill({ json: { index: [], stocks: [], funds: [] } }));
}

async function selectRange(page: Page, label: string) {
  const bar = page.locator('[data-chart-toolbar]');
  await expect(bar).toBeVisible();
  const dropdown = bar.getByRole('button', { name: /^Range:/ });
  if (await dropdown.isVisible()) {
    await dropdown.click();
    await page.getByRole('menuitemradio', { name: label }).click();
  } else {
    await bar.getByRole('radio', { name: label }).click();
  }
}

test('shows empty retryable alert on /intraday 500 without daily data and recovers on Try again', async ({ page }) => {
  await stubBaseApi(page);
  let fail = true;
  await page.route('**/api/stocks/SYNTHCO/intraday**', (route) => {
    if (fail) {
      return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) });
    }
    return route.fulfill({ json: INTRADAY_OK });
  });

  await page.goto('/stocks/SYNTHCO');
  await expect(page.getByRole('group', { name: 'SYNTHCO price chart' })).toBeVisible();
  await selectRange(page, '1D');

  const errBox = page.getByTestId('intraday-error');
  await expect(errBox).toBeVisible();
  await expect(errBox).toHaveAttribute('role', 'alert');
  await expect(errBox).toContainText("Couldn't load intraday prices");
  await expect(page.getByTestId('chart-legend')).toContainText('C —');
  await expect(page.getByTestId('chart-legend')).not.toContainText('1,200.00');

  if (process.env.SHOT_DIR) {
    const w = page.viewportSize()?.width ?? 0;
    await page.screenshot({ path: `${process.env.SHOT_DIR}/intraday-error-${w}.png` });
  }

  fail = false;
  await errBox.getByRole('button', { name: 'Try again' }).click();
  await expect(errBox).toBeHidden();
  await expect(page.getByTestId('intraday-status')).toBeVisible();
  await expect(page.getByTestId('chart-legend')).toContainText('1,195.25');
});

test('shows empty loading status on delayed /intraday without daily data and displays chart once resolved', async ({ page }) => {
  await stubBaseApi(page);
  let release: (() => void) | null = null;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/stocks/SYNTHCO/intraday**', async (route) => {
    await gate;
    await route.fulfill({ json: INTRADAY_OK });
  });

  await page.goto('/stocks/SYNTHCO');
  await expect(page.getByRole('group', { name: 'SYNTHCO price chart' })).toBeVisible();
  await selectRange(page, '1D');

  const loading = page.getByTestId('intraday-loading');
  await expect(loading).toBeVisible();
  await expect(loading).toHaveAttribute('role', 'status');
  await expect(loading).toContainText("Loading today's prices");
  await expect(page.getByTestId('chart-legend')).toContainText('C —');
  await expect(page.getByTestId('chart-legend')).not.toContainText('1,200.00');

  if (process.env.SHOT_DIR) {
    const w = page.viewportSize()?.width ?? 0;
    await page.screenshot({ path: `${process.env.SHOT_DIR}/intraday-loading-${w}.png` });
  }

  release?.();
  await expect(loading).toBeHidden();
  await expect(page.getByTestId('intraday-status')).toBeVisible();
  await expect(page.getByTestId('chart-legend')).toContainText('1,195.25');
});

test('starts a short intraday session at the left of the plot', async ({ page }) => {
  await stubBaseApi(page);
  await page.route('**/api/stocks/SYNTHCO/intraday**', (route) => route.fulfill({ json: INTRADAY_OK }));
  await page.goto('/stocks/SYNTHCO');
  const chart = page.getByRole('group', { name: 'SYNTHCO price chart' });
  await expect(chart).toBeVisible();
  await selectRange(page, '1D');
  await expect(page.getByTestId('chart-legend')).toContainText('1,195.25');

  // All three candles are green. Count solid pixels down each column to skip the horizontal price line.
  const firstCandle = () => chart.locator('canvas').evaluateAll((canvases) => {
    for (const canvas of canvases) {
      if (canvas.clientWidth < 180 || canvas.clientHeight < 100) continue;
      const { width, height } = canvas;
      const pixels = canvas.getContext('2d')!.getImageData(0, 0, width, height).data;
      for (let x = 0; x < width; x++) {
        let green = 0;
        for (let y = 0; y < height; y++) {
          const i = (y * width + x) * 4;
          if (pixels[i] === 111 && pixels[i + 1] === 191 && pixels[i + 2] === 115 && pixels[i + 3] === 255) green++;
        }
        if (green > 10) return x * canvas.clientWidth / width;
      }
    }
    return Infinity;
  });
  await expect.poll(firstCandle).toBeLessThan(25);
  if (process.env.SHOT_DIR && (page.viewportSize()?.width ?? 0) > 1000) {
    await page.screenshot({ path: `${process.env.SHOT_DIR}/few-bars.png` });
  }
});
