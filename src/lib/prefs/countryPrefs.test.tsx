import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthGate } from '../../app/auth/AuthGate';
import { AuthError } from '../../data/errors';
import { UI_AUTH_EVENT_KEY } from '../../data/session';
import { CountryProvider } from '../../app/country/CountryContext';
import { SaveNotice } from '../../app/layout/SaveNotice';
import { ConflictError, UnavailableError, UsAccessDeniedError } from '../../data/errors';
import { dataSource } from '../../data/source';
import { reportUsAccessDenied, US_ACCESS_DENIED_MESSAGE } from '../../data/session';
import { normaliseLayouts } from '../../features/chart/normaliseLayouts';
import { useDrawingsPersistence } from '../../features/chart/useDrawingsPersistence';
import { useLayouts } from '../../features/chart/useLayouts';
import { ColumnChooser } from '../../features/screener/ColumnChooser';
import { choosableColumnIds, visibleColumnIds } from '../../features/screener/columns';
import { useRecordRecent } from '../../features/search/useRecordRecent';
import { useWatchlist } from '../../features/watchlist/useWatchlist';
import { makeFake } from '../../test/chartFakes';
import { createFakeStateServer } from '../../test/fakeStateServer';
import { createTestClient, Harness } from '../../test/harness';
import { createMemoryStore } from '../../test/memoryStore';
import { createPrefsController, type PrefsController } from './controller';
import { normaliseFormulas, normalisePrefs, normaliseUsPrefs } from './normalise';
import { PrefsProvider } from './PrefsProvider';
import {
  DEFAULTS,
  defaultFor,
  isDrawingsKey,
  isStateKey,
  type StateKey,
  type UsPrefsState,
  type WatchlistState,
} from './schema';
import { createLocalStore, createServerStore, listLocalMigrationKeys, migrateLocalToServer } from './store';
import { PrefsContext, useCountryPref, usePref, usePrefsFlush } from './usePref';

const API = 'http://api.test';
const LINE = {
  name: 'segment',
  points: [
    { timestamp: Date.UTC(2026, 5, 2), value: 2941.1 },
    { timestamp: Date.UTC(2026, 5, 9), value: 2988.35 },
  ],
};
const HLINE = {
  name: 'horizontalStraightLine',
  points: [{ timestamp: Date.UTC(2026, 6, 1), value: 3000 }],
};

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => {
      data.delete(key);
    },
    setItem: (key, value) => {
      data.set(key, String(value));
    },
  };
}

function makeWrapper(controller: PrefsController, initialPath = '/') {
  let nav!: ReturnType<typeof useNavigate>;
  function GrabNav() {
    nav = useNavigate();
    return null;
  }
  const client = createTestClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <Harness path={initialPath} client={client} controller={controller}>
      <GrabNav />
      {children}
    </Harness>
  );
  return { wrapper, navigate: (to: string) => act(() => void nav(to)) };
}

function makeProviderWrapper(options: {
  client: QueryClient;
  server: ReturnType<typeof createFakeStateServer>;
  storage: Storage;
  initialPath?: string;
}) {
  // Keep the seeded identity until the test explicitly changes or refetches it.
  options.client.setQueryDefaults(['me'], { staleTime: Infinity });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={options.client}>
      <PrefsProvider
        mode="server"
        apiUrl={API}
        fetchFn={options.server.fetchFn}
        storage={options.storage}
        onUsAccessDenied={() => reportUsAccessDenied(options.client)}
      >
        <MemoryRouter initialEntries={[options.initialPath ?? '/']}>
          <CountryProvider>{children}</CountryProvider>
        </MemoryRouter>
      </PrefsProvider>
    </QueryClientProvider>
  );
}

describe('schema and key pattern', () => {
  it('accepts valid India and US keys and rejects us:formulas and malformed keys', () => {
    for (const key of [
      'watchlist',
      'us:watchlist',
      'layouts',
      'us:layouts',
      'prefs',
      'us:prefs',
      'formulas',
      'drawings:TCS',
      'drawings:M&M',
      'us:drawings:AAPL',
      'us:drawings:BRK-B',
      'us:drawings:AT&T',
    ]) {
      expect(isStateKey(key), key).toBe(true);
    }

    for (const bad of [
      'us:formulas',
      'uk:watchlist',
      'us:us:watchlist',
      'us:drawings:aapl',
      'us:drawings:',
      `us:drawings:${'A'.repeat(21)}`,
    ]) {
      expect(isStateKey(bad), bad).toBe(false);
    }
  });

  it('recognises drawings keys for both countries', () => {
    expect(isDrawingsKey('drawings:TCS')).toBe(true);
    expect(isDrawingsKey('us:drawings:AAPL')).toBe(true);
    expect(isDrawingsKey('us:layouts')).toBe(false);
    expect(isDrawingsKey('prefs')).toBe(false);
  });

  it('gives US defaults with no delivery column and no delivery indicators while leaving India unchanged', () => {
    const usLayouts = defaultFor('us:layouts');
    const inLayouts = defaultFor('layouts');
    expect(usLayouts.default.indicators).toEqual([]);
    expect(inLayouts.default.indicators.map((i) => i.kind)).toEqual(['delivery_pct', 'delivery_spikes']);

    const usPrefs = defaultFor('us:prefs');
    const inPrefs = defaultFor('prefs');
    expect(Object.keys(usPrefs).sort()).toEqual(['recent', 'screenerColumns']);
    expect(usPrefs.screenerColumns).not.toContain('delivery_pct');
    expect(inPrefs.screenerColumns).toContain('delivery_pct');

    expect(defaultFor('us:layouts')).toBe(usLayouts);
    expect(defaultFor('us:prefs')).toBe(usPrefs);
    expect(defaultFor('us:drawings:AAPL')).toBe(defaultFor('drawings:TCS'));
    expect(Object.isFrozen(usPrefs.screenerColumns)).toBe(true);
    expect(Object.isFrozen(usLayouts.default.indicators)).toBe(true);
  });
});

