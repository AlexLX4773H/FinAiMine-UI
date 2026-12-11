import type { Options } from 'klinecharts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../styles/tokens.css';
import type { Bar } from './bars';
import { CATALOG } from './indicators/catalog';
import { buildRows, createKlineEngine } from './kline';
import type { IndicatorConfig } from '../../lib/prefs/schema';
import type { IndicatorReadouts, PaneBox } from './engine';

// The library draws on a canvas, which jsdom has not got: the calls the adapter makes are what is checked here.
const library = vi.hoisted(() => ({
  options: undefined as Options | undefined,
  actions: new Map<string, (data?: unknown) => void>(),
  dom: undefined as HTMLElement | undefined,
  width: 800,
  /** The bar the pointer is over. */
  dataIndex: 1,
  setBarSpace: vi.fn(),
  createIndicator: vi.fn(),
  overrideIndicator: vi.fn(),
  removeIndicator: vi.fn(),
  resetData: vi.fn(),
  setPaneOptions: vi.fn(),
  /** What `getIndicators` answers with. */
  indicators: [] as Array<{ id: string; paneId: string; figures: unknown[]; result: unknown[] }>,
  /** Where each pane is, for `getSize(id, 'root')`. */
  panes: {} as Record<string, { top: number; height: number }>,
}));

vi.mock('klinecharts', () => {
  const overrides: Record<string, unknown> = {
    getDom: () => library.dom,
    subscribeAction: (type: string, cb: (data?: unknown) => void) => library.actions.set(type, cb),
    convertFromPixel: () => [{ dataIndex: library.dataIndex }],
    getSize: (paneId?: string, position?: string) => {
      const pane = position === 'root' && paneId ? library.panes[paneId] : undefined;
      return { width: library.width, height: pane?.height ?? 400, left: 0, right: library.width, top: pane?.top ?? 0, bottom: 400 };
    },
    createIndicator: (...args: unknown[]) => library.createIndicator(...args),
    overrideIndicator: (...args: unknown[]) => library.overrideIndicator(...args),
    removeIndicator: (...args: unknown[]) => library.removeIndicator(...args),
    resetData: () => library.resetData(),
    setPaneOptions: (...args: unknown[]) => library.setPaneOptions(...args),
    getIndicators: (filter?: { id?: string }) => library.indicators.filter((i) => filter?.id === undefined || i.id === filter.id),
    setBarSpace: (space: number) => library.setBarSpace(space),
    // The real library reports a zoom and a scroll as they happen, including the ones the adapter asks for itself.
    zoomAtCoordinate: () => library.actions.get('onZoom')?.({ scale: 1.1 }),
    scrollByDistance: () => library.actions.get('onScroll')?.({ distance: 30 }),
    scrollToRealTime: () => library.actions.get('onScroll')?.({ distance: 8 }),
    getVisibleRange: () => ({ from: 0, to: 3, realFrom: 0, realTo: 3 }),
    getBarSpace: () => ({ bar: 8, halfBar: 4, gapBar: 6, halfGapBar: 3 }),
  };
  const chart = new Proxy(overrides, {
    get: (target, key: string) => (key in target ? target[key] : vi.fn()),
  });
  return {
    init: (_el: HTMLElement, options?: Options) => {
      library.options = options;
      return chart;
    },
    dispose: vi.fn(),
    registerIndicator: vi.fn(),
  };
});

function bar(date: string, over: Partial<Bar> = {}): Bar {
  return {
    date,
    open: 100,
    high: 110,
    low: 90,
    close: 105,
    volume: 1000,
    delivery_pct: 50,
    delivery_spike: false,
    avg_sentiment: null,
    news_count: null,
    ...over,
  };
}

const NOTHING = { open: null, high: null, low: null, close: null, volume: null, delivery_pct: null };
const ts = (date: string) => Date.parse(`${date}T00:00:00Z`);

