import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../styles/tokens.css';
import { Harness } from '../../test/harness';
import { seededPrefs } from '../../test/seededPrefs';
import type { ChartLayout } from '../../lib/prefs/schema';
import { dataSource } from '../../data/source';
import { UnavailableError } from '../../data/errors';
import { bar, lastArg, makeFake, sessions, type Fake } from '../../test/chartFakes';
import type { Bar } from './bars';
import { ChartWorkspace, RANGE_FALLBACK_MS } from './ChartWorkspace';
import type { ChartEngine } from './engine';

const DASH = '\u2014';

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

function mount(props: Partial<Parameters<typeof ChartWorkspace>[0]> & { initial?: Partial<ChartLayout> } = {}, strict = false) {
  const { initial, ...rest } = props;
  const ui = (
    <Harness controller={seededPrefs(initial).controller}>
      <ChartWorkspace symbol="RELIANCE" bars={HISTORY} createEngine={factory} {...rest} />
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
    // The chart's element is watched for the engine, the drawing bar watches its own height (for the fade where it scrolls),
    // and the toolbar its own width (for what it moves into the overflow menu).
    expect(observers).toHaveLength(3);
    observers.forEach((o) => expect(o.observed).toHaveLength(1));
    observers.forEach((o) => o.callback());
    expect(fakes[0].engine.resize).toHaveBeenCalledOnce();
    unmount();
    observers.forEach((o) => expect(o.disconnected).toBe(true));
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
  it('gives the engine all of the history, and the default 6M as its window, counted from the last bar', () => {
    mount();
    const setBars = fakes[0].engine.setBars as ReturnType<typeof vi.fn>;
    const setRange = fakes[0].engine.setRange as ReturnType<typeof vi.fn>;
    const all = lastArg<Bar[]>(setBars);
    expect(all).toHaveLength(HISTORY.length);
    const last = HISTORY[HISTORY.length - 1].date;
    expect(all[all.length - 1].date).toBe(last);
    const [y, m, d] = last.split('-').map(Number);
    const from = new Date(Date.UTC(y, m - 1 - 6, d)).toISOString().slice(0, 10);
    const start = lastArg<string>(setRange);
    expect(start >= from).toBe(true);
    const inWindow = all.filter((b) => b.date >= start);
    expect(inWindow.length).toBeGreaterThan(100);
    expect(inWindow.length).toBeLessThan(135);
    // The window opens on a real session: the first one on or after the date.
    expect(all.some((b) => b.date === start)).toBe(true);
  });

  it('moves the window when the range changes, and re-feeds the bars when the interval does', async () => {
    mount();
    const engine = fakes[0].engine;
    const setBars = engine.setBars as ReturnType<typeof vi.fn>;
    const setRange = engine.setRange as ReturnType<typeof vi.fn>;
    const sent = setBars.mock.calls.length;
    await userEvent.click(screen.getByRole('radio', { name: '1M' }));
    const month = HISTORY.filter((b) => b.date >= lastArg<string>(setRange));
    expect(month.length).toBeGreaterThan(15);
    expect(month.length).toBeLessThan(25);
    // A range is a window: the chart is not given other bars for it.
    expect(setBars).toHaveBeenCalledTimes(sent);

    await userEvent.click(screen.getByRole('radio', { name: 'Weekly' }));
    const weekly = lastArg<Bar[]>(setBars);
    expect(weekly.length).toBeGreaterThan(50);
    expect(weekly.length).toBeLessThan(HISTORY.length / 4);
    const weeksInRange = weekly.filter((b) => b.date >= lastArg<string>(setRange));
    expect(weeksInRange.length).toBeLessThan(7);
    expect(weeksInRange.length).toBeGreaterThan(3);

    await userEvent.click(screen.getByRole('button', { name: /Chart type/ }));
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Line' }));
    expect(engine.setType).toHaveBeenLastCalledWith('line');
  });

  it('draws daily bars on 1W/2W and restores the saved weekly interval on a longer range', async () => {
    mount({ initial: { range: '6M', interval: 'W' } });
    const engine = fakes[0].engine;
    expect(lastArg(engine.setBarSize)).toBe('W');

    await userEvent.click(screen.getByRole('radio', { name: '1W' }));
    expect(lastArg(engine.setBarSize)).toBe('D');
    expect(screen.getByRole('radio', { name: 'Weekly' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('radio', { name: 'Monthly' })).toHaveAttribute('aria-disabled', 'true');

    await userEvent.click(screen.getByRole('radio', { name: '3M' }));
    expect(lastArg(engine.setBarSize)).toBe('W');
    expect(screen.getByRole('radio', { name: 'Weekly' })).toBeChecked();
  });

  it('draws daily bars on 1M when monthly is saved and restores monthly on 2M', async () => {
    mount({ initial: { range: '6M', interval: 'M' } });
    const engine = fakes[0].engine;
    expect(lastArg(engine.setBarSize)).toBe('M');

    await userEvent.click(screen.getByRole('radio', { name: '1M' }));
    expect(lastArg(engine.setBarSize)).toBe('D');
    expect(screen.getByRole('radio', { name: 'Monthly' })).toHaveAttribute('aria-disabled', 'true');

    await userEvent.click(screen.getByRole('radio', { name: '2M' }));
    expect(lastArg(engine.setBarSize)).toBe('M');
    expect(screen.getByRole('radio', { name: 'Monthly' })).toBeChecked();
  });

  it('hides drawings and daily-only indicators on intraday views and restores them on longer ranges', async () => {
    const spy = vi.spyOn(dataSource, 'stockIntraday').mockResolvedValue({
      symbol: 'RELIANCE',
      source: 'test',
      interval_min: 5,
      sessions: ['2026-12-09'],
      prev_close: 1000,
      bars: [
        { t: Date.parse('2026-12-09T03:45:00Z') / 1000, open: 1001, high: 1005, low: 1000, close: 1004, volume: 100 },
        { t: Date.parse('2026-12-09T03:50:00Z') / 1000, open: 1004, high: 1006, low: 1003, close: 1005, volume: 120 },
      ],
      market: 'closed',
      status: 'final',
      updated_at: '2026-12-09T15:30:00+05:30',
      next_refresh_at: null,
    });
    mount({ initial: { range: '6M', interval: 'D' } });
    const engine = fakes[0].engine;
    const setDrawingsVisible = engine.setDrawingsVisible as ReturnType<typeof vi.fn>;
    const setBars = engine.setBars as ReturnType<typeof vi.fn>;
    expect(lastArg(setDrawingsVisible)).toBe(true);
    expect(lastArg(setBars)).toHaveLength(HISTORY.length);

    const setDrawingsCalls = (engine.setDrawings as ReturnType<typeof vi.fn>).mock.calls.length;
    await userEvent.click(screen.getByRole('radio', { name: '1D' }));
    expect(await screen.findByTestId('intraday-skipped-indicators')).toBeInTheDocument();
    expect(screen.getByTestId('intraday-status')).toBeInTheDocument();
    expect(lastArg(setDrawingsVisible)).toBe(false);
    expect((engine.setDrawings as ReturnType<typeof vi.fn>).mock.calls.length).toBe(setDrawingsCalls);

    await userEvent.click(screen.getByRole('radio', { name: '3M' }));
    expect(screen.queryByTestId('intraday-skipped-indicators')).toBeNull();
    expect(lastArg(setDrawingsVisible)).toBe(true);
    spy.mockRestore();
  });

  it('never draws daily bars, legend values, visible range or table rows while 1D/2D/1W is loading or failed with nothing held', async () => {
    let resolveFirst: ((v: Awaited<ReturnType<typeof dataSource.stockIntraday>>) => void) | null = null;
    const spy = vi.spyOn(dataSource, 'stockIntraday').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFirst = resolve;
        }),
    );
    const onVisibleRange = vi.fn();
    const renderTable = vi.fn(({ bars: rows }: { bars: Bar[] }) => <div data-testid="table-count">{rows.length}</div>);
    const indicator = { id: 'sma1', kind: 'sma', params: [20], color: null, width: 1 as const, visible: true, pane: 'price' as const };
    const dailyOnly = { id: 'del1', kind: 'delivery_pct', params: [], color: null, width: 1 as const, visible: true, pane: 'own' as const };
    mount({
      initial: { range: '6M', interval: 'D', indicators: [indicator, dailyOnly], compare: ['nifty'] },
      onVisibleRange,
      renderTable,
    });
    const engine = fakes[0].engine;
    const setBars = engine.setBars as ReturnType<typeof vi.fn>;
    const setDrawingsVisible = engine.setDrawingsVisible as ReturnType<typeof vi.fn>;
    const setCompare = engine.setCompare as ReturnType<typeof vi.fn>;
    expect(lastArg<Bar[]>(setBars)).toHaveLength(HISTORY.length);

    // Switch to 1D while request is still pending.
    await userEvent.click(screen.getByRole('radio', { name: '1D' }));
    const loading = await screen.findByTestId('intraday-loading');
    expect(loading).toHaveTextContent("Loading today's prices");
    expect(loading).toHaveAttribute('role', 'status');
    expect(lastArg<Bar[]>(setBars)).toEqual([]);
    expect(lastArg(onVisibleRange)).toBeNull();
    expect(screen.getByTestId('chart-legend').textContent).toContain(`C ${DASH}`);
    expect(lastArg(setDrawingsVisible)).toBe(false);
    expect(lastArg(setCompare)).toEqual([]);

    // Open table view while still loading: must show 0 rows, never daily bars.
    await userEvent.click(screen.getByRole('button', { name: 'More' }));
    await userEvent.click(screen.getByRole('menuitemcheckbox', { name: 'View as table' }));
    expect(screen.getByTestId('table-count')).toHaveTextContent('0');
    await userEvent.click(screen.getByRole('button', { name: 'More' }));
    await userEvent.click(screen.getByRole('menuitemcheckbox', { name: 'View as table' }));

    // Resolve with real intraday bars: chart appears by itself.
    await act(async () => {
      resolveFirst?.({
        symbol: 'RELIANCE',
        source: 'test',
        interval_min: 5,
        sessions: ['2026-12-09'],
        prev_close: 1000,
        bars: [
          { t: Date.parse('2026-12-09T03:45:00Z') / 1000, open: 1001, high: 1005, low: 1000, close: 1004, volume: 100 },
        ],
        market: 'closed',
        status: 'final',
        updated_at: '2026-12-09T15:30:00+05:30',
        next_refresh_at: null,
      });
    });
    expect(await screen.findByTestId('intraday-status')).toBeInTheDocument();
    expect(screen.queryByTestId('intraday-loading')).toBeNull();
    expect(lastArg<Bar[]>(setBars)).toHaveLength(1);
    expect(screen.getByTestId('chart-legend').textContent).toContain('C 1,004.00');

    // Switch back to 6M: drawings, compare, and daily-only indicator survive untouched.
    await userEvent.click(screen.getByRole('radio', { name: '6M' }));
    expect(lastArg<Bar[]>(setBars)).toHaveLength(HISTORY.length);
    expect(lastArg(setDrawingsVisible)).toBe(true);
    expect((lastArg<unknown[]>(setCompare) ?? []).length).toBe(1);
    expect((engine.addIndicator as ReturnType<typeof vi.fn>).mock.calls.some((c) => c[0]?.kind === 'delivery_pct')).toBe(true);
    spy.mockRestore();
  });

  it('shows a retryable alert overlay on 500 with no bars held and recovers on Try again', async () => {
    const spy = vi
      .spyOn(dataSource, 'stockIntraday')
      .mockRejectedValueOnce(new UnavailableError('down', 500))
      .mockResolvedValueOnce({
        symbol: 'RELIANCE',
        source: 'test',
        interval_min: 5,
        sessions: ['2026-12-09'],
        prev_close: 1000,
        bars: [
          { t: Date.parse('2026-12-09T03:45:00Z') / 1000, open: 1001, high: 1005, low: 1000, close: 1004, volume: 100 },
        ],
        market: 'closed',
        status: 'final',
        updated_at: '2026-12-09T15:30:00+05:30',
        next_refresh_at: null,
      });
    const onVisibleRange = vi.fn();
    mount({ onVisibleRange, initial: { range: '6M', interval: 'D' } });
    const engine = fakes[0].engine;
    const setBars = engine.setBars as ReturnType<typeof vi.fn>;

    await userEvent.click(screen.getByRole('radio', { name: '1D' }));
    const errBox = await screen.findByTestId('intraday-error');
    // The rest of the page keeps showing the last day, not the range that was drawn before.
    const lastDay = HISTORY[HISTORY.length - 1].date;
    expect(onVisibleRange).toHaveBeenLastCalledWith({ from: lastDay, to: lastDay });
    expect(errBox).toHaveAttribute('role', 'alert');
    expect(errBox).toHaveTextContent(/Couldn't load intraday prices\. Trying again at \d{2}:\d{2}\./);
    expect(lastArg<Bar[]>(setBars)).toEqual([]);
    expect(screen.getByTestId('chart-legend').textContent).toContain(`C ${DASH}`);
    expect(screen.queryByTestId('intraday-status')).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('intraday-status')).toBeInTheDocument();
    expect(screen.queryByTestId('intraday-error')).toBeNull();
    expect(lastArg<Bar[]>(setBars)).toHaveLength(1);
    spy.mockRestore();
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

  describe('when the engine has not reported a range', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('reports the range it asked for after a short wait, so what waits on it never waits for good', () => {
      const onVisibleRange = vi.fn();
      mount({ onVisibleRange });
      act(() => {
        vi.advanceTimersByTime(RANGE_FALLBACK_MS - 1);
      });
      expect(onVisibleRange).not.toHaveBeenCalled();
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(onVisibleRange).toHaveBeenCalledTimes(1);
      const { from, to } = onVisibleRange.mock.calls[0][0] as { from: string; to: string };
      expect(to).toBe(HISTORY[HISTORY.length - 1].date);
      expect(from >= HISTORY[0].date && from < to).toBe(true);
    });

    it('says nothing of its own when the engine reported one in time', () => {
      const onVisibleRange = vi.fn();
      mount({ onVisibleRange });
      act(() => fakes[0].range[0]({ from: '2026-06-09', to: '2026-12-09' }));
      act(() => {
        vi.advanceTimersByTime(RANGE_FALLBACK_MS * 2);
      });
      expect(onVisibleRange).toHaveBeenCalledTimes(1);
    });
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
    // With no indicator the drawing bar is all there is to tab on to inside the chart.
    mount({ initial: { indicators: [] } });
    const chart = await focusChart();
    await userEvent.tab(); // into the drawing bar, which is part of the chart
    expect(screen.getByRole('toolbar', { name: 'Drawing tools' }).contains(document.activeElement)).toBe(true);
    expect(fakes[0].engine.clearCrosshair).not.toHaveBeenCalled();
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