describe('trap 1: controller exact keys, debounce, and US normalisation', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('normalises damaged us:prefs with US defaults, strips shared fields and funds, and keeps unknown fields', () => {
    for (const bad of [null, undefined, 'x', 7, [], true]) {
      expect(normaliseUsPrefs(bad)).toEqual(defaultFor('us:prefs'));
    }

    const whole = normaliseUsPrefs({
      sidebar: { wide: 'rail', desktop: 'rail', compact: 'rail', mobile: 'rail' },
      dock: { wide: 'closed', desktop: 'closed', compact: 'closed', mobile: 'closed' },
      explanations: false,
      sectionsClosed: ['valuation'],
      tilesClosed: ['markets.movers'],
      panelWidths: { sidebar: 260 },
      country: 'us',
      screenerColumns: 'bad',
      recent: [
        { kind: 'stock', id: 'AAPL' },
        { kind: 'fund', id: '120503' },
        { kind: 'stock', id: 'AAPL' },
        { kind: 'stock', id: '' },
      ],
      futureField: 'kept',
    });

    expect(whole).toEqual({
      screenerColumns: defaultFor('us:prefs').screenerColumns,
      recent: [{ kind: 'stock', id: 'AAPL' }],
      futureField: 'kept',
    });
    expect(whole.screenerColumns).not.toContain('delivery_pct');
    expect('sidebar' in whole).toBe(false);
    expect('explanations' in whole).toBe(false);
  });

  it('uses 1 s debounce for us:layouts and us:drawings:* and 500 ms for us:watchlist and us:prefs', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const server = createFakeStateServer();
    const controller = createPrefsController(createServerStore(API, server.fetchFn));
    controller.subscribe('us:layouts', () => undefined);
    controller.subscribe('us:drawings:AAPL', () => undefined);
    controller.subscribe('us:watchlist', () => undefined);
    controller.subscribe('us:prefs', () => undefined);
    await vi.advanceTimersByTimeAsync(0);

    controller.update('us:layouts', (prev) => ({ ...prev, default: { ...prev.default, type: 'line' } }));
    controller.update('us:drawings:AAPL', () => ({ overlays: [LINE] }));
    controller.update('us:watchlist', () => ({ items: [{ kind: 'stock', id: 'AAPL' }] }));
    controller.update('us:prefs', (prev) => ({ ...prev, recent: [{ kind: 'stock', id: 'AAPL' }] }));

    await vi.advanceTimersByTimeAsync(499);
    expect(server.puts()).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(1);
    expect(server.puts().map((r) => r.key).sort()).toEqual(['us:prefs', 'us:watchlist']);

    await vi.advanceTimersByTimeAsync(499);
    expect(server.puts()).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(1);
    expect(server.puts().map((r) => r.key).sort()).toEqual(['us:drawings:AAPL', 'us:layouts', 'us:prefs', 'us:watchlist']);
    controller.dispose();
  });

  it('normalises damaged us:prefs on read, local read, and 409 conflict', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const server = createFakeStateServer();
    server.seed('us:prefs', { sidebar: 'bad', screenerColumns: 99, recent: 'nope' }, 2);
    const controller = createPrefsController(createServerStore(API, server.fetchFn));
    controller.subscribe('us:prefs', () => undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(controller.snapshot('us:prefs').value).toEqual(defaultFor('us:prefs'));

    server.saveElsewhere('us:prefs', { screenerColumns: ['symbol', 'close'], recent: 42, dock: 'bad' });
    controller.update('us:prefs', (prev) => ({ ...prev, recent: [{ kind: 'stock', id: 'MSFT' }] }));
    await vi.advanceTimersByTimeAsync(500);
    const saved = server.stored('us:prefs').value as UsPrefsState;
    expect(saved).toEqual({
      screenerColumns: ['symbol', 'close'],
      recent: [{ kind: 'stock', id: 'MSFT' }],
    });
    controller.dispose();

    const storage = createMemoryStorage();
    storage.setItem(
      'finaimine:alex:us:prefs',
      JSON.stringify({ schema: 1, version: 3, value: { screenerColumns: false, recent: [{ kind: 'fund', id: '120503' }] } }),
    );
    const localController = createPrefsController(createLocalStore('alex', storage));
    localController.subscribe('us:prefs', () => undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(localController.snapshot('us:prefs').value).toEqual(defaultFor('us:prefs'));
    localController.dispose();

    // India's normalisers are untouched.
    expect(normalisePrefs(null)).toEqual(DEFAULTS.prefs);
    expect(normaliseFormulas(null)).toEqual(DEFAULTS.formulas);
  });
});

