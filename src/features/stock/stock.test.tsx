import { act, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { IndexBar, NewsResponse, StockBar, StockDetail } from '../../data/contract';
import { UnavailableError } from '../../data/errors';
import { renderApp } from '../../test/harness';
import { createMemoryStore, type MemoryStore } from '../../test/memoryStore';
import { seededPrefs } from '../../test/seededPrefs';
import { detail, MODEL } from '../../test/stockFixtures';
import { ChartTable } from './ChartTable';
import { DetailsTab } from './DetailsTab';
import { StockHeader } from './StockHeader';
import { StockNewsTab } from './StockNewsTab';
import { VsNiftyCard, type NiftyHistory } from './VsNiftyCard';

const source = vi.hoisted(() => ({
  me: vi.fn(),
  news: vi.fn(),
  stockShareholding: vi.fn(),
  stockFinancialPerformance: vi.fn(),
  stockScores: vi.fn(),
}));
vi.mock('../../data/source', () => ({ dataSource: source, dataSourceFor: () => source, useDataSource: () => source }));

beforeEach(() => {
  source.me.mockReset().mockResolvedValue({ username: 'alex', role: 'reader', predictions: true });
  source.stockShareholding.mockReset().mockResolvedValue({ symbol: 'RELIANCE', source: 'test', quarters: [] });
  source.stockFinancialPerformance.mockReset().mockResolvedValue({
    symbol: 'RELIANCE',
    source: 'test',
    scope: null,
    quarters: [],
    years: [],
  });
  source.stockScores.mockReset().mockResolvedValue({
    symbol: 'RELIANCE',
    source: 'test',
    piotroski: [],
    magic: { reason: 'no_data', points: [] },
  });
});

const MINUS = '\u2212';
const ready = (bars: IndexBar[]): NiftyHistory => ({ status: 'success', bars });
const DASH = '\u2014';
const NOT_ADVICE = 'Not financial advice.';

function bar(date: string, close: number | null, over: Partial<StockBar> = {}): StockBar {
  return {
    date,
    open: close,
    high: close === null ? null : close + 2,
    low: close === null ? null : close - 2,
    close,
    volume: 1_000_000,
    delivery_pct: 50,
    delivery_spike: false,
    avg_sentiment: null,
    news_count: null,
    ...over,
  };
}

async function mount(ui: ReactElement, store: MemoryStore | null = null) {
  const controller = store ? store.controller : seededPrefs().controller;
  return renderApp(ui, { controller });
}

describe('the stock header', () => {
  it('shows price, signed change and vs Nifty pts', async () => {
    await mount(<StockHeader detail={detail()} />);
    expect(screen.getByRole('heading', { level: 1, name: 'RELIANCE' })).toBeInTheDocument();
    expect(screen.getByText('Reliance Industries')).toBeInTheDocument();
    expect(screen.getByText('NSE · Close of Wed 9 Dec')).toBeInTheDocument();
    expect(screen.getByText('₹2,941.10')).toBeInTheDocument();
    expect(screen.getByText('+36.05')).toBeInTheDocument();
    expect(screen.getByText('+1.24%')).toBeInTheDocument();
    expect(screen.getByText('+0.82 pts')).toBeInTheDocument();
    expect(screen.getByText('vs Nifty')).toBeInTheDocument();
    // It is one session's figure, and says so: the card in the dock measures a range, and the two must not be mistaken for each other.
    expect(screen.getByText('1 day')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add RELIANCE to watchlist' })).toBeInTheDocument();
  });

  it('signs a fall with a true minus and shows a missing change as a dash with its reason', async () => {
    const quote = { ...detail().quote, change: -12.5, change_pct: -0.43, excess_1d_pts: null };
    await mount(<StockHeader detail={detail({ quote })} />);
    expect(screen.getByText(`${MINUS}12.50`)).toBeInTheDocument();
    expect(screen.getByText(`${MINUS}0.43%`)).toBeInTheDocument();
    expect(screen.getByText(/Not available: .*Nifty/)).toBeInTheDocument();
  });

  it('describes the 52-week range in words, with the low, the high and the close', async () => {
    await mount(<StockHeader detail={detail()} />);
    const range = screen.getByRole('group', { name: /52-week range/ });
    expect(range).toHaveAccessibleName(/low ₹2,220\.30, high ₹3,217\.60, close ₹2,941\.10, 72% of the way up/);
    expect(range).toHaveAttribute('tabindex', '0');
  });

  it('says why the 52-week range is missing instead of drawing an empty bar', async () => {
    const quote = { ...detail().quote, week_52_high: null, week_52_low: null, pos_52w: null };
    await mount(<StockHeader detail={detail({ quote })} />);
    expect(screen.queryByRole('group', { name: /52-week range/ })).toBeNull();
    expect(screen.getByText(/Not available: .*52 weeks/)).toBeInTheDocument();
  });
});

describe('the Details dock', () => {
  const noBars: StockBar[] = [];
  const noNifty: IndexBar[] = [];
  const renderDetails = (d: StockDetail, store: MemoryStore | null = null) =>
    mount(<DetailsTab detail={d} bars={noBars} nifty={ready(noNifty)} range={null} />, store);
  const section = (name: RegExp) => screen.getByRole('region', { name });

  it('keeps the nine sections in order, VS NIFTY 50 on top and Scores after Fundamentals', async () => {
    await renderDetails(detail());
    const names = screen.getAllByRole('region').map((r) => r.getAttribute('aria-labelledby') && document.getElementById(r.getAttribute('aria-labelledby') ?? '')?.textContent);
    expect(names).toEqual(['VS NIFTY 50', 'Session', 'Technicals', 'Model', 'Fundamentals', 'Scores', 'Financial performance', 'Shareholding', 'Sentiment · 7 days']);
  });

  it('the stock dock links to ask about it', async () => {
    await renderDetails(detail());
    expect(screen.getByRole('link', { name: 'Ask about RELIANCE' })).toHaveAttribute('href', '/assistant?about=RELIANCE');
  });

  it('writes a symbol with a mark in it safely into the ask link', async () => {
    await renderDetails(detail({ symbol: 'M&M' }));
    expect(screen.getByRole('link', { name: 'Ask about M&M' })).toHaveAttribute('href', '/assistant?about=M%26M');
  });

  it('still shows the estimate and track record when the model does not beat the baseline', async () => {
    await renderDetails(detail({ model: { ...MODEL, beats_baseline: false } }));
    const model = within(section(/model/i));
    expect(model.getByText('+0.64%')).toBeInTheDocument();
    expect(model.getByText('₹2,959.93')).toBeInTheDocument();
    expect(model.getByText(/57\.4% right vs .* always guessing up/)).toBeInTheDocument();
    expect(model.getByRole('link', { name: /See guess history/ })).toHaveAttribute('href', '/predictions?model=pooled-gb&stock=RELIANCE&horizon=1D');
    expect(model.getByText(NOT_ADVICE)).toBeInTheDocument();
  });

  it('labels forecast target dates as estimates ("for about") in the Model section', async () => {
    await renderDetails(
      detail({
        forecasts: [
          {
            horizon: '1D',
            sessions: 1,
            experimental: false,
            as_of_date: '2026-12-24',
            target_date: '2026-12-25',
            direction: 'UP',
            predicted_return_pct: 1.2,
            implied_close: 2976.4,
          },
        ],
      }),
    );
    const model = within(section(/model/i));
    expect(model.getByText(/for about 25 Dec/)).toBeInTheDocument();
  });

  it('shows the estimate, the implied close and the baseline when it does, and still ends with the disclaimer', async () => {
    await renderDetails(detail());
    const model = within(section(/model/i));
    expect(model.getByText('+0.64%')).toBeInTheDocument();
    expect(model.getByText('₹2,959.93')).toBeInTheDocument();
    expect(model.getByText('always guessing up')).toBeInTheDocument();
    expect(model.getByText(/v14/)).toBeInTheDocument();
    expect(model.getByText('Trained through')).toBeInTheDocument();
    expect(model.getByText('30 Nov 2026')).toBeInTheDocument();
    // The section's body ends with it.
    const body = section(/model/i).lastElementChild;
    expect(body?.lastElementChild?.lastElementChild).toHaveTextContent(/^Not financial advice\.$/);
  });

  it('shows a dash with the reason for a fundamental the warehouse has not got', async () => {
    const fundamentals = { ...detail().fundamentals!, pe: null, eps: null, debt_to_equity: null };
    await renderDetails(detail({ fundamentals }));
    const f = within(section(/fundamentals/i));
    expect(f.getAllByText(DASH, { exact: false }).length).toBeGreaterThanOrEqual(3);
    // 3 explicitly null + 4 extended optional fields absent on older Data responses.
    expect(f.getAllByText('Not available: Not reported for FY2026')).toHaveLength(6);
    expect(
      f.getByText('Not available: Needs at least three profitable tracked companies in the sector'),
    ).toBeInTheDocument();
    // A figure that is there is still shown, and none of the missing ones is a zero.
    expect(f.getByText('2.30')).toBeInTheDocument();
    expect(f.queryByText('0.00')).toBeNull();
    expect(f.getByText('FY2026')).toBeInTheDocument();
  });

  it('says why every fundamental is missing when the stock has none at all', async () => {
    await renderDetails(detail({ fundamentals: null }));
    const f = within(section(/fundamentals/i));
    expect(f.getAllByText('Not available: No fundamentals in the warehouse for this stock').length).toBe(10);
  });

  it('shows extended fundamentals and plain reasons for loss-making P/E and bank debt/equity', async () => {
    const loss = detail({
      fundamentals: {
        ...detail().fundamentals!,
        pe: null,
        eps: -12.96,
        roe_pct: -21.08,
        book_value: 56.4,
        face_value: 1,
        sector_pe: 58.4,
        sector: 'Consumer Services',
        industry: 'E-Retail / E-Commerce',
        scope: 'consolidated',
        metric_sources: { roe_pct: 'nse' },
      },
    });
    const first = await renderDetails(loss);
    const f = within(section(/fundamentals/i));
    expect(f.getByText('ROE')).toBeInTheDocument();
    expect(f.getByText(`${MINUS}21.08%`)).toBeInTheDocument();
    expect(f.getByText('Book value')).toBeInTheDocument();
    expect(f.getByText('₹56.40')).toBeInTheDocument();
    expect(f.getByText('Sector P/E')).toBeInTheDocument();
    expect(f.getByText('58.40')).toBeInTheDocument();
    expect(f.getByText('Face value')).toBeInTheDocument();
    expect(f.getByText('Not available: Not meaningful when earnings are zero or negative')).toBeInTheDocument();
    expect(f.getByText('Source: NSE filings')).toBeInTheDocument();
    first.unmount();

    const bank = detail({
      fundamentals: {
        ...detail().fundamentals!,
        debt_to_equity: null,
        industry: 'Private Sector Bank',
      },
    });
    await renderDetails(bank);
    expect(within(section(/fundamentals/i)).getByText('Not available: Not used for banks')).toBeInTheDocument();
  });

  it('explains the missing debt figure of a US bank too', async () => {
    await renderDetails(detail({ fundamentals: { ...detail().fundamentals!, debt_to_equity: null, industry: 'Banks - Regional' } }));
    expect(within(section(/fundamentals/i)).getByText('Not available: Not used for banks')).toBeInTheDocument();
  });

  it('lists only the real sources from metric_sources under Fundamentals', async () => {
    const mixed = detail({
      fundamentals: {
        ...detail().fundamentals!,
        metric_sources: { roe_pct: 'NSE', dividend_yield_pct: 'Yahoo', pe: 'calculated' },
      },
    });
    const first = await renderDetails(mixed);
    expect(within(section(/fundamentals/i)).getByText('Source: NSE filings, Yahoo Finance')).toBeInTheDocument();
    first.unmount();

    const yahooOnly = detail({
      fundamentals: {
        ...detail().fundamentals!,
        scope: 'consolidated',
        metric_sources: { eps: 'Yahoo' },
      },
    });
    const second = await renderDetails(yahooOnly);
    expect(within(section(/fundamentals/i)).getByText('Source: Yahoo Finance')).toBeInTheDocument();
    second.unmount();

    const emptySources = detail({
      fundamentals: {
        ...detail().fundamentals!,
        scope: 'consolidated',
        metric_sources: {},
      },
    });
    await renderDetails(emptySources);
    expect(within(section(/fundamentals/i)).queryByText(/^Source:/)).toBeNull();
  });

  it('collapses a section, and remembers it across a remount', async () => {
    const store = createMemoryStore();
    const first = await renderDetails(detail(), store);
    const toggle = screen.getByRole('button', { name: /technicals/i });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const controls = toggle.getAttribute('aria-controls');
    expect(controls).toBeTruthy();
    expect(document.getElementById(controls ?? '')).toBeVisible();
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(document.getElementById(controls ?? '')).not.toBeVisible();
    first.unmount();

    await renderDetails(detail(), store);
    expect(screen.getByRole('button', { name: /technicals/i })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: /^session/i })).toHaveAttribute('aria-expanded', 'true');
  });

  it('saves the folded sections in the prefs, and reads prefs saved before the page existed as all open', async () => {
    const store = createMemoryStore();
    // Prefs from before this field existed.
    store.seed('prefs', { sidebar: {}, dock: {}, explanations: true, screenerColumns: [], recent: [] });
    await renderDetails(detail(), store);
    for (const name of [/^vs nifty/i, /^session/i, /technicals/i, /model/i, /fundamentals/i, /sentiment/i]) {
      expect(screen.getByRole('button', { name })).toHaveAttribute('aria-expanded', 'true');
    }
    await userEvent.click(screen.getByRole('button', { name: /fundamentals/i }));
    await act(async () => {
      await store.controller.flushAll();
    });
    const saved = store.puts.filter((p) => p.key === 'prefs').pop()?.value as { sectionsClosed?: string[] } | undefined;
    expect(saved?.sectionsClosed).toEqual(['fundamentals']);
  });

  it('puts a link to the stock news in the sentiment section', async () => {
    await renderDetails(detail());
    const link = within(section(/sentiment/i)).getByRole('link', { name: /RELIANCE/ });
    expect(link).toHaveAttribute('href', '/news?symbols=RELIANCE');
  });

  it('still shows "No estimate for this stock yet." for a reader when detail.model is null', async () => {
    await renderDetails(detail({ model: null }));
    const model = within(section(/model/i));
    expect(model.getByText(/No estimate for this stock yet\./)).toBeInTheDocument();
    expect(model.getByText(NOT_ADVICE)).toBeInTheDocument();
  });

  it('omits the Model section completely for a viewer whether detail.model is null or present', async () => {
    source.me.mockResolvedValue({ username: 'guest', role: 'viewer', predictions: false });
    const first = await renderDetails(detail({ model: null }));
    const names = screen
      .getAllByRole('region')
      .map((r) => r.getAttribute('aria-labelledby') && document.getElementById(r.getAttribute('aria-labelledby') ?? '')?.textContent);
    expect(names).toEqual(['VS NIFTY 50', 'Session', 'Technicals', 'Fundamentals', 'Scores', 'Financial performance', 'Shareholding', 'Sentiment · 7 days']);
    expect(screen.queryByText(/No estimate for this stock yet\./)).toBeNull();
    first.unmount();

    await renderDetails(detail({ model: MODEL }));
    expect(screen.queryByRole('region', { name: /model/i })).toBeNull();
    expect(screen.queryByText('+0.64%')).toBeNull();
  });

  it('shows the Model section for a viewer when the server grants predictions', async () => {
    source.me.mockResolvedValue({ username: 'guest', role: 'viewer', predictions: true });
    await renderDetails(detail({ model: MODEL }));
    expect(section(/model/i)).toBeInTheDocument();
  });

  it('preserves a saved sectionsClosed entry for model without rendering it for a viewer', async () => {
    source.me.mockResolvedValue({ username: 'guest', role: 'viewer', predictions: false });
    const store = createMemoryStore();
    store.seed('prefs', {
      sidebar: {},
      dock: {},
      explanations: true,
      screenerColumns: [],
      recent: [],
      sectionsClosed: ['model'],
    });
    await renderDetails(detail(), store);
    expect(screen.queryByRole('region', { name: /model/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /model/i })).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: /fundamentals/i }));
    await act(async () => {
      await store.controller.flushAll();
    });
    const saved = store.puts.filter((p) => p.key === 'prefs').pop()?.value as { sectionsClosed?: string[] } | undefined;
    expect(saved?.sectionsClosed).toEqual(['model', 'fundamentals']);
  });

  it('does not flash the Model section while /api/me is loading or has failed', async () => {
    source.me.mockReturnValue(new Promise(() => undefined));
    const pending = await renderDetails(detail());
    expect(screen.queryByRole('region', { name: /model/i })).toBeNull();
    pending.unmount();

    source.me.mockRejectedValue(new Error('down'));
    await renderDetails(detail());
    expect(screen.queryByRole('region', { name: /model/i })).toBeNull();
  });
});

