import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../styles/tokens.css';
import { COUNTRIES } from '../app/country/country';
import { PanelError } from '../components/PanelError';
import { CompareLegend } from '../features/chart/CompareLegend';
import { measureReadout } from '../features/chart/drawings';
import { IndicatorSettings } from '../features/chart/IndicatorSettings';
import { specFor } from '../features/chart/indicators/catalog';
import { lastPriceLabel } from '../features/chart/theme';
import { formatIntradayStatus, formatIstDateTimeFromMs, formatIstTimeFromMs, intradayToBars } from '../features/chart/intraday';
import { compile } from '../features/formula/compile';
import { suggestionsAt } from '../features/formula/editor';
import { formatPeriodShort } from '../features/stock/FinancialBars';
import { ShareholdingSection } from '../features/stock/ShareholdingSection';
import { FinancialPerformanceSection } from '../features/stock/FinancialPerformanceSection';
import { StackedBar } from '../features/markets/StackedBar';
import { firstResultNote, formatRatio } from '../features/predictions/helpers';
import { moneyFor } from './money';
import { termsFor } from '../features/glossary/terms';
import type { IndicatorConfig } from './prefs/schema';
import { istClock, istDay, istToday, newsClock, newsTime } from './format';
import { isStale, istDate, weekdaysBetween } from './freshness';
import { renderApp } from '../test/harness';

const source = vi.hoisted(() => ({
  me: vi.fn(),
  stockShareholding: vi.fn(),
  stockFinancialPerformance: vi.fn(),
}));
vi.mock('../data/source', () => ({ dataSource: source, dataSourceFor: () => source, useDataSource: () => source }));

beforeEach(() => {
  source.me.mockReset().mockResolvedValue({ username: 'alex', role: 'user', predictions: true, us_access: true });
  source.stockShareholding.mockReset();
  source.stockFinancialPerformance.mockReset();
});

describe('figures the page scan cannot see', () => {
  it('measures a price range in dollars on a US chart and in rupees on an Indian one', () => {
    const measured = (country?: typeof COUNTRIES.us) => measureReadout({ value: 100_000 }, { value: 250_000.5 }, 3, 'session', 2, country);
    expect(measured(COUNTRIES.us).change).toBe('\u0394$ +150,000.50');
    expect(measured().change).toBe('\u0394\u20B9 +1,50,000.50');
  });

  it('names the clock of a cached US panel, and leaves the Indian one as it was', async () => {
    const at = Date.UTC(2026, 11, 9, 12, 32);
    const panel = (
      <PanelError error={null} onRetry={() => undefined} dataUpdatedAt={at}>
        <p>Cached</p>
      </PanelError>
    );
    const us = await renderApp(panel, { path: '/us' });
    expect(screen.getByText('As of your last successful load, 07:32 ET')).toBeInTheDocument();
    us.unmount();
    await renderApp(panel, { path: '/' });
    expect(screen.getByText('As of your last successful load, 18:02')).toBeInTheDocument();
  });

  it('groups large counts the American way on US pages', async () => {
    const bar = <StackedBar label="Up" segments={[{ key: 'up', tone: 'up', count: 123_456 }]} />;
    const us = await renderApp(bar, { path: '/us' });
    expect(screen.getByText('123,456')).toBeInTheDocument();
    us.unmount();
    await renderApp(bar, { path: '/' });
    expect(screen.getByText('1,23,456')).toBeInTheDocument();
    const { num } = moneyFor(COUNTRIES.us);
    expect(formatRatio(123_456, 234_567, num)).toBe('123,456 of 234,567');
    expect(formatRatio(123_456, 234_567)).toBe('1,23,456 of 2,34,567');
    expect(firstResultNote({ pending: 100_000 } as Parameters<typeof firstResultNote>[0], num)).toContain('100,000 waiting');
  });
});