describe('trap 2: US built-in layout has no delivery indicators', () => {
  it('uses the US built-in layout when saved us:layouts is empty or incomplete', () => {
    const usBuiltIn = defaultFor('us:layouts').default;
    expect(normaliseLayouts(null, usBuiltIn).default.indicators).toEqual([]);
    const incomplete = normaliseLayouts({ perSymbol: { AAPL: { type: 'line' } } }, usBuiltIn);
    expect(incomplete.default.indicators).toEqual([]);
    expect(incomplete.perSymbol.AAPL.type).toBe('line');
    expect(incomplete.perSymbol.AAPL.indicators).toEqual([]);
  });

  it('opens and resets US charts with no delivery indicators while India keeps them', async () => {
    const store = createMemoryStore();
    const { wrapper } = makeWrapper(store.controller, '/us/stocks/AAPL');
    const { result } = renderHook(() => useLayouts('AAPL'), { wrapper });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.layout.indicators).toEqual([]);

    act(() => result.current.dispatch({ type: 'setType', value: 'line' }));
    expect(result.current.layout.type).toBe('line');
    act(() => result.current.resetChart());
    expect(result.current.layout.type).toBe('candles');
    expect(result.current.layout.indicators).toEqual([]);

    const inHarness = makeWrapper(store.controller, '/stocks/RELIANCE');
    const inView = renderHook(() => useLayouts('RELIANCE'), { wrapper: inHarness.wrapper });
    await act(async () => {
      await Promise.resolve();
    });
    expect(inView.result.current.layout.indicators.map((i) => i.kind)).toEqual(['delivery_pct', 'delivery_spikes']);
    store.controller.dispose();
  });
});

describe('trap 3: switching country with the same symbol', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('useLayouts reloads the other country layout, resets undo, and never crosses keys', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const store = createMemoryStore();
    store.seed('layouts', {
      ...defaultFor('layouts'),
      perSymbol: { XYZ: { ...defaultFor('layouts').default, type: 'line' } },
    });
    store.seed('us:layouts', {
      ...defaultFor('us:layouts'),
      perSymbol: { XYZ: { ...defaultFor('us:layouts').default, type: 'area' } },
    });
    // Both layouts are already loaded before the chart opens (as Stock.tsx ensures).
    store.controller.subscribe('layouts', () => undefined);
    store.controller.subscribe('us:layouts', () => undefined);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    const { wrapper, navigate } = makeWrapper(store.controller, '/stocks/XYZ');
    const { result } = renderHook(() => useLayouts('XYZ'), { wrapper });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.layout.type).toBe('line');
    act(() => result.current.dispatch({ type: 'setRange', value: '1Y' }));
    expect(result.current.canUndo).toBe(true);

    // Switch to US with the SAME symbol before India's 1s save fires.
    navigate('/us/stocks/XYZ');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.layout.type).toBe('area');
    expect(result.current.layout.range).toBe('6M');
    expect(result.current.canUndo).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(store.puts).toHaveLength(1);
    expect(store.puts[0].key).toBe('layouts');
    expect((store.stored('layouts') as { perSymbol: Record<string, { range: string; type: string }> }).perSymbol.XYZ).toMatchObject({
      type: 'line',
      range: '1Y',
    });
    expect((store.stored('us:layouts') as { perSymbol: Record<string, { range: string; type: string }> }).perSymbol.XYZ).toMatchObject({
      type: 'area',
      range: '6M',
    });
    store.controller.dispose();
  });

  it('useDrawingsPersistence reloads drawings and never writes across countries for the same symbol', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const store = createMemoryStore();
    const fake = makeFake();
    store.seed('drawings:XYZ', { overlays: [LINE] });
    store.seed('us:drawings:XYZ', { overlays: [HLINE] });

    const { wrapper, navigate } = makeWrapper(store.controller, '/stocks/XYZ');
    const { result } = renderHook(() => useDrawingsPersistence(fake.engine, 'XYZ'), { wrapper });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.loaded).toEqual([LINE]);
    const staleCb = fake.drawingChange[0];

    act(() => {
      fake.drawings.value = [LINE, HLINE];
      staleCb();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });

    navigate('/us/stocks/XYZ');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.loaded).toEqual([HLINE]);
    // Late event from India's listener after switch must be ignored.
    staleCb();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(store.puts).toEqual([{ key: 'drawings:XYZ', value: { overlays: [LINE, HLINE] } }]);
    expect(store.stored('us:drawings:XYZ')).toEqual({ overlays: [HLINE] });
    store.controller.dispose();
  });
});