describe('VS NIFTY 50', () => {
  // The stock goes 100 -> 111.4 and the index 1000 -> 1041.8 over the range; both are on the same four sessions.
  const stock = [bar('2026-06-09', 100), bar('2026-09-01', 105), bar('2026-11-02', 98), bar('2026-12-09', 111.4)];
  const nifty: IndexBar[] = [
    { date: '2026-06-09', close: 1000 },
    { date: '2026-09-01', close: 1010 },
    { date: '2026-11-02', close: 990 },
    { date: '2026-12-09', close: 1041.8 },
  ];

  it('gives both returns and the excess over the dates it covers, and says which dates', async () => {
    await mount(<VsNiftyCard symbol="RELIANCE" bars={stock} nifty={ready(nifty)} range={{ from: '2026-06-09', to: '2026-12-09' }} />);
    expect(screen.getByText('+11.40%')).toBeInTheDocument();
    expect(screen.getByText('+4.18%')).toBeInTheDocument();
    expect(screen.getByText('+7.22 pts')).toBeInTheDocument();
    expect(screen.getByText('9 Jun 2026 to 9 Dec 2026')).toBeInTheDocument();
  });

  it('follows the visible range: zoomed in, it measures only what is on screen and says so', async () => {
    await mount(<VsNiftyCard symbol="RELIANCE" bars={stock} nifty={ready(nifty)} range={{ from: '2026-09-01', to: '2026-11-02' }} />);
    // 105 -> 98 is -6.67%, 1010 -> 990 is -1.98%: the stock is 4.69 points behind.
    expect(screen.getByText(`${MINUS}6.67%`)).toBeInTheDocument();
    expect(screen.getByText(`${MINUS}1.98%`)).toBeInTheDocument();
    expect(screen.getByText(`${MINUS}4.69 pts`)).toBeInTheDocument();
    expect(screen.getByText('1 Sep 2026 to 2 Nov 2026')).toBeInTheDocument();
  });

  it('tells the two lines apart without colour: a legend with a solid and a dashed key, and a labelled picture', async () => {
    await mount(<VsNiftyCard symbol="RELIANCE" bars={stock} nifty={ready(nifty)} range={{ from: '2026-06-09', to: '2026-12-09' }} />);
    const picture = screen.getByRole('img', { name: /RELIANCE .*11\.40%.* Nifty 50 .*4\.18%/ });
    expect(picture.querySelector('path[data-series="nifty"]')).toHaveAttribute('stroke-dasharray');
    expect(picture.querySelector('path[data-series="stock"]')).not.toHaveAttribute('stroke-dasharray');
    expect(screen.getByText('Nifty 50')).toBeInTheDocument();
  });

  it('names its period on the figure itself, and keeps naming it while the pointer reads a session', async () => {
    await mount(<VsNiftyCard symbol="RELIANCE" bars={stock} nifty={ready(nifty)} range={{ from: '2026-09-01', to: '2026-11-02' }} />);
    const excess = screen.getByText(`${MINUS}4.69 pts`).closest('p');
    expect(excess).toHaveTextContent(/over 1 Sep 2026 to 2 Nov 2026/);
    const plot = screen.getByRole('img', { name: /RELIANCE/ });
    plot.getBoundingClientRect = () => ({ left: 0, width: 100, top: 0, height: 88, right: 100, bottom: 88, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.pointerMove(plot, { clientX: 100 });
    expect(screen.getByText(/: RELIANCE .*, Nifty 50 /)).toBeInTheDocument();
    expect(excess).toHaveTextContent(/over 1 Sep 2026 to 2 Nov 2026/);
  });

  it('is a labelled skeleton while the Nifty 50 history loads, not a reason that is false', async () => {
    await mount(<VsNiftyCard symbol="RELIANCE" bars={stock} nifty={{ status: 'pending' }} range={{ from: '2026-06-09', to: '2026-12-09' }} />);
    const loading = screen.getByRole('status', { name: /Loading the Nifty 50 history/ });
    expect(loading).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByText(/at least two sessions/)).toBeNull();
  });

  it('says the Nifty 50 history did not load, with a way to try again, when it fails', async () => {
    const onRetry = vi.fn();
    await mount(
      <VsNiftyCard symbol="RELIANCE" bars={stock} nifty={{ status: 'error', error: new UnavailableError(), onRetry, dataUpdatedAt: 0 }} range={{ from: '2026-06-09', to: '2026-12-09' }} />,
    );
    expect(screen.getByText(/Nifty 50 history/)).toBeInTheDocument();
    expect(screen.queryByText(/at least two sessions/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('shows a dash with its reason when fewer than two sessions are on both lines', async () => {
    await mount(<VsNiftyCard symbol="RELIANCE" bars={stock} nifty={ready([])} range={{ from: '2026-06-09', to: '2026-12-09' }} />);
    expect(screen.getByText(/Not available: .*Nifty 50/)).toBeInTheDocument();
    expect(screen.queryByText(/pts$/)).toBeNull();
  });
});

describe('the chart as a table', () => {
  it('lists the visible bars with a caption and header cells, and a dash for a session with no close', async () => {
    const bars = [bar('2026-12-07', 100), bar('2026-12-08', null, { volume: null, delivery_pct: null }), bar('2026-12-09', 102.5)];
    await mount(<ChartTable symbol="RELIANCE" interval="D" bars={bars} />);
    const table = screen.getByRole('table', { name: /RELIANCE/ });
    expect(within(table).getByText(/RELIANCE daily bars, 7 Dec to 9 Dec 2026, 3 bars/)).toBeInTheDocument();
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Date',
      'Open',
      'High',
      'Low',
      'Close',
      'Volume',
      'Delivery %',
    ]);
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(4);
    expect(within(rows[1]).getByRole('rowheader')).toHaveTextContent('Mon 7 Dec 2026');
    expect(within(rows[1]).getAllByText('100.00')).toHaveLength(2);
    // The empty session reads as missing, never as a price of 0.
    expect(within(rows[2]).getAllByText(/Not available/).length).toBe(6);
    expect(within(rows[2]).queryByText('0.00')).toBeNull();
    expect(within(rows[3]).getAllByText('102.50')).toHaveLength(2);
  });

  it('adds a column for each indicator figure, named as its legend names it, with a dash where it has no value', async () => {
    const bars = [bar('2026-12-07', 100), bar('2026-12-08', 101), bar('2026-12-09', 102.5)];
    const columns = [
      { id: 'sma-1', label: 'SMA 20' },
      { id: 'macd-1:dif', label: 'MACD 12, 26, 9 DIF' },
    ];
    const values: Record<string, Record<string, string | null>> = {
      '2026-12-07': { 'sma-1': null, 'macd-1:dif': null },
      '2026-12-08': { 'sma-1': '99.50', 'macd-1:dif': '-0.12' },
      '2026-12-09': { 'sma-1': '100.25', 'macd-1:dif': '0.40' },
    };
    await mount(<ChartTable symbol="RELIANCE" interval="D" bars={bars} columns={columns} cell={(date) => values[date]} />);
    const table = screen.getByRole('table', { name: /RELIANCE/ });
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Date',
      'Open',
      'High',
      'Low',
      'Close',
      'Volume',
      'Delivery %',
      'SMA 20',
      'MACD 12, 26, 9 DIF',
    ]);
    const rows = within(table).getAllByRole('row');
    expect(within(rows[3]).getByText('100.25')).toBeInTheDocument();
    expect(within(rows[3]).getByText('0.40')).toBeInTheDocument();
    expect(within(rows[2]).getByText('99.50')).toBeInTheDocument();
    // Before its warm-up an indicator has no value: a dash with the reason, never a zero.
    expect(within(rows[1]).getAllByText(/Not available/)).toHaveLength(2);
    expect(within(rows[1]).queryByText('0.00')).toBeNull();
  });

  it('calls for each indicator value from the same source for every row it draws, and not again for a re-render with the same props', async () => {
    const bars = [bar('2026-12-07', 100), bar('2026-12-08', 101)];
    const columns = [{ id: 'sma-1', label: 'SMA 20' }];
    const cell = vi.fn(() => ({ 'sma-1': '1.00' }));
    // A parent that renders again with the same props, as the workspace does with every readout it receives.
    function Parent() {
      const [ticks, setTicks] = useState(0);
      return (
        <>
          <button type="button" onClick={() => setTicks(ticks + 1)}>
            tick {ticks}
          </button>
          <ChartTable symbol="RELIANCE" interval="D" bars={bars} columns={columns} cell={cell} />
        </>
      );
    }
    await mount(<Parent />);
    expect(cell).toHaveBeenCalledTimes(2);
    await userEvent.click(screen.getByRole('button', { name: /tick/ }));
    expect(screen.getByRole('button', { name: 'tick 1' })).toBeInTheDocument();
    expect(cell).toHaveBeenCalledTimes(2);
  });

  describe('with a long history', () => {
    const many = (count: number) =>
      Array.from({ length: count }, (_, i) => bar(new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10), 100 + i));

    it('draws the latest 250 rows first and says how many of the total', async () => {
      const bars = many(780);
      await mount(<ChartTable symbol="RELIANCE" interval="D" bars={bars} />);
      const table = screen.getByRole('table', { name: /RELIANCE/ });
      expect(within(table).getAllByRole('row')).toHaveLength(251);
      expect(within(table).getByText(/latest 250 of 780 bars/)).toBeInTheDocument();
      // The newest session is the last row, and the first row is the 250th from the end.
      const rows = within(table).getAllByRole('row');
      expect(within(rows[250]).getAllByText('879.00')).toHaveLength(2);
      expect(within(rows[1]).getAllByText('630.00')).toHaveLength(2);
    });

    it('adds 250 earlier rows for each press of Show earlier, announces it, and keeps focus on the button until none are left', async () => {
      const bars = many(600);
      await mount(<ChartTable symbol="RELIANCE" interval="D" bars={bars} />);
      const more = screen.getByRole('button', { name: /Show 250 earlier bars/ });
      more.focus();
      await userEvent.keyboard('{Enter}');
      expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(501);
      expect(screen.getByRole('status')).toHaveTextContent('Showing the latest 500 of 600 bars');
      expect(more).toHaveFocus();
      // The last 100 only: the button says so, and once pressed it is gone and focus goes to the table's region.
      await userEvent.click(screen.getByRole('button', { name: /Show 100 earlier bars/ }));
      expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(601);
      expect(screen.queryByRole('button', { name: /earlier bars/ })).toBeNull();
      expect(screen.getByRole('status')).toHaveTextContent('Showing all 600 bars');
      expect(screen.getByRole('region', { name: /bars as a table/ })).toHaveFocus();
    });

    it('has no button when every row is already drawn', async () => {
      await mount(<ChartTable symbol="RELIANCE" interval="D" bars={many(250)} />);
      expect(screen.queryByRole('button', { name: /earlier bars/ })).toBeNull();
      expect(screen.getByText(/250 bars/)).toBeInTheDocument();
    });
  });

  it('says there is nothing to list when no bar is visible', async () => {
    await mount(<ChartTable symbol="RELIANCE" interval="W" bars={[]} />);
    expect(screen.getByText(/No bars in view/)).toBeInTheDocument();
  });
});

