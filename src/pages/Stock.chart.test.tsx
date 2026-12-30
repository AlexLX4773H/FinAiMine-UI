// The stock page with the real chart workspace around a fake engine: what the page asks of the chart, and what it
// does with what the chart says back (the visible range, the keyboard, the table).
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../styles/tokens.css';
import { DockProvider, useDockSlotValue } from '../app/layout/DockContext';
import type { StockBar } from '../data/contract';
import { UnavailableError } from '../data/errors';
import { makeFake, sessions, type Fake } from '../test/chartFakes';
import { renderApp, setWidth } from '../test/harness';
import { seededPrefs } from '../test/seededPrefs';
import { detail } from '../test/stockFixtures';
import Stock from './Stock';

const source = vi.hoisted(() => ({ stock: vi.fn(), stockHistory: vi.fn(), indexHistory: vi.fn(), news: vi.fn() }));
vi.mock('../data/source', () => ({ dataSource: source, dataSourceFor: () => source, useDataSource: () => source }));

const fakes = vi.hoisted(() => ({ list: [] as unknown[] }));
// The factory runs when the page first imports the chart, after the static import of `makeFake` above has been evaluated.
vi.mock('../features/chart/kline', () => ({
  createKlineEngine: () => {
    const fake = makeFake();
    fakes.list.push(fake);
    return fake.engine;
  },
}));

const MINUS = '\u2212';
const HISTORY = sessions('2026-06-01', 140) as StockBar[];
const NIFTY = HISTORY.map((b, i) => ({ date: b.date, close: 20000 + i * 10 }));
const fake = (): Fake => fakes.list[fakes.list.length - 1] as Fake;

/** What the page registers for the dock, drawn where the dock would draw it. */
function DockOutlet() {
  const slot = useDockSlotValue();
  return (
    <div data-testid="dock">
      {slot.details}
      {slot.news}
    </div>
  );
}

let queryClient: Awaited<ReturnType<typeof renderApp>>['client'];

async function mount() {
  const result = await renderApp(
    <DockProvider>
      <Routes>
        <Route path="stocks/:symbol" element={<Stock />} />
      </Routes>
      <DockOutlet />
    </DockProvider>,
    { path: '/stocks/reliance', controller: seededPrefs().controller },
  );
  queryClient = result.client;
  return result;
}