describe('trap 4 & 9: country-scoped hooks, shared prefs, and switching with unsaved changes', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('starring AAPL writes us:watchlist and leaves watchlist alone; panel widths and formulas stay shared', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const store = createMemoryStore();
    store.seed('watchlist', { items: [{ kind: 'stock', id: 'TCS' }] });
    store.seed('prefs', { ...DEFAULTS.prefs, panelWidths: { sidebar: 260 } });
    store.seed('formulas', { items: [{ name: 'Gap', expr: 'close - open', plotIn: 'own', color: '#fff', width: 1, style: 'line' }] });

    const { wrapper, navigate } = makeWrapper(store.controller, '/us/stocks/AAPL');
    const { result } = renderHook(
      () => ({
        wl: useWatchlist(),
        sharedPrefs: usePref('prefs'),
        formulas: usePref('formulas'),
        countryPrefs: useCountryPref('prefs'),
      }),
      { wrapper },
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(result.current.wl.items).toEqual([]);
    expect(result.current.sharedPrefs[0].panelWidths).toEqual({ sidebar: 260 });
    expect(result.current.formulas[0].items.map((f) => f.name)).toEqual(['Gap']);
    expect(result.current.countryPrefs[0].screenerColumns).not.toContain('delivery_pct');

    act(() => {
      result.current.wl.add('stock', 'AAPL');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });

    expect(store.stored('us:watchlist')).toEqual({ items: [{ kind: 'stock', id: 'AAPL' }] });
    expect(store.stored('watchlist')).toEqual({ items: [{ kind: 'stock', id: 'TCS' }] });

    navigate('/stocks/TCS');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.wl.items).toEqual([{ kind: 'stock', id: 'TCS' }]);
    expect(result.current.sharedPrefs[0].panelWidths).toEqual({ sidebar: 260 });
    expect(result.current.formulas[0].items.map((f) => f.name)).toEqual(['Gap']);
    store.controller.dispose();
  });

  it('useRecordRecent writes us:prefs.recent on US without touching India prefs', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const store = createMemoryStore();
    store.seed('prefs', { ...DEFAULTS.prefs, recent: [{ kind: 'stock', id: 'INFY' }] });

    const { wrapper } = makeWrapper(store.controller, '/us/stocks/AAPL');
    renderHook(() => useRecordRecent('stock', 'AAPL'), { wrapper });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });

    expect(store.stored('us:prefs')).toEqual({
      screenerColumns: defaultFor('us:prefs').screenerColumns,
      recent: [{ kind: 'stock', id: 'AAPL' }],
    });
    expect((store.stored('prefs') as { recent: unknown[] }).recent).toEqual([{ kind: 'stock', id: 'INFY' }]);
    store.controller.dispose();
  });

  it('saves an unsaved India watchlist change to India after switching, including across a 409 conflict', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const server = createFakeStateServer();
    server.seed('watchlist', { items: [{ kind: 'stock', id: 'INFY' }] }, 1);
    const controller = createPrefsController(createServerStore(API, server.fetchFn));
    const { wrapper, navigate } = makeWrapper(controller, '/');
    const { result } = renderHook(() => useWatchlist(), { wrapper });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    act(() => {
      result.current.add('stock', 'TCS');
    });
    // Another tab updates India watchlist before our PUT lands -> 409 after we switch to US.
    server.saveElsewhere('watchlist', { items: [{ kind: 'stock', id: 'INFY' }, { kind: 'stock', id: 'HDFCBANK' }] });
    navigate('/us');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });

    expect(server.stored('watchlist').value).toEqual({
      items: [
        { kind: 'stock', id: 'INFY' },
        { kind: 'stock', id: 'HDFCBANK' },
        { kind: 'stock', id: 'TCS' },
      ],
    });
    expect(server.stored('us:watchlist').value).toBeNull();

    // Reverse: unsaved US change saves to us:watchlist after switching to India.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    act(() => {
      result.current.add('stock', 'NVDA');
    });
    navigate('/');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(server.stored('us:watchlist').value).toEqual({ items: [{ kind: 'stock', id: 'NVDA' }] });
    expect((server.stored('watchlist').value as WatchlistState).items.map((i) => i.id)).toEqual([
      'INFY',
      'HDFCBANK',
      'TCS',
    ]);
    controller.dispose();
  });
});

describe('trap 5: SaveNotice copy for US keys', () => {
  it('shows exact US sentences and leaves India sentences unchanged', async () => {
    const controller = createPrefsController(
      {
        get: async () => ({ value: null, version: 0 }),
        put: async () => {
          throw new UnavailableError();
        },
      },
      0,
    );
    render(
      <Harness controller={controller}>
        <SaveNotice />
      </Harness>,
    );

    const keys: StateKey[] = ['us:watchlist', 'us:layouts', 'us:prefs', 'us:drawings:AAPL', 'watchlist', 'layouts', 'prefs', 'drawings:TCS'];
    await act(async () => {
      controller.update('us:watchlist', (p) => ({ ...p }));
      controller.update('us:layouts', (p) => ({ ...p }));
      controller.update('us:prefs', (p) => ({ ...p }));
      controller.update('us:drawings:AAPL', (p) => ({ ...p }));
      controller.update('watchlist', (p) => ({ ...p }));
      controller.update('layouts', (p) => ({ ...p }));
      controller.update('prefs', (p) => ({ ...p }));
      controller.update('drawings:TCS', (p) => ({ ...p }));
      await new Promise((resolve) => setTimeout(resolve, 25));
    });

    const alert = await screen.findByRole('alert');
    expect(keys).toHaveLength(8);
    expect(alert).toHaveTextContent("Your US watchlist wasn't saved.");
    expect(alert).toHaveTextContent("Your US chart layouts weren't saved.");
    expect(alert).toHaveTextContent("Your US settings weren't saved.");
    expect(alert).toHaveTextContent("Your drawings on AAPL (US) weren't saved.");
    expect(alert).toHaveTextContent("Your watchlist wasn't saved.");
    expect(alert).toHaveTextContent("Your chart layouts weren't saved.");
    expect(alert).toHaveTextContent("Your settings weren't saved.");
    expect(alert).toHaveTextContent("Your drawings on TCS weren't saved.");
    controller.dispose();
  });
});

