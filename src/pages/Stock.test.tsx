import { act, screen } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotFoundError, UnavailableError } from '../data/errors';
import { createMemoryStore, type MemoryStore } from '../test/memoryStore';
import { renderApp, setWidth } from '../test/harness';
import { detail } from '../test/stockFixtures';
import Stock from './Stock';

const source = vi.hoisted(() => ({ me: vi.fn(), stock: vi.fn(), stockHistory: vi.fn(), stockScores: vi.fn(), indexHistory: vi.fn(), news: vi.fn() }));
vi.mock('../data/source', () => ({ dataSource: source, dataSourceFor: () => source, useDataSource: () => source }));

const recent = vi.hoisted(() => ({ record: vi.fn() }));
vi.mock('../features/search/useRecordRecent', () => ({ useRecordRecent: recent.record }));

// The chart is its own tests' business: here it only says that it was mounted.
vi.mock('../features/chart/ChartWorkspace', () => ({
  ChartWorkspace: ({ symbol }: { symbol: string }) => <div data-testid="chart">{symbol}</div>,
}));

const provenance = { as_of: '2026-12-09', source: 'test' };
let store: MemoryStore;

beforeEach(() => {
  store = createMemoryStore();
  recent.record.mockReset();
  source.me.mockReset().mockResolvedValue({ username: 'alex', role: 'writer', predictions: true, us_access: true });
  source.stock.mockReset().mockImplementation(async (symbol: string) => detail({ symbol: symbol.toUpperCase() }));
  source.news.mockReset().mockResolvedValue({ as_of: null, source: 'test', items: [], next_cursor: null, summary: {} });
  source.stockHistory.mockReset().mockImplementation(async (symbol: string) => ({
    ...provenance,
    symbol,
    bars: [{ date: '2026-12-09', open: 1, high: 2, low: 1, close: 2, volume: 10, delivery_pct: 50, delivery_spike: false, avg_sentiment: null, news_count: null }],
  }));
  source.indexHistory.mockReset().mockResolvedValue({ ...provenance, bars: [] });
  source.stockScores.mockReset().mockResolvedValue({ symbol: 'TCS', source: 'test', piotroski: [], magic: { reason: 'no_data', points: [] } });
});

async function mount(path = '/stocks/tcs', palette?: { open: () => void }) {
  await renderApp(
    <Routes>
      <Route path="stocks/:symbol" element={<Stock />} />
      <Route path="us/stocks/:symbol" element={<Stock />} />
    </Routes>,
    { path, controller: store.controller, palette },
  );
}

describe('the stock page and the saved layouts', () => {
  it('does not mount the chart while the saved layouts are loading, and mounts it once they are read', async () => {
    const release = store.hold('layouts');
    await mount();
    // The price history has long arrived; the layouts have not.
    expect(source.stockHistory).toHaveBeenCalled();
    expect(screen.queryByTestId('chart')).toBeNull();
    await act(async () => {
      release();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.getByTestId('chart')).toHaveTextContent('TCS');
  });

  it('mounts the chart when the layouts cannot be read: it shows the default and saves nothing (the chart says so)', async () => {
    store.failReads('layouts');
    await mount();
    expect(screen.getByTestId('chart')).toHaveTextContent('TCS');
  });
});

describe('a US share class written with a dot', () => {
  it('opens under its own symbol, so what is saved for it has one name', async () => {
    await mount('/us/stocks/brk.b');
    expect(await screen.findByTestId('chart')).toHaveTextContent('BRK-B');
    expect(source.stock.mock.calls.map(([symbol]) => symbol)).toEqual(['BRK-B']);
  });

  it('is left alone in India', async () => {
    await mount('/stocks/brk.b');
    expect(source.stock.mock.calls.map(([symbol]) => symbol)).toEqual(['brk.b']);
  });
});

describe('a failed load is announced once', () => {
  const down = () => Promise.reject(new UnavailableError(undefined, 503));

  it('when the stock and its history both fail, on a phone where the details sit under the chart too', async () => {
    setWidth(500);
    source.stock.mockImplementation(down);
    source.stockHistory.mockImplementation(down);
    await mount();
    // The words are on the page for each place that failed; one of them is the alert.
    expect(screen.getAllByText(/Can't reach FinAiMine right now/).length).toBeGreaterThan(1);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Try again' }).length).toBeGreaterThan(1);
  });

  it('when only the history fails, the chart says it', async () => {
    source.stockHistory.mockImplementation(down);
    await mount();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });

  it('when only the stock fails, the header says it and the chart is not a second alert', async () => {
    source.stock.mockImplementation(down);
    await mount();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });
});

describe('the stock page and its symbol', () => {
  it('shows the fixed copy for a symbol FinAiMine does not track, and opens the search', async () => {
    const notFound = () => Promise.reject(new NotFoundError("FinAiMine doesn't track NOPE."));
    source.stock.mockImplementation(notFound);
    source.stockHistory.mockImplementation(notFound);
    const open = vi.fn();
    await mount('/stocks/nope', { open });
    expect(screen.getByText("FinAiMine doesn't track NOPE. It tracks the Nifty 50.")).toBeInTheDocument();
    expect(open).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('chart')).toBeNull();
    // It can be opened again by hand.
    screen.getByRole('button', { name: 'Search for a stock' }).click();
    expect(open).toHaveBeenCalledTimes(2);
    // An unknown symbol is not a recent one.
    expect(recent.record).not.toHaveBeenCalledWith('stock', expect.stringMatching(/\S/));
  });

  it('is an outage, not an unknown symbol, when the API answers 404 for a route it does not have', async () => {
    const outage = () => Promise.reject(new UnavailableError(undefined, 404));
    source.stock.mockImplementation(outage);
    source.stockHistory.mockImplementation(outage);
    const open = vi.fn();
    await mount('/stocks/tcs', { open });
    expect(screen.queryByText(/doesn't track/)).toBeNull();
    expect(open).not.toHaveBeenCalled();
    expect(screen.getAllByRole('alert').length).toBeGreaterThan(0);
  });

  it('notes the stock in the palette recents once it is known to exist', async () => {
    await mount();
    expect(recent.record).toHaveBeenCalledWith('stock', 'TCS');
  });
});