describe('the chart on a US page', () => {
  it('groups compared percentages the way of the page', async () => {
    const legend = (
      <CompareLegend
        rows={[{ id: 'NVDA', label: 'NVDA', color: '#fff', dashed: false, state: { kind: 'pct', value: 123_456.7 } }]}
        base="2016-01-04"
        date={null}
        container={null}
      />
    );
    const us = await renderApp(legend, { path: '/us/stocks/AAPL' });
    expect(screen.getByRole('group', { name: 'NVDA +123,456.70%' })).toHaveTextContent('+123,456.70%');
    us.unmount();
    await renderApp(legend, { path: '/stocks/TCS' });
    expect(screen.getByRole('group', { name: 'NVDA +1,23,456.70%' })).toHaveTextContent('+1,23,456.70%');
  });

  it('titles the settings of the index comparison with the index of the page', async () => {
    const config: IndicatorConfig = { id: 'vs', kind: 'vs_nifty', params: [], color: null, width: 1, visible: true, pane: 'own' };
    const spec = specFor(config);
    if (!spec) throw new Error('no such indicator');
    await renderApp(<IndicatorSettings config={config} spec={spec} dispatch={() => undefined} />, { path: '/us/stocks/AAPL' });
    expect(screen.getByText(/^vs S&P 500/)).toBeInTheDocument();
    expect(screen.queryByText(/nifty/i)).toBeNull();
  });
});

describe('New York time and DST', () => {
  it('formats winter (EST) and summer (EDT) UTC instants in New York time labelled ET', () => {
    // 14:30 UTC on 29 Dec 2026 is 09:30 EST -> 09:30 ET
    expect(newsTime('2026-12-29T14:30:00Z', COUNTRIES.us.timeZone, COUNTRIES.us.timeLabel)).toBe('29 Dec, 09:30 ET');
    expect(newsClock('2026-12-29T14:30:00Z', COUNTRIES.us.timeZone)).toBe('09:30');
    expect(istClock(Date.UTC(2026, 11, 29, 14, 30), COUNTRIES.us.timeZone)).toBe('09:30');

    // 13:30 UTC on 15 Jul 2026 is 09:30 EDT -> 09:30 ET
    expect(newsTime('2026-07-15T13:30:00Z', COUNTRIES.us.timeZone, COUNTRIES.us.timeLabel)).toBe('15 Jul, 09:30 ET');
    expect(newsClock('2026-07-15T13:30:00Z', COUNTRIES.us.timeZone)).toBe('09:30');
    expect(istClock(Date.UTC(2026, 6, 15, 13, 30), COUNTRIES.us.timeZone)).toBe('09:30');

    // 02:00 UTC on 30 Dec 2026 is still 29 Dec in New York (21:00 EST)
    expect(istDay('2026-12-30T02:00:00Z', COUNTRIES.us.timeZone)).toBe('2026-12-29');
    expect(istToday(new Date('2026-12-30T02:00:00Z'), COUNTRIES.us.timeZone)).toBe('2026-12-29');
    expect(newsTime('2026-12-30T02:00:00Z', COUNTRIES.us.timeZone, COUNTRIES.us.timeLabel)).toBe('29 Dec, 21:00 ET');
  });

  it('uses the time zone in freshness helpers without changing India defaults', () => {
    const lateUtc = new Date('2026-12-30T02:00:00Z');
    expect(istDate(lateUtc)).toBe('2026-12-30');
    expect(istDate(lateUtc, COUNTRIES.us.timeZone)).toBe('2026-12-29');
    expect(weekdaysBetween('2026-12-29', lateUtc, COUNTRIES.us.timeZone)).toBe(0);
    expect(isStale('2026-12-29', lateUtc, COUNTRIES.us.timeZone)).toBe(false);
    expect(isStale('2026-12-29', lateUtc, COUNTRIES.in.timeZone)).toBe(false);
    expect(isStale('2026-12-28', lateUtc, COUNTRIES.us.timeZone)).toBe(false);
    expect(isStale('2026-12-25', lateUtc, COUNTRIES.us.timeZone)).toBe(true);
  });

  it('formats intraday chart bars and status in New York time and never merges across sessions', () => {
    const winterMs = Date.UTC(2026, 11, 29, 14, 30);
    expect(formatIstTimeFromMs(winterMs, COUNTRIES.us.timeZone)).toBe('09:30');
    expect(formatIstDateTimeFromMs(winterMs, COUNTRIES.us.timeZone)).toContain('09:30');
    expect(formatIstDateTimeFromMs(winterMs, COUNTRIES.us.timeZone)).toContain('29 Dec');

    // Bars spanning UTC midnight but same NY session (20:55 EST and 21:00 EST on 29 Dec) vs next NY session (09:30 EST 30 Dec)
    const bars = intradayToBars(
      [
        { t: Date.UTC(2026, 11, 29, 20, 55) / 1000, open: 100, high: 101, low: 99, close: 100.5, volume: 1000 },
        { t: Date.UTC(2026, 11, 30, 14, 30) / 1000, open: 101, high: 102, low: 100, close: 101.5, volume: 2000 },
      ],
      true,
      COUNTRIES.us.timeZone,
    );
    expect(bars.map((b) => b.date)).toEqual(['2026-12-29', '2026-12-30']);

    const status = formatIntradayStatus(
      {
        symbol: 'AAPL',
        source: 'sample',
        interval_min: 5,
        sessions: ['2026-12-29'],
        prev_close: 100,
        bars: [],
        market: 'open',
        status: 'live',
        updated_at: '2026-12-29T14:30:00Z',
        next_refresh_at: '2026-12-29T14:35:00Z',
      },
      { timeZone: COUNTRIES.us.timeZone },
    );
    expect(status).toBe('Updated 09:30 ET, refreshes every 5 min');
    expect(formatIntradayStatus(undefined, { isError: true, retryAtMs: Date.UTC(2026, 11, 29, 14, 35), timeZone: COUNTRIES.us.timeZone })).toBe(
      "Couldn't refresh prices, trying again at 09:35 ET",
    );
    expect(formatIntradayStatus(undefined, { isError: true, retryAtMs: Date.UTC(2026, 11, 29, 5, 0) })).toBe(
      "Couldn't refresh prices, trying again at 10:30",
    );
  });
});

