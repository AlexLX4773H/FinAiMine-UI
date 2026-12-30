import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../styles/tokens.css';
import type { FundNav, FundsResponse, IndexHistory, SearchResponse, StockHistory } from '../../data/contract';
import { Harness, createTestClient } from '../../test/harness';
import { seededPrefs, type SeededPrefs } from '../../test/seededPrefs';
import { makeFake, sessions, type Fake } from '../../test/chartFakes';
import { ChartWorkspace } from './ChartWorkspace';
import { FULL_REASON } from './compare';
import type { ChartEngine, CompareReadout, CompareSeries } from './engine';
import { chartColors } from './theme';
import type { ChartLayout } from '../../lib/prefs/schema';
import { DEFAULTS } from '../../lib/prefs/schema';

const source = vi.hoisted(() => ({
  me: vi.fn(),
  stockHistory: vi.fn(),
  indexHistory: vi.fn(),
  fundNav: vi.fn(),
  funds: vi.fn(),
  search: vi.fn(),
}));
vi.mock('../../data/source', () => ({ dataSource: source, dataSourceFor: () => source, useDataSource: () => source }));

const MINUS = '\u2212';
const HISTORY = sessions('2025-06-02', 400);
const palette = chartColors().series;
const silver = chartColors().silver;

const provenance = { as_of: '2026-12-09', source: 'test' };
const closes = (from: number) => HISTORY.map((b, i) => ({ date: b.date, close: from + i }));
const stockHistory = (symbol: string): StockHistory => ({
  ...provenance,
  symbol,
  bars: HISTORY.map((b, i) => ({ ...b, close: 500 + i })),
});
const niftyHistory: IndexHistory = { ...provenance, bars: closes(20_000) };
const fundNav = (code: string): FundNav => ({ ...provenance, code, points: closes(30).map(({ date, close }) => ({ date, nav: close })) });
const FUNDS: FundsResponse = {
  ...provenance,
  funds: [{ code: '120503', name: 'Aditya Birla Sun Life Nifty Midcap 150 Index Fund Direct Growth', nav: 30 } as FundsResponse['funds'][number]],
};
const SEARCH: SearchResponse = {
  results: [
    { kind: 'index', id: 'nifty50', name: 'NIFTY 50', last: 24_000, ret_1d_pct: 0.2 },
    { kind: 'stock', id: 'RELIANCE', name: 'Reliance Industries', last: 1300, ret_1d_pct: 0.1 },
    { kind: 'stock', id: 'TCS', name: 'Tata Consultancy Services', last: 3900, ret_1d_pct: 0.4 },
    { kind: 'stock', id: 'INFY', name: 'Infosys', last: 1700, ret_1d_pct: -0.3 },
    { kind: 'fund', id: '120503', name: FUNDS.funds[0].name, last: 30, ret_1d_pct: 0.1 },
  ],
};

let fakes: Fake[];
const factory = vi.fn((_element: HTMLElement): ChartEngine => {
  const fake = makeFake();
  fakes.push(fake);
  return fake.engine;
});

beforeEach(() => {
  fakes = [];
  factory.mockClear();
  source.me.mockReset().mockReturnValue(new Promise(() => undefined));
  source.stockHistory.mockReset().mockImplementation(async (symbol: string) => stockHistory(symbol));
  source.indexHistory.mockReset().mockResolvedValue(niftyHistory);
  source.fundNav.mockReset().mockImplementation(async (code: string) => fundNav(code));
  source.funds.mockReset().mockResolvedValue(FUNDS);
  source.search.mockReset().mockResolvedValue(SEARCH);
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

type Props = Partial<ComponentProps<typeof ChartWorkspace>> & { initial?: Partial<ChartLayout>; path?: string };
const layoutWith = (compare: string[]): Partial<ChartLayout> => ({ ...DEFAULTS.layouts.default, compare });

/** What the stock has saved: read through `prefs.own()`. */
let prefs: SeededPrefs;

async function mount({ initial, path, ...props }: Props = {}) {
  prefs = seededPrefs(initial);
  const client = createTestClient();
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(
      <Harness path={path} client={client} controller={prefs.controller}>
        <ChartWorkspace symbol="RELIANCE" bars={HISTORY} createEngine={factory} {...props} />
      </Harness>,
    );
  });
  return view;
}