describe('trap 6 & 7: 403 on us: keys and losing/regaining US access', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('maps 403 on us: keys to UsAccessDeniedError and preserves UnavailableError for India keys', async () => {
    const server = createFakeStateServer();
    server.respondWith(() => new Response(JSON.stringify({ detail: US_ACCESS_DENIED_MESSAGE }), { status: 403 }));
    const store = createServerStore(API, server.fetchFn);

    await expect(store.get('us:watchlist')).rejects.toBeInstanceOf(UsAccessDeniedError);
    await expect(store.put('us:watchlist', { items: [] }, 0)).rejects.toBeInstanceOf(UsAccessDeniedError);
    await expect(store.get('watchlist')).rejects.toBeInstanceOf(UnavailableError);
    await expect(store.put('watchlist', { items: [] }, 0)).rejects.toBeInstanceOf(UnavailableError);
  });

  it('forgets all us: entries when access is lost, leaves India untouched, and reloads fresh when regained', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const server = createFakeStateServer();
    let meUsAccess = true;
    const meSpy = vi.spyOn(dataSource, 'me').mockImplementation(async () => ({
      username: 'alex',
      role: 'admin',
      predictions: true,
      us_access: meUsAccess,
    }));
    const client = createTestClient();
    client.setQueryData(['me'], { username: 'alex', role: 'admin', predictions: true, us_access: true });
    const storage = createMemoryStorage();

    server.seed('us:watchlist', { items: [{ kind: 'stock', id: 'AAPL' }] }, 1);
    server.seed('watchlist', { items: [{ kind: 'stock', id: 'TCS' }] }, 1);

    const wrapper = makeProviderWrapper({ client, server, storage, initialPath: '/us' });
    const { result } = renderHook(
      () => ({
        usWl: usePref('us:watchlist'),
        inWl: usePref('watchlist'),
      }),
      { wrapper },
    );

    // Wait for migration + initial reads.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(result.current.usWl[0]).toEqual({ items: [{ kind: 'stock', id: 'AAPL' }] });
    expect(result.current.inWl[0]).toEqual({ items: [{ kind: 'stock', id: 'TCS' }] });
    meSpy.mockClear();

    // Queue an India save AND a US save; US gets 403 -> /api/me says us_access: false.
    meUsAccess = false;
    server.respondWith((req) => {
      if (req.method === 'PUT' && req.key === 'us:watchlist') {
        return new Response(JSON.stringify({ detail: US_ACCESS_DENIED_MESSAGE }), { status: 403 });
      }
      return undefined;
    });
    act(() => {
      result.current.inWl[1]((prev) => ({ items: [...prev.items, { kind: 'stock', id: 'INFY' }] }));
      result.current.usWl[1](() => ({ items: [{ kind: 'stock', id: 'MSFT' }] }));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });

    expect(meSpy).toHaveBeenCalledTimes(1);
    // India's save succeeded and was untouched.
    expect(server.stored('watchlist').value).toEqual({
      items: [
        { kind: 'stock', id: 'TCS' },
        { kind: 'stock', id: 'INFY' },
      ],
    });
    // Flush on pagehide must send NOTHING for us:.
    const putsBeforeHide = server.puts().filter((r) => r.key.startsWith('us:')).length;
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('pagehide'));
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(server.puts().filter((r) => r.key.startsWith('us:'))).toHaveLength(putsBeforeHide);

    // Regaining access reads afresh from the server.
    server.respondWith(null);
    server.saveElsewhere('us:watchlist', { items: [{ kind: 'stock', id: 'NVDA' }] });
    meUsAccess = true;
    await act(async () => {
      client.setQueryData(['me'], { username: 'alex', role: 'admin', predictions: true, us_access: true });
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(result.current.usWl[0]).toEqual({ items: [{ kind: 'stock', id: 'NVDA' }] });
    meSpy.mockRestore();
  });

  it('keeps the pending US change for retry when 403 occurs but /api/me still grants access', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const server = createFakeStateServer();
    const client = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
          queryFn: async () => ({ username: 'alex', role: 'admin', predictions: true, us_access: true }),
        },
      },
    });
    client.setQueryData(['me'], { username: 'alex', role: 'admin', predictions: true, us_access: true });
    const storage = createMemoryStorage();
    const controller = createPrefsController(createServerStore(API, server.fetchFn), 0, {
      onUsAccessDenied: () => reportUsAccessDenied(client),
    });

    render(
      <QueryClientProvider client={client}>
        <PrefsContext.Provider value={controller}>
          <MemoryRouter initialEntries={['/us']}>
            <CountryProvider>
              <SaveNotice />
            </CountryProvider>
          </MemoryRouter>
        </PrefsContext.Provider>
      </QueryClientProvider>,
    );

    server.respondWith((req) => {
      if (req.method === 'PUT' && req.key === 'us:watchlist') {
        return new Response(JSON.stringify({ detail: US_ACCESS_DENIED_MESSAGE }), { status: 403 });
      }
      return undefined;
    });

    act(() => {
      controller.update('us:watchlist', () => ({ items: [{ kind: 'stock', id: 'AAPL' }] }));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20);
    });

    expect(controller.failures()).toEqual([{ key: 'us:watchlist', kind: 'unavailable' }]);
    expect(screen.getByRole('alert')).toHaveTextContent("Your US watchlist wasn't saved.");
    expect(storage.length).toBe(0);
    controller.dispose();
  });

  it('refetches /api/me only once when multiple us: keys fail with 403 together', async () => {
    let meCalls = 0;
    const client = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
          queryFn: async () => {
            meCalls += 1;
            return { username: 'alex', role: 'admin', predictions: true, us_access: false };
          },
        },
      },
    });
    client.setQueryData(['me'], { username: 'alex', role: 'admin', predictions: true, us_access: true });
    const controller = createPrefsController(
      {
        get: async () => {
          throw new UsAccessDeniedError();
        },
        put: async () => {
          throw new ConflictError(null, 0);
        },
      },
      0,
      { onUsAccessDenied: () => reportUsAccessDenied(client) },
    );

    controller.subscribe('us:watchlist', () => undefined);
    controller.subscribe('us:layouts', () => undefined);
    controller.subscribe('us:prefs', () => undefined);
    await waitFor(() => expect(meCalls).toBe(1));
    controller.dispose();
  });
});

