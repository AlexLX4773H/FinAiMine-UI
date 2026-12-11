import type { Options } from 'klinecharts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../styles/tokens.css';
import type { Bar } from './bars';
import { buildRows, createKlineEngine } from './kline';

// The library draws on a canvas, which jsdom has not got: the calls the adapter makes are what is checked here.
const library = vi.hoisted(() => ({
  options: undefined as Options | undefined,
  actions: new Map<string, (data?: unknown) => void>(),
  dom: undefined as HTMLElement | undefined,
  width: 800,
  setBarSpace: vi.fn(),
}));

vi.mock('klinecharts', () => {
  const overrides: Record<string, unknown> = {
    getDom: () => library.dom,
    subscribeAction: (type: string, cb: (data?: unknown) => void) => library.actions.set(type, cb),
    convertFromPixel: () => [{ dataIndex: 1 }],
    getSize: () => ({ width: library.width, height: 400, left: 0, right: library.width, top: 0, bottom: 400 }),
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