describe('the News tab', () => {
  const item = (id: string, headline: string, over: Record<string, unknown> = {}) => ({
    id,
    published_at_ist: '2026-12-09T14:05:00+05:30',
    source: 'Mint',
    headline,
    url: `https://example.com/${id}`,
    snippet: 'The snippet',
    symbols: ['RELIANCE'],
    sentiment_label: 'bullish',
    sentiment_compound: 0.4,
    ...over,
  });
  const respond = (items: unknown[]): NewsResponse =>
    ({ as_of: '2026-12-09', source: 'test', items, next_cursor: null, summary: {} }) as unknown as NewsResponse;

  beforeEach(() => {
    source.news.mockReset();
  });

  it('renders a headline and a snippet as text, so a literal "<" never becomes markup', async () => {
    source.news.mockResolvedValue(
      respond([item('a', 'Profit <5% drop hits <b>RELIANCE</b>', { snippet: 'Margins <10% and <script>alert(1)</script> more' })]),
    );
    const view = await mount(<StockNewsTab symbol="RELIANCE" />);
    expect(screen.getByText('Profit <5% drop hits <b>RELIANCE</b>')).toBeInTheDocument();
    expect(screen.getByText('Margins <10% and <script>alert(1)</script> more')).toBeInTheDocument();
    expect(view.container.querySelector('b, script')).toBeNull();
  });

  it('asks for this stock only, shows the time in IST from the API offset, and links to all the news', async () => {
    source.news.mockResolvedValue(respond([item('a', 'Reliance results'), item('b', 'Other', { published_at_ist: '2026-12-09T08:30:00Z', sentiment_label: null })]));
    await mount(<StockNewsTab symbol="RELIANCE" />);
    expect(source.news).toHaveBeenCalledWith(expect.objectContaining({ symbols: ['RELIANCE'], limit: 20 }));
    expect(screen.getByText(/9 Dec, 14:05 IST/)).toBeInTheDocument();
    expect(screen.getByText(/9 Dec, 14:00 IST/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Reliance results (opens in a new tab)' })).toHaveAttribute('href', 'https://example.com/a');
    expect(screen.getByRole('link', { name: /All news for RELIANCE/ })).toHaveAttribute('href', '/news?symbols=RELIANCE');
    // A label is a word, never only a colour.
    expect(screen.getByText('Bullish')).toBeInTheDocument();
  });

  it('does not link a headline whose address is not a web page', async () => {
    source.news.mockResolvedValue(respond([item('a', 'Odd one', { url: 'javascript:alert(1)' })]));
    await mount(<StockNewsTab symbol="RELIANCE" />);
    expect(screen.getByText('Odd one')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Odd one' })).toBeNull();
  });

  it('says there is no news instead of showing an empty list', async () => {
    source.news.mockResolvedValue(respond([]));
    await mount(<StockNewsTab symbol="RELIANCE" />);
    expect(screen.getByText(/No headlines for RELIANCE/)).toBeInTheDocument();
  });

  it('says so, with a way to try again, when the news cannot be read', async () => {
    source.news.mockImplementation(async () => {
      throw new UnavailableError();
    });
    await mount(<StockNewsTab symbol="RELIANCE" />);
    expect(screen.getByRole('alert')).toHaveTextContent(/Can't reach FinAiMine right now/);
  });
});