describe('buildRows', () => {
  it('turns dates into UTC midnights and keeps what a drawable bar has', () => {
    const [row] = buildRows([bar('2026-12-09', { volume: 12 })]);
    expect(row).toMatchObject({
      timestamp: ts('2026-12-09'),
      open: 100,
      high: 110,
      low: 90,
      close: 105,
      volume: 12,
      gap: false,
      closeValue: 105,
      closeTimestamp: ts('2026-12-09'),
    });
  });

  it('holds a bar with no figures at the last real close and flags it', () => {
    const rows = buildRows([bar('2026-12-07', { close: 103 }), bar('2026-12-08', NOTHING), bar('2026-12-09', { close: 108 })]);
    expect(rows[1]).toMatchObject({
      gap: true,
      open: 103,
      high: 103,
      low: 103,
      close: 103,
      closeValue: null,
      closeTimestamp: ts('2026-12-07'),
    });
    expect(rows[2]).toMatchObject({ gap: false, close: 108, closeTimestamp: ts('2026-12-09') });
  });

  it('holds a leading gap at the first real close', () => {
    const rows = buildRows([bar('2026-12-07', NOTHING), bar('2026-12-08', NOTHING), bar('2026-12-09', { close: 108 })]);
    expect(rows.map((r) => [r.gap, r.close, r.closeTimestamp])).toEqual([
      [true, 108, ts('2026-12-09')],
      [true, 108, ts('2026-12-09')],
      [false, 108, ts('2026-12-09')],
    ]);
  });

  it('treats a bar with only its close missing as a gap, and keeps the close as null for the line', () => {
    const rows = buildRows([bar('2026-12-07', { close: 103 }), bar('2026-12-08', { close: null })]);
    expect(rows[1]).toMatchObject({ gap: true, close: 103, open: 103, closeValue: null });
  });

  it('keeps a bar with a close and no open, high or low as a gap too', () => {
    const rows = buildRows([bar('2026-12-07', { close: 103 }), bar('2026-12-08', { open: null, close: 120 })]);
    expect(rows[1]).toMatchObject({ gap: true, close: 103, closeValue: 120 });
  });

  it('has nothing to show when no bar can be drawn', () => {
    expect(buildRows([bar('2026-12-07', NOTHING), bar('2026-12-08', NOTHING)])).toEqual([]);
    expect(buildRows([])).toEqual([]);
  });
});

describe('buildRows figures for the indicators', () => {
  it('carries the figures the indicators read, and the real volume next to the one the library gets', () => {
    const rows = buildRows([
      bar('2026-12-08', { volume: null, delivery_spike: true, avg_sentiment: 0.4, news_count: 3, nifty: 24_100 }),
      bar('2026-12-09'),
    ]);
    expect(rows[0]).toMatchObject({
      volume: 0,
      volumeValue: null,
      delivery_pct: 50,
      delivery_spike: true,
      avg_sentiment: 0.4,
      news_count: 3,
      nifty: 24_100,
    });
    expect(rows[1]).toMatchObject({ volume: 1000, volumeValue: 1000, nifty: null });
  });
});

describe('createKlineEngine', () => {
  beforeEach(() => {
    library.options = undefined;
    library.actions.clear();
    library.dom = document.createElement('div');
    library.width = 800;
    library.setBarSpace.mockClear();
  });

  it("turns the library's own hotkeys off: they listen on the whole page", () => {
    createKlineEngine(document.createElement('div'));
    expect(library.options?.hotkey).toEqual({ enabled: false });
  });

  it('dates the last-price chip by the close it shows, even when the last bar has none', () => {
    createKlineEngine(document.createElement('div'));
    const rows = buildRows([bar('2026-12-08', { close: 103 }), bar('2026-12-09', NOTHING)]);
    const text = library.options?.formatter?.formatExtendText;
    expect(text?.({ type: 'last_price', data: rows[1], index: 0 })).toBe('8 Dec');
    expect(text?.({ type: 'last_price', data: rows[0], index: 0 })).toBe('8 Dec');
  });

  it('takes the crosshair away when the bars change', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars([bar('2026-12-07'), bar('2026-12-08'), bar('2026-12-09')]);
    const seen: Array<string | null> = [];
    engine.onCrosshair((p) => seen.push(p?.date ?? null));
    library.actions.get('onCrosshairChange')?.({ x: 10, y: 10, paneId: 'candle_pane' });
    expect(seen).toEqual(['2026-12-08']);
    engine.setBars([bar('2026-12-07')]);
    expect(seen).toEqual(['2026-12-08', null]);
  });

  it('reports a cleared crosshair once, not again until it has moved', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars([bar('2026-12-07'), bar('2026-12-08')]);
    const seen: Array<string | null> = [];
    engine.onCrosshair((p) => seen.push(p?.date ?? null));
    engine.clearCrosshair();
    engine.clearCrosshair();
    expect(seen).toEqual([]);
    library.actions.get('onCrosshairChange')?.({ x: 10, y: 10, paneId: 'candle_pane' });
    engine.clearCrosshair();
    engine.clearCrosshair();
    expect(seen).toEqual(['2026-12-08', null]);
  });
});