const engine = () => fakes[0].engine;
const setCompare = () => engine().setCompare as ReturnType<typeof vi.fn>;
const lastSeries = (): CompareSeries[] => setCompare().mock.calls[setCompare().mock.calls.length - 1][0] as CompareSeries[];
const stage = () => screen.getByRole('group', { name: 'RELIANCE price chart' });
const root = () => stage().parentElement as HTMLElement;

async function openCompare() {
  await userEvent.click(screen.getByRole('button', { name: /^Compare/ }));
  return screen.getByRole('dialog', { name: 'Compare RELIANCE with' });
}

/** What the engine tells the legend: the % at the crosshair, from the base bar. */
function readout(over: Partial<CompareReadout> = {}): CompareReadout {
  return { base: '2025-06-02', date: '2025-06-10', main: 3.2, series: { nifty50: { pct: -1.1, inRange: true } }, ...over };
}
async function emit(r: CompareReadout) {
  await act(async () => fakes[0].compare.forEach((cb) => cb(r)));
}

describe('the Compare popover', () => {
  it('adds the Nifty 50 with one click: silver, dashed, and the axis switches to percent', async () => {
    await mount();
    // Nothing is compared yet: the engine is told so, and the price axis stays.
    expect(lastSeries()).toEqual([]);
    const dialog = await openCompare();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Nifty 50' }));
    await waitFor(() => expect(lastSeries()).toHaveLength(1));
    expect(lastSeries()[0]).toMatchObject({ id: 'nifty50', label: 'Nifty 50', color: silver, dashed: true });
    expect(prefs.own()).toEqual(expect.objectContaining({ compare: ['nifty50'] }));
    // On the chart now: a chip with a remove button, and the one-click chip shows it is pressed.
    expect(within(dialog).getByRole('button', { name: 'Nifty 50' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(dialog).getByRole('button', { name: 'Remove Nifty 50' })).toBeInTheDocument();
  });

  it('takes the series from the saved layout, with the Nifty silver and the others in the series palette in order', async () => {
    await mount({ initial: layoutWith(['TCS', 'nifty50', 'fund:120503']) });
    await waitFor(() => expect(lastSeries().map((s) => s.points.length > 0)).toEqual([true, true, true]));
    expect(lastSeries().map((s) => [s.id, s.color, s.dashed])).toEqual([
      ['TCS', palette[0], false],
      ['nifty50', silver, true],
      ['fund:120503', palette[1], false],
    ]);
    // A fund is named by its scheme, a stock by its symbol.
    expect(lastSeries().map((s) => s.label)).toEqual(['TCS', 'Nifty 50', FUNDS.funds[0].name]);
    // A fund's NAV is its close.
    expect(lastSeries()[2].points[0]).toEqual({ date: HISTORY[0].date, close: 30 });
  });

  it('finds a stock by search, never offers the stock itself, and adds the highlighted one on Enter', async () => {
    await mount();
    const dialog = await openCompare();
    const search = within(dialog).getByRole('combobox', { name: 'Search stocks and funds to compare' });
    expect(search).toHaveFocus();
    await userEvent.keyboard('t');
    const options = await within(dialog).findAllByRole('option');
    // RELIANCE is the chart already. The Nifty is offered as the one id it is.
    expect(options.map((o) => o.textContent)).toEqual([
      expect.stringContaining('Nifty 50'),
      expect.stringContaining('TCS'),
      expect.stringContaining('INFY'),
      expect.stringContaining('Aditya Birla'),
    ]);
    await userEvent.keyboard('{ArrowDown}{Enter}');
    await waitFor(() => expect(lastSeries().map((s) => s.id)).toEqual(['TCS']));
    expect(lastSeries()[0].color).toBe(palette[0]);
    expect(prefs.own()).toEqual(expect.objectContaining({ compare: ['TCS'] }));
    // It stays open for the next one, and says what happened.
    expect(search).toHaveFocus();
    expect(search).toHaveValue('');
    expect(within(dialog).getByText('Added TCS')).toBeInTheDocument();
  });

  it('moves through the results with the arrow keys and adds a fund by its code', async () => {
    await mount();
    const dialog = await openCompare();
    await userEvent.keyboard('a');
    await within(dialog).findAllByRole('option');
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowUp}{ArrowDown}{Enter}');
    await waitFor(() => expect(lastSeries().map((s) => s.id)).toEqual(['fund:120503']));
  });

  it('adds with a click on a result', async () => {
    await mount();
    const dialog = await openCompare();
    await userEvent.keyboard('i');
    await userEvent.click(await within(dialog).findByRole('option', { name: /INFY/ }));
    await waitFor(() => expect(lastSeries().map((s) => s.id)).toEqual(['INFY']));
  });

  it('highlights the first result when it arrives after an arrow key was pressed on the empty list', async () => {
    await mount();
    const dialog = await openCompare();
    await userEvent.keyboard('t{ArrowDown}{ArrowDown}{Control>}{End}{/Control}');
    const options = await within(dialog).findAllByRole('option');
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    expect(within(dialog).getByRole('combobox')).toHaveAttribute('aria-activedescendant', options[0].id);
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(lastSeries().map((s) => s.id)).toEqual(['nifty50']));
  });

  it('puts the popover inside the workspace, so it shows in fullscreen', async () => {
    await mount();
    const dialog = await openCompare();
    expect(root().contains(dialog)).toBe(true);
  });

  it('does not add the stock to itself, even when a saved layout has it', async () => {
    await mount({ initial: layoutWith(['RELIANCE', 'TCS']) });
    await waitFor(() => expect(lastSeries().map((s) => s.id)).toEqual(['TCS']));
  });

  it('says so when a search finds nothing, with the count of funds', async () => {
    source.search.mockResolvedValue({ results: [] });
    await mount();
    const dialog = await openCompare();
    await userEvent.keyboard('zzz');
    expect(await within(dialog).findByText(/^No stock or fund matches 'zzz'\./)).toBeInTheDocument();
  });

  it('names each remove button, and taking off the last series puts the price axis back', async () => {
    await mount({ initial: layoutWith(['nifty50', 'TCS']) });
    const dialog = await openCompare();
    expect(within(dialog).getByText('2 of 4')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove TCS' }));
    await waitFor(() => expect(lastSeries().map((s) => s.id)).toEqual(['nifty50']));
    // The button had focus and is gone: focus goes to the search box, not to the page.
    expect(within(dialog).getByRole('combobox')).toHaveFocus();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove Nifty 50' }));
    await waitFor(() => expect(lastSeries()).toEqual([]));
    expect(prefs.own()).toEqual(expect.objectContaining({ compare: [] }));
  });

  it('keeps the colour of a series that stays when another is taken off', async () => {
    await mount({ initial: layoutWith(['TCS', 'INFY', 'HDFCBANK']) });
    await waitFor(() => expect(lastSeries()).toHaveLength(3));
    expect(lastSeries().map((s) => s.color)).toEqual([palette[0], palette[1], palette[2]]);
    const dialog = await openCompare();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove INFY' }));
    await waitFor(() => expect(lastSeries().map((s) => s.id)).toEqual(['TCS', 'HDFCBANK']));
    expect(lastSeries().map((s) => s.color)).toEqual([palette[0], palette[2]]);
  });

  it('undoes and redoes a compare change in the one history', async () => {
    await mount();
    const dialog = await openCompare();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Nifty 50' }));
    await waitFor(() => expect(lastSeries()).toHaveLength(1));
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(lastSeries()).toEqual([]));
    await userEvent.click(screen.getByRole('button', { name: 'Redo' }));
    await waitFor(() => expect(lastSeries().map((s) => s.id)).toEqual(['nifty50']));
  });

  it('never sends bars or resets the view for a compare change', async () => {
    await mount();
    const setBars = engine().setBars as ReturnType<typeof vi.fn>;
    const setRange = engine().setRange as ReturnType<typeof vi.fn>;
    const bars = setBars.mock.calls.length;
    const ranges = setRange.mock.calls.length;
    const dialog = await openCompare();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Nifty 50' }));
    await userEvent.keyboard('t');
    await userEvent.click(await within(dialog).findByRole('option', { name: /TCS/ }));
    await waitFor(() => expect(lastSeries()).toHaveLength(2));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove TCS' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove Nifty 50' }));
    await waitFor(() => expect(lastSeries()).toEqual([]));
    expect(setBars.mock.calls.length).toBe(bars);
    expect(setRange.mock.calls.length).toBe(ranges);
    expect(engine().scrollToEnd).not.toHaveBeenCalled();
  });
});

