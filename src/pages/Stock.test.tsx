import { act, screen } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotFoundError, UnavailableError } from '../data/errors';
import { createMemoryStore, type MemoryStore } from '../test/memoryStore';
import { renderApp } from '../test/harness';
import { detail } from '../test/stockFixtures';
import Stock from './Stock';

const source = vi.hoisted(() => ({ stock: vi.fn(), stockHistory: vi.fn(), niftyHistory: vi.fn(), news: vi.fn() }));
vi.mock('../data/source', () => ({ dataSource: source }));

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
  source.stock.mockReset().mockImplementation(async (symbol: string) => detail({ symbol: symbol.toUpperCase() }));
  source.news.mockReset().mockResolvedValue({ as_of: null, source: 'test', items: [], next_cursor: null, summary: {} });
  source.stockHistory.mockReset().mockImplementation(async (symbol: string) => ({
    ...provenance,
    symbol,
    bars: [{ date: '2026-12-09', open: 1, high: 2, low: 1, close: 2, volume: 10, delivery_pct: 50, delivery_spike: false, avg_sentiment: null, news_count: null }],
  }));
  source.niftyHistory.mockReset().mockResolvedValue({ ...provenance, bars: [] });
});

async function mount(path = '/stocks/tcs', palette?: { open: () => void }) {
  await renderApp(
    <Routes>
      <Route path="stocks/:symbol" element={<Stock />} />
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
