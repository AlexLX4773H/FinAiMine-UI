import { act, screen } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryStore, type MemoryStore } from '../test/memoryStore';
import { renderApp } from '../test/harness';
import Stock from './Stock';

const source = vi.hoisted(() => ({ stockHistory: vi.fn(), niftyHistory: vi.fn() }));
vi.mock('../data/source', () => ({ dataSource: source }));

// The chart is its own tests' business: here it only says that it was mounted.
vi.mock('../features/chart/ChartWorkspace', () => ({
  ChartWorkspace: ({ symbol }: { symbol: string }) => <div data-testid="chart">{symbol}</div>,
}));

const provenance = { as_of: '2026-12-09', source: 'test' };
let store: MemoryStore;

beforeEach(() => {
  store = createMemoryStore();
  source.stockHistory.mockReset().mockImplementation(async (symbol: string) => ({
    ...provenance,
    symbol,
    bars: [{ date: '2026-12-09', open: 1, high: 2, low: 1, close: 2, volume: 10, delivery_pct: 50, delivery_spike: false, avg_sentiment: null, news_count: null }],
  }));
  source.niftyHistory.mockReset().mockResolvedValue({ ...provenance, bars: [] });
});

async function mount() {
  await renderApp(
    <Routes>
      <Route path="stocks/:symbol" element={<Stock />} />
    </Routes>,
    { path: '/stocks/tcs', controller: store.controller },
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
