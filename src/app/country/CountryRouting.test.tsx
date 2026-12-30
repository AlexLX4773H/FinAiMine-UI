import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPrefsController, type PrefsController } from '../../lib/prefs/controller';
import type { PrefsStore } from '../../lib/prefs/store';
import { renderApp, setWidth } from '../../test/harness';
import { AppRoutes } from '../routes';
import { COUNTRY_VISIT_KEY } from './country';

const source = vi.hoisted(() => ({
  me: vi.fn(),
  overview: vi.fn(),
  stocks: vi.fn(),
  stock: vi.fn(),
  stockHistory: vi.fn(),
  stockShareholding: vi.fn(),
  stockFinancialPerformance: vi.fn(),
  indexHistory: vi.fn(),
  funds: vi.fn(),
  news: vi.fn(),
  search: vi.fn(),
  predictionsBoard: vi.fn(),
  trackingRequests: vi.fn(),
}));
vi.mock('../../data/source', () => ({ dataSource: source, dataSourceFor: () => source, useDataSource: () => source }));

const emptyStore: PrefsStore = {
  get: async () => ({ value: null, version: 0 }),
  put: async (_key, _value, version) => version + 1,
};

let controller: PrefsController | null = null;

function makeStore(country?: 'in' | 'us'): PrefsStore {
  return {
    get: async (key) => ({
      value: (key === 'prefs' && country ? { country } : null) as never,
      version: key === 'prefs' && country ? 1 : 0,
    }),
    put: async (_key, _value, version) => version + 1,
  };
}

function LocationWatcher({ onPath, onBack }: { onPath: (p: string) => void; onBack?: (fn: () => void) => void }) {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  onPath(`${pathname}${search}`);
  onBack?.(() => void navigate(-1));
  return null;
}

async function mountRoutes(
  path: string,
  options: { width?: number; savedCountry?: 'in' | 'us'; onPath?: (p: string) => void; onBack?: (fn: () => void) => void } = {},
) {
  setWidth(options.width ?? 1440);
  controller = createPrefsController(options.savedCountry ? makeStore(options.savedCountry) : emptyStore);
  controller.subscribe('prefs', () => undefined);
  await waitFor(() => expect(controller!.snapshot('prefs').status).not.toBe('loading'));
  return renderApp(
    <>
      {options.onPath && <LocationWatcher onPath={options.onPath} onBack={options.onBack} />}
      <AppRoutes />
    </>,
    { path, controller },
  );
}

const emptyOverview = {
  as_of: '2026-12-09',
  source: 'sample',
  nifty: { close: 24500, change: 100, change_pct: 0.4, bars_1y: [] },
  breadth: { advances: 30, declines: 19, unchanged: 1, above_sma_200: 35, total: 50 },
  movers: { gainers: [], losers: [], delivery_spikes: [], most_news: [] },
  map: [],
  sentiment: { last_session: { bullish: 0, bearish: 0, neutral: 0 }, daily_14: [], most_covered: [] },
  model: null,
};

beforeEach(() => {
  window.sessionStorage.clear();
  source.me.mockReset().mockResolvedValue({ username: 'alex', role: 'writer', predictions: true, us_access: true });
  source.overview.mockReset().mockResolvedValue(emptyOverview);
  source.stocks.mockReset().mockResolvedValue({ as_of: '2026-12-09', source: 'sample', stocks: [], nifty_spark_30: [] });
  source.stock.mockReset().mockRejectedValue(new Error('should not load stock'));
  source.stockHistory.mockReset().mockRejectedValue(new Error('should not load history'));
  source.stockShareholding.mockReset().mockRejectedValue(new Error('should not load shareholding'));
  source.stockFinancialPerformance.mockReset().mockRejectedValue(new Error('should not load financials'));
  source.indexHistory.mockReset().mockResolvedValue({ as_of: '2026-12-09', source: 'sample', bars: [] });
  source.funds.mockReset().mockResolvedValue({ as_of: '2026-12-09', source: 'sample', funds: [] });
  source.news.mockReset().mockResolvedValue({
    as_of: '2026-12-09',
    source: 'sample',
    items: [],
    next_cursor: null,
    summary: { total: 0, bullish: 0, bearish: 0, neutral: 0, daily_14: [], most_covered: [], sources: [] },
  });
  source.search.mockReset().mockResolvedValue({
    as_of: '2026-12-09',
    source: 'sample',
    results: [
      { kind: 'stock', id: 'AAPL', name: 'Apple Inc.', last: 220, ret_1d_pct: 1.2 },
      { kind: 'fund', id: '119551', name: 'Test Fund', last: 45, ret_1d_pct: 0.3 },
    ],
  });
  source.predictionsBoard.mockReset().mockResolvedValue({ as_of: '2026-12-09', source: 'sample', models: [], horizons: [] });
  source.trackingRequests.mockReset().mockResolvedValue([]);
});