describe('colours shared with the price pane', () => {
  const sma = (color: string) => ({ id: 'sma', kind: 'sma', params: [50], color, width: 1 as const, visible: true, pane: 'price' as const });

  it('gives a compare series a colour no price-pane indicator has', async () => {
    await mount({ initial: { ...layoutWith(['TCS', 'INFY']), indicators: [sma(palette[0])] } });
    await waitFor(() => expect(lastSeries()).toHaveLength(2));
    expect(lastSeries().map((s) => s.color)).toEqual([palette[1], palette[2]]);
  });

  it('gives a new indicator a colour no compare series has', async () => {
    await mount({ initial: layoutWith(['TCS']) });
    await waitFor(() => expect(lastSeries()).toHaveLength(1));
    expect(lastSeries()[0].color).toBe(palette[0]);
    await userEvent.click(screen.getByRole('button', { name: 'Indicators' }));
    await userEvent.keyboard('sma{Enter}');
    const added = (engine().addIndicator as ReturnType<typeof vi.fn>).mock.calls.map(([c]) => c as { kind: string; color: string | null });
    expect(added[added.length - 1]).toMatchObject({ kind: 'sma', color: palette[1] });
  });
});

describe('the fifth compare series', () => {
  const FOUR = ['nifty50', 'TCS', 'INFY', 'fund:120503'];

  it('fifth compare is refused: adding is disabled with the reason in a tooltip, and a typed search adds nothing', async () => {
    await mount({ initial: layoutWith(FOUR) });
    await waitFor(() => expect(lastSeries()).toHaveLength(4));
    const dialog = await openCompare();
    const search = within(dialog).getByRole('combobox');
    expect(search).toHaveAttribute('aria-disabled', 'true');
    expect(within(dialog).getByText('4 of 4')).toBeInTheDocument();
    expect(within(dialog).getByText(FULL_REASON)).toBeInTheDocument();
    // The reason is in a tooltip a keyboard reaches: the search box has focus already.
    expect(await screen.findByRole('tooltip')).toHaveTextContent(FULL_REASON);
    await userEvent.keyboard('hdfc{Enter}');
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(lastSeries()).toHaveLength(4);
    // Nothing changed, so nothing was saved over what the stock started from.
    expect(prefs.own()).toBe(prefs.seed);
    expect(within(dialog).getByRole('status')).toHaveTextContent(FULL_REASON);
  });

  it('lets a screen reader reach the reason on the search box, and says so when the count reaches four', async () => {
    await mount({ initial: layoutWith(['nifty50', 'TCS', 'INFY']) });
    await waitFor(() => expect(lastSeries()).toHaveLength(3));
    const dialog = await openCompare();
    const search = within(dialog).getByRole('combobox');
    await userEvent.keyboard('a');
    await userEvent.click(await within(dialog).findByRole('option', { name: /Aditya Birla/ }));
    await waitFor(() => expect(lastSeries()).toHaveLength(4));
    expect(within(dialog).getByRole('status')).toHaveTextContent(/^Added .*\. 4 of 4\. Remove one to add another\.$/);
    // The tooltip's own id may be in the list too: the reason paragraph is one of them.
    const described = (search.getAttribute('aria-describedby') ?? '').split(/\s+/).map((id) => document.getElementById(id));
    expect(described.some((el) => el?.tagName === 'P' && el.textContent === FULL_REASON)).toBe(true);
  });

  it('says the list is open only while results are showing', async () => {
    await mount();
    const dialog = await openCompare();
    const search = within(dialog).getByRole('combobox');
    expect(search).toHaveAttribute('aria-expanded', 'false');
    await userEvent.keyboard('t');
    await within(dialog).findAllByRole('option');
    expect(search).toHaveAttribute('aria-expanded', 'true');
  });

  it('shows the one-click chip off when four are on and the Nifty is not one of them', async () => {
    await mount({ initial: layoutWith(['TCS', 'INFY', 'HDFCBANK', 'WIPRO']) });
    await waitFor(() => expect(lastSeries()).toHaveLength(4));
    const dialog = await openCompare();
    const chip = within(dialog).getByRole('button', { name: 'Nifty 50' });
    expect(chip).toHaveAttribute('aria-disabled', 'true');
    // It is focusable, so the reason is reachable from the keyboard.
    chip.focus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent(FULL_REASON);
    await userEvent.click(chip);
    expect(lastSeries().map((s) => s.id)).toEqual(['TCS', 'INFY', 'HDFCBANK', 'WIPRO']);
  });

  it('ignores a fifth id in a saved layout', async () => {
    await mount({ initial: layoutWith([...FOUR, 'WIPRO']) });
    await waitFor(() => expect(lastSeries().map((s) => s.id)).toEqual(FOUR));
  });
});

