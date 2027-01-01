import type { Options } from 'klinecharts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../styles/tokens.css';
import { COUNTRIES } from '../../app/country/country';
import type { Bar } from './bars';
import { CATALOG } from './indicators/catalog';
import { buildRows, createKlineEngine, fitLayout } from './kline';
import type { IndicatorConfig } from '../../lib/prefs/schema';
import type { CompareReadout, IndicatorReadouts, PaneBox } from './engine';

// The library draws on a canvas, which jsdom has not got: the calls the adapter makes are what is checked here.
const library = vi.hoisted(() => ({
  options: undefined as Options | undefined,
  actions: new Map<string, (data?: unknown) => void>(),
  dom: undefined as HTMLElement | undefined,
  width: 800,
  /** How tall the whole chart is: tall enough, unless a test says otherwise, that no pane is squeezed. */
  chartHeight: 800,
  /** The bar the pointer is over. */
  dataIndex: 1,
  setBarSpace: vi.fn(),
  setPeriod: vi.fn(),
  setSymbol: vi.fn(),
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
  /** The rows the adapter gave the data loader, as `getDataList` answers with them. */
  dataList: [] as Array<{ timestamp: number; close: number }>,
  loader: undefined as undefined | {
    getBars: (p: { callback: (rows: unknown[], more: boolean) => void }) => void;
    subscribeBar: (p: { callback: (row: { timestamp: number; close: number }) => void }) => void;
  },
  /** The first bar whose centre is inside the plot: the bars before it are off the left edge. */
  edge: 0,
  overrideYAxis: vi.fn(),
  /** What `registerYAxis` and `registerIndicator` were given. */
  axes: [] as Array<{ name: string; createRange: (p: unknown) => Record<string, number>; displayValueToText: (v: number, p: number) => string }>,
  registered: [] as Array<{ name: string; draw?: (p: unknown) => boolean; shouldUpdate?: (a: unknown, b: unknown) => { calc: boolean; draw: boolean } }>,
  chart: undefined as unknown,
}));

