import type { Options } from 'klinecharts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../styles/tokens.css';
import type { Bar } from './bars';
import { CATALOG } from './indicators/catalog';
import { buildRows, createKlineEngine, fitLayout } from './kline';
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
  setPeriod: vi.fn(),
  setOffsetRightDistance: vi.fn(),
  /** What the library says is on screen: it runs a little past the left edge. */
  visible: { from: 0, to: 3 },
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
    setPeriod: (period: unknown) => library.setPeriod(period),
    // The real library reports a zoom and a scroll as they happen, including the ones the adapter asks for itself.
    zoomAtCoordinate: () => library.actions.get('onZoom')?.({ scale: 1.1 }),
    scrollByDistance: () => library.actions.get('onScroll')?.({ distance: 30 }),
    scrollToRealTime: () => library.actions.get('onScroll')?.({ distance: 8 }),
    getVisibleRange: () => ({ ...library.visible, realFrom: library.visible.from, realTo: library.visible.to }),
    setOffsetRightDistance: (distance: number) => library.setOffsetRightDistance(distance),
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
    registerOverlay: vi.fn(),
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
      bar('2026-12-08', { volume: null, delivery_spike: true, avg_sentiment: 0.4, news_count: 3 }),
      bar('2026-12-09'),
    ]);
    expect(rows[0]).toMatchObject({
      volume: 0,
      volumeValue: null,
      delivery_pct: 50,
      delivery_spike: true,
      avg_sentiment: 0.4,
      news_count: 3,
    });
    expect(rows[1]).toMatchObject({ volume: 1000, volumeValue: 1000 });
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

  it('tells the library what a bar is, so a time past the last bar is placed by the right step', () => {
    library.setPeriod.mockClear();
    const engine = createKlineEngine(document.createElement('div'));
    expect(library.setPeriod).toHaveBeenLastCalledWith({ type: 'day', span: 1 });
    library.setPeriod.mockClear();
    engine.setBarSize('D');
    expect(library.setPeriod).not.toHaveBeenCalled();
    engine.setBarSize('W');
    expect(library.setPeriod).toHaveBeenLastCalledWith({ type: 'week', span: 1 });
    engine.setBarSize('W');
    engine.setBarSize('M');
    expect(library.setPeriod).toHaveBeenLastCalledWith({ type: 'month', span: 1 });
    expect(library.setPeriod).toHaveBeenCalledTimes(2);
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

describe('fitLayout', () => {
  it('shares the width less the right gap between the bars, in whole pixels when little is left over', () => {
    // 792 / 30 = 26.4: 26 leaves 12 px, which goes on the right with the gap.
    expect(fitLayout(800, 30)).toEqual({ space: 26, offset: 20, fills: true });
  });

  it('uses the exact space when whole pixels would leave a wide blank', () => {
    // 792 / 120 = 6.6: 6 would leave 72 px blank.
    expect(fitLayout(800, 120)).toEqual({ space: 6.6, offset: 8, fills: true });
  });

  it('puts the first bar at the left edge and nothing before it, whatever the count', () => {
    for (const count of [5 + 8, 22, 63, 121, 250, 400, 1250]) {
      const { space, offset, fills } = fitLayout(794, count);
      if (!fills) continue;
      // The bars, then the gap, are exactly the plot's width: the slot of the first bar starts at 0.
      expect(space * count + offset).toBeCloseTo(794, 6);
      expect(offset).toBeGreaterThanOrEqual(8);
    }
  });

  it('says so when the range cannot fill the plot', () => {
    // A few bars are capped at the widest space, so earlier bars show; too many do not fit at the narrowest.
    expect(fitLayout(800, 5)).toEqual({ space: 48, offset: 8, fills: false });
    expect(fitLayout(800, 2500)).toEqual({ space: 0.4, offset: 8, fills: false });
  });
});

describe('createKlineEngine resize', () => {
  const week = Array.from({ length: 30 }, (_, i) => bar(`2026-11-${String(i + 1).padStart(2, '0')}`));
  // The space is the plot width less the right gap, shared by the bars of the range (see `fitLayout`).
  // The library lays out in a microtask, and the refit waits for it.
  const settled = () => Promise.resolve().then(() => Promise.resolve());
  const spaceFor = (width: number) => fitLayout(width, 30).space;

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

/** Daily bars from 1 Jan 2026, `count` of them: indicators see all of them, the chart is fitted to some. */
const day = (i: number) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
const history = (count: number) => Array.from({ length: count }, (_, i) => bar(day(i)));

describe('createKlineEngine range window', () => {
  const settled = () => Promise.resolve().then(() => Promise.resolve());
  const spaceFor = (width: number, visible: number) => fitLayout(width, visible).space;

  beforeEach(() => {
    library.actions.clear();
    library.dom = document.createElement('div');
    library.width = 800;
    library.setBarSpace.mockClear();
    library.resetData.mockClear();
    library.overrideIndicator.mockClear();
  });

  it('fits the bars from the chosen date on, and not the whole history', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(history(120));
    expect(library.setBarSpace).toHaveBeenLastCalledWith(spaceFor(800, 120));
    engine.setRange(day(90));
    expect(library.setBarSpace).toHaveBeenLastCalledWith(spaceFor(800, 30));
    engine.setRange(null);
    expect(library.setBarSpace).toHaveBeenLastCalledWith(spaceFor(800, 120));
  });

  it('never reloads the data when the range changes: the indicators keep their warm-up', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(history(120));
    library.resetData.mockClear();
    engine.setRange(day(100));
    engine.setRange(day(60));
    expect(library.resetData).not.toHaveBeenCalled();
  });

  it('keeps the window when the bars are set again, and when the range was chosen before there were any', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setRange(day(90));
    expect(library.setBarSpace).not.toHaveBeenCalled();
    engine.setBars(history(120));
    expect(library.setBarSpace).toHaveBeenLastCalledWith(spaceFor(800, 30));
    engine.setBars(history(121));
    expect(library.setBarSpace).toHaveBeenLastCalledWith(spaceFor(800, 31));
  });

  it('starts at the first bar on or after the date when the date is not a session', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(history(120).filter((_, i) => i % 7 !== 6));
    engine.setRange(day(90));
    // Bars 90 to 119 with every seventh missing.
    const inWindow = history(120).filter((_, i) => i % 7 !== 6 && i >= 90).length;
    expect(library.setBarSpace).toHaveBeenLastCalledWith(spaceFor(800, inWindow));
  });

  it('refits the chosen range, not the whole history, when the chart is resized', async () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(history(120));
    engine.setRange(day(90));
    library.width = 1400;
    engine.resize();
    await settled();
    expect(library.setBarSpace).toHaveBeenLastCalledWith(spaceFor(1400, 30));
  });

  it('puts the user\u2019s zoom aside when a new range is chosen, and fits it', async () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(history(120));
    engine.zoom(2);
    engine.setRange(day(90));
    library.setBarSpace.mockClear();
    library.width = 1000;
    engine.resize();
    await settled();
    expect(library.setBarSpace).toHaveBeenLastCalledWith(spaceFor(1000, 30));
  });

  it('rebases a vs Nifty line to the first bar of the window, and again when the window moves', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.addIndicator(config({ id: 'vs_nifty', kind: 'vs_nifty', params: [], pane: 'own' }));
    const [created] = library.createIndicator.mock.calls[library.createIndicator.mock.calls.length - 1];
    expect((created as { extendData: { anchor: number | null } }).extendData.anchor).toBeNull();
    engine.setRange('2026-03-02');
    const [first] = library.overrideIndicator.mock.calls[library.overrideIndicator.mock.calls.length - 1];
    expect(first).toMatchObject({ name: 'FINAI_VS_NIFTY', id: 'vs_nifty', extendData: { anchor: ts('2026-03-02') } });
    engine.setRange(null);
    const [second] = library.overrideIndicator.mock.calls[library.overrideIndicator.mock.calls.length - 1];
    expect((second as { extendData: { anchor: number | null } }).extendData.anchor).toBeNull();
  });

  it('creates a vs Nifty line that already knows the window and the index', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setRange('2026-03-02');
    engine.setNifty(new Map([['2026-03-02', 22_000]]));
    engine.addIndicator(config({ id: 'vs_nifty', kind: 'vs_nifty', params: [], pane: 'own' }));
    const [created] = library.createIndicator.mock.calls[library.createIndicator.mock.calls.length - 1];
    const { anchor, nifty } = (created as { extendData: { anchor: number; nifty: Record<number, number> } }).extendData;
    expect(anchor).toBe(ts('2026-03-02'));
    expect(nifty[ts('2026-03-02')]).toBe(22_000);
    // The library clones extendData, and a clone of a Map is empty: the closes must be plain data.
    expect(Object.getPrototypeOf(nifty)).toBe(Object.prototype);
    expect(nifty).toEqual(JSON.parse(JSON.stringify(nifty)));
  });

  it('takes the index without touching the data or the view', async () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(history(30));
    engine.addIndicator(config({ id: 'vs_nifty', kind: 'vs_nifty', params: [], pane: 'own' }));
    library.resetData.mockClear();
    library.setBarSpace.mockClear();
    library.overrideIndicator.mockClear();
    engine.setNifty(new Map([['2026-01-05', 24_000]]));
    await settled();
    expect(library.resetData).not.toHaveBeenCalled();
    expect(library.setBarSpace).not.toHaveBeenCalled();
    const [override] = library.overrideIndicator.mock.calls[0];
    expect((override as { extendData: { nifty: Record<number, number> } }).extendData.nifty[ts('2026-01-05')]).toBe(24_000);
  });

  it('counts each new set of closes, and tells the library which sessions are gone', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.addIndicator(config({ id: 'vs_nifty', kind: 'vs_nifty', params: [], pane: 'own' }));
    engine.setNifty(new Map([['2026-01-05', 24_000], ['2026-01-06', 24_100]]));
    engine.setNifty(new Map([['2026-01-06', 24_200]]));
    const extend = () => library.overrideIndicator.mock.calls[library.overrideIndicator.mock.calls.length - 1][0].extendData as {
      nifty: Record<number, number | null>;
      niftyVersion: number;
    };
    // The library merges extendData into the old one: a session left out would keep its old close.
    expect(extend().nifty).toEqual({ [ts('2026-01-05')]: null, [ts('2026-01-06')]: 24_200 });
    const before = extend().niftyVersion;
    engine.setRange('2026-01-06');
    expect(extend().niftyVersion).toBe(before);
    engine.setNifty(new Map([['2026-01-06', 24_200]]));
    expect(extend().niftyVersion).toBe(before + 1);
  });

  it('only recalculates the lines that read the index', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.addIndicator(config());
    library.overrideIndicator.mockClear();
    engine.setNifty(new Map([['2026-01-05', 24_000]]));
    engine.setRange('2026-02-01');
    expect(library.overrideIndicator).not.toHaveBeenCalled();
  });
});