describe('a US chart', () => {
  it('leaves a saved fund out, and never asks for it', async () => {
    source.me.mockResolvedValue({ username: 'alice', role: 'writer', predictions: true, us_access: true });
    prefs = seededPrefs();
    prefs.controller.update('us:layouts', (saved) => ({
      ...saved,
      default: { ...DEFAULTS.layouts.default, compare: ['fund:120503', 'nifty50'] },
    }));
    await act(async () => {
      render(
        <Harness path="/us/stocks/AAPL" controller={prefs.controller}>
          <ChartWorkspace symbol="AAPL" bars={HISTORY} createEngine={factory} />
        </Harness>,
      );
    });
    await waitFor(() => expect(lastSeries().map((s) => s.id)).toEqual(['nifty50']));
    expect(source.fundNav).not.toHaveBeenCalled();
    expect(source.funds).not.toHaveBeenCalled();
  });
});

describe('late data', () => {
  it('sends the series at once, and again with its closes when they arrive: no bars, no reset', async () => {
    let release!: (h: StockHistory) => void;
    source.stockHistory.mockImplementation(() => new Promise<StockHistory>((resolve) => (release = resolve)));
    await mount({ initial: layoutWith(['TCS']) });
    // The axis is already percent: the series is on the chart, with nothing to draw yet.
    expect(lastSeries()).toEqual([expect.objectContaining({ id: 'TCS', points: [] })]);
    const setBars = engine().setBars as ReturnType<typeof vi.fn>;
    const bars = setBars.mock.calls.length;
    expect(screen.getByTestId('compare-legend')).toHaveTextContent('TCS');
    expect(screen.getByTestId('compare-legend')).toHaveTextContent('Loading');
    await act(async () => release(stockHistory('TCS')));
    await waitFor(() => expect(lastSeries()[0].points.length).toBe(HISTORY.length));
    expect(lastSeries()[0].points[0]).toEqual({ date: HISTORY[0].date, close: 500 });
    expect(setBars.mock.calls.length).toBe(bars);
  });

  it('says a series could not be loaded, rather than drawing a line for it', async () => {
    source.stockHistory.mockRejectedValue(new Error('no'));
    await mount({ initial: layoutWith(['TCS']) });
    await waitFor(() => expect(screen.getByTestId('compare-legend')).not.toHaveTextContent('Loading'));
    expect(screen.getByRole('group', { name: 'TCS, could not be loaded' })).toBeInTheDocument();
    expect(lastSeries()[0].points).toEqual([]);
  });
});