describe('createKlineEngine resize', () => {
  const week = Array.from({ length: 30 }, (_, i) => bar(`2026-11-${String(i + 1).padStart(2, '0')}`));
  // The space is the plot width less the right gap, shared by the bars and one slot of slack, capped at 48.
  // The library lays out in a microtask, and the refit waits for it.
  const settled = () => Promise.resolve().then(() => Promise.resolve());
  const spaceFor = (width: number) => Math.min(48, Math.floor((width - 8) / 31));

  beforeEach(() => {
    library.options = undefined;
    library.actions.clear();
    library.dom = document.createElement('div');
    library.width = 800;
    library.setBarSpace.mockClear();
  });

  it('fits the range to the width when the bars are set', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(week);
    expect(library.setBarSpace).toHaveBeenLastCalledWith(spaceFor(800));
  });

  it('refits to the new width when the chart is resized while it is still fitted', async () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(week);
    library.width = 1400;
    engine.resize();
    await settled();
    expect(library.setBarSpace).toHaveBeenLastCalledWith(spaceFor(1400));
    library.width = 500;
    engine.resize();
    await settled();
    expect(library.setBarSpace).toHaveBeenLastCalledWith(spaceFor(500));
  });

  it("is not taken out of the fitted view by its own fit's scroll", async () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(week);
    engine.resize();
    await settled();
    library.setBarSpace.mockClear();
    library.width = 1000;
    engine.resize();
    await settled();
    expect(library.setBarSpace).toHaveBeenCalledOnce();
  });

  it('keeps the view the user zoomed to', async () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(week);
    engine.zoom(2);
    library.setBarSpace.mockClear();
    library.width = 1400;
    engine.resize();
    await settled();
    expect(library.setBarSpace).not.toHaveBeenCalled();
  });

  it('keeps the view the user scrolled to, by the chart itself or by the crosshair keys', async () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(week);
    library.actions.get('onScroll')?.({ distance: 40 }); // a drag or the wheel
    library.setBarSpace.mockClear();
    library.width = 1400;
    engine.resize();
    await settled();
    expect(library.setBarSpace).not.toHaveBeenCalled();
  });

  it('fits again once new bars are set, after a zoom', async () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(week);
    engine.zoom(2);
    engine.setBars(week);
    library.setBarSpace.mockClear();
    library.width = 1400;
    engine.resize();
    await settled();
    expect(library.setBarSpace).toHaveBeenLastCalledWith(spaceFor(1400));
  });

  it('does nothing about the fit when the chart has no size yet, or no bars', async () => {
    const engine = createKlineEngine(document.createElement('div'));
    library.width = 1400;
    engine.resize();
    await settled();
    expect(library.setBarSpace).not.toHaveBeenCalled();
  });

  it('does not refit a chart that was destroyed while the layout was pending', async () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(week);
    library.setBarSpace.mockClear();
    engine.resize();
    engine.destroy();
    await settled();
    expect(library.setBarSpace).not.toHaveBeenCalled();
  });
});

/** The last item, or `undefined` for an empty list. */
function last<T>(items: readonly T[]): T | undefined {
  return items[items.length - 1];
}

function config(over: Partial<IndicatorConfig> = {}): IndicatorConfig {
  return { id: 'sma', kind: 'sma', params: [50], color: null, width: 1, visible: true, pane: 'price', ...over };
}