describe('createKlineEngine visible range', () => {
  const days = history(120);
  const reported: Array<{ from: string; to: string }> = [];

  beforeEach(() => {
    vi.useFakeTimers();
    library.actions.clear();
    library.dom = document.createElement('div');
    library.width = 800;
    library.visible = { from: 0, to: 3 };
    library.setOffsetRightDistance.mockClear();
    reported.length = 0;
  });
  afterEach(() => vi.useRealTimers());

  function engineWith(window: string | null) {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(days);
    engine.setRange(window);
    engine.onVisibleRange((r) => reported.push(r));
    return engine;
  }

  it('reports a fitted range as it was chosen, though the library counts a few bars before it', () => {
    engineWith(day(90));
    // The library's own range starts 4 bars early (89 - 4 = 85: it rounds outward).
    library.visible = { from: 86, to: 120 };
    library.actions.get('onVisibleRangeChange')?.({});
    vi.advanceTimersByTime(200);
    expect(reported).toEqual([{ from: day(90), to: day(119) }]);
  });

  it('reports the first bar of the history when the whole of it is the range', () => {
    engineWith(null);
    library.visible = { from: 0, to: 120 };
    library.actions.get('onVisibleRangeChange')?.({});
    vi.advanceTimersByTime(200);
    expect(reported).toEqual([{ from: day(0), to: day(119) }]);
  });

  it('reports what is on screen once the user has zoomed or panned', () => {
    engineWith(day(90));
    library.actions.get('onScroll')?.({ distance: 40 });
    library.visible = { from: 70, to: 100 };
    library.actions.get('onVisibleRangeChange')?.({});
    vi.advanceTimersByTime(200);
    expect(reported).toEqual([{ from: day(70), to: day(99) }]);
  });

  it('reports what is on screen when the range cannot fill the plot', () => {
    // Five bars are capped at the widest bar space, so earlier bars show.
    engineWith(day(115));
    library.visible = { from: 100, to: 120 };
    library.actions.get('onVisibleRangeChange')?.({});
    vi.advanceTimersByTime(200);
    expect(reported).toEqual([{ from: day(100), to: day(119) }]);
  });

  it('keeps the whole bars of the range in the plot, with what is left over on the right', () => {
    engineWith(day(90)); // 30 bars in 800: 26 px each, the 12 px that are left join the 8 px gap
    expect(library.setBarSpace).toHaveBeenLastCalledWith(26);
    expect(library.setOffsetRightDistance).toHaveBeenLastCalledWith(20);
  });
});