vi.mock('klinecharts', () => {
  const overrides: Record<string, unknown> = {
    getDom: () => library.dom,
    subscribeAction: (type: string, cb: (data?: unknown) => void) => library.actions.set(type, cb),
    convertFromPixel: () => [{ dataIndex: library.dataIndex }],
    getSize: (paneId?: string, position?: string) => {
      const pane = position === 'root' && paneId ? library.panes[paneId] : undefined;
      return { width: library.width, height: pane?.height ?? (paneId ? 400 : library.chartHeight), left: 0, right: library.width, top: pane?.top ?? 0, bottom: 400 };
    },
    createIndicator: (...args: unknown[]) => library.createIndicator(...args),
    overrideIndicator: (...args: unknown[]) => library.overrideIndicator(...args),
    removeIndicator: (...args: unknown[]) => library.removeIndicator(...args),
    resetData: () => {
      library.resetData();
      library.loader?.getBars({
        callback: (rows) => {
          library.dataList = [...rows] as typeof library.dataList;
        },
      });
      library.loader?.subscribeBar({
        callback: (row) => {
          if (library.dataList[library.dataList.length - 1]?.timestamp === row.timestamp) library.dataList.pop();
          library.dataList.push(row);
        },
      });
    },
    setDataLoader: (loader: typeof library.loader) => {
      library.loader = loader;
    },
    getDataList: () => library.dataList,
    // A bar is 10px wide; the bars before `library.edge` are off the left edge.
    convertToPixel: ({ dataIndex }: { dataIndex: number }) => ({ x: (dataIndex - library.edge) * 10 + 5 }),
    overrideYAxis: (...args: unknown[]) => library.overrideYAxis(...args),
    setPaneOptions: (...args: unknown[]) => library.setPaneOptions(...args),
    getIndicators: (filter?: { id?: string }) => library.indicators.filter((i) => filter?.id === undefined || i.id === filter.id),
    setBarSpace: (space: number) => library.setBarSpace(space),
    setPeriod: (period: unknown) => library.setPeriod(period),
    setSymbol: (...args: unknown[]) => library.setSymbol(...args),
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
      library.chart = chart;
      return chart;
    },
    dispose: vi.fn(),
    registerIndicator: (indicator: (typeof library.registered)[number]) => library.registered.push(indicator),
    registerYAxis: (axis: (typeof library.axes)[number]) => library.axes.push(axis),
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

describe("buildRows for a fund's NAV", () => {
  // A NAV is a close and nothing else: no open, high or low, no volume.
  const nav = (date: string, close: number | null) => bar(date, { open: null, high: null, low: null, close, volume: null, delivery_pct: null });

  it('draws a bar that has only its close, which a stock bar would not be', () => {
    const rows = buildRows([nav('2026-12-08', 86.4), nav('2026-12-09', 86.5)], true);
    expect(rows.map((r) => [r.gap, r.close, r.closeValue])).toEqual([
      [false, 86.4, 86.4],
      [false, 86.5, 86.5],
    ]);
    // The library wants an open, high and low: they are the close, and the row says they are not figures.
    expect(rows[0]).toMatchObject({ open: 86.4, high: 86.4, low: 86.4, closeOnly: true });
    // As a stock's bars they have nothing real to draw.
    expect(buildRows([nav('2026-12-08', 86.4)])).toEqual([]);
  });

  it('holds a missing NAV at the last real one and flags it, never a zero', () => {
    const rows = buildRows([nav('2026-12-07', 86.4), nav('2026-12-08', null), nav('2026-12-09', 86.6)], true);
    expect(rows[1]).toMatchObject({ gap: true, close: 86.4, closeValue: null });
    expect(rows[2]).toMatchObject({ gap: false, close: 86.6 });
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

describe('createKlineEngine for a NAV', () => {
  const nav = (date: string, close: number | null) => bar(date, { open: null, high: null, low: null, close, volume: null, delivery_pct: null });

  beforeEach(() => {
    library.options = undefined;
    library.actions.clear();
    library.dom = document.createElement('div');
    library.setSymbol.mockClear();
    library.overrideIndicator.mockClear();
  });

  it('is a stock to 2 decimals until it is told it is a NAV, and a NAV to 4', () => {
    const engine = createKlineEngine(document.createElement('div'));
    expect(library.setSymbol).toHaveBeenLastCalledWith({ ticker: 'FINAI', pricePrecision: 2, volumePrecision: 0 });
    engine.setSeriesKind('nav');
    // The axis, the crosshair's label and the last-price chip follow the symbol's precision; the close line has its own.
    expect(library.setSymbol).toHaveBeenLastCalledWith({ ticker: 'FINAI', pricePrecision: 4, volumePrecision: 0 });
    expect(library.overrideIndicator).toHaveBeenCalledWith(expect.objectContaining({ id: 'finai_close_line', precision: 4 }));
    engine.setSeriesKind('price');
    expect(library.setSymbol).toHaveBeenLastCalledWith({ ticker: 'FINAI', pricePrecision: 2, volumePrecision: 0 });
  });

  it('tells the chart when it shows a US stock, for the measuring tool to read', () => {
    const engine = createKlineEngine(document.createElement('div'), { country: COUNTRIES.us });
    expect(library.setSymbol).toHaveBeenLastCalledWith({ ticker: 'FINAI', pricePrecision: 2, volumePrecision: 0, countryId: 'us' });
    engine.setSeriesKind('nav');
    expect(library.setSymbol).toHaveBeenLastCalledWith({ ticker: 'FINAI', pricePrecision: 4, volumePrecision: 0, countryId: 'us' });
  });

  it('says nothing to the library when the kind did not change', () => {
    const engine = createKlineEngine(document.createElement('div'));
    library.setSymbol.mockClear();
    engine.setSeriesKind('price');
    expect(library.setSymbol).not.toHaveBeenCalled();
  });

  it('draws bars that have only a close, and reports the NAV under the crosshair', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setSeriesKind('nav');
    engine.setBars([nav('2026-12-07', 86.4312), nav('2026-12-08', 86.4501), nav('2026-12-09', 86.5)]);
    expect(library.dataList.map((r) => r.close)).toEqual([86.4312, 86.4501, 86.5]);
    const seen: Array<Record<string, number | null> | null> = [];
    engine.onCrosshair((p) => seen.push(p?.values ?? null));
    library.actions.get('onCrosshairChange')?.({ x: 10, y: 10, paneId: 'candle_pane' });
    expect(seen[0]).toMatchObject({ close: 86.4501, open: null, high: null, low: null, volume: null });
  });

  it('draws the bars again when the kind is set after them', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars([nav('2026-12-07', 86.4312), nav('2026-12-08', 86.4501)]);
    // As a stock's, a bar with only a close is a gap: nothing real to draw.
    expect(library.dataList).toEqual([]);
    engine.setSeriesKind('nav');
    expect(library.dataList.map((r) => r.close)).toEqual([86.4312, 86.4501]);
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

  it('keeps capped bars at the left edge once all earlier bars are in view', () => {
    expect(fitLayout(800, 1)).toEqual({ space: 48, offset: 752, fills: true });
    expect(fitLayout(800, 5)).toEqual({ space: 48, offset: 560, fills: true });
    expect(fitLayout(800, 5, 10)).toEqual({ space: 48, offset: 320, fills: false });
    expect(fitLayout(800, 5, 30)).toEqual({ space: 48, offset: 8, fills: false });
    expect(fitLayout(248, 5, 30)).toEqual({ space: 48, offset: 8, fills: true });
  });

  it('cannot show the whole range at the narrowest space', () => {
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

  it('uses the loaded history before leaving a gap, including after a resize and a new symbol', async () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars([]);
    expect(library.setBarSpace).not.toHaveBeenCalled();
    engine.setBars(history(10));
    engine.setRange(day(5));
    expect(library.setOffsetRightDistance).toHaveBeenLastCalledWith(320);
    library.width = 390;
    engine.resize();
    await settled();
    expect(library.setOffsetRightDistance).toHaveBeenLastCalledWith(8);
    engine.setBars(history(1));
    expect(library.setOffsetRightDistance).toHaveBeenLastCalledWith(342);
    engine.destroy();
  });

  it('uses the gap for live bars, then narrows the bars as the session grows', () => {
    const engine = createKlineEngine(document.createElement('div'));
    const session = Array.from({ length: 18 }, (_, i) => bar(day(0), { t: 1796787900 + i * 300 }));
    engine.setIntraday?.(true);
    engine.setBars(session.slice(0, 1));
    library.resetData.mockClear();
    for (let n = 2; n <= session.length; n++) {
      engine.updateBars?.(session.slice(0, n));
      const space = library.setBarSpace.mock.lastCall?.[0];
      const offset = library.setOffsetRightDistance.mock.lastCall?.[0];
      expect(space).toBeLessThanOrEqual(48);
      expect(n * space + offset).toBeCloseTo(800);
      expect(library.dataList).toHaveLength(n);
    }
    expect(library.resetData).not.toHaveBeenCalled();
    const crosshair = vi.fn();
    engine.onCrosshair(crosshair);
    library.visible = { from: 0, to: session.length };
    engine.moveCrosshair(-1);
    expect(crosshair).toHaveBeenLastCalledWith(expect.objectContaining({ t: session[16].t }));
    engine.destroy();
  });

  it.each(['onScroll', 'onZoom'])('leaves live updates alone after %s until reset', (action) => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(history(2));
    library.actions.get(action)?.({});
    library.setBarSpace.mockClear();
    engine.updateBars?.(history(3));
    expect(library.setBarSpace).not.toHaveBeenCalled();
    engine.scrollToEnd();
    expect(library.setOffsetRightDistance).toHaveBeenLastCalledWith(656);
    engine.updateBars?.(history(4));
    expect(library.setOffsetRightDistance).toHaveBeenLastCalledWith(608);
    engine.destroy();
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

  it('hands scores to score indicators via extendData without touching bars or zoom', async () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(history(30));
    engine.addIndicator(config({ id: 'piotroski', kind: 'piotroski', params: [], pane: 'own' }));
    engine.addIndicator(config({ id: 'sma', kind: 'sma', params: [20], pane: 'price' }));
    library.resetData.mockClear();
    library.setBarSpace.mockClear();
    library.overrideIndicator.mockClear();
    const payload = {
      symbol: 'ABC',
      source: 'sample',
      piotroski: [],
      magic: { reason: 'no_data' as const, points: [] },
    };
    engine.setScores?.(payload);
    await settled();
    expect(library.resetData).not.toHaveBeenCalled();
    expect(library.setBarSpace).not.toHaveBeenCalled();
    expect(library.overrideIndicator).toHaveBeenCalledTimes(1);
    const [override] = library.overrideIndicator.mock.calls[0];
    expect(override).toMatchObject({
      name: 'FINAI_PIOTROSKI',
      id: 'piotroski',
      extendData: { scoresJson: JSON.stringify(payload), scoresVersion: 1 },
    });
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
    expect(library.createIndicator.mock.calls.map(([c]) => (c as { name: string }).name)).toEqual(['FINAI_CLOSE', 'FINAI_PREV_CLOSE', 'FINAI_COMPARE', 'FINAI_DELIVERY', 'FINAI_SPIKES']);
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

  it('reads the same figures for the bar of a date, as the table of bars lists them, wherever the crosshair is', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars([bar('2026-12-07'), bar('2026-12-08', NOTHING), bar('2026-12-09')]);
    library.indicators = [{ id: 'rsi', paneId: 'p1', figures: [{ key: 'rsi1', title: 'RSI14: ', type: 'line' }], result: [{ rsi1: 40 }, { rsi1: 41 }, { rsi1: 42.5 }] }];
    engine.addIndicator(config({ id: 'rsi', kind: 'rsi', params: [14], pane: 'own' }));
    expect(engine.readIndicatorsAt('2026-12-07').rsi).toEqual([{ key: 'rsi1', title: 'RSI14', type: 'line', value: 40 }]);
    expect(engine.readIndicatorsAt('2026-12-09').rsi).toEqual([{ key: 'rsi1', title: 'RSI14', type: 'line', value: 42.5 }]);
    // A session with no prices has the library's carried value, which is not the session's: no value, as in the legend.
    expect(engine.readIndicatorsAt('2026-12-08').rsi).toEqual([{ key: 'rsi1', title: 'RSI14', type: 'line', value: null }]);
    expect(engine.readIndicatorsAt('2026-12-10')).toEqual({});
  });

  it('finds the bar of a date among the bars it has now, not the ones it had', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars([bar('2026-12-07'), bar('2026-12-08')]);
    library.indicators = [{ id: 'rsi', paneId: 'p1', figures: [{ key: 'rsi1', title: 'RSI14: ', type: 'line' }], result: [{ rsi1: 40 }, { rsi1: 41 }, { rsi1: 42.5 }] }];
    engine.addIndicator(config({ id: 'rsi', kind: 'rsi', params: [14], pane: 'own' }));
    expect(engine.readIndicatorsAt('2026-12-07').rsi?.[0].value).toBe(40);
    expect(engine.readIndicatorsAt('2026-12-09')).toEqual({});
    // A longer history that starts earlier: every date moves to a new place.
    engine.setBars([bar('2026-12-04'), bar('2026-12-07'), bar('2026-12-09')]);
    expect(engine.readIndicatorsAt('2026-12-07').rsi?.[0].value).toBe(41);
    expect(engine.readIndicatorsAt('2026-12-09').rsi?.[0].value).toBe(42.5);
    expect(engine.readIndicatorsAt('2026-12-08')).toEqual({});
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

describe('createKlineEngine compare', () => {
  // A stock that closes 100, 101, 102 ... and an index that closes 1000, 1020, 1040 ...: after bar i they are 1% and 2% up.
  const stock = (count: number) => Array.from({ length: count }, (_, i) => bar(day(i), { open: 100 + i, high: 102 + i, low: 98 + i, close: 100 + i }));
  const index = (count: number, from = 0) =>
    Array.from({ length: count - from }, (_, k) => ({ date: day(from + k), close: 1000 + 20 * (from + k) as number | null }));
  const WIDE = { from: 100, to: 130, range: 30, realFrom: 100, realTo: 130, realRange: 30, displayFrom: 100, displayTo: 130, displayRange: 30 };
  const NIFTY = { id: 'nifty50', label: 'Nifty 50', color: '#C0C0C0', dashed: true };
  const OTHER = { id: 'TCS', label: 'TCS', color: '#6E9BD1', dashed: false };

  const lastExtend = () => {
    const calls = library.overrideIndicator.mock.calls.filter(([o]) => (o as { id: string }).id === 'finai_compare');
    return calls[calls.length - 1][0].extendData as { lines: Record<string, { color: string; dashed: boolean; closes: Record<number, number | null> } | null> };
  };
  // The calls that switch the axis (the one that gives the price axis its tick filter at start-up names none).
  const axisNames = () => library.overrideYAxis.mock.calls.map(([a]) => (a as { name?: string }).name).filter((name) => name !== undefined);
  /** What `getIndicators` answers with: the compare indicator as the library holds it, with its latest `extendData`. */
  const holdCompare = () => {
    library.indicators = [{ id: 'finai_compare', paneId: 'candle_pane', figures: [], result: [], extendData: lastExtend() } as (typeof library.indicators)[number]];
  };
  const registration = () => library.registered.find((r) => r.name === 'FINAI_COMPARE');
  const axis = () => library.axes.find((a) => a.name === 'finai_percentage');

  /** The % the legend reads, for every bar, by moving the crosshair along them. */
  function readAt(engine: ReturnType<typeof createKlineEngine>, atBar: number) {
    let got: CompareReadout | undefined;
    const stop = engine.onCompare((r) => {
      got = r;
    });
    library.dataIndex = atBar;
    library.actions.get('onCrosshairChange')?.({ x: 10, y: 10, paneId: 'candle_pane' });
    stop();
    return got;
  }

  beforeEach(() => {
    library.actions.clear();
    library.dom = document.createElement('div');
    library.width = 800;
    library.edge = 0;
    library.dataIndex = 1;
    library.visible = { from: 0, to: 30 };
    library.dataList = [];
    library.resetData.mockClear();
    library.setBarSpace.mockClear();
    library.overrideIndicator.mockClear();
    library.overrideYAxis.mockClear();
  });

  it('switches the axis to percent while any series is compared, and back to price when the last one is taken off', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(stock(30));
    engine.setCompare([{ ...NIFTY, points: index(30) }]);
    expect(axisNames()).toEqual(['finai_percentage']);
    engine.setCompare([{ ...NIFTY, points: index(30) }, { ...OTHER, points: index(30) }]);
    expect(axisNames()).toEqual(['finai_percentage', 'finai_percentage']);
    engine.setCompare([]);
    expect(axisNames().slice(-1)).toEqual(['normal']);
    // Nothing is compared, so the lines go with it.
    expect(lastExtend().lines).toEqual({ nifty50: null, TCS: null });
  });

  it('gives the price pane an axis that leaves out a tick the last-price chip would cover, before and after a compare', () => {
    const engine = createKlineEngine(document.createElement('div'));
    const first = library.overrideYAxis.mock.calls[0][0] as { paneId: string; createTicks: unknown };
    expect(first).toMatchObject({ paneId: 'candle_pane' });
    expect(typeof first.createTicks).toBe('function');
    library.overrideYAxis.mockClear();
    engine.setBars(stock(30));
    engine.setCompare([{ ...NIFTY, points: index(30) }]);
    expect(typeof (library.overrideYAxis.mock.calls[0][0] as { createTicks: unknown }).createTicks).toBe('function');
  });

  it('makes the compare indicator once, empty, in the price pane above the close line', () => {
    library.createIndicator.mockClear();
    createKlineEngine(document.createElement('div'));
    const made = library.createIndicator.mock.calls.map(([c, stack]) => [(c as { name: string }).name, stack]);
    expect(made).toEqual([['FINAI_CLOSE', true], ['FINAI_PREV_CLOSE', true], ['FINAI_COMPARE', true]]);
    expect(library.createIndicator.mock.calls[2][0]).toMatchObject({ id: 'finai_compare', paneId: 'candle_pane', extendData: { lines: {} } });
  });

  it('does nothing to a chart that has no compare series when it is told there are none', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(stock(30));
    library.overrideIndicator.mockClear();
    library.overrideYAxis.mockClear();
    engine.setCompare([]);
    expect(library.overrideYAxis).not.toHaveBeenCalled();
    expect(library.overrideIndicator).not.toHaveBeenCalled();
  });

  it('sends the closes by bar timestamp as plain data, with the colour and the dash', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(stock(30));
    engine.setCompare([{ ...NIFTY, points: index(30) }]);
    const line = lastExtend().lines.nifty50;
    expect(line).toMatchObject({ color: '#C0C0C0', dashed: true });
    expect(line?.closes[ts(day(0))]).toBe(1000);
    expect(line?.closes[ts(day(10))]).toBe(1200);
    // The library clones extendData, and a clone of a Map is empty.
    expect(Object.getPrototypeOf(line?.closes)).toBe(Object.prototype);
  });

  it('never loads bars or moves the view for a compare change', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(stock(30));
    library.resetData.mockClear();
    library.setBarSpace.mockClear();
    engine.setCompare([{ ...NIFTY, points: index(30) }]);
    engine.setCompare([{ ...NIFTY, points: index(30) }, { ...OTHER, points: [] }]);
    engine.setCompare([{ ...OTHER, points: index(30) }]);
    engine.setCompare([]);
    expect(library.resetData).not.toHaveBeenCalled();
    expect(library.setBarSpace).not.toHaveBeenCalled();
  });

  it('reads the stock and every series from the one bar: the first on screen', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(stock(30));
    engine.setCompare([{ ...NIFTY, points: index(30) }]);
    const readout = readAt(engine, 10);
    expect(readout?.base).toBe(day(0));
    expect(readout?.date).toBe(day(10));
    // 110 over 100, and 1200 over 1000.
    expect(readout?.main).toBeCloseTo(10, 10);
    expect(readout?.series.nifty50.pct).toBeCloseTo(20, 10);
    expect(readout?.series.nifty50.inRange).toBe(true);
  });

  it('re-anchors every % to the new first bar when the view is panned or zoomed', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(stock(30));
    engine.setCompare([{ ...NIFTY, points: index(30) }]);
    expect(readAt(engine, 10)?.main).toBeCloseTo(10, 10);
    // Pan: the library's range starts a bar before the edge, and bars 0 to 5 are off the left of it.
    library.visible = { from: 5, to: 30 };
    library.edge = 6;
    const heard: CompareReadout[] = [];
    engine.onCompare((r) => heard.push(r));
    library.actions.get('onVisibleRangeChange')?.({ from: 5, to: 30 });
    // Bar 10 against bar 6 (not against the library's bar 5, and not against bar 0).
    const readout = heard[heard.length - 1];
    expect(readout.base).toBe(day(6));
    expect(readout.main).toBeCloseTo(((110 - 106) / 106) * 100, 10);
    expect(readout.series.nifty50.pct).toBeCloseTo(((1200 - 1120) / 1120) * 100, 10);
  });

  it('with no crosshair reads the last bar of the range, as the price legend does, and still after a pan', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(stock(30));
    engine.setCompare([{ ...NIFTY, points: index(30) }]);
    const heard: CompareReadout[] = [];
    engine.onCompare((r) => heard.push(r));
    // Panned back: the screen ends at bar 19 and starts at bar 6, but the last bar of the range is bar 29.
    library.visible = { from: 5, to: 20 };
    library.edge = 6;
    library.actions.get('onVisibleRangeChange')?.({ from: 5, to: 20 });
    const readout = heard[heard.length - 1];
    expect(readout.date).toBe(day(29));
    expect(readout.base).toBe(day(6));
    // Bar 29 against the base bar on screen.
    expect(readout.main).toBeCloseTo(((129 - 106) / 106) * 100, 10);
    expect(readout.series.nifty50.pct).toBeCloseTo(((1580 - 1120) / 1120) * 100, 10);
  });

  it('says nothing again for a pan that leaves the figures as they were', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(stock(30));
    engine.setCompare([{ ...NIFTY, points: index(30) }]);
    const heard: CompareReadout[] = [];
    engine.onCompare((r) => heard.push(r));
    library.actions.get('onVisibleRangeChange')?.({});
    library.actions.get('onVisibleRangeChange')?.({});
    expect(heard).toHaveLength(1);
  });

  it('keeps the axis and the lines on one base: the % the axis reads at a line is the % the legend says, before and after a pan', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(stock(30));
    engine.setCompare([{ ...NIFTY, points: index(30) }]);
    const draw = registration()?.draw as (p: unknown) => boolean;
    const indicator = () => ({ extendData: lastExtend() });

    const drawn = () => {
      const points: Array<{ i: number; y: number; move: boolean }> = [];
      const ctx = {
        save: vi.fn(),
        restore: vi.fn(),
        beginPath: () => undefined,
        stroke: () => undefined,
        setLineDash: vi.fn(),
        moveTo: (x: number, y: number) => points.push({ i: x / 10, y, move: true }),
        lineTo: (x: number, y: number) => points.push({ i: x / 10, y, move: false }),
      };
      // The y axis here is the price itself, so what is drawn at a bar is the price the axis puts that bar at.
      expect(
        draw({ ctx, chart: library.chart, indicator: indicator(), xAxis: { convertToPixel: (i: number) => i * 10 }, yAxis: { convertToPixel: (p: number) => p } }),
      ).toBe(true);
      return points;
    };
    const axisPct = (price: number, range: Record<string, number>) => ((price - range.from) / range.range) * range.realRange + range.realFrom;
    const rangeOf = () => {
      holdCompare();
      return axis()?.createRange({ chart: library.chart, paneId: 'candle_pane', defaultRange: WIDE }) as Record<string, number>;
    };

    // Before the pan: the base is bar 0 (close 100).
    let range = rangeOf();
    for (const p of drawn()) {
      const readout = readAt(engine, p.i);
      // The axis' base is the first bar's close, so the price it reads as 0% is that close.
      expect(axisPct(100, range)).toBeCloseTo(0, 8);
      expect(axisPct(p.y, range)).toBeCloseTo(readout?.series.nifty50.pct as number, 8);
    }
    // The axis made room for the whole of the index line: up to 1000 + 20 * 29, 58% over its own start.
    expect(range.realTo).toBeCloseTo(58, 8);

    // After a pan the base is bar 6 (close 106), for the axis, the lines and the legend alike.
    library.visible = { from: 5, to: 30 };
    library.edge = 6;
    range = rangeOf();
    expect(axisPct(106, range)).toBeCloseTo(0, 8);
    for (const p of drawn()) {
      const readout = readAt(engine, p.i);
      expect(axisPct(p.y, range)).toBeCloseTo(readout?.series.nifty50.pct as number, 8);
    }
    // The line is 0% at its own first bar from the edge: bar 6, which is where the stock is 0% too.
    const at6 = drawn().find((p) => p.i === 6);
    expect(axisPct(at6?.y as number, range)).toBeCloseTo(0, 8);
    expect(readAt(engine, 6)?.main).toBe(0);
  });

  it('extends the axis to a line that goes beyond the stock, and leaves it alone when the line stays inside', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(stock(30));
    // The index moves 2.9% in the window, the stock 29%: the range stays the stock's.
    engine.setCompare([{ ...NIFTY, points: index(30).map((p, i) => ({ ...p, close: 1000 + i })) }]);
    holdCompare();
    const inside = axis()?.createRange({ chart: library.chart, paneId: 'candle_pane', defaultRange: WIDE }) as Record<string, number>;
    expect(inside.from).toBe(100);
    expect(inside.to).toBeCloseTo(130, 8);
    expect(inside.realFrom).toBeCloseTo(0, 8);
    expect(inside.realTo).toBeCloseTo(30, 8);
    // The index moves 58%: the range grows to hold it, and the % are still from the stock's first close.
    engine.setCompare([{ ...NIFTY, points: index(30) }]);
    holdCompare();
    const outside = axis()?.createRange({ chart: library.chart, paneId: 'candle_pane', defaultRange: WIDE }) as Record<string, number>;
    expect(outside.realFrom).toBeCloseTo(0, 8);
    expect(outside.realTo).toBeCloseTo(58, 8);
    expect(outside.to).toBeCloseTo(158, 8);
  });

  it('draws a missing close as a gap, and starts a line at its own first close', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(stock(30));
    const points = index(30).map((p, i) => ({ ...p, close: i < 3 || i === 10 ? null : p.close }));
    engine.setCompare([{ ...NIFTY, points }]);
    const moves: number[] = [];
    const lines: number[] = [];
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      stroke: vi.fn(),
      setLineDash: vi.fn(),
      moveTo: (x: number) => moves.push(x / 10),
      lineTo: (x: number) => lines.push(x / 10),
    };
    (registration()?.draw as (p: unknown) => boolean)({
      ctx,
      chart: library.chart,
      indicator: { extendData: lastExtend() },
      xAxis: { convertToPixel: (i: number) => i * 10 },
      yAxis: { convertToPixel: (p: number) => p },
    });
    // Starts at bar 3 (its first close), lifts the pen at bar 10 and puts it down again at 11.
    expect(moves).toEqual([3, 11]);
    expect(lines).not.toContain(10);
    expect(lines).toContain(12);
    // From bar 3 the line is 0%: it is the index's own first close, not a join from before.
    expect(readAt(engine, 3)?.series.nifty50.pct).toBe(0);
    expect(readAt(engine, 10)?.series.nifty50.pct).toBeNull();
  });

  it('dashes the Nifty and not the others', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(stock(30));
    engine.setCompare([{ ...NIFTY, points: index(30) }, { ...OTHER, points: index(30) }]);
    const dashes: number[][] = [];
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      stroke: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      setLineDash: (d: number[]) => dashes.push(d),
    };
    (registration()?.draw as (p: unknown) => boolean)({
      ctx,
      chart: library.chart,
      indicator: { extendData: lastExtend() },
      xAxis: { convertToPixel: (i: number) => i * 10 },
      yAxis: { convertToPixel: (p: number) => p },
    });
    expect(dashes).toHaveLength(2);
    expect(dashes[0].length).toBeGreaterThan(0);
    expect(dashes[1]).toEqual([]);
  });

  it('says a series has no data on screen, and not a flat 0, and draws it when its data arrives late', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(stock(30));
    engine.setCompare([{ ...OTHER, points: [] }]);
    let readout = readAt(engine, 10);
    expect(readout?.series.TCS).toEqual({ pct: null, inRange: false });
    library.resetData.mockClear();
    library.setBarSpace.mockClear();
    engine.setCompare([{ ...OTHER, points: index(30) }]);
    expect(lastExtend().lines.TCS?.closes[ts(day(10))]).toBe(1200);
    readout = readAt(engine, 10);
    expect(readout?.series.TCS.inRange).toBe(true);
    expect(readout?.series.TCS.pct).toBeCloseTo(20, 10);
    expect(library.resetData).not.toHaveBeenCalled();
    expect(library.setBarSpace).not.toHaveBeenCalled();
  });

  it('has no data on screen for a series that ended before the view began', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(stock(30));
    engine.setCompare([{ ...OTHER, points: index(5) }]);
    library.visible = { from: 9, to: 30 };
    library.edge = 10;
    expect(readAt(engine, 20)?.series.TCS).toEqual({ pct: null, inRange: false });
  });

  it('matches a daily series to weekly bars by the last point of each week, and refits the lines to new bars', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBarSize('W');
    const weeks = [bar('2026-01-09', { close: 100 }), bar('2026-01-16', { close: 110 })];
    engine.setBars(weeks);
    const daily = ['2026-01-05', '2026-01-06', '2026-01-07', '2026-01-08', '2026-01-09', '2026-01-12', '2026-01-13', '2026-01-14', '2026-01-15', '2026-01-16'].map(
      (date, i) => ({ date, close: 500 + i }),
    );
    library.visible = { from: 0, to: 2 };
    engine.setCompare([{ ...NIFTY, points: daily }]);
    const closes = lastExtend().lines.nifty50?.closes;
    expect(closes?.[ts('2026-01-09')]).toBe(504);
    expect(closes?.[ts('2026-01-16')]).toBe(509);
    // The bars change (a daily view again): the weekly sessions are gone, and the lines follow the new bars.
    engine.setBarSize('D');
    engine.setBars([bar('2026-01-05'), bar('2026-01-06')]);
    const after = lastExtend().lines.nifty50?.closes;
    expect(after?.[ts('2026-01-05')]).toBe(500);
    expect(after?.[ts('2026-01-06')]).toBe(501);
    expect(after?.[ts('2026-01-16')]).toBeNull();
  });

  it('shows the axis in signed percent with a true minus', () => {
    createKlineEngine(document.createElement('div'));
    expect(axis()?.displayValueToText(12.345, 2)).toBe('+12.35%');
    expect(axis()?.displayValueToText(-3.2, 2)).toBe('\u22123.20%');
    expect(axis()?.displayValueToText(0, 2)).toBe('0.00%');
  });

  it('asks for a draw and never a calculation when the series change: the lines come from the raw closes', () => {
    createKlineEngine(document.createElement('div'));
    expect(registration()?.shouldUpdate?.({}, {})).toEqual({ calc: false, draw: true });
  });
});