describe('createKlineEngine indicators', () => {
  const days = [bar('2026-12-07'), bar('2026-12-08'), bar('2026-12-09')];
  const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

  beforeEach(() => {
    library.actions.clear();
    library.dom = document.createElement('div');
    library.width = 800;
    library.createIndicator.mockClear();
    library.overrideIndicator.mockClear();
    library.removeIndicator.mockClear();
    library.resetData.mockClear();
    library.setBarSpace.mockClear();
    library.setPaneOptions.mockClear();
    library.indicators = [];
    library.panes = {};
    library.dataIndex = 1;
  });

  it("draws a built-in indicator under the catalog's library name, on the price pane when the catalog says so", () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.addIndicator(config());
    const [created, stacked] = last(library.createIndicator.mock.calls) ?? [];
    expect(created).toMatchObject({ name: 'MA', id: 'sma', calcParams: [50], paneId: 'candle_pane', visible: true });
    expect(stacked).toBe(true);
    engine.addIndicator(config({ id: 'rsi', kind: 'rsi', params: [14], pane: 'own' }));
    const [own, stackedOwn] = last(library.createIndicator.mock.calls) ?? [];
    expect(own).toMatchObject({ name: 'RSI', calcParams: [14] });
    expect(own).not.toHaveProperty('paneId');
    expect(stackedOwn).toBe(false);
  });

  it('paints a FinAiMine indicator through its extend data, not through the library styles', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.addIndicator(config({ id: 'delivery_pct', kind: 'delivery_pct', params: [], pane: 'own', color: '#123456', width: 2 }));
    const [created] = last(library.createIndicator.mock.calls) ?? [];
    expect(created).toMatchObject({ name: 'FINAI_DELIVERY', id: 'delivery_pct', extendData: { color: '#123456', width: 2 } });
    expect(created).not.toHaveProperty('calcParams');
    expect(created).not.toHaveProperty('styles');
    expect((created as { extendData: { gold: string } }).extendData.gold).toMatch(/^#/);
  });

  it('makes the default layout real: the delivery pane and the spike markers are created', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.addIndicator(config({ id: 'delivery_pct', kind: 'delivery_pct', params: [], pane: 'own' }));
    engine.addIndicator(config({ id: 'delivery_spikes', kind: 'delivery_spikes', params: [], pane: 'price' }));
    expect(library.createIndicator.mock.calls.map(([c]) => (c as { name: string }).name)).toEqual(['FINAI_CLOSE', 'FINAI_DELIVERY', 'FINAI_SPIKES']);
  });

  it('ignores a kind it does not know', () => {
    const engine = createKlineEngine(document.createElement('div'));
    library.createIndicator.mockClear();
    library.overrideIndicator.mockClear();
    engine.addIndicator(config({ kind: 'from_the_future' }));
    engine.updateIndicator(config({ kind: 'from_the_future' }));
    expect(library.createIndicator).not.toHaveBeenCalled();
    expect(library.overrideIndicator).not.toHaveBeenCalled();
  });

  it('updates and removes by id, with the new settings', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.addIndicator(config());
    library.overrideIndicator.mockClear();
    engine.updateIndicator(config({ params: [20], visible: false, color: '#abcdef', width: 2 }));
    const [override] = library.overrideIndicator.mock.calls[0];
    expect(override).toMatchObject({ name: 'MA', id: 'sma', calcParams: [20], visible: false });
    expect((override as { styles: { lines: Array<{ color: string; size: number }> } }).styles.lines[0]).toEqual({ color: '#abcdef', size: 2 });
    engine.removeIndicator('sma');
    expect(library.removeIndicator).toHaveBeenCalledWith({ id: 'sma' });
  });

  it('never reloads the data or refits the view when an indicator changes, so the zoom stays', async () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(days);
    engine.zoom(2);
    library.resetData.mockClear();
    library.setBarSpace.mockClear();
    engine.addIndicator(config());
    engine.updateIndicator(config({ params: [20] }));
    engine.removeIndicator('sma');
    engine.setPaneHeight('sma', 120);
    await tick();
    expect(library.resetData).not.toHaveBeenCalled();
    expect(library.setBarSpace).not.toHaveBeenCalled();
  });

  it('every catalog entry has a name the adapter can create, and a FinAiMine one has extend data', () => {
    const engine = createKlineEngine(document.createElement('div'));
    for (const entry of CATALOG) {
      library.createIndicator.mockClear();
      engine.addIndicator({ id: entry.kind, kind: entry.kind, params: entry.defaults, color: null, width: 1, visible: true, pane: entry.pane });
      const [created] = library.createIndicator.mock.calls[0];
      expect(created).toMatchObject({ name: entry.engineName });
      expect('extendData' in (created as object)).toBe(entry.source === 'custom');
    }
  });

  it('sets the height of the pane an indicator owns', () => {
    const engine = createKlineEngine(document.createElement('div'));
    library.indicators = [{ id: 'rsi', paneId: 'indicator_pane_1', figures: [], result: [] }];
    engine.addIndicator(config({ id: 'rsi', kind: 'rsi', params: [14], pane: 'own' }));
    engine.setPaneHeight('rsi', 150);
    expect(library.setPaneOptions).toHaveBeenCalledWith({ id: 'indicator_pane_1', height: 150 });
  });

  it("reports each indicator's figures at the crosshair, and none for a session with no prices", () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars([bar('2026-12-07'), bar('2026-12-08', NOTHING), bar('2026-12-09')]);
    library.indicators = [
      {
        id: 'rsi',
        paneId: 'p1',
        figures: [{ key: 'rsi1', type: 'line' }],
        result: [{ rsi1: 40 }, { rsi1: 41 }, { rsi1: 42.5 }],
      },
      {
        id: 'delivery_spikes',
        paneId: 'candle_pane',
        figures: [{ key: 'spike', type: 'circle' }],
        result: [{ spike: null, delivery: null, average: null }, { spike: null, delivery: null, average: null }, { spike: 90, delivery: 80, average: 50 }],
      },
    ];
    engine.addIndicator(config({ id: 'rsi', kind: 'rsi', params: [14], pane: 'own' }));
    engine.addIndicator(config({ id: 'delivery_spikes', kind: 'delivery_spikes', params: [], pane: 'price' }));
    const seen: IndicatorReadouts[] = [];
    engine.onIndicators((r) => seen.push(r));

    library.dataIndex = 2; // the last session
    (library.actions.get('onCrosshairChange') ?? vi.fn())({ x: 10, y: 10, paneId: 'candle_pane' });
    expect(seen).toHaveLength(1);
    expect(seen[0].rsi).toEqual([{ key: 'rsi1', type: 'line', value: 42.5 }]);
    expect(seen[0].delivery_spikes).toEqual([
      { key: 'spike', type: 'circle', value: 90 },
      { key: 'delivery', type: 'extra', value: 80 },
      { key: 'average', type: 'extra', value: 50 },
    ]);
  });

  it('shows nothing for a session with no prices, where a built-in would be showing a carried value', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars([bar('2026-12-07'), bar('2026-12-08', NOTHING)]);
    library.indicators = [{ id: 'rsi', paneId: 'p1', figures: [{ key: 'rsi1', type: 'line' }], result: [{ rsi1: 40 }, { rsi1: 40 }] }];
    engine.addIndicator(config({ id: 'rsi', kind: 'rsi', params: [14], pane: 'own' }));
    const seen: IndicatorReadouts[] = [];
    engine.onIndicators((r) => seen.push(r));
    library.actions.get('onCrosshairChange')?.({ x: 10, y: 10, paneId: 'candle_pane' });
    // The pointer is over the empty session (index 1): the library's 40 there is the held close's, not the session's.
    expect(last(seen)?.rsi).toEqual([{ key: 'rsi1', type: 'line', value: null }]);
    library.dataIndex = 0;
    library.actions.get('onCrosshairChange')?.({ x: 20, y: 10, paneId: 'candle_pane' });
    expect(last(seen)?.rsi).toEqual([{ key: 'rsi1', type: 'line', value: 40 }]);
  });

  it('reports where the panes are once the library has laid them out, and again only when they move', async () => {
    const engine = createKlineEngine(document.createElement('div'));
    library.indicators = [{ id: 'rsi', paneId: 'p1', figures: [], result: [] }];
    library.panes = { candle_pane: { top: 0, height: 300 }, p1: { top: 301, height: 100 } };
    const seen: PaneBox[][] = [];
    engine.onPanes((p) => seen.push(p));
    engine.addIndicator(config({ id: 'rsi', kind: 'rsi', params: [14], pane: 'own' }));
    engine.addIndicator(config({ id: 'sma' }));
    await tick();
    expect(seen).toEqual([
      [
        { id: 'price', top: 0, height: 300 },
        { id: 'rsi', top: 301, height: 100 },
      ],
    ]);
    engine.resize();
    await tick();
    expect(seen).toHaveLength(1);
    library.panes.p1 = { top: 301, height: 140 };
    engine.resize();
    await tick();
    expect(seen).toHaveLength(2);
    expect(seen[1][1]).toEqual({ id: 'rsi', top: 301, height: 140 });
  });

  it('tells the workspace when the user drags a pane to a new height', () => {
    const engine = createKlineEngine(document.createElement('div'));
    library.indicators = [{ id: 'rsi', paneId: 'p1', figures: [], result: [] }];
    library.panes = { candle_pane: { top: 0, height: 300 }, p1: { top: 301, height: 133.4 } };
    engine.addIndicator(config({ id: 'rsi', kind: 'rsi', params: [14], pane: 'own' }));
    const resized: Array<[string, number]> = [];
    engine.onPaneResize((id, height) => resized.push([id, height]));
    library.actions.get('onPaneDrag')?.({ paneId: 'p1' });
    expect(resized).toEqual([['rsi', 133]]);
  });
});