describe('trap 8: no us: requests or migration without us_access', () => {
  it('listLocalMigrationKeys excludes us: keys unless includeUs is true and never lists us:formulas', () => {
    const storage = createMemoryStorage();
    storage.setItem('finaimine:alex:drawings:TCS', JSON.stringify({ schema: 1, version: 1, value: { overlays: [] } }));
    storage.setItem('finaimine:alex:us:drawings:AAPL', JSON.stringify({ schema: 1, version: 1, value: { overlays: [] } }));
    storage.setItem('finaimine:alex:us:watchlist', JSON.stringify({ schema: 1, version: 1, value: { items: [] } }));
    storage.setItem('finaimine:alex:us:formulas', JSON.stringify({ schema: 1, version: 1, value: { items: [] } }));

    const inOnly = listLocalMigrationKeys('alex', storage);
    expect(inOnly).toContain('drawings:TCS');
    expect(inOnly.some((k) => k.startsWith('us:'))).toBe(false);

    const withUs = listLocalMigrationKeys('alex', storage, true);
    expect(withUs).toContain('drawings:TCS');
    expect(withUs).toContain('us:watchlist');
    expect(withUs).toContain('us:layouts');
    expect(withUs).toContain('us:prefs');
    expect(withUs).toContain('us:drawings:AAPL');
    expect(withUs).not.toContain('us:formulas' as StateKey);
  });

  it('does not send or delete local us: keys without us_access, and migrates them before first read when access arrives', async () => {
    const storage = createMemoryStorage();
    storage.setItem(
      'finaimine:alex:us:watchlist',
      JSON.stringify({ schema: 1, version: 1, value: { items: [{ kind: 'stock', id: 'AAPL' }] } }),
    );
    const server = createFakeStateServer();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(['me'], { username: 'alex', role: 'viewer', predictions: false, us_access: false });

    const wrapper = makeProviderWrapper({ client, server, storage });
    const { result } = renderHook(() => usePref('us:watchlist'), { wrapper });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
    });

    expect(server.requests.filter((r) => r.key.startsWith('us:'))).toHaveLength(0);
    expect(storage.getItem('finaimine:alex:us:watchlist')).not.toBeNull();

    // Access arrives mid-session: local us:watchlist must be migrated BEFORE the first read of us:watchlist.
    await act(async () => {
      client.setQueryData(['me'], { username: 'alex', role: 'admin', predictions: true, us_access: true });
    });
    await waitFor(() => expect(result.current[0]).toEqual({ items: [{ kind: 'stock', id: 'AAPL' }] }));

    const usReqs = server.requests.filter((r) => r.key === 'us:watchlist').map((r) => r.method);
    expect(usReqs[0]).toBe('GET');
    expect(usReqs[1]).toBe('PUT');
    expect(storage.getItem('finaimine:alex:us:watchlist')).toBeNull();
  });

  it('reads the saved settings again for a new account that carries the same name', async () => {
    const server = createFakeStateServer();
    server.seed('watchlist', { items: [{ kind: 'stock', id: 'TCS' }] });
    const client = createTestClient();
    client.setQueryData(['me'], { username: 'alice', account_id: 'acc-1', role: 'reader', predictions: true });
    const { result } = renderHook(() => useWatchlist(), {
      wrapper: makeProviderWrapper({ client, server, storage: createMemoryStorage() }),
    });
    await waitFor(() => expect(result.current.items).toHaveLength(1));

    server.seed('watchlist', { items: [] });
    act(() => {
      client.setQueryData(['me'], { username: 'alice', account_id: 'acc-2', role: 'reader', predictions: true });
    });
    await waitFor(() => expect(result.current.items).toHaveLength(0));
  });

  it('keeps a US change made while US saving is still starting, and saves it once it has', async () => {
    const storage = createMemoryStorage();
    // A local value makes the start slower: it has to reach the server before anything is read.
    storage.setItem(
      'finaimine:alex:us:watchlist',
      JSON.stringify({ schema: 1, version: 1, value: { items: [{ kind: 'stock', id: 'MSFT' }] } }),
    );
    const server = createFakeStateServer();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(['me'], { username: 'alex', role: 'admin', predictions: true, us_access: true });

    const wrapper = makeProviderWrapper({ client, server, storage, initialPath: '/us/stocks/AAPL' });
    const { result } = renderHook(
      () => {
        useRecordRecent('stock', 'AAPL');
        return useCountryPref('prefs');
      },
      { wrapper },
    );

    await waitFor(() => expect(server.requests.some((r) => r.key === 'us:prefs' && r.method === 'PUT')).toBe(true), {
      timeout: 2000,
    });
    expect(result.current[0].recent).toEqual([{ kind: 'stock', id: 'AAPL' }]);
    expect(server.requests.filter((r) => r.key === 'us:prefs').map((r) => r.method)).toEqual(['GET', 'PUT']);
  });

  it('migrateLocalToServer skips remaining us: keys on UsAccessDeniedError and preserves local US data', async () => {
    const storage = createMemoryStorage();
    storage.setItem('finaimine:alex:watchlist', JSON.stringify({ schema: 1, version: 1, value: { items: [{ kind: 'stock', id: 'TCS' }] } }));
    storage.setItem('finaimine:alex:us:watchlist', JSON.stringify({ schema: 1, version: 1, value: { items: [{ kind: 'stock', id: 'AAPL' }] } }));
    storage.setItem('finaimine:alex:us:prefs', JSON.stringify({ schema: 1, version: 1, value: { screenerColumns: ['symbol'], recent: [] } }));
    const server = createFakeStateServer();
    server.respondWith((req) => {
      if (req.key.startsWith('us:')) {
        return new Response(JSON.stringify({ detail: US_ACCESS_DENIED_MESSAGE }), { status: 403 });
      }
      return undefined;
    });

    await migrateLocalToServer(
      createLocalStore('alex', storage),
      createServerStore(API, server.fetchFn),
      ['us:watchlist', 'us:prefs', 'watchlist'],
    );

    expect(server.requests.filter((r) => r.key === 'us:prefs')).toHaveLength(0);
    expect(storage.getItem('finaimine:alex:us:watchlist')).not.toBeNull();
    expect(storage.getItem('finaimine:alex:us:prefs')).not.toBeNull();
    expect(server.stored('watchlist').value).toEqual({ items: [{ kind: 'stock', id: 'TCS' }] });
    expect(storage.getItem('finaimine:alex:watchlist')).toBeNull();
  });
});