beforeEach(() => {
  setWidth(1500);
  fakes.list.length = 0;
  source.stock.mockReset().mockImplementation(async () => detail());
  source.stockHistory.mockReset().mockImplementation(async () => ({ as_of: '2026-12-09', source: 'test', symbol: 'RELIANCE', bars: HISTORY.map((b) => ({ ...b })) }));
  source.indexHistory.mockReset().mockImplementation(async () => ({ as_of: '2026-12-09', source: 'test', bars: NIFTY.map((b) => ({ ...b })) }));
  source.news.mockReset().mockImplementation(async () => ({ as_of: '2026-12-09', source: 'test', items: [], next_cursor: null, summary: {} }));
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

/** react-query hands a refetch's result to React on a timer: let it arrive. */
async function settle() {
  for (let turn = 0; turn < 3; turn += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

const stage = () => screen.getByRole('group', { name: 'RELIANCE price chart' });

describe('the stock page around the chart', () => {
  it('mounts the chart on the history, the header on the quote, and Details in the dock', async () => {
    await mount();
    expect(fakes.list).toHaveLength(1);
    expect(fake().engine.setBars).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('heading', { level: 1, name: 'RELIANCE' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^vs nifty 50/i })).toBeInTheDocument();
  });

  it('measures VS NIFTY 50 over the range the chart reports, and says which dates', async () => {
    await mount();
    const from = HISTORY[10].date;
    const to = HISTORY[60].date;
    act(() => fake().range.forEach((cb) => cb({ from, to })));
    const stock = (HISTORY[60].close! / HISTORY[10].close! - 1) * 100;
    const index = (NIFTY[60].close / NIFTY[10].close - 1) * 100;
    expect(screen.getByText(`${stock.toFixed(2)}%`, { exact: false, selector: 'li span' })).toBeInTheDocument();
    expect(screen.getByText(`${(stock - index).toFixed(2)} pts`, { exact: false })).toBeInTheDocument();
    expect(within(screen.getByTestId('dock')).getByText(/ to /, { selector: 'p' })).toHaveTextContent(/Jun 2026 to .* 2026/);
    // Zoomed to something else, the dates and the figures follow.
    const earlier = HISTORY[20].date;
    act(() => fake().range.forEach((cb) => cb({ from: earlier, to })));
    expect(within(screen.getByTestId('dock')).getByText(/ to /, { selector: 'p' })).toHaveTextContent(new RegExp(`^${Number(earlier.slice(8))} `));
  });

  it('shows VS NIFTY 50 as a labelled skeleton while the Nifty 50 history loads, not a reason that is false', async () => {
    source.indexHistory.mockImplementation(() => new Promise(() => undefined));
    await mount();
    act(() => fake().range.forEach((cb) => cb({ from: HISTORY[10].date, to: HISTORY[60].date })));
    const dock = within(screen.getByTestId('dock'));
    expect(dock.getByRole('status', { name: /Loading the Nifty 50 history/ })).toHaveAttribute('aria-busy', 'true');
    expect(dock.queryByText(/at least two sessions/)).toBeNull();
  });

  it('says the Nifty 50 history did not load, rather than that there is too little to compare, when it fails', async () => {
    source.indexHistory.mockImplementation(async () => {
      throw new UnavailableError();
    });
    await mount();
    act(() => fake().range.forEach((cb) => cb({ from: HISTORY[10].date, to: HISTORY[60].date })));
    const dock = within(screen.getByTestId('dock'));
    expect(dock.getByText(/Nifty 50 history/)).toBeInTheDocument();
    expect(dock.queryByText(/at least two sessions/)).toBeNull();
  });

  it('does not hand the chart the same bars again after a background refetch with identical figures', async () => {
    await mount();
    expect(fake().engine.setBars).toHaveBeenCalledTimes(1);
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ['in', 'stock', 'RELIANCE', 'history'] });
      await queryClient.refetchQueries({ queryKey: ['in', 'index', 'nifty50', 'history'] });
    });
    await settle();
    expect(source.stockHistory).toHaveBeenCalledTimes(2);
    expect(fake().engine.setBars).toHaveBeenCalledTimes(1);
    expect(fakes.list).toHaveLength(1);
  });

  it('hands it new bars when a figure really changed', async () => {
    await mount();
    source.stockHistory.mockImplementation(async () => ({
      as_of: '2026-12-09',
      source: 'test',
      symbol: 'RELIANCE',
      bars: HISTORY.map((b, i, all) => ({ ...b, close: i === all.length - 1 ? 999 : b.close })),
    }));
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ['in', 'stock', 'RELIANCE', 'history'] });
    });
    await settle();
    expect(fake().engine.setBars).toHaveBeenCalledTimes(2);
  });
});

describe('the keyboard on the chart', () => {
  const point = (date: string, close: number) => ({ date, values: { open: close, high: close, low: close, close, volume: 1, delivery_pct: null } });

  async function arrange() {
    await mount();
    const dates = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07'];
    let step = 0;
    (fake().engine.moveCrosshair as ReturnType<typeof vi.fn>).mockImplementation(() => {
      const date = dates[Math.min(step, dates.length - 1)];
      step += 1;
      fake().crosshair.forEach((cb) => cb(point(date, 1000 + step)));
    });
    stage().focus();
  }

  it('moves the crosshair with the arrows while the chart has focus, and announces the date and close politely', async () => {
    await arrange();
    await userEvent.keyboard('{ArrowRight}');
    expect(fake().engine.moveCrosshair).toHaveBeenCalledWith(1);
    await userEvent.keyboard('{ArrowLeft}');
    expect(fake().engine.moveCrosshair).toHaveBeenLastCalledWith(-1);
    const status = within(stage()).getByRole('status');
    expect(status).toHaveTextContent('Tue 1 Dec 2026, close ₹1,001.00');
    // The region is polite (role=status), never assertive.
    expect(status.closest('[aria-live="assertive"]')).toBeNull();
  });

  it('does nothing while focus is elsewhere or in a field', async () => {
    await arrange();
    const input = document.createElement('input');
    stage().appendChild(input);
    input.focus();
    fireEvent.keyDown(input, { key: 'ArrowRight' });
    fireEvent.keyDown(input, { key: 'ArrowLeft' });
    expect(fake().engine.moveCrosshair).not.toHaveBeenCalled();
    input.remove();
    // Not on the chart at all.
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.keyDown(document.body, { key: 'ArrowRight' });
    expect(fake().engine.moveCrosshair).not.toHaveBeenCalled();
  });

  it('says the first move at once and the rest of a held key as one, so a screen reader is not flooded', async () => {
    await arrange();
    const moves = 5;
    for (let i = 0; i < moves; i += 1) fireEvent.keyDown(stage(), { key: 'ArrowRight', repeat: i > 0 });
    expect(fake().engine.moveCrosshair).toHaveBeenCalledTimes(moves);
    const status = within(stage()).getByRole('status');
    // Heard so far: the first bar only.
    expect(status).toHaveTextContent('Tue 1 Dec 2026');
    expect(status).not.toHaveTextContent('Mon 7 Dec 2026');
    // Then the last one the key reached.
    await waitFor(() => expect(status).toHaveTextContent('Mon 7 Dec 2026, close ₹1,005.00'), { timeout: 1500 });
  });
});