describe('US labels, glossary and formulas', () => {
  it('formats lastPriceLabel in dollars for US and rupees for India', () => {
    expect(lastPriceLabel(1285.13, '2026-12-09')).toBe('₹1,285.13 \u00B7 9 Dec');
    expect(lastPriceLabel(1285.13, '2026-12-09', COUNTRIES.us)).toBe('$1,285.13 \u00B7 9 Dec');
  });

  it('provides US glossary wording with S&P 500 and dollars', () => {
    const us = termsFor(COUNTRIES.us);
    expect(us.vs_nifty.label).toBe('vs S&P 500');
    expect(us.vs_nifty.meaning).toContain('S&P 500');
    expect(us.vs_nifty.read?.(1.5)).toBe('Ahead of the S&P 500 by 1.50 percentage points.');
    expect(us.day_change.meaning).toContain('dollars');
    expect(us.atr_14.meaning).toContain('dollars');
    expect(us.pe.meaning).toContain('$1');
    expect(us.eps.meaning).toContain('$');
    expect(us.market_cap.meaning).toContain('billions');
    expect(us.profit_margin.meaning).toContain('$12');
    expect(us.close.meaning).not.toMatch(/NSE/);
  });

  it('supports index as an alias for nifty in formulas while hiding delivery_pct and nifty in US suggestions', () => {
    const compiledIndex = compile('close / index');
    expect(compiledIndex.ok).toBe(true);
    const compiledNifty = compile('close / nifty');
    expect(compiledNifty.ok).toBe(true);
    if (compiledIndex.ok && compiledNifty.ok) {
      const data = {
        open: [100],
        high: [105],
        low: [95],
        close: [100],
        volume: [1000],
        delivery_pct: [null],
        nifty: [5000],
      };
      expect(compiledIndex.run(data)).toEqual(compiledNifty.run(data));
    }

    expect(suggestionsAt('d', 1, COUNTRIES.us).items).toEqual([]);
    expect(suggestionsAt('nif', 3, COUNTRIES.us).items).toEqual([]);
    expect(suggestionsAt('ind', 3, COUNTRIES.us).items[0]).toMatchObject({
      name: 'index',
      kind: 'field',
      detail: 'S&P 500 close on the same date',
    });
  });

  it('labels US financial periods by end date minus 7 days without FY prefix', () => {
    expect(formatPeriodShort('2026-01-03', 'yearly', true)).toBe("Dec '25");
    expect(formatPeriodShort('2026-01-03', 'quarterly', true)).toBe("Dec '25");
    expect(formatPeriodShort('2025-12-31', 'yearly', true)).toBe("Dec '25");
    expect(formatPeriodShort('2026-03-31', 'yearly', false)).toBe("FY '26");
  });
});