describe('createKlineEngine fit with indicators', () => {
  const settled = () => Promise.resolve().then(() => Promise.resolve());
  const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
  const spaceFor = (width: number) => fitLayout(width, 120).space;

  beforeEach(() => {
    library.actions.clear();
    library.dom = document.createElement('div');
    library.width = 800;
    library.setBarSpace.mockClear();
    library.createIndicator.mockReset();
    library.overrideIndicator.mockReset();
    library.removeIndicator.mockReset();
    library.indicators = [];
    library.panes = {};
  });

  it('fits again after a pane changes the width of the plot, and stays fitted', async () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(history(120));
    library.setBarSpace.mockClear();
    // A wider axis label takes room from the plot, and the library scrolls while it lays the new pane out.
    library.createIndicator.mockImplementation(() => {
      library.width = 740;
      library.actions.get('onScroll')?.({ distance: 12 });
    });
    engine.addIndicator(config({ id: 'obv', kind: 'obv', params: [30], pane: 'own' }));
    await tick();
    expect(library.setBarSpace).toHaveBeenLastCalledWith(spaceFor(740));
    // Still fitted: a resize refits.
    library.width = 1000;
    engine.resize();
    await settled();
    expect(library.setBarSpace).toHaveBeenLastCalledWith(spaceFor(1000));
  });

  it('keeps a fitted view fitted when an indicator is updated or removed', async () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(history(120));
    engine.addIndicator(config());
    await tick();
    for (const change of [() => engine.updateIndicator(config({ params: [20] })), () => engine.removeIndicator('sma')]) {
      library.overrideIndicator.mockImplementation(() => library.actions.get('onZoom')?.({ scale: 1 }));
      library.removeIndicator.mockImplementation(() => library.actions.get('onScroll')?.({ distance: 4 }));
      library.setBarSpace.mockClear();
      library.width -= 20;
      change();
      await tick();
      expect(library.setBarSpace).toHaveBeenLastCalledWith(spaceFor(library.width));
    }
  });

  it('leaves a view the user zoomed alone when an indicator changes', async () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(history(120));
    engine.zoom(2);
    library.setBarSpace.mockClear();
    engine.addIndicator(config());
    await tick();
    expect(library.setBarSpace).not.toHaveBeenCalled();
  });

  it('is taken out of the fitted view by the user\u2019s own scroll once the layout has settled', async () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(history(120));
    engine.addIndicator(config());
    await tick();
    library.actions.get('onScroll')?.({ distance: 40 });
    library.setBarSpace.mockClear();
    library.width = 1000;
    engine.resize();
    await settled();
    expect(library.setBarSpace).not.toHaveBeenCalled();
  });
});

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
        figures: [{ key: 'rsi1', title: 'RSI14: ', type: 'line' }],
        result: [{ rsi1: 40 }, { rsi1: 41 }, { rsi1: 42.5 }],
      },
      {
        id: 'delivery_spikes',
        paneId: 'candle_pane',
        figures: [{ key: 'spike', title: 'Spike: ', type: 'circle' }],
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
    expect(seen[0].rsi).toEqual([{ key: 'rsi1', title: 'RSI14', type: 'line', value: 42.5 }]);
    expect(seen[0].delivery_spikes).toEqual([
      { key: 'spike', title: 'Spike', type: 'circle', value: 90 },
      { key: 'delivery', title: 'delivery', type: 'extra', value: 80 },
      { key: 'average', title: 'average', type: 'extra', value: 50 },
    ]);
  });

  it('shows nothing for a session with no prices, where a built-in would be showing a carried value', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars([bar('2026-12-07'), bar('2026-12-08', NOTHING)]);
    library.indicators = [{ id: 'rsi', paneId: 'p1', figures: [{ key: 'rsi1', title: 'RSI14: ', type: 'line' }], result: [{ rsi1: 40 }, { rsi1: 40 }] }];
    engine.addIndicator(config({ id: 'rsi', kind: 'rsi', params: [14], pane: 'own' }));
    const seen: IndicatorReadouts[] = [];
    engine.onIndicators((r) => seen.push(r));
    library.actions.get('onCrosshairChange')?.({ x: 10, y: 10, paneId: 'candle_pane' });
    // The pointer is over the empty session (index 1): the library's 40 there is the held close's, not the session's.
    expect(last(seen)?.rsi).toEqual([{ key: 'rsi1', title: 'RSI14', type: 'line', value: null }]);
    library.dataIndex = 0;
    library.actions.get('onCrosshairChange')?.({ x: 20, y: 10, paneId: 'candle_pane' });
    expect(last(seen)?.rsi).toEqual([{ key: 'rsi1', title: 'RSI14', type: 'line', value: 40 }]);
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

  describe('dragging a separator', () => {
    const resized: Array<Record<string, number>> = [];

    async function twoPanes() {
      const engine = createKlineEngine(document.createElement('div'));
      library.indicators = [
        { id: 'rsi', paneId: 'p1', figures: [], result: [] },
        { id: 'macd', paneId: 'p2', figures: [], result: [] },
      ];
      library.panes = { candle_pane: { top: 0, height: 300 }, p1: { top: 301, height: 120 }, p2: { top: 422, height: 100 } };
      engine.addIndicator(config({ id: 'rsi', kind: 'rsi', params: [14], pane: 'own' }));
      engine.addIndicator(config({ id: 'macd', kind: 'macd', params: [12, 26, 9], pane: 'own' }));
      await tick(); // the library has laid the panes out, so the heights they start from are known
      resized.length = 0;
      engine.onPaneResize((heights) => resized.push(heights));
      return engine;
    }
    // The library says which separator moved, not which pane: it is whichever pane the separator belongs to.
    const drag = (paneId: string) => library.actions.get('onPaneDrag')?.({ paneId });

    it('tells the workspace of the new height once the pointer is let go, not on every move', async () => {
      await twoPanes();
      drag('p1');
      library.panes.p1 = { top: 301, height: 133.4 };
      drag('p1');
      expect(resized).toEqual([]);
      document.dispatchEvent(new MouseEvent('mouseup'));
      expect(resized).toEqual([{ rsi: 133 }]);
      // The release is heard once: the next one has nothing to report.
      document.dispatchEvent(new MouseEvent('mouseup'));
      expect(resized).toHaveLength(1);
    });

    it('reports the panes a drag changed whichever pane the library names, and not the ones it left', async () => {
      await twoPanes();
      drag('pane_separator_1'); // not an indicator's pane: it is read from the panes themselves
      library.panes.p1 = { top: 301, height: 160 };
      library.panes.p2 = { top: 462, height: 60 };
      drag('pane_separator_1');
      document.dispatchEvent(new Event('pointerup'));
      expect(resized).toEqual([{ rsi: 160, macd: 60 }]);
    });

    it('reports a drag that moved only the price pane\u2019s edge as the height of the pane next to it', async () => {
      await twoPanes();
      drag('candle_pane');
      library.panes.candle_pane = { top: 0, height: 250 };
      library.panes.p1 = { top: 251, height: 170 };
      drag('candle_pane');
      document.dispatchEvent(new Event('mouseup'));
      // The price pane takes what is left, so only the indicator pane is saved.
      expect(resized).toEqual([{ rsi: 170 }]);
    });

    it('says nothing when the pointer is let go with every pane where it was', async () => {
      await twoPanes();
      drag('p1');
      document.dispatchEvent(new Event('mouseup'));
      expect(resized).toEqual([]);
    });

    it('keeps one drag to one report, whichever way the pointer is let go', async () => {
      await twoPanes();
      for (const [release, height] of [['pointerup', 140], ['touchend', 150]] as const) {
        drag('p1');
        library.panes.p1 = { top: 301, height };
        drag('p1');
        document.dispatchEvent(new Event(release));
      }
      expect(resized).toEqual([{ rsi: 140 }, { rsi: 150 }]);
    });
  });

  it('gives a pane back the height it starts with when asked for none', () => {
    const engine = createKlineEngine(document.createElement('div'));
    library.indicators = [{ id: 'rsi', paneId: 'p1', figures: [], result: [] }];
    engine.addIndicator(config({ id: 'rsi', kind: 'rsi', params: [14], pane: 'own' }));
    engine.setPaneHeight('rsi', null);
    expect(library.setPaneOptions).toHaveBeenCalledWith({ id: 'p1', height: 100 });
  });
});
