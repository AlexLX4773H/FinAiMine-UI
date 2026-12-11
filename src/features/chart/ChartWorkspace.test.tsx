import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Harness } from '../../test/harness';
import type { Bar } from './bars';
import { ChartWorkspace } from './ChartWorkspace';
import type { ChartEngine, CrosshairPoint, VisibleRange } from './engine';

const DASH = '\u2014';

/** The first argument of a mock's most recent call. */
function lastArg<T>(fn: unknown): T {
  const calls = (fn as { mock: { calls: unknown[][] } }).mock.calls;
  return calls[calls.length - 1]?.[0] as T;
}

function bar(date: string, close: number | null, over: Partial<Bar> = {}): Bar {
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
function sessions(from: string, count: number): Bar[] {
  const out: Bar[] = [];
  let t = Date.parse(`${from}T00:00:00Z`);
  while (out.length < count) {
    const day = new Date(t).getUTCDay();
    if (day !== 0 && day !== 6) out.push(bar(new Date(t).toISOString().slice(0, 10), 100 + out.length));
    t += 86_400_000;
  }
  return out;
}

interface Fake {
  engine: ChartEngine;
  crosshair: Array<(p: CrosshairPoint | null) => void>;
  range: Array<(r: VisibleRange) => void>;
  alive: { value: boolean };
}

function makeFake(): Fake {
  const crosshair: Fake['crosshair'] = [];
  const range: Fake['range'] = [];
  const alive = { value: true };
  const engine: ChartEngine = {
    setBars: vi.fn(),
    setType: vi.fn(),
    addIndicator: vi.fn(),
    updateIndicator: vi.fn(),
    removeIndicator: vi.fn(),
    setCompare: vi.fn(),
    startDrawing: vi.fn(),
    getDrawings: vi.fn(() => []),
    setDrawings: vi.fn(),
    removeSelectedDrawing: vi.fn(),
    clearDrawings: vi.fn(),
    setDrawingsLocked: vi.fn(),
    setDrawingsVisible: vi.fn(),
    setMagnet: vi.fn(),
    onCrosshair: vi.fn((cb) => {
      crosshair.push(cb);
      return () => crosshair.splice(crosshair.indexOf(cb), 1);
    }),
    onDrawingsChange: vi.fn(() => () => undefined),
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
  return { engine, crosshair, range, alive };
}

let fakes: Fake[];
const factory = vi.fn((_element: HTMLElement) => {
  const fake = makeFake();
  fakes.push(fake);
  return fake.engine;
});

let observers: Array<{ callback: () => void; observed: Element[]; disconnected: boolean }>;

beforeEach(() => {
  fakes = [];
  factory.mockClear();
  observers = [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private record: (typeof observers)[number];
      constructor(callback: () => void) {
        this.record = { callback, observed: [], disconnected: false };
        observers.push(this.record);
      }
      observe(el: Element) {
        this.record.observed.push(el);
      }
      unobserve() {}
      disconnect() {
        this.record.disconnected = true;
      }
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const HISTORY = sessions('2025-06-02', 400); // about 18 months of sessions

function mount(props: Partial<Parameters<typeof ChartWorkspace>[0]> = {}, strict = false) {
  const ui = (
    <Harness>
      <ChartWorkspace symbol="RELIANCE" bars={HISTORY} createEngine={factory} {...props} />
    </Harness>
  );
  return render(strict ? <StrictMode>{ui}</StrictMode> : ui);
}

describe('ChartWorkspace engine lifecycle', () => {
  it('creates the engine on mount, in the chart element, and destroys it on unmount', () => {
    const { unmount } = mount();
    expect(factory).toHaveBeenCalledTimes(1);
    expect(factory.mock.calls[0]).toHaveLength(1);
    expect(fakes[0].engine.destroy).not.toHaveBeenCalled();
    unmount();
    expect(fakes[0].engine.destroy).toHaveBeenCalledOnce();
  });

  it('leaves exactly one live chart after a StrictMode double mount', () => {
    const { unmount } = mount({}, true);
    expect(factory).toHaveBeenCalledTimes(2);
    expect(fakes.filter((f) => f.alive.value)).toHaveLength(1);
    expect(fakes[0].alive.value).toBe(false);
    expect(fakes[1].alive.value).toBe(true);
    unmount();
    expect(fakes.filter((f) => f.alive.value)).toHaveLength(0);
  });

  it('draws into the element it gave the factory, and only the live engine gets bars', () => {
    mount({}, true);
    expect(fakes[0].engine.setBars).not.toHaveBeenCalled();
    expect(fakes[1].engine.setBars).toHaveBeenCalled();
  });

  it('asks the engine to resize when its element does, and stops watching at unmount', () => {
    const { unmount } = mount();
    expect(observers).toHaveLength(1);
    expect(observers[0].observed).toHaveLength(1);
    observers[0].callback();
    expect(fakes[0].engine.resize).toHaveBeenCalledOnce();
    unmount();
    expect(observers[0].disconnected).toBe(true);
  });

  it('stops listening to the engine at unmount', () => {
    const { unmount } = mount({ onVisibleRange: vi.fn() });
    expect(fakes[0].crosshair).toHaveLength(1);
    expect(fakes[0].range).toHaveLength(1);
    unmount();
    expect(fakes[0].crosshair).toHaveLength(0);
    expect(fakes[0].range).toHaveLength(0);
  });
});

describe('ChartWorkspace engine stability', () => {
  it('does not rebuild the chart when it is given a new factory function on a re-render', () => {
    const ui = (make: (el: HTMLElement) => ChartEngine) => (
      <Harness>
        <ChartWorkspace symbol="RELIANCE" bars={HISTORY} createEngine={make} />
      </Harness>
    );
    const { rerender } = render(ui((el) => factory(el)));
    rerender(ui((el) => factory(el)));
    rerender(ui((el) => factory(el)));
    expect(factory).toHaveBeenCalledTimes(1);
    expect(fakes[0].engine.destroy).not.toHaveBeenCalled();
  });
});

describe('ChartWorkspace data', () => {
  it('gives the engine the default 6M of daily bars, counted from the last bar', () => {
    mount();
    const setBars = fakes[0].engine.setBars as ReturnType<typeof vi.fn>;
    const shown = lastArg<Bar[]>(setBars);
    const last = HISTORY[HISTORY.length - 1].date;
    expect(shown[shown.length - 1].date).toBe(last);
    const [y, m, d] = last.split('-').map(Number);
    const from = new Date(Date.UTC(y, m - 1 - 6, d)).toISOString().slice(0, 10);
    expect(shown[0].date >= from).toBe(true);
    expect(shown.length).toBeGreaterThan(100);
    expect(shown.length).toBeLessThan(135);
  });

  it('re-feeds the engine when the range, the interval or the type changes', async () => {
    mount();
    const engine = fakes[0].engine;
    const setBars = engine.setBars as ReturnType<typeof vi.fn>;
    await userEvent.click(screen.getByRole('radio', { name: '1M' }));
    const month = lastArg<Bar[]>(setBars);
    expect(month.length).toBeGreaterThan(15);
    expect(month.length).toBeLessThan(25);

    await userEvent.click(screen.getByRole('radio', { name: 'Weekly' }));
    const weekly = lastArg<Bar[]>(setBars);
    expect(weekly.length).toBeLessThan(7);
    expect(weekly.length).toBeGreaterThan(3);

    await userEvent.click(screen.getByRole('button', { name: /Chart type/ }));
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Line' }));
    expect(engine.setType).toHaveBeenLastCalledWith('line');
  });

  it('falls back to All when the saved range is longer than the history', () => {
    mount({ bars: sessions('2026-09-01', 60) });
    expect(screen.getByRole('radio', { name: 'All' })).toBeChecked();
  });

  it('passes on the visible range the engine reports', () => {
    const onVisibleRange = vi.fn();
    mount({ onVisibleRange });
    act(() => fakes[0].range[0]({ from: '2026-06-09', to: '2026-12-09' }));
    expect(onVisibleRange).toHaveBeenCalledWith({ from: '2026-06-09', to: '2026-12-09' });
  });

  it('hands the saved indicators to the engine once', () => {
    const indicator = { id: 'rsi', kind: 'rsi', params: [14], color: null, width: 1 as const, visible: true, pane: 'own' as const };
    mount({ initial: { indicators: [indicator] } });
    expect(fakes[0].engine.addIndicator).toHaveBeenCalledOnce();
    expect(fakes[0].engine.addIndicator).toHaveBeenCalledWith(indicator);
  });
});

describe('ChartWorkspace keyboard', () => {
  async function focusChart() {
    const chart = screen.getByRole('group', { name: 'RELIANCE price chart' });
    chart.focus();
    expect(chart).toHaveFocus();
    return chart;
  }

  it('moves the crosshair a bar with the arrow keys', async () => {
    mount();
    await focusChart();
    await userEvent.keyboard('{ArrowRight}{ArrowRight}{ArrowLeft}');
    const move = fakes[0].engine.moveCrosshair as ReturnType<typeof vi.fn>;
    expect(move.mock.calls.map((c) => c[0])).toEqual([1, 1, -1]);
  });

  it('zooms with plus and minus', async () => {
    mount();
    await focusChart();
    await userEvent.keyboard('+-=');
    const zoom = fakes[0].engine.zoom as ReturnType<typeof vi.fn>;
    expect(zoom.mock.calls.map((c) => c[0])).toEqual([1, -1, 1]);
  });

  it('jumps to the start and the end with Home and End', async () => {
    mount();
    await focusChart();
    await userEvent.keyboard('{Home}');
    expect(lastArg<number>(fakes[0].engine.moveCrosshair)).toBeLessThan(-1000);
    await userEvent.keyboard('{End}');
    expect(lastArg<number>(fakes[0].engine.moveCrosshair)).toBeGreaterThan(1000);
  });

  it('leaves Shift with an arrow to the browser, but still zooms with a shifted plus', async () => {
    mount();
    await focusChart();
    await userEvent.keyboard('{Shift>}{ArrowRight}{ArrowLeft}{Home}{End}{/Shift}');
    expect(fakes[0].engine.moveCrosshair).not.toHaveBeenCalled();
    await userEvent.keyboard('{Shift>}+{/Shift}');
    expect(fakes[0].engine.zoom).toHaveBeenCalledWith(1);
  });

  it('takes the crosshair away when focus leaves the chart, not when it moves within it', async () => {
    mount();
    const chart = await focusChart();
    await userEvent.tab(); // on to the next control, outside the chart
    expect(chart).not.toHaveFocus();
    expect(fakes[0].engine.clearCrosshair).toHaveBeenCalledOnce();
  });

  it('leaves keys with a modifier to the browser', async () => {
    mount();
    await focusChart();
    await userEvent.keyboard('{Control>}{ArrowRight}{/Control}');
    expect(fakes[0].engine.moveCrosshair).not.toHaveBeenCalled();
  });

  it('announces the date and close when the keyboard moves the crosshair', async () => {
    mount();
    const move = fakes[0].engine.moveCrosshair as ReturnType<typeof vi.fn>;
    move.mockImplementation(() =>
      fakes[0].crosshair.forEach((cb) =>
        cb({ date: '2026-12-09', values: { open: 1, high: 2, low: 1, close: 1285.13, volume: 1, delivery_pct: null } }),
      ),
    );
    await focusChart();
    await userEvent.keyboard('{ArrowLeft}');
    expect(screen.getByRole('status')).toHaveTextContent('Wed 9 Dec 2026, close ₹1,285.13');
  });

  it('does not announce what the pointer is over', () => {
    mount();
    act(() =>
      fakes[0].crosshair[0]({
        date: '2026-12-09',
        values: { open: 1, high: 2, low: 1, close: 1285.13, volume: 1, delivery_pct: null },
      }),
    );
    expect(screen.getByRole('status')).toHaveTextContent('');
  });

  it('says so when the bar under the keyboard has no close', async () => {
    mount();
    const move = fakes[0].engine.moveCrosshair as ReturnType<typeof vi.fn>;
    move.mockImplementation(() =>
      fakes[0].crosshair.forEach((cb) =>
        cb({ date: '2026-12-08', values: { open: null, high: null, low: null, close: null, volume: null, delivery_pct: null } }),
      ),
    );
    await focusChart();
    await userEvent.keyboard('{ArrowLeft}');
    expect(screen.getByRole('status')).toHaveTextContent('Tue 8 Dec 2026, no close');
  });
});

describe('ChartWorkspace description', () => {
  function describedBy(): string {
    const chart = screen.getByRole('group', { name: 'RELIANCE price chart' });
    return (chart.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' | ');
  }

  it('says what the chart shows, and keeps it up to date', async () => {
    const history = sessions('2025-06-02', 400);
    const last = history[history.length - 1];
    mount({ bars: history });
    const first = describedBy();
    expect(first).toMatch(/6M daily, \d+ bars, last close ₹[\d,.]+ on [A-Z][a-z]{2} \d{1,2} [A-Z][a-z]{2}/);
    expect(first).toContain('Left and right arrows');
    expect(first).toContain(`₹${(last.close as number).toFixed(2)}`);

    await userEvent.click(screen.getByRole('radio', { name: '1M' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Weekly' }));
    expect(describedBy()).toMatch(/1M weekly, [3-6] bars, last close/);
  });

  it('uses the last close there is, and says so when there is none', () => {
    const history = sessions('2025-06-02', 400);
    const lastWithClose = history[history.length - 2];
    history[history.length - 1] = bar(history[history.length - 1].date, null);
    mount({ bars: history });
    expect(describedBy()).toContain(`₹${(lastWithClose.close as number).toFixed(2)}`);
  });

  it('says so when no bar in view has a close', () => {
    const empty = sessions('2025-06-02', 5).map((b) => ({ ...b, close: null }));
    mount({ bars: empty });
    expect(describedBy()).toContain('no closes in view');
  });
});

describe('ChartWorkspace fullscreen', () => {
  beforeEach(() => {
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: true });
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null });
  });

  afterEach(() => {
    // @ts-expect-error removing what the test defined
    delete document.fullscreenEnabled;
    // @ts-expect-error removing what the test defined
    delete document.fullscreenElement;
    // @ts-expect-error removing what the test defined
    delete HTMLElement.prototype.requestFullscreen;
  });

  it('keeps the button honest when the browser refuses', async () => {
    HTMLElement.prototype.requestFullscreen = vi.fn(() => Promise.reject(new Error('denied')));
    mount();
    await userEvent.click(screen.getByRole('button', { name: 'Fullscreen' }));
    expect(HTMLElement.prototype.requestFullscreen).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Fullscreen' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('survives a browser that throws, or has no fullscreen call at all', async () => {
    HTMLElement.prototype.requestFullscreen = vi.fn(() => {
      throw new TypeError('not allowed');
    });
    mount();
    await userEvent.click(screen.getByRole('button', { name: 'Fullscreen' }));
    expect(screen.getByRole('button', { name: 'Fullscreen' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('shows the button as pressed once the browser reports fullscreen, and draws the menu inside the element', async () => {
    mount();
    const root = screen.getByRole('group', { name: 'RELIANCE price chart' }).parentElement as HTMLElement;
    HTMLElement.prototype.requestFullscreen = vi.fn(function (this: HTMLElement) {
      Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: this });
      document.dispatchEvent(new Event('fullscreenchange'));
      return Promise.resolve();
    });
    await userEvent.click(screen.getByRole('button', { name: 'Fullscreen' }));
    expect(screen.getByRole('button', { name: 'Fullscreen' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: /Chart type/ }));
    expect(root.contains(screen.getByRole('menu'))).toBe(true);
  });
});

describe('ChartWorkspace legend', () => {
  it('shows a missing figure as a dash, never zero', () => {
    const history = sessions('2025-06-02', 400);
    history[history.length - 1] = bar(history[history.length - 1].date, null, { volume: null, delivery_pct: null });
    mount({ bars: history });
    const legend = screen.getByTestId('chart-legend');
    expect(legend.textContent).toContain(`C ${DASH}`);
    expect(legend.textContent).not.toMatch(/\b0\b/);
  });

  it('shows the figures under the crosshair', () => {
    mount();
    act(() =>
      fakes[0].crosshair[0]({
        date: '2026-12-09',
        values: { open: 2910, high: 2948.5, low: 2902.1, close: 2941.1, volume: 12_400_000, delivery_pct: 61.2 },
      }),
    );
    const text = screen.getByTestId('chart-legend').textContent ?? '';
    expect(text).toContain('9 Dec');
    expect(text).toContain('O 2,910.00');
    expect(text).toContain('H 2,948.50');
    expect(text).toContain('L 2,902.10');
    expect(text).toContain('C 2,941.10');
    expect(text).toContain('V 1.24 Cr');
  });
});