describe('createKlineEngine formulas', () => {
  const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
  const formulaConfig = (over: Partial<IndicatorConfig> = {}): IndicatorConfig =>
    config({
      id: 'formula',
      kind: 'formula:Gap',
      params: [],
      color: '#6e9bd1',
      width: 2,
      pane: 'own',
      formula: { expr: '(close - sma(close,50)) / atr(14)', style: 'line' },
      ...over,
    });
  const created = () => last(library.createIndicator.mock.calls) as [Record<string, unknown>, boolean];
  const overridden = () => last(library.overrideIndicator.mock.calls)?.[0] as Record<string, unknown> & { extendData: Record<string, unknown> };

  beforeEach(() => {
    library.actions.clear();
    library.dom = document.createElement('div');
    library.width = 800;
    library.createIndicator.mockClear();
    library.overrideIndicator.mockClear();
    library.removeIndicator.mockClear();
    library.resetData.mockClear();
    library.indicators = [];
    library.panes = {};
  });

  it('registers the line and the histogram once for the engine', () => {
    createKlineEngine(document.createElement('div'));
    const names = library.registered.map((r) => r.name);
    expect(names.filter((n) => n === 'FINAI_FORMULA')).toHaveLength(1);
    expect(names.filter((n) => n === 'FINAI_FORMULA_HIST')).toHaveLength(1);
  });

  it('draws a formula in its own pane, with the expression, the paint and the index in its extend data', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setNifty(new Map([['2026-01-05', 24_000]]));
    engine.addIndicator(formulaConfig());
    const [made, stacked] = created();
    expect(made).toMatchObject({
      name: 'FINAI_FORMULA',
      id: 'formula',
      visible: true,
      extendData: { expr: '(close - sma(close,50)) / atr(14)', color: '#6e9bd1', width: 2, niftyVersion: 1 },
    });
    expect(made).not.toHaveProperty('paneId');
    expect(stacked).toBe(false);
    const { nifty } = made.extendData as { nifty: Record<number, number> };
    expect(nifty[ts('2026-01-05')]).toBe(24_000);
    expect(Object.getPrototypeOf(nifty)).toBe(Object.prototype);
  });

  it('puts one in the price pane when it was asked for there, and draws a histogram as bars', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.addIndicator(formulaConfig({ pane: 'price', formula: { expr: 'sma(close, 20)', style: 'histogram' } }));
    const [made, stacked] = created();
    expect(made).toMatchObject({ name: 'FINAI_FORMULA_HIST', paneId: 'candle_pane' });
    expect(stacked).toBe(true);
  });

  it('gives a new expression to the same indicator, and says which of the two it is drawn by', () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.addIndicator(formulaConfig());
    engine.updateIndicator(formulaConfig({ formula: { expr: 'close', style: 'line' }, color: '#c97b4e' }));
    expect(overridden()).toMatchObject({ name: 'FINAI_FORMULA', id: 'formula', extendData: { expr: 'close', color: '#c97b4e' } });
  });

  it('takes the index to its formulas without touching the data or the view, and counts it', async () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setBars(history(30));
    engine.addIndicator(formulaConfig());
    library.resetData.mockClear();
    library.setBarSpace.mockClear();
    library.overrideIndicator.mockClear();
    engine.setNifty(new Map([['2026-01-05', 24_000]]));
    await Promise.resolve();
    expect(library.resetData).not.toHaveBeenCalled();
    expect(library.setBarSpace).not.toHaveBeenCalled();
    expect(overridden()).toMatchObject({ name: 'FINAI_FORMULA', id: 'formula', extendData: { niftyVersion: 1 } });
    expect((overridden().extendData.nifty as Record<number, number>)[ts('2026-01-05')]).toBe(24_000);
  });

  describe('preview', () => {
    const preview = { name: 'Gap', expr: 'close - sma(close, 5)', plotIn: 'own', color: '#6e9bd1', width: 1, style: 'line' } as const;

    it('draws a temporary formula under its own id, and is not one of the chart\u2019s indicators', () => {
      const engine = createKlineEngine(document.createElement('div'));
      engine.previewFormula(preview);
      const [made] = created();
      expect(made).toMatchObject({ name: 'FINAI_FORMULA', id: 'finai_formula_preview', extendData: { expr: 'close - sma(close, 5)', color: '#6e9bd1' } });
      engine.previewFormula(null);
      expect(library.removeIndicator).toHaveBeenCalledWith({ id: 'finai_formula_preview' });
    });

    it('updates the one that is there when only the expression or the paint changed', () => {
      const engine = createKlineEngine(document.createElement('div'));
      engine.previewFormula(preview);
      library.createIndicator.mockClear();
      engine.previewFormula({ ...preview, expr: 'close', color: '#c97b4e' });
      expect(library.createIndicator).not.toHaveBeenCalled();
      expect(overridden()).toMatchObject({ name: 'FINAI_FORMULA', id: 'finai_formula_preview', extendData: { expr: 'close', color: '#c97b4e' } });
    });

    it('draws it again where it belongs when the pane or the style changed', () => {
      const engine = createKlineEngine(document.createElement('div'));
      engine.previewFormula(preview);
      library.removeIndicator.mockClear();
      library.createIndicator.mockClear();
      engine.previewFormula({ ...preview, plotIn: 'price' });
      expect(library.removeIndicator).toHaveBeenCalledWith({ id: 'finai_formula_preview' });
      expect(created()[0]).toMatchObject({ name: 'FINAI_FORMULA', paneId: 'candle_pane' });
      engine.previewFormula({ ...preview, plotIn: 'price', style: 'histogram' });
      expect(created()[0]).toMatchObject({ name: 'FINAI_FORMULA_HIST' });
    });

    it('takes none away when there is none, and never touches the data or the view', async () => {
      const engine = createKlineEngine(document.createElement('div'));
      engine.setBars(history(30));
      library.resetData.mockClear();
      library.setBarSpace.mockClear();
      engine.previewFormula(null);
      expect(library.removeIndicator).not.toHaveBeenCalled();
      engine.previewFormula(preview);
      engine.previewFormula(null);
      engine.previewFormula(null);
      await Promise.resolve();
      expect(library.removeIndicator).toHaveBeenCalledTimes(1);
      expect(library.resetData).not.toHaveBeenCalled();
      expect(library.setBarSpace).not.toHaveBeenCalled();
    });

    it('has a pane box and readouts of its own, so the legend can label it, and its height is never saved', async () => {
      const engine = createKlineEngine(document.createElement('div'));
      engine.setBars([bar('2026-12-07'), bar('2026-12-08'), bar('2026-12-09')]);
      library.indicators = [{ id: 'finai_formula_preview', paneId: 'pv', figures: [{ key: 'v', title: 'Formula', type: 'line' }], result: [{ v: 1 }, { v: 2 }, { v: 3 }] }];
      library.panes = { candle_pane: { top: 0, height: 300 }, pv: { top: 301, height: 100 } };
      const boxes: PaneBox[][] = [];
      const readouts: IndicatorReadouts[] = [];
      engine.onPanes((p) => boxes.push(p));
      engine.onIndicators((r) => readouts.push(r));
      const resized: Array<Record<string, number>> = [];
      engine.onPaneResize((h) => resized.push(h));
      engine.previewFormula(preview);
      await tick();
      expect(last(boxes)).toContainEqual({ id: 'finai_formula_preview', top: 301, height: 100 });
      expect(last(readouts)?.finai_formula_preview).toEqual([{ key: 'v', title: 'Formula', type: 'line', value: 3 }]);
      // A drag of its separator is not a saved height: it is not in the layout.
      library.panes.pv = { top: 301, height: 160 };
      library.actions.get('onPaneDrag')?.();
      document.dispatchEvent(new Event('pointerup'));
      expect(resized).toEqual([]);
      engine.previewFormula(null);
      await tick();
      expect(last(readouts)).not.toHaveProperty('finai_formula_preview');
    });

    it('in the price pane has readouts and no pane box', async () => {
      const engine = createKlineEngine(document.createElement('div'));
      engine.setBars([bar('2026-12-07'), bar('2026-12-08')]);
      library.indicators = [{ id: 'finai_formula_preview', paneId: 'candle_pane', figures: [{ key: 'v', title: 'Formula', type: 'line' }], result: [{ v: 1 }, { v: 2 }] }];
      library.panes = { candle_pane: { top: 0, height: 300 } };
      const boxes: PaneBox[][] = [];
      const readouts: IndicatorReadouts[] = [];
      engine.onPanes((p) => boxes.push(p));
      engine.onIndicators((r) => readouts.push(r));
      engine.previewFormula({ ...preview, plotIn: 'price' });
      await tick();
      expect(last(boxes)?.map((b) => b.id)).toEqual(['price']);
      expect(last(readouts)?.finai_formula_preview?.[0]?.value).toBe(2);
    });

    it('follows the index like any formula, and goes with the chart', () => {
      const engine = createKlineEngine(document.createElement('div'));
      engine.previewFormula(preview);
      library.overrideIndicator.mockClear();
      engine.setNifty(new Map([['2026-01-05', 24_000]]));
      expect(overridden()).toMatchObject({ id: 'finai_formula_preview', extendData: { niftyVersion: 1 } });
      engine.destroy();
      library.removeIndicator.mockClear();
      engine.previewFormula(null);
      expect(library.removeIndicator).not.toHaveBeenCalled();
    });
  });
});