describe('trap 10: US watchlist ignores and refuses fund items', () => {
  it('filters fund items out of US watchlist and refuses adding one', async () => {
    const store = createMemoryStore();
    store.seed('us:watchlist', {
      items: [
        { kind: 'fund', id: '120503' },
        { kind: 'stock', id: 'AAPL' },
      ],
    });
    const { wrapper } = makeWrapper(store.controller, '/us');
    const { result } = renderHook(() => useWatchlist(), { wrapper });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
    });

    expect(result.current.items).toEqual([{ kind: 'stock', id: 'AAPL' }]);
    expect(result.current.has('fund', '120503')).toBe(false);
    expect(result.current.has('stock', 'AAPL')).toBe(true);

    let added = true;
    act(() => {
      added = result.current.add('fund', '120503');
    });
    expect(added).toBe(false);
    expect(store.puts).toHaveLength(0);
    store.controller.dispose();
  });
});

describe('trap 11: column chooser hides delivery_pct on US only', () => {
  it('filters delivery_pct from column helpers when showDelivery is false', () => {
    expect(choosableColumnIds(true, false)).not.toContain('delivery_pct');
    expect(choosableColumnIds(true, true)).toContain('delivery_pct');
    expect(visibleColumnIds(['symbol', 'delivery_pct', 'close'], true, false)).toEqual(['symbol', 'close']);
    expect(visibleColumnIds(['symbol', 'delivery_pct', 'close'], true, true)).toEqual(['symbol', 'close', 'delivery_pct']);
  });

  it('does not offer Delivery % on /us/stocks and keeps it on /stocks', async () => {
    const user = userEvent.setup();
    const store = createMemoryStore();
    const usView = render(
      <Harness path="/us/stocks" controller={store.controller}>
        <Routes>
          <Route path="/us/stocks" element={<ColumnChooser chosen={['symbol', 'close']} phone={false} showModel />} />
          <Route path="/stocks" element={<ColumnChooser chosen={['symbol', 'close', 'delivery_pct']} phone={false} showModel />} />
        </Routes>
      </Harness>,
    );
    await user.click(screen.getByRole('button', { name: 'Columns' }));
    expect(screen.queryByRole('menuitemcheckbox', { name: 'Delivery %' })).toBeNull();
    await user.keyboard('{Escape}');
    usView.unmount();
    store.controller.dispose();

    const inStore = createMemoryStore();
    render(
      <Harness path="/stocks" controller={inStore.controller}>
        <ColumnChooser chosen={['symbol', 'close', 'delivery_pct']} phone={false} showModel />
      </Harness>,
    );
    await user.click(screen.getByRole('button', { name: 'Columns' }));
    expect(screen.getByRole('menuitemcheckbox', { name: 'Delivery %' })).toBeInTheDocument();
    inStore.controller.dispose();
  });
});