afterEach(() => {
  controller?.dispose();
  controller = null;
});

describe('US routes and redirects', () => {
  it('redirects /us/funds, /us/funds/calculator and /us/portfolio to /us for users with access', async () => {
    for (const bad of ['/us/funds', '/us/funds/calculator', '/us/portfolio']) {
      window.sessionStorage.clear();
      let current = '';
      const { unmount } = await mountRoutes(bad, { onPath: (p) => (current = p) });
      await waitFor(() => expect(current).toBe('/us'));
      expect(screen.getByRole('button', { name: /Country.*United States/ })).toBeInTheDocument();
      unmount();
      controller?.dispose();
      controller = null;
    }
  });

  it('omits Funds, Funds Calculator and My Portfolio from US sidebar and mobile bottom bar', async () => {
    await mountRoutes('/us', { width: 1440 });
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Markets' })).toHaveAttribute('href', '/us');
    expect(within(nav).getByRole('link', { name: 'Stocks' })).toHaveAttribute('href', '/us/stocks');
    expect(within(nav).getByRole('link', { name: 'News' })).toHaveAttribute('href', '/us/news');
    expect(within(nav).getByRole('link', { name: 'Tracking' })).toHaveAttribute('href', '/us/tracking');
    expect(within(nav).queryByRole('link', { name: 'Funds' })).toBeNull();
    expect(within(nav).queryByRole('link', { name: 'Funds Calculator' })).toBeNull();
    expect(within(nav).queryByRole('link', { name: 'My Portfolio' })).toBeNull();
    controller?.dispose();
    controller = null;

    await mountRoutes('/us', { width: 390 });
    const mobileNavs = screen.getAllByRole('navigation', { name: 'Main' });
    const mobileNav = mobileNavs[mobileNavs.length - 1];
    expect(within(mobileNav).getByRole('link', { name: 'Markets' })).toHaveAttribute('href', '/us');
    expect(within(mobileNav).queryByRole('link', { name: 'Funds' })).toBeNull();
    expect(within(mobileNav).queryByRole('link', { name: 'Portfolio' })).toBeNull();
  });

  it('redirects first visit to / to /us when country: "us" is saved, but not when clicking India Markets link or opening a shared link', async () => {
    const user = userEvent.setup();
    let current = '';
    const { unmount } = await mountRoutes('/', { savedCountry: 'us', onPath: (p) => (current = p) });
    await waitFor(() => expect(current).toBe('/us'));
    expect(window.sessionStorage.getItem(COUNTRY_VISIT_KEY + ':name:alex')).toBe('1');

    // Switch back to India via dropdown: going to / should stay on /
    await user.click(screen.getByRole('button', { name: /Country.*United States/ }));
    await user.click(within(screen.getByRole('menu')).getByRole('menuitemradio', { name: 'India' }));
    await waitFor(() => expect(current).toBe('/'));
    expect(current).toBe('/');
    unmount();
    controller?.dispose();
    controller = null;

    // Fresh visit opening a shared link /stocks/TCS stays on /stocks/TCS
    window.sessionStorage.clear();
    let sharedCurrent = '';
    await mountRoutes('/stocks/TCS', { savedCountry: 'us', onPath: (p) => (sharedCurrent = p) });
    expect(sharedCurrent).toBe('/stocks/TCS');
    expect(window.sessionStorage.getItem(COUNTRY_VISIT_KEY + ':name:alex')).toBe('1');
  });

  it('without access: redirects /us, /us/stocks/AAPL and /us/assistant/x to /, ignores saved country: "us", and sends no stock request', async () => {
    source.me.mockReset().mockResolvedValue({ username: 'sam', role: 'reader', predictions: true, us_access: false });
    for (const usPath of ['/us', '/us/stocks/AAPL', '/us/assistant/x']) {
      window.sessionStorage.clear();
      let current = '';
      const { unmount } = await mountRoutes(usPath, { savedCountry: 'us', onPath: (p) => (current = p) });
      await waitFor(() => expect(current).toBe('/'));
      expect(screen.queryByRole('button', { name: /Country/i })).toBeNull();
      expect(source.stock).not.toHaveBeenCalled();
      unmount();
      controller?.dispose();
      controller = null;
    }

    // Saved country: "us" on / is ignored
    window.sessionStorage.clear();
    let homePath = '';
    await mountRoutes('/', { savedCountry: 'us', onPath: (p) => (homePath = p) });
    expect(homePath).toBe('/');
    expect(screen.queryByRole('button', { name: /Country/i })).toBeNull();
  });

  it('while /api/me is still loading on /us/stocks/AAPL: shows loading state, sends no data request, and does not redirect yet', async () => {
    source.me.mockReset().mockReturnValue(new Promise(() => undefined));
    let current = '';
    await mountRoutes('/us/stocks/AAPL', { onPath: (p) => (current = p) });
    expect(current).toBe('/us/stocks/AAPL');
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(source.overview).not.toHaveBeenCalled();
    expect(source.stocks).not.toHaveBeenCalled();
    expect(source.stock).not.toHaveBeenCalled();
  });

  it('hides funds and portfolio from search on US routes', async () => {
    const user = userEvent.setup();
    await mountRoutes('/us', { width: 1440 });
    await user.click(screen.getByRole('button', { name: /^Search stocks/ }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByText('Funds')).toBeNull();
    expect(within(dialog).queryByText('Funds Calculator')).toBeNull();
    expect(within(dialog).queryByText('My Portfolio')).toBeNull();

    await user.type(within(dialog).getByRole('combobox'), 'a');
    await waitFor(() => expect(within(dialog).getByText('AAPL')).toBeInTheDocument());
    expect(within(dialog).queryByText('Test Fund')).toBeNull();
  });

  it('Back after switching country returns to the previous page and does not bounce forward', async () => {
    const user = userEvent.setup();
    let current = '';
    let goBack: () => void = () => undefined;
    await mountRoutes('/', {
      savedCountry: 'us',
      onPath: (p) => (current = p),
      onBack: (fn) => (goBack = fn),
    });
    await waitFor(() => expect(current).toBe('/us'));

    await user.click(screen.getByRole('button', { name: /Country.*United States/ }));
    await user.click(within(screen.getByRole('menu')).getByRole('menuitemradio', { name: 'India' }));
    await waitFor(() => expect(current).toBe('/'));

    await user.click(screen.getByRole('button', { name: /Country.*India/ }));
    await user.click(within(screen.getByRole('menu')).getByRole('menuitemradio', { name: 'United States' }));
    await waitFor(() => expect(current).toBe('/us'));

    // Stepping back in history lands on / and does NOT bounce forward to /us again.
    goBack();
    await waitFor(() => expect(current).toBe('/'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(current).toBe('/');
    expect(window.sessionStorage.getItem(COUNTRY_VISIT_KEY + ':name:alex')).toBe('1');
  });
});

it('R1 closes an open US search on a downgrade before India can reuse it', async () => {
  const { client } = await mountRoutes('/us');
  await userEvent.click(await screen.findByRole('button', { name: /^Search stocks/ }));
  await userEvent.type(screen.getByRole('combobox'), 'AAPL private price');
  act(() => { client.setQueryData(['me'], { username: 'alex', role: 'reader', predictions: true }); });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await userEvent.click(await screen.findByRole('button', { name: /^Search stocks/ }));
  expect(screen.getByRole('combobox')).toHaveValue('');
});

it('R15 applies the next saved landing country even with a reused name', async () => {
  source.me.mockResolvedValue({ username: 'alex', account_id: 'one', role: 'writer', us_access: true });
  const first = await mountRoutes('/');
  await screen.findByRole('button', { name: /^Search stocks/ });
  first.unmount();
  controller?.dispose();
  source.me.mockResolvedValue({ username: 'alex', account_id: 'two', role: 'writer', us_access: true });
  let path = '';
  await mountRoutes('/', { savedCountry: 'us', onPath: (next) => { path = next; } });
  await waitFor(() => expect(path).toBe('/us'));
});