describe('createKlineEngine price pane floor', () => {
  // The squeeze takes a few turns (it asks, the library lays out, it looks again).
  const tick = () => new Promise((resolve) => setTimeout(resolve, 40));
  const rsi = config({ id: 'rsi', kind: 'rsi', params: [14], pane: 'own' });
  const macd = config({ id: 'macd', kind: 'macd', params: [12, 26, 9], pane: 'own' });

  beforeEach(() => {
    library.actions.clear();
    library.dom = document.createElement('div');
    library.width = 800;
    library.setPaneOptions.mockClear();
    library.indicators = [
      { id: 'rsi', paneId: 'p1', figures: [], result: [] },
      { id: 'macd', paneId: 'p2', figures: [], result: [] },
    ];
    library.panes = { candle_pane: { top: 0, height: 100 }, p1: { top: 101, height: 100 }, p2: { top: 202, height: 100 } };
  });
  afterEach(() => {
    library.chartHeight = 800;
  });

  it('squeezes the indicator panes so the price pane keeps room for its candles, on a short chart', async () => {
    library.chartHeight = 300;
    const engine = createKlineEngine(document.createElement('div'));
    engine.addIndicator(rsi);
    engine.addIndicator(macd);
    await tick();
    const squeezed = library.setPaneOptions.mock.calls.map(([o]) => o as { id: string; height: number });
    expect([...new Set(squeezed.map((o) => o.id))].sort()).toEqual(['p1', 'p2']);
    squeezed.forEach((o) => expect(o.height).toBeLessThan(100));
    squeezed.forEach((o) => expect(o.height).toBeGreaterThanOrEqual(48));
  });

  it('leaves them alone when the chart is tall enough, and gives them back what they asked for when it grows', async () => {
    const engine = createKlineEngine(document.createElement('div'));
    engine.setPaneHeight('rsi', 140);
    engine.addIndicator(rsi);
    engine.addIndicator(macd);
    await tick();
    expect(library.setPaneOptions).not.toHaveBeenCalledWith(expect.objectContaining({ id: 'p2' }));
    library.chartHeight = 300;
    library.panes.p1 = { top: 101, height: 140 };
    engine.resize();
    await tick();
    const shrunk = library.setPaneOptions.mock.calls.map(([o]) => o as { id: string; height: number }).filter((o) => o.id === 'p1');
    expect(last(shrunk)?.height).toBeLessThan(140);
    library.setPaneOptions.mockClear();
    library.chartHeight = 900;
    library.panes.p1 = { top: 101, height: last(shrunk)?.height ?? 0 };
    engine.resize();
    await tick();
    expect(library.setPaneOptions).toHaveBeenCalledWith({ id: 'p1', height: 140 });
  });

  describe('when a height is set from outside the squeeze (a drag, and its undo and redo)', () => {
    const CHART = 300;
    /** What the candle pane is left with: the chart, less the axis, the hairlines and the panes under it. */
    const priceHeight = () => CHART - 40 - 2 * 2 - (library.panes.p1.height + library.panes.p2.height);

    beforeEach(() => {
      library.chartHeight = CHART;
      // The library does what it is asked, so what the adapter does next is read from the panes as they are.
      library.setPaneOptions.mockImplementation(({ id, height }: { id: string; height: number }) => {
        library.panes[id] = { ...library.panes[id], height };
      });
    });
    afterEach(() => library.setPaneOptions.mockReset());

    async function squeezed() {
      const engine = createKlineEngine(document.createElement('div'));
      engine.addIndicator(rsi);
      engine.addIndicator(macd);
      await tick();
      expect(priceHeight()).toBeGreaterThanOrEqual(140);
      return engine;
    }

    it('keeps the candle pane its floor when a drag is undone and done again', async () => {
      const engine = await squeezed();
      // The drag: the user makes the first pane taller, and lets go.
      library.panes.p1 = { top: 101, height: 120 };
      library.actions.get('onPaneDrag')?.();
      document.dispatchEvent(new Event('pointerup'));
      // Undo puts the height it started with back (none saved: the one a pane starts with), and redo the dragged one.
      engine.setPaneHeight('rsi', null);
      await tick();
      expect(priceHeight()).toBeGreaterThanOrEqual(140);
      engine.setPaneHeight('rsi', 120);
      await tick();
      expect(priceHeight()).toBeGreaterThanOrEqual(140);
      engine.setPaneHeight('rsi', null);
      await tick();
      expect(priceHeight()).toBeGreaterThanOrEqual(140);
    });

    it('does not ask the library for a height for ever when it will not give it', async () => {
      library.setPaneOptions.mockImplementation(() => undefined);
      const engine = createKlineEngine(document.createElement('div'));
      engine.addIndicator(rsi);
      engine.addIndicator(macd);
      await tick();
      await tick();
      const asked = library.setPaneOptions.mock.calls.length;
      await tick();
      expect(library.setPaneOptions.mock.calls.length).toBe(asked);
      expect(asked).toBeLessThanOrEqual(8);
    });

    it('lets a dragged pane keep its height while the chart holds it with the floor', async () => {
      library.chartHeight = 800;
      const engine = createKlineEngine(document.createElement('div'));
      engine.addIndicator(rsi);
      engine.addIndicator(macd);
      await tick();
      library.panes.p1 = { top: 101, height: 160 };
      library.actions.get('onPaneDrag')?.();
      document.dispatchEvent(new Event('pointerup'));
      library.setPaneOptions.mockClear();
      engine.resize();
      await tick();
      expect(library.setPaneOptions).not.toHaveBeenCalled();
    });
  });
});