describe('account-owned US saves', () => {
  afterEach(() => { vi.restoreAllMocks(); });
  const owner = { username: 'alex', account_id: 'one', role: 'writer', predictions: true, us_access: true } as const;
  const apple: WatchlistState = { items: [{ kind: 'stock', id: 'AAPL' }] };
  const key = 'us:watchlist';

  it('R4 pauses writes during a sibling switch and after expiry, and sends both owner headers', async () => {
    const client = createTestClient();
    client.setQueryData(['me'], owner);
    const server = createFakeStateServer();
    const Wrapper = makeProviderWrapper({ client, server, storage: createMemoryStorage() });
    const me = vi.spyOn(dataSource, 'me').mockResolvedValue(owner);
    const { result } = renderHook(() => usePref(key), {
      wrapper: ({ children }) => <Wrapper><AuthGate>{children}</AuthGate></Wrapper>,
    });
    await waitFor(() => expect(result.current?.[2]).toBe('ready'));
    const announce = (kind: string) => window.dispatchEvent(new StorageEvent('storage', { key: UI_AUTH_EVENT_KEY, newValue: kind + ':1' }));
    act(() => { result.current[1](() => apple); announce('pending'); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 550)); });
    expect.soft(server.puts()).toHaveLength(0);
    await act(async () => { announce('changed'); });
    await waitFor(() => expect(server.puts()).toHaveLength(1));
    for (const req of server.requests) {
      expect.soft(new Headers(req.init.headers).get('X-FinAiMine-Expected-User')).toBe('alex');
      expect.soft(new Headers(req.init.headers).get('X-FinAiMine-Expected-Account')).toBe('one');
    }
    act(() => result.current[1](() => ({ items: [] })));
    me.mockRejectedValue(new AuthError());
    await act(async () => { await client.refetchQueries({ queryKey: ['me'] }); });
    await act(async () => { window.dispatchEvent(new Event('pagehide')); });
    expect(server.puts()).toHaveLength(1);
  });

  it('R12 retries a refused migration on access regrant', async () => {
    const client = createTestClient();
    client.setQueryData(['me'], owner);
    const storage = createMemoryStorage();
    await createLocalStore('alex', storage).put(key, apple, 0);
    const server = createFakeStateServer();
    server.respondWith(() => new Response('{}', { status: 403 }));
    vi.spyOn(dataSource, 'me').mockResolvedValue(owner);
    const { result } = renderHook(() => usePref(key), { wrapper: makeProviderWrapper({ client, server, storage }) });
    await waitFor(() => expect(server.gets().length).toBeGreaterThan(0));
    act(() => { client.setQueryData(['me'], { ...owner, us_access: false }); });
    await waitFor(() => expect(result.current[2]).toBe('loading'));
    server.respondWith(null);
    act(() => { client.setQueryData(['me'], owner); });
    await waitFor(() => expect(result.current[0]).toEqual(apple));
    expect(server.stored(key).value).toEqual(apple);
    for (const req of server.requests) {
      expect(new Headers(req.init.headers).get('X-FinAiMine-Expected-Account')).toBe('one');
    }
  });

  it('R13 waits for startup and flushes immediately when migration finishes in time', async () => {
    const storage = createMemoryStorage();
    const server = createFakeStateServer();
    const client = createTestClient();
    client.setQueryData(['me'], owner);
    await createLocalStore('alex', storage).put('us:prefs', defaultFor('us:prefs'), 0);
    let release!: () => void;
    server.fetchFn.mockImplementationOnce(() => new Promise((resolve) => {
      release = () => resolve(new Response(JSON.stringify({ value: null, version: 0 })));
    }));
    const wrapper = makeProviderWrapper({ client, server, storage });
    const { result } = renderHook(() => ({ pref: usePref(key), flush: usePrefsFlush() }), { wrapper });
    await waitFor(() => expect(server.fetchFn).toHaveBeenCalled());
    const finished = vi.fn();
    await act(async () => {
      result.current.pref[1](() => apple);
      void result.current.flush().then(finished);
    });
    expect(finished).not.toHaveBeenCalled();
    await act(async () => { release(); });
    await waitFor(() => expect(finished).toHaveBeenCalledOnce());
    expect(server.stored(key).value).toEqual(apple);
    expect(server.puts().find((request) => request.key === key)?.init.keepalive).toBe(true);
    expect(storage.length).toBe(0);
  });

  it('R13 recovers an edit flushed during startup only for its permanent owner', async () => {
    const storage = createMemoryStorage();
    const server = createFakeStateServer();
    const client = createTestClient();
    client.setQueryData(['me'], owner);
    await createLocalStore('alex', storage).put('us:prefs', defaultFor('us:prefs'), 0);
    server.fetchFn.mockImplementationOnce(() => new Promise(() => undefined));
    const wrapper = makeProviderWrapper({ client, server, storage });
    const first = renderHook(() => ({ pref: usePref(key), flush: usePrefsFlush() }), { wrapper });
    await waitFor(() => expect(server.fetchFn).toHaveBeenCalled());
    act(() => { first.result.current.pref[1](() => apple); void first.result.current.flush(); });
    first.unmount();
    client.setQueryData(['me'], { ...owner, role: 'reader', us_access: false });
    const reader = renderHook(() => usePref('watchlist'), { wrapper });
    await waitFor(() => expect(reader.result.current[2]).toBe('ready'));
    expect(server.stored(key).value).toBeNull();
    reader.unmount();
    client.setQueryData(['me'], { ...owner, account_id: 'two' });
    const second = renderHook(() => usePref(key), { wrapper });
    await waitFor(() => expect(second.result.current[2]).toBe('ready'));
    expect(server.stored(key).value).toBeNull();
    second.unmount();
    client.setQueryData(['me'], owner);
    const microsoft = { kind: 'stock', id: 'MSFT' };
    server.seed(key, { items: [microsoft] });
    renderHook(() => usePref('watchlist'), { wrapper });
    await waitFor(() => expect(server.stored(key).value).toEqual({ items: [microsoft, ...apple.items] }), { timeout: 2000 });
    expect(storage.length).toBe(0);
  });
});
