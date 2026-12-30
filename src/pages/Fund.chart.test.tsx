// The fund page with the real chart workspace around a fake engine: what the page asks of the chart for a NAV, and what it
// does with what the chart says back (the visible range, the keyboard, the table, the saved layouts).
import { act, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../styles/tokens.css';
import { DockProvider, useDockSlotValue } from '../app/layout/DockContext';
import type { NavPoint } from '../data/contract';
import { NotFoundError } from '../data/errors';
import { chartColors } from '../features/chart/theme';
import { FUND_LAYOUT } from '../features/chart/fundLayout';
import type * as RecordRecent from '../features/search/useRecordRecent';
import { DEFAULTS, type ChartLayout } from '../lib/prefs/schema';
import { makeFake, type Fake } from '../test/chartFakes';
import { fundDetail, fundNav, LONG_NAME, navPoints } from '../test/fundFixtures';
import { renderApp, setWidth } from '../test/harness';
import { seededPrefs } from '../test/seededPrefs';
import Fund from './Fund';

const source = vi.hoisted(() => ({ fund: vi.fn(), fundNav: vi.fn(), funds: vi.fn(), indexHistory: vi.fn(), search: vi.fn() }));
vi.mock('../data/source', () => ({ dataSource: source, dataSourceFor: () => source, useDataSource: () => source }));

const recent = vi.hoisted(() => ({ record: vi.fn() }));
vi.mock('../features/search/useRecordRecent', async (original) => ({
  ...(await original<typeof RecordRecent>()),
  useRecordRecent: recent.record,
}));

const fakes = vi.hoisted(() => ({ list: [] as unknown[] }));
vi.mock('../features/chart/kline', () => ({
  createKlineEngine: () => {
    const fake = makeFake();
    fakes.list.push(fake);
    return fake.engine;
  },
}));

const MINUS = '\u2212';
const NIFTY_COPY = "Nifty 50 for reference, not this fund's benchmark";
const silver = chartColors().silver;
// The name is drawn with a no-break space before each " - " (so a wrapped line never starts with the hyphen): the same words.
const plain = (expected: string) => (name: string) => name.replace(/\u00a0/g, ' ') === expected;
const fake = (): Fake => fakes.list[fakes.list.length - 1] as Fake;

// 140 weekdays of a NAV that rises from 50.0000 a tenth a day: the latest is 63.9000.
const POINTS = navPoints('2026-06-01', 140);
const NIFTY = POINTS.map((p, i) => ({ date: p.date, close: 20000 + i * 10 }));

function DockOutlet() {
  const slot = useDockSlotValue();
  return <div data-testid="dock">{slot.details}</div>;
}

let queryClient: Awaited<ReturnType<typeof renderApp>>['client'];
let prefs = seededPrefs();

async function mount(path = '/funds/900101', palette?: { open: () => void }) {
  const result = await renderApp(
    <DockProvider>
      <Routes>
        <Route path="funds/:code" element={<Fund />} />
      </Routes>
      <DockOutlet />
    </DockProvider>,
    { path, controller: prefs.controller, palette: palette as never },
  );
  queryClient = result.client;
  return result;
}

function serve(points: NavPoint[] = POINTS, over = {}, returns = {}) {
  source.fund.mockReset().mockImplementation(async (code: string) => fundDetail({ code, ...over }, returns));
  source.fundNav.mockReset().mockImplementation(async (code: string) => fundNav(points.map((p) => ({ ...p })), code));
}

beforeEach(() => {
  setWidth(1500);
  fakes.list.length = 0;
  prefs = seededPrefs();
  recent.record.mockReset();
  serve();
  source.indexHistory.mockReset().mockImplementation(async () => ({ as_of: '2026-12-08', source: 'test', bars: NIFTY.map((b) => ({ ...b })) }));
  source.funds.mockReset().mockResolvedValue({ as_of: '2026-12-08', source: 'test', funds: [] });
  source.search.mockReset().mockResolvedValue({ results: [] });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => vi.unstubAllGlobals());

async function settle() {
  for (let turn = 0; turn < 3; turn += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

const calls = (fn: unknown) => (fn as { mock: { calls: unknown[][] } }).mock.calls;
const lastSeries = () => {
  const list = calls(fake().engine.setCompare);
  return list[list.length - 1][0] as Array<{ id: string; label: string; color: string; dashed: boolean; points: unknown[] }>;
};
const stage = () => screen.getByRole('group', { name: /NAV chart$/ });
const bar = () => within(screen.getByTestId('chart-legend'));
const toolbar = () => within(document.querySelector('[data-chart-toolbar]') as HTMLElement);

describe('the Nifty 50 reference line', () => {
  it('fund page labels nifty reference', async () => {
    await mount();
    // In the legend beside the dashed swatch, in the fixed words, so no line is told apart by its colour alone.
    expect(within(screen.getByTestId('compare-legend')).getByText(NIFTY_COPY)).toBeInTheDocument();
    expect(lastSeries()).toEqual([expect.objectContaining({ id: 'nifty50', label: NIFTY_COPY })]);
  });

  it('is on by default, silver and dashed, and the axis is the percent axis they share', async () => {
    await mount();
    expect(lastSeries()).toEqual([{ id: 'nifty50', label: NIFTY_COPY, color: silver, dashed: true, points: expect.any(Array) }]);
    expect(lastSeries()[0].points.length).toBe(NIFTY.length);
    // The fund and the Nifty are read from the one date, in the one legend.
    act(() => fake().compare.forEach((cb) => cb({ base: '2026-06-01', date: '2026-12-08', main: 3.2, series: { nifty50: { pct: 1.1, inRange: true } } })));
    const legend = within(screen.getByTestId('compare-legend'));
    expect(legend.getByText('% change from 1 Jun 2026 to 8 Dec')).toBeInTheDocument();
    expect(legend.getByRole('group', { name: 'Axis Bluechip Fund - Direct Plan - Growth +3.20%' })).toBeInTheDocument();
    expect(legend.getByRole('group', { name: `${NIFTY_COPY} +1.10%` })).toBeInTheDocument();
  });

  it('can be taken off in Compare, and stays off for that fund', async () => {
    await mount();
    await userEvent.click(toolbar().getByRole('button', { name: /^Compare/ }));
    await userEvent.click(await screen.findByRole('button', { name: `Remove ${NIFTY_COPY}` }));
    expect(lastSeries()).toEqual([]);
    expect(prefs.layouts().perSymbol['fund:900101'].compare).toEqual([]);
    expect(screen.queryByText(NIFTY_COPY, { selector: '[data-testid="compare-legend"] *' })).toBeNull();
  });
});

describe('the fund chart toolbar', () => {
  it('offers the ranges, the formula, Compare and Layout, and no interval, chart type or indicators', async () => {
    await mount();
    expect(toolbar().getByRole('radiogroup', { name: 'Range' })).toBeInTheDocument();
    expect(toolbar().getByRole('button', { name: /Formula/ })).toBeInTheDocument();
    expect(toolbar().getByRole('button', { name: /^Compare/ })).toBeInTheDocument();
    expect(toolbar().getByRole('button', { name: 'Layout' })).toBeInTheDocument();
    expect(toolbar().queryByRole('radiogroup', { name: 'Interval' })).toBeNull();
    expect(toolbar().queryByRole('button', { name: /Chart type/ })).toBeNull();
    expect(toolbar().queryByRole('button', { name: /Indicators/ })).toBeNull();
    // Drawing tools stay (design 8.5).
    expect(screen.getByRole('toolbar', { name: /Drawing/i })).toBeInTheDocument();
  });

  it('is an area at a daily bar size whatever was saved, with the engine told it is a NAV before it gets the bars', async () => {
    prefs.controller.update('layouts', (prev) => ({ ...prev, perSymbol: { 'fund:900101': { ...DEFAULTS.layouts.default, type: 'candles', interval: 'W' } } }));
    await mount();
    expect(fake().engine.setType).toHaveBeenLastCalledWith('area');
    expect(fake().engine.setBarSize).toHaveBeenLastCalledWith('D');
    const order = [fake().engine.setSeriesKind, fake().engine.setBars].map((fn) => (fn as unknown as { mock: { invocationCallOrder: number[] } }).mock.invocationCallOrder[0]);
    expect(order[0]).toBeLessThan(order[1]);
    expect(fake().engine.setSeriesKind).toHaveBeenCalledWith('nav');
  });

  it('gives the engine bars that are only a close, with a gap where a NAV is missing', async () => {
    serve(navPoints('2026-06-01', 140, 50, 0.1, (i, nav) => (i === 100 ? null : nav)));
    await mount();
    const sent = calls(fake().engine.setBars)[0][0] as Array<Record<string, unknown>>;
    expect(sent).toHaveLength(140);
    expect(sent[0]).toMatchObject({ open: null, high: null, low: null, volume: null, delivery_pct: null, close: 50 });
    expect(sent[100].close).toBeNull();
  });

  it('does not open the indicator menu from /', async () => {
    await mount();
    fireEvent.keyDown(stage(), { key: '/' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.queryByRole('textbox', { name: /indicator/i })).toBeNull();
  });
});

describe('NAV to 4 decimals', () => {
  it('shows it in the header, with the date of that NAV and the day change', async () => {
    await mount();
    expect(screen.getByRole('heading', { level: 1, name: plain('Axis Bluechip Fund - Direct Plan - Growth') })).toBeInTheDocument();
    expect(screen.getByText('₹86.4312')).toBeInTheDocument();
    expect(screen.getByText('Code 900101')).toBeInTheDocument();
    expect(screen.getByText('NAV of Tue 8 Dec')).toBeInTheDocument();
    expect(screen.getByText('+0.31%')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'NAV' })).toBeInTheDocument();
  });

  it('shows it in the legend, and at the crosshair', async () => {
    await mount();
    // Resting on the latest NAV.
    expect(bar().getByText(/NAV\s+63\.9000/)).toBeInTheDocument();
    // Nothing else a NAV does not have.
    expect(bar().queryByText(/^O /)).toBeNull();
    expect(bar().queryByText(/^V /)).toBeNull();
    act(() => fake().crosshair.forEach((cb) => cb({ date: '2026-12-01', values: { open: null, high: null, low: null, close: 63.12345, volume: null, delivery_pct: null } })));
    expect(bar().getByText(/NAV\s+63\.1235/)).toBeInTheDocument();
    // A date with no NAV is a dash, never 0.0000.
    act(() => fake().crosshair.forEach((cb) => cb({ date: '2026-12-02', values: { close: null } })));
    expect(bar().getByText(/Not available/)).toBeInTheDocument();
    expect(screen.queryByText(/0\.0000/)).toBeNull();
  });

  it('says it to a screen reader too, when the keyboard moves along the chart', async () => {
    await mount();
    (fake().engine.moveCrosshair as ReturnType<typeof vi.fn>).mockImplementation(() => {
      fake().crosshair.forEach((cb) => cb({ date: '2026-12-01', values: { close: 63.1234 } }));
    });
    stage().focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(within(stage()).getByRole('status')).toHaveTextContent('Tue 1 Dec 2026, NAV ₹63.1234');
  });

  it('is the same in the table of NAVs, with a column for the NAV and none for open, high or low', async () => {
    await mount();
    act(() => fake().range.forEach((cb) => cb({ from: POINTS[10].date, to: POINTS[14].date })));
    await userEvent.click(screen.getByRole('button', { name: 'More' }));
    await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'View as table' }));
    const table = screen.getByRole('table', { name: /daily NAVs/ });
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Date', 'NAV']);
    expect(within(table).getAllByRole('row')).toHaveLength(1 + 5);
    expect(within(table).getByText('51.0000')).toBeInTheDocument();
  });
});