describe('the compare legend', () => {
  it('names every series and shows its signed % with a true minus, from the engine\u2019s readout', async () => {
    await mount({ initial: layoutWith(['nifty50']) });
    await waitFor(() => expect(lastSeries()[0].points.length).toBeGreaterThan(0));
    await emit(readout());
    const legend = screen.getByTestId('compare-legend');
    expect(within(legend).getByRole('group', { name: 'RELIANCE +3.20%' })).toBeInTheDocument();
    expect(within(legend).getByRole('group', { name: `Nifty 50 ${MINUS}1.10%` })).toBeInTheDocument();
    expect(legend).toHaveTextContent(`% change from 2 Jun 2025`);
    expect(legend).toHaveTextContent(`Nifty 50${MINUS}1.10%`);
  });

  it('follows the readout when the view is re-anchored: a new base and new figures', async () => {
    await mount({ initial: layoutWith(['nifty50']) });
    await waitFor(() => expect(lastSeries()[0].points.length).toBeGreaterThan(0));
    await emit(readout());
    await emit(readout({ base: '2025-08-01', main: 0.5, series: { nifty50: { pct: 2.25, inRange: true } } }));
    const legend = screen.getByTestId('compare-legend');
    expect(legend).toHaveTextContent('% change from 1 Aug 2025');
    expect(within(legend).getByRole('group', { name: 'RELIANCE +0.50%' })).toBeInTheDocument();
    expect(within(legend).getByRole('group', { name: 'Nifty 50 +2.25%' })).toBeInTheDocument();
  });

  it('says a series has no data in this range, and shows a dash for a missing session; never a 0', async () => {
    await mount({ initial: layoutWith(['nifty50', 'TCS']) });
    await waitFor(() => expect(lastSeries()[1].points.length).toBeGreaterThan(0));
    await emit(readout({ main: null, series: { nifty50: { pct: null, inRange: false }, TCS: { pct: null, inRange: true } } }));
    const legend = screen.getByTestId('compare-legend');
    expect(within(legend).getByText('No data in this range')).toBeInTheDocument();
    expect(within(legend).getByRole('group', { name: 'RELIANCE, no close for this session' })).toBeInTheDocument();
    expect(within(legend).getByRole('group', { name: 'TCS, no close for this session' })).toBeInTheDocument();
    expect(legend.textContent).not.toMatch(/\b0\.00%/);
  });

  it('says the compared figures too when the keyboard moves along the bars', async () => {
    await mount({ initial: layoutWith(['nifty50']) });
    await waitFor(() => expect(lastSeries()[0].points.length).toBeGreaterThan(0));
    await emit(readout());
    (engine().moveCrosshair as ReturnType<typeof vi.fn>).mockImplementation(() =>
      fakes[0].crosshair.forEach((cb) =>
        cb({ date: '2025-06-10', values: { open: 1, high: 2, low: 1, close: 2, volume: 3, delivery_pct: 4 } }),
      ),
    );
    stage().focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(within(stage()).getByRole('status')).toHaveTextContent(`RELIANCE +3.20%, Nifty 50 ${MINUS}1.10%`);
  });

  it('names the bar its figures are read at, next to the base', async () => {
    await mount({ initial: layoutWith(['nifty50']) });
    await waitFor(() => expect(lastSeries()[0].points.length).toBeGreaterThan(0));
    await emit(readout({ date: '2025-09-18' }));
    expect(screen.getByTestId('compare-legend')).toHaveTextContent('% change from 2 Jun 2025 to 18 Sep');
  });

  it('shows Loading until the engine has read the new series, not a stale "no data" from before its closes arrived', async () => {
    let release!: (h: StockHistory) => void;
    source.stockHistory.mockImplementation(() => new Promise<StockHistory>((resolve) => (release = resolve)));
    await mount({ initial: layoutWith(['TCS']) });
    // What the engine said while the series had no closes.
    await emit(readout({ series: { TCS: { pct: null, inRange: false } } }));
    await act(async () => release(stockHistory('TCS')));
    await waitFor(() => expect(lastSeries()[0].points.length).toBe(HISTORY.length));
    // The closes are in, and the engine has not yet read them.
    expect(screen.getByTestId('compare-legend')).not.toHaveTextContent('No data in this range');
    expect(screen.getByTestId('compare-legend')).toHaveTextContent('Loading');
    await emit(readout({ series: { TCS: { pct: 4.5, inRange: true } } }));
    expect(screen.getByTestId('compare-legend')).toHaveTextContent('TCS+4.50%');
  });

  it('is not shown, and the engine hears nothing, while nothing is compared', async () => {
    await mount();
    expect(screen.queryByTestId('compare-legend')).not.toBeInTheDocument();
  });

  it('goes with the last series', async () => {
    await mount({ initial: layoutWith(['nifty50']) });
    await emit(readout());
    expect(screen.getByTestId('compare-legend')).toBeInTheDocument();
    const dialog = await openCompare();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove Nifty 50' }));
    await waitFor(() => expect(screen.queryByTestId('compare-legend')).not.toBeInTheDocument());
  });
});
