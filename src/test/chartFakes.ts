// A fake chart engine and a few bars, shared by the tests of the workspace around the chart.
import { beforeEach, vi } from 'vitest';
import type { Bar } from '../features/chart/bars';
import type {
  ChartEngine,
  CompareReadout,
  CrosshairPoint,
  DrawingSelection,
  DrawingTool,
  IndicatorReadouts,
  NoteEdit,
  PaneBox,
  VisibleRange,
} from '../features/chart/engine';

/** The first argument of a mock's most recent call. */
export function lastArg<T>(fn: unknown): T {
  const calls = (fn as { mock: { calls: unknown[][] } }).mock.calls;
  return calls[calls.length - 1]?.[0] as T;
}

export function bar(date: string, close: number | null, over: Partial<Bar> = {}): Bar {
  return {
    date,
    open: close,
    high: close === null ? null : close + 2,
    low: close === null ? null : close - 2,
    close,
    volume: 12_400_000,
    delivery_pct: 61.2,
    delivery_spike: false,
    avg_sentiment: null,
    news_count: null,
    ...over,
  };
}

/** Weekdays only, from `from` for `count` sessions. */
export function sessions(from: string, count: number): Bar[] {
  const out: Bar[] = [];
  let t = Date.parse(`${from}T00:00:00Z`);
  while (out.length < count) {
    const day = new Date(t).getUTCDay();
    if (day !== 0 && day !== 6) out.push(bar(new Date(t).toISOString().slice(0, 10), 100 + out.length));
    t += 86_400_000;
  }
  return out;
}

export interface Fake {
  engine: ChartEngine;
  crosshair: Array<(p: CrosshairPoint | null) => void>;
  range: Array<(r: VisibleRange) => void>;
  readouts: Array<(r: IndicatorReadouts) => void>;
  panes: Array<(p: PaneBox[]) => void>;
  compare: Array<(r: CompareReadout) => void>;
  resize: Array<(heights: Record<string, number>) => void>;
  /** The listeners of `onDrawingsChange`; call them as the engine does when a drawing change is finished. */
  drawingChange: Array<() => void>;
  tool: Array<(tool: DrawingTool | null) => void>;
  selection: Array<(selection: DrawingSelection | null) => void>;
  note: Array<(edit: NoteEdit) => void>;
  /** What `getDrawings` answers with, and what `setDrawings` sets. */
  drawings: { value: unknown[] };
  alive: { value: boolean };
}

export function makeFake(): Fake {
  const crosshair: Fake['crosshair'] = [];
  const range: Fake['range'] = [];
  const readouts: Fake['readouts'] = [];
  const panes: Fake['panes'] = [];
  const compare: Fake['compare'] = [];
  const resize: Fake['resize'] = [];
  const drawingChange: Fake['drawingChange'] = [];
  const tool: Fake['tool'] = [];
  const selection: Fake['selection'] = [];
  const note: Fake['note'] = [];
  const drawings: Fake['drawings'] = { value: [] };
  const alive = { value: true };
  /** A listener list with the way to leave it. */
  const listen = <T,>(list: T[]) =>
    vi.fn((cb: T) => {
      list.push(cb);
      return () => list.splice(list.indexOf(cb), 1);
    });
  const engine: ChartEngine = {
    setSeriesKind: vi.fn(),
    setBars: vi.fn(),
    updateBars: vi.fn(),
    setIntraday: vi.fn(),
    setPrevClose: vi.fn(),
    setBarSize: vi.fn(),
    setRange: vi.fn(),
    setNifty: vi.fn(),
    setType: vi.fn(),
    addIndicator: vi.fn(),
    updateIndicator: vi.fn(),
    removeIndicator: vi.fn(),
    previewFormula: vi.fn(),
    setPaneHeight: vi.fn(),
    setCompare: vi.fn(),
    startDrawing: vi.fn(),
    cancelDrawing: vi.fn(),
    getDrawings: vi.fn(() => drawings.value),
    setDrawings: vi.fn((d: unknown[]) => {
      drawings.value = d;
    }),
    removeSelectedDrawing: vi.fn(),
    cycleDrawing: vi.fn(() => null),
    deselectDrawing: vi.fn(),
    clearDrawings: vi.fn(),
    styleSelectedDrawing: vi.fn(),
    finishNote: vi.fn(),
    setDrawingsLocked: vi.fn(),
    setDrawingsVisible: vi.fn(),
    setMagnet: vi.fn(),
    onCrosshair: vi.fn((cb) => {
      crosshair.push(cb);
      return () => crosshair.splice(crosshair.indexOf(cb), 1);
    }),
    onDrawingsChange: listen(drawingChange),
    onDrawingTool: listen(tool),
    onDrawingSelection: listen(selection),
    onNoteEdit: listen(note),
    onIndicators: vi.fn((cb) => {
      readouts.push(cb);
      return () => readouts.splice(readouts.indexOf(cb), 1);
    }),
    readIndicatorsAt: vi.fn(() => ({})),
    onCompare: listen(compare),
    onPanes: vi.fn((cb) => {
      panes.push(cb);
      return () => panes.splice(panes.indexOf(cb), 1);
    }),
    onPaneResize: vi.fn((cb) => {
      resize.push(cb);
      return () => resize.splice(resize.indexOf(cb), 1);
    }),
    onVisibleRange: vi.fn((cb) => {
      range.push(cb);
      return () => range.splice(range.indexOf(cb), 1);
    }),
    clearCrosshair: vi.fn(),
    moveCrosshair: vi.fn(),
    zoom: vi.fn(),
    scrollToEnd: vi.fn(),
    resize: vi.fn(),
    destroy: vi.fn(() => {
      alive.value = false;
    }),
  };
  return { engine, crosshair, range, readouts, panes, compare, resize, drawingChange, tool, selection, note, drawings, alive };
}

/**
 * For a test file that renders the workspace: `factory` makes a fake engine for each chart, and `fakes` holds the ones
 * of the running test. Also gives the page the ResizeObserver jsdom lacks; the file unstubs its globals after each test.
 */
export function setupChartFakes() {
  const fakes: Fake[] = [];
  const factory = vi.fn((_element: HTMLElement): ChartEngine => {
    const fake = makeFake();
    fakes.push(fake);
    return fake.engine;
  });
  beforeEach(() => {
    fakes.length = 0;
    factory.mockClear();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  });
  return { fakes, factory };
}