describe('US stock details', () => {
  it('shows Ownership with one snapshot, no trend/tabs, caps bars at 100%, and explains >100%', async () => {
    source.stockShareholding.mockResolvedValue({
      symbol: 'NWS',
      source: 'yahoo',
      snapshots: [
        { as_of: '2026-09-30', insiders_pct: 12.1, institutions_pct: 95.0 },
        { as_of: '2026-12-29', insiders_pct: null, institutions_pct: 107.84 },
      ],
    });
    await renderApp(<ShareholdingSection symbol="NWS" enabled />, { path: '/us/stocks/NWS' });

    expect(await screen.findByText('107.84%')).toBeInTheDocument();
    expect(screen.getByText('Insiders')).toBeInTheDocument();
    expect(screen.getByText('Institutions')).toBeInTheDocument();
    expect(screen.getByText('Source: Yahoo Finance')).toBeInTheDocument();
    expect(screen.getByText(/29 Dec 2026/)).toBeInTheDocument();
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.getByText(/exceed 100%/i)).toBeInTheDocument();
    expect(screen.getByText(/Not reported/i)).toBeInTheDocument();
  });

  it('shows SEC filings results with Calculated Q4 explanation and $ M table headings', async () => {
    const user = userEvent.setup();
    source.stockFinancialPerformance.mockResolvedValue({
      symbol: 'AAPL',
      source: 'SEC',
      scope: 'consolidated',
      quarters: [
        {
          period_start: '2025-10-01',
          period_end: '2026-01-03',
          published_at: null,
          revenue: 124_300_000_000,
          profit: 36_330_000_000,
          revenue_change: null,
          revenue_change_pct: null,
          profit_change: null,
          profit_change_pct: null,
          comparison_end: null,
          source: 'SEC',
          derived: true,
        },
      ],
      years: [
        {
          period_start: '2025-01-01',
          period_end: '2026-01-03',
          published_at: null,
          revenue: 400_000_000_000,
          profit: 100_000_000_000,
          revenue_change: null,
          revenue_change_pct: null,
          profit_change: null,
          profit_change_pct: null,
          comparison_end: null,
          source: 'SEC',
        },
      ],
    });
    await renderApp(<FinancialPerformanceSection symbol="AAPL" enabled />, { path: '/us/stocks/AAPL' });

    expect((await screen.findAllByText('$124.3B')).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/Dec '25/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/3 Jan 2026/)).toBeInTheDocument();
    expect(screen.getByText('Calculated')).toBeInTheDocument();
    expect(screen.getByText("The year minus its first nine months. Companies don't report the fourth quarter on its own.")).toBeInTheDocument();
    expect(screen.getByText('Values in US dollars · Source: SEC filings')).toBeInTheDocument();

    const table = screen.getByRole('table', { hidden: true });
    expect(within(table).getByText('Revenue ($ M)')).toBeInTheDocument();
    expect(within(table).getByText('Profit ($ M)')).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'Yearly' }));
    expect(screen.getByText(/Revenue · Dec '25/)).toBeInTheDocument();
    expect(screen.queryByText(/FY '/)).toBeNull();
  });
});