describe('view as table', () => {
  async function openTable() {
    await mount();
    await userEvent.click(screen.getByRole('button', { name: 'More' }));
    await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'View as table' }));
  }

  it('lists the visible bars as a real table, and goes back to the chart', async () => {
    await mount();
    act(() => fake().range.forEach((cb) => cb({ from: HISTORY[10].date, to: HISTORY[14].date })));
    await userEvent.click(screen.getByRole('button', { name: 'More' }));
    await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'View as table' }));
    const table = screen.getByRole('table', { name: /RELIANCE/ });
    expect(within(table).getAllByRole('row')).toHaveLength(1 + 5);
    expect(within(table).getAllByRole('columnheader')[0]).toHaveTextContent('Date');
    expect(within(table).getByText(/5 bars/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'More' }));
    await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'View as table' }));
    expect(screen.queryByRole('table', { name: /RELIANCE/ })).toBeNull();
  });

  it('makes no layout change and no undo step, and never reloads the chart', async () => {
    await openTable();
    expect(screen.getByRole('table', { name: /RELIANCE/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveAttribute('aria-disabled', 'true');
    expect(fake().engine.setBars).toHaveBeenCalledTimes(1);
    expect(fake().engine.destroy).not.toHaveBeenCalled();
  });

  it('keeps the arrow keys for the table: the chart under it does not move', async () => {
    await openTable();
    fireEvent.keyDown(stage(), { key: 'ArrowRight' });
    expect(fake().engine.moveCrosshair).not.toHaveBeenCalled();
  });

  it('leaves a dash, not a zero, for a session with no close', async () => {
    source.stockHistory.mockImplementation(async () => ({
      as_of: '2026-12-09',
      source: 'test',
      symbol: 'RELIANCE',
      bars: HISTORY.map((b, i) => (i === 12 ? { ...b, open: null, high: null, low: null, close: null, volume: null, delivery_pct: null } : b)),
    }));
    await mount();
    act(() => fake().range.forEach((cb) => cb({ from: HISTORY[11].date, to: HISTORY[13].date })));
    await userEvent.click(screen.getByRole('button', { name: 'More' }));
    await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'View as table' }));
    const rows = within(screen.getByRole('table', { name: /RELIANCE/ })).getAllByRole('row');
    expect(within(rows[2]).getAllByText(/Not available/)).toHaveLength(6);
    expect(within(rows[2]).queryByText(`${MINUS}0.00`)).toBeNull();
  });
});

describe('below 960px', () => {
  it('stacks the Details sections and the news under the chart, and registers nothing for a dock that is not there', async () => {
    setWidth(500);
    await mount();
    const page = screen.getByRole('heading', { level: 1, name: 'RELIANCE' }).closest('[data-page]') as HTMLElement;
    expect(page).not.toBeNull();
    expect(within(page).getByRole('button', { name: /^vs nifty 50/i })).toBeInTheDocument();
    expect(within(page).getByRole('heading', { name: 'News' })).toBeInTheDocument();
    expect(within(screen.getByTestId('dock')).queryByRole('button', { name: /^vs nifty 50/i })).toBeNull();
  });
});