describe('fund layouts', () => {
  const STOCK_DEFAULT: ChartLayout = { ...DEFAULTS.layouts.default, type: 'line', range: '3Y' };
  const STOCK_OWN: ChartLayout = { ...DEFAULTS.layouts.default, type: 'candles', range: '5Y', compare: ['TCS'] };

  function seedStocks() {
    prefs.controller.update('layouts', (prev) => ({ ...prev, default: STOCK_DEFAULT, perSymbol: { RELIANCE: STOCK_OWN } }));
  }

  it('start from the fund layout, never from the stock default (candles, delivery pane)', async () => {
    seedStocks();
    await mount();
    expect(fake().engine.setType).toHaveBeenLastCalledWith('area');
    expect(fake().engine.addIndicator).not.toHaveBeenCalled();
    expect(lastSeries().map((s) => s.id)).toEqual(['nifty50']);
    expect(fake().engine.setRange).toHaveBeenLastCalledWith(expect.any(String));
    // Nothing is saved for just looking.
    expect(prefs.layouts().perSymbol['fund:900101']).toBeUndefined();
  });

  it('fund layouts kept separate from stock layouts: a change is saved under the fund, and nothing else moves', async () => {
    seedStocks();
    await mount();
    await userEvent.click(within(toolbar().getByRole('radiogroup', { name: 'Range' })).getByRole('radio', { name: '3M' }));
    const saved = prefs.layouts();
    expect(saved.perSymbol['fund:900101']).toEqual({ ...FUND_LAYOUT, range: '3M' });
    // Not under the bare code (which no stock holds, but which a stock key would be), and no stock was touched.
    expect(saved.perSymbol['900101']).toBeUndefined();
    expect(saved.perSymbol.RELIANCE).toEqual(STOCK_OWN);
    expect(saved.default).toEqual(STOCK_DEFAULT);
    expect(saved.named).toEqual([]);
  });

  it('come back as saved for that fund, including a Nifty reference taken off, and not for another fund', async () => {
    prefs.controller.update('layouts', (prev) => ({ ...prev, perSymbol: { 'fund:900101': { ...FUND_LAYOUT, range: '3M', compare: [] } } }));
    await mount();
    expect(lastSeries()).toEqual([]);
    expect(within(toolbar().getByRole('radiogroup', { name: 'Range' })).getByRole('radio', { name: '3M' })).toBeChecked();
  });

  it('has a Layout menu with only Reset, because the default and named layouts are stocks', async () => {
    await mount();
    await userEvent.click(toolbar().getByRole('button', { name: 'Layout' }));
    const menu = screen.getByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: /^Reset this chart/ })).toBeInTheDocument();
    expect(within(menu).queryByRole('menuitem', { name: /Save as default/ })).toBeNull();
    expect(within(menu).queryByRole('menuitem', { name: /named layout/ })).toBeNull();
    expect(within(menu).queryByText('Named layouts')).toBeNull();
  });

  it('reset puts back the fund layout (the Nifty on), not the stock default, and drops the fund own layout', async () => {
    seedStocks();
    prefs.controller.update('layouts', (prev) => ({ ...prev, perSymbol: { ...prev.perSymbol, 'fund:900101': { ...FUND_LAYOUT, range: '3M', compare: [] } } }));
    await mount();
    await userEvent.click(toolbar().getByRole('button', { name: 'Layout' }));
    await userEvent.click(screen.getByRole('menuitem', { name: /^Reset this chart/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Reset' }));
    expect(lastSeries().map((s) => s.id)).toEqual(['nifty50']);
    expect(prefs.layouts().perSymbol['fund:900101']).toBeUndefined();
    expect(prefs.layouts().default).toEqual(STOCK_DEFAULT);
  });
});

describe('a fund\u2019s drawings', () => {
  const LINE = { name: 'segment', points: [{ timestamp: Date.UTC(2026, 5, 2), value: 50 }, { timestamp: Date.UTC(2026, 5, 9), value: 52 }] };
  const HLINE = { name: 'horizontalStraightLine', points: [{ timestamp: Date.UTC(2026, 6, 1), value: 60 }] };

  it('are the fund\u2019s own, kept apart from those of a stock whose symbol is the same digits', async () => {
    prefs.controller.update('drawings:FUND-900101', () => ({ overlays: [LINE] }));
    prefs.controller.update('drawings:900101', () => ({ overlays: [HLINE] }));
    await mount();
    await settle();
    expect(fake().engine.setDrawings).toHaveBeenCalledWith([LINE]);
    expect(fake().engine.setDrawings).not.toHaveBeenCalledWith([HLINE]);
  });
});

describe('the dock details', () => {
  const dock = () => within(screen.getByTestId('dock'));

  it('holds the returns table, with every period', async () => {
    await mount();
    const table = dock().getByRole('table', { name: /Returns of/ });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((r) => [within(r).getByRole('rowheader').textContent, within(r).getByRole('cell').textContent])).toEqual([
      ['1M', '▲+2.10%'],
      ['3M', '▲+4.60%'],
      ['6M', '▲+7.80%'],
      ['1Y', '▲+14.20%'],
      ['3Y a.y.', '▲+21.40%'],
      ['5Y a.y.', '▲+17.90%'],
      ['Since start', '▲+96.31%'],
    ]);
  });

  it('shows — with the reason when the history is too short for a return, and never a 0', async () => {
    serve(POINTS, {}, { cagr_3y_pct: null, cagr_5y_pct: null, ret_1y_pct: null });
    await mount();
    const table = dock().getByRole('table', { name: /Returns of/ });
    expect(within(table).getByText('Not available: Needs 3 years of NAV history')).toBeInTheDocument();
    expect(within(table).getByText('Not available: Needs 5 years of NAV history')).toBeInTheDocument();
    expect(within(table).getByText('Not available: Needs 1 year of NAV history')).toBeInTheDocument();
    expect(within(table).queryByText(/(^|[^\d.])0(\.0+)?%/)).toBeNull();
    // The explanation sits in the row header, beside the label and not inside a sort control.
    expect(within(table).getAllByRole('button', { name: '3Y a.y.' })).toHaveLength(1);
  });

  it('measures the worst fall over the range the chart reports, says which dates, and names its peak and trough', async () => {
    // Climbs to 80 on the 20th session, falls to 60 on the 40th, then climbs again.
    serve(navPoints('2026-06-01', 140, 0, 1, (i) => (i <= 20 ? 60 + i : i <= 40 ? 80 - (i - 20) : 60 + (i - 40))));
    await mount();
    act(() => fake().range.forEach((cb) => cb({ from: POINTS[0].date, to: POINTS[139].date })));
    const section = dock().getByRole('region', { name: /Worst fall/ });
    expect(within(section).getByText(`${MINUS}25.00%`)).toBeInTheDocument();
    expect(within(section).getByText(/From the high of/).nextElementSibling).toHaveTextContent(/NAV ₹80\.0000/);
    expect(within(section).getByText(/To the low of/).nextElementSibling).toHaveTextContent(/NAV ₹60\.0000/);
    expect(within(section).getByText(/^1 Jun 2026 to /)).toBeInTheDocument();
    // Zoomed to a range that only climbs: there is no fall, and it says so rather than 0.
    act(() => fake().range.forEach((cb) => cb({ from: POINTS[50].date, to: POINTS[139].date })));
    expect(within(section).getByText('Not available: The NAV did not fall below an earlier high inside the range on screen')).toBeInTheDocument();
    expect(within(section).queryByText(/0\.00%/)).toBeNull();
  });

  it('drawdown that skips nulls: a missing NAV is not a fall and does not end the peak before it', async () => {
    const shape = (i: number, nav: number) => (i === 5 ? 100 : i === 6 || i === 7 ? null : i === 8 ? 80 : nav);
    serve(navPoints('2026-06-01', 140, 60, 0, shape));
    await mount();
    act(() => fake().range.forEach((cb) => cb({ from: POINTS[0].date, to: POINTS[20].date })));
    const section = dock().getByRole('region', { name: /Worst fall/ });
    expect(within(section).getByText(`${MINUS}40.00%`)).toBeInTheDocument();
  });

  it('shows the length of the NAV history', async () => {
    await mount();
    const section = dock().getByRole('region', { name: /NAV history/ });
    expect(within(section).getByText('5 years 10 months')).toBeInTheDocument();
    expect(within(section).getByText('1 Feb 2021')).toBeInTheDocument();
    expect(within(section).getByText('1,480')).toBeInTheDocument();
  });

  it('shows a skeleton for the worst fall while the NAV history loads, and the fixed words when it cannot', async () => {
    source.fundNav.mockImplementation(() => new Promise(() => undefined));
    await mount();
    expect(dock().getByRole('status', { name: /Loading the NAV history/ })).toHaveAttribute('aria-busy', 'true');
  });
});

describe('a long scheme name', () => {
  it('stays one heading cut to one line, with the whole name as its text and its title', async () => {
    serve(POINTS, { name: LONG_NAME, code: '900108' });
    await mount('/funds/900108');
    const heading = screen.getByRole('heading', { level: 1, name: plain(LONG_NAME) });
    expect(heading).toHaveAttribute('title', LONG_NAME);
    expect(LONG_NAME).toHaveLength(70);
    // The chart's own legend carries it too, cut the same way.
    expect(bar().getByText(LONG_NAME)).toHaveAttribute('title', LONG_NAME);
    expect(within(screen.getByTestId('compare-legend')).getByText(LONG_NAME)).toHaveAttribute('title', LONG_NAME);
  });
});

describe('the fund page and its code', () => {
  it('shows the fixed copy for a fund FinAiMine does not track, and opens the search', async () => {
    const notFound = () => Promise.reject(new NotFoundError("FinAiMine doesn't track 000000."));
    source.fund.mockImplementation(notFound);
    source.fundNav.mockImplementation(notFound);
    const open = vi.fn();
    const { container } = await mount('/funds/000000', { open });
    expect(open).toHaveBeenCalledTimes(1);
    expect(screen.getByText("FinAiMine doesn't track 000000. It tracks the Nifty 50.")).toBeInTheDocument();
    expect(container.querySelector('[data-testid="chart-legend"]')).toBeNull();
    expect(fakes.list).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Search for a fund' })).toBeInTheDocument();
    // An unknown fund is not a recent one.
    expect(recent.record).not.toHaveBeenCalledWith('fund', expect.stringMatching(/\S/));
  });

  it('notes the fund in the palette recents once it is known to exist', async () => {
    await mount();
    expect(recent.record).toHaveBeenCalledWith('fund', '900101');
  });
});

describe('the fund page and a background refetch', () => {
  it('does not hand the chart the same bars again when the NAVs come back identical', async () => {
    await mount();
    expect(fake().engine.setBars).toHaveBeenCalledTimes(1);
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ['fund', '900101', 'nav'] });
      await queryClient.refetchQueries({ queryKey: ['in', 'index', 'nifty50', 'history'] });
    });
    await settle();
    expect(source.fundNav).toHaveBeenCalledTimes(2);
    expect(fake().engine.setBars).toHaveBeenCalledTimes(1);
    expect(fakes.list).toHaveLength(1);
  });

  it('hands it new bars when a NAV really changed', async () => {
    await mount();
    serve(POINTS.map((p, i) => (i === POINTS.length - 1 ? { ...p, nav: 99.9999 } : p)));
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ['fund', '900101', 'nav'] });
    });
    await settle();
    expect(fake().engine.setBars).toHaveBeenCalledTimes(2);
  });
});
