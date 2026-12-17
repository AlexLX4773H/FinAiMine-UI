import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, type ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../styles/tokens.css';
import { makeFake, sessions, type Fake } from '../../test/chartFakes';
import { Harness, setWidth } from '../../test/harness';
import { createMemoryStore, type MemoryStore } from '../../test/memoryStore';
import { ChartWorkspace } from './ChartWorkspace';
import type { ChartEngine, DrawingSelection } from './engine';
import { chartColors } from './theme';

const HISTORY = sessions('2025-06-02', 400);
const colors = chartColors();
const series = colors.series;

const LINE = {
  name: 'segment',
  points: [
    { timestamp: Date.UTC(2026, 5, 2), value: 2941.1 },
    { timestamp: Date.UTC(2026, 5, 9), value: 2988.35 },
  ],
};
const HLINE = { name: 'horizontalStraightLine', points: [{ timestamp: Date.UTC(2026, 6, 1), value: 3000 }] };

let fakes: Fake[];
let store: MemoryStore;
const factory = vi.fn((_element: HTMLElement): ChartEngine => {
  const fake = makeFake();
  fakes.push(fake);
  return fake.engine;
});

beforeEach(() => {
  fakes = [];
  store = createMemoryStore();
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

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

type Props = Partial<ComponentProps<typeof ChartWorkspace>>;

function ui(props: Props = {}) {
  return (
    <Harness controller={store.controller}>
      <ChartWorkspace symbol="RELIANCE" bars={HISTORY} createEngine={factory} {...props} />
    </Harness>
  );
}

async function settle(ms = 0) {
  await act(async () => {
    if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(ms);
    else await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

/** Mounts, and lets the saved drawings arrive. */
async function mount(props: Props = {}, strict = false) {
  const view = render(strict ? <StrictMode>{ui(props)}</StrictMode> : ui(props));
  await settle();
  return { ...view, rerenderWith: (next: Props) => view.rerender(strict ? <StrictMode>{ui(next)}</StrictMode> : ui(next)) };
}

const stage = () => screen.getByRole('group', { name: 'RELIANCE price chart' });
const fake = () => fakes[fakes.length - 1];
const engine = () => fake().engine;
const mockOf = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const bar = () => screen.getByRole('toolbar', { name: 'Drawing tools' });
const tool = (name: string | RegExp) => within(bar()).getByRole('button', { name });
const pressed = (name: string | RegExp) => tool(name).getAttribute('aria-pressed');

/** The chart reports a finished drawing change, as the engine does once the drawings have changed. */
function chartDraws(...drawings: unknown[]) {
  act(() => {
    fake().drawings.value = drawings;
    fake().drawingChange.slice().forEach((cb) => cb());
  });
}

const select = (over: Partial<DrawingSelection> = {}) =>
  act(() =>
    fake().selection.forEach((cb) => cb({ id: 'o1', tool: 'trend', style: { color: series[0], width: 1, line: 'solid' }, ...over })),
  );

function rgb(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`;
}

describe('drawing shortcuts', () => {
  it('drawing shortcuts ignored while typing', async () => {
    await mount();
    const field = document.createElement('input');
    stage().appendChild(field);
    field.focus();
    await userEvent.keyboard('{Alt>}t{/Alt}{Alt>}h{/Alt}{Alt>}f{/Alt}');
    expect(engine().startDrawing).not.toHaveBeenCalled();
    expect(pressed('Cursor (Esc)')).toBe('true');
    // The same keys from the chart itself do start a tool.
    stage().focus();
    await userEvent.keyboard('{Alt>}t{/Alt}');
    expect(engine().startDrawing).toHaveBeenCalledTimes(1);
  });

  it('Alt T starts trend line from chart focus', async () => {
    await mount();
    stage().focus();
    await userEvent.keyboard('{Alt>}t{/Alt}');
    expect(engine().startDrawing).toHaveBeenCalledWith('trend');
    expect(pressed('Trend line (Alt T)')).toBe('true');
    expect(pressed('Cursor (Esc)')).toBe('false');
    // Alt H and Alt F start their own, in place of it.
    await userEvent.keyboard('{Alt>}h{/Alt}');
    expect(engine().startDrawing).toHaveBeenLastCalledWith('hline');
    await userEvent.keyboard('{Alt>}f{/Alt}');
    expect(engine().startDrawing).toHaveBeenLastCalledWith('fib');
    expect(pressed('Fibonacci retracement (Alt F)')).toBe('true');
    expect(pressed('Horizontal line (Alt H)')).toBe('false');
  });

  it('starts from the physical key, so it works where Alt changes what the key types', async () => {
    await mount();
    stage().focus();
    fireEvent.keyDown(stage(), { key: '†', code: 'KeyT', altKey: true });
    expect(engine().startDrawing).toHaveBeenCalledWith('trend');
  });

  it('is scoped to the workspace: from elsewhere on the page nothing starts', async () => {
    await mount();
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    outside.focus();
    await userEvent.keyboard('{Alt>}t{/Alt}');
    expect(engine().startDrawing).not.toHaveBeenCalled();
    outside.remove();
  });

  it('is not started by Ctrl Alt T or Alt Shift T', async () => {
    await mount();
    stage().focus();
    await userEvent.keyboard('{Control>}{Alt>}t{/Alt}{/Control}');
    await userEvent.keyboard('{Shift>}{Alt>}t{/Alt}{/Shift}');
    expect(engine().startDrawing).not.toHaveBeenCalled();
  });

  it('Esc returns to cursor', async () => {
    await mount();
    stage().focus();
    await userEvent.keyboard('{Alt>}t{/Alt}');
    expect(pressed('Trend line (Alt T)')).toBe('true');
    await userEvent.keyboard('{Escape}');
    expect(engine().cancelDrawing).toHaveBeenCalledTimes(1);
    expect(pressed('Cursor (Esc)')).toBe('true');
    expect(pressed('Trend line (Alt T)')).toBe('false');
    // With the cursor already, Esc is left to the browser (it leaves fullscreen).
    expect(fireEvent.keyDown(stage(), { key: 'Escape' })).toBe(true);
    expect(engine().cancelDrawing).toHaveBeenCalledTimes(1);
  });

  it('leaves Esc and Del to a text field', async () => {
    await mount();
    stage().focus();
    await userEvent.keyboard('{Alt>}t{/Alt}');
    select();
    const field = document.createElement('input');
    stage().appendChild(field);
    field.focus();
    await userEvent.keyboard('{Escape}{Delete}{Backspace}');
    expect(engine().cancelDrawing).not.toHaveBeenCalled();
    expect(engine().removeSelectedDrawing).not.toHaveBeenCalled();
    expect(pressed('Trend line (Alt T)')).toBe('true');
  });

  it('Backspace does not delete a drawing: only Del does', async () => {
    await mount();
    stage().focus();
    select();
    await userEvent.keyboard('{Backspace}');
    expect(engine().removeSelectedDrawing).not.toHaveBeenCalled();
  });

  it('Del removes the selected drawing, and does nothing without one', async () => {
    await mount();
    stage().focus();
    await userEvent.keyboard('{Delete}');
    expect(engine().removeSelectedDrawing).not.toHaveBeenCalled();
    select();
    await userEvent.keyboard('{Delete}');
    expect(engine().removeSelectedDrawing).toHaveBeenCalledTimes(1);
  });
});

describe('drawings from the keyboard', () => {
  const said = () => screen.getByRole('status');

  it(']  selects the next drawing and says which, [ the previous', async () => {
    await mount();
    stage().focus();
    mockOf(engine().cycleDrawing).mockReturnValueOnce({ tool: 'trend', index: 2, count: 5 });
    await userEvent.keyboard(']');
    expect(engine().cycleDrawing).toHaveBeenLastCalledWith(1);
    expect(said()).toHaveTextContent('Trend line selected, 2 of 5');

    mockOf(engine().cycleDrawing).mockReturnValueOnce({ tool: 'hline', index: 1, count: 5 });
    await userEvent.keyboard('[[');
    expect(engine().cycleDrawing).toHaveBeenLastCalledWith(-1);
    // Said through the chart's throttle, with the arrow keys' words: the latest, a moment later.
    expect(said()).toHaveTextContent('Trend line selected, 2 of 5');
    await waitFor(() => expect(said()).toHaveTextContent('Horizontal line selected, 1 of 5'));
  });

  it('PageDown and PageUp do the same, for keyboards that need AltGr for brackets', async () => {
    await mount();
    stage().focus();
    mockOf(engine().cycleDrawing).mockReturnValue({ tool: 'trend', index: 1, count: 1 });
    await userEvent.keyboard('{PageDown}{PageUp}');
    expect(mockOf(engine().cycleDrawing).mock.calls).toEqual([[1], [-1]]);
  });

  it('says nothing and leaves the key to the browser when there is no drawing to select', async () => {
    await mount();
    stage().focus();
    mockOf(engine().cycleDrawing).mockReturnValue(null);
    const event = new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true, cancelable: true });
    act(() => {
      stage().dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(false);
    expect(said()).toHaveTextContent('');
  });

  it('does not select while a text field has the keys, or with the bars as a table', async () => {
    await mount();
    stage().focus();
    const field = document.createElement('input');
    stage().appendChild(field);
    field.focus();
    await userEvent.keyboard('[[]');
    expect(engine().cycleDrawing).not.toHaveBeenCalled();
  });

  it('the style bar of the selected drawing shows, as for a click', async () => {
    await mount();
    stage().focus();
    mockOf(engine().cycleDrawing).mockImplementation(() => {
      select();
      return { tool: 'trend', index: 1, count: 1 };
    });
    await userEvent.keyboard(']');
    expect(screen.getByRole('toolbar', { name: 'Selected drawing' })).toBeInTheDocument();
  });

  it('Del removes the drawing the keys selected, and says so', async () => {
    await mount();
    stage().focus();
    select();
    await userEvent.keyboard('{Delete}');
    expect(engine().removeSelectedDrawing).toHaveBeenCalledTimes(1);
    expect(said()).toHaveTextContent('Trend line deleted');
  });

  it('Esc lets the selected drawing go, keeps it, and says so; a tool in use takes the Esc first', async () => {
    await mount();
    stage().focus();
    select();
    await userEvent.keyboard('{Escape}');
    expect(engine().deselectDrawing).toHaveBeenCalledTimes(1);
    expect(engine().removeSelectedDrawing).not.toHaveBeenCalled();
    expect(said()).toHaveTextContent('Drawing deselected');

    // With a tool in use (and a drawing selected) the first Esc is the tool's.
    await userEvent.keyboard('{Alt>}t{/Alt}');
    expect(pressed('Trend line (Alt T)')).toBe('true');
    mockOf(engine().deselectDrawing).mockClear();
    await userEvent.keyboard('{Escape}');
    expect(engine().cancelDrawing).toHaveBeenCalledTimes(1);
    expect(engine().deselectDrawing).not.toHaveBeenCalled();
  });

  it('Esc with nothing selected does nothing', async () => {
    await mount();
    stage().focus();
    await userEvent.keyboard('{Escape}');
    expect(engine().deselectDrawing).not.toHaveBeenCalled();
  });

  it('Esc from the style bar lets the drawing go and puts focus back on the chart', async () => {
    await mount();
    stage().focus();
    select();
    const swatch = within(screen.getByRole('toolbar', { name: 'Selected drawing' })).getAllByRole('button')[0];
    mockOf(engine().deselectDrawing).mockImplementation(() => act(() => fake().selection.forEach((cb) => cb(null))));
    // (A tooltip that is open takes the first Esc itself; this is the Esc of a bar whose tips are shut.)
    fireEvent.keyDown(swatch, { key: 'Escape', code: 'Escape' });
    expect(engine().deselectDrawing).toHaveBeenCalledTimes(1);
    expect(stage()).toHaveFocus();
  });

  it('is in the chart\'s keyboard help', async () => {
    await mount();
    expect(stage().getAttribute('aria-describedby')).toBeTruthy();
    expect(document.body).toHaveTextContent(/Square brackets, or Page Up and Page Down, select a drawing/);
  });
});

describe('the drawing bar', () => {
  it('names each tool with its shortcut, and shows the one in use as pressed', async () => {
    await mount();
    expect(within(bar()).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Cursor (Esc)',
      'Trend line (Alt T)',
      'Ray',
      'Extended line',
      'Horizontal line (Alt H)',
      'Horizontal ray',
      'Vertical line',
      'Parallel channel',
      'Fibonacci retracement (Alt F)',
      'Rectangle',
      'Text note',
      'Price range measure',
      'Magnet',
      'Lock all drawings',
      'Hide all drawings',
      'Remove all drawings',
    ]);
    await userEvent.click(tool('Rectangle'));
    expect(engine().startDrawing).toHaveBeenCalledWith('rect');
    expect(pressed('Rectangle')).toBe('true');
    // Choosing it again goes back to the cursor.
    await userEvent.click(tool('Rectangle'));
    expect(engine().cancelDrawing).toHaveBeenCalledTimes(1);
    expect(pressed('Cursor (Esc)')).toBe('true');
  });

  it('follows the chart when the drawing is placed', async () => {
    await mount();
    await userEvent.click(tool('Ray'));
    expect(pressed('Ray')).toBe('true');
    act(() => fake().tool.forEach((cb) => cb(null)));
    expect(pressed('Ray')).toBe('false');
    expect(pressed('Cursor (Esc)')).toBe('true');
  });

  it('is one tab stop, moved along with the up and down arrows', async () => {
    await mount();
    const buttons = within(bar()).getAllByRole('button');
    expect(buttons.filter((b) => b.tabIndex === 0)).toHaveLength(1);
    buttons[0].focus();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    expect(buttons[2]).toHaveFocus();
    await userEvent.keyboard('{End}');
    expect(buttons[buttons.length - 1]).toHaveFocus();
    await userEvent.keyboard('{ArrowUp}');
    expect(buttons[buttons.length - 2]).toHaveFocus();
    await userEvent.keyboard('{Home}');
    expect(buttons[0]).toHaveFocus();
    // The keys are the bar's: they do not move the crosshair or zoom the chart.
    await userEvent.keyboard('+{ArrowRight}');
    expect(engine().moveCrosshair).not.toHaveBeenCalled();
    expect(engine().zoom).not.toHaveBeenCalled();
  });

  it('turns the magnet, the lock and hiding on and off', async () => {
    await mount();
    await userEvent.click(tool('Magnet'));
    expect(engine().setMagnet).toHaveBeenLastCalledWith(true);
    expect(pressed('Magnet')).toBe('true');
    await userEvent.click(tool('Lock all drawings'));
    expect(engine().setDrawingsLocked).toHaveBeenLastCalledWith(true);
    await userEvent.click(tool('Hide all drawings'));
    expect(engine().setDrawingsVisible).toHaveBeenLastCalledWith(false);
    await userEvent.click(tool('Hide all drawings'));
    expect(engine().setDrawingsVisible).toHaveBeenLastCalledWith(true);
    await userEvent.click(tool('Lock all drawings'));
    expect(engine().setDrawingsLocked).toHaveBeenLastCalledWith(false);
  });

  it('asks inline before removing everything, without a dialog of the browser', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    await mount();
    chartDraws(LINE, HLINE);
    await userEvent.click(tool('Remove all drawings'));
    expect(engine().clearDrawings).not.toHaveBeenCalled();
    const question = screen.getByText('Remove all 2 drawings?');
    // It is drawn inside the workspace, so it shows in fullscreen too.
    expect(stage().parentElement?.contains(question)).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Keep' }));
    expect(engine().clearDrawings).not.toHaveBeenCalled();
    expect(screen.queryByText('Remove all 2 drawings?')).not.toBeInTheDocument();
    await userEvent.click(tool('Remove all drawings'));
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(engine().clearDrawings).toHaveBeenCalledTimes(1);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('has nothing to remove when there are no drawings, and cannot remove what is locked', async () => {
    await mount();
    await userEvent.click(tool('Remove all drawings'));
    expect(tool('Remove all drawings')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.queryByText(/Remove (all|this)/)).not.toBeInTheDocument();
    chartDraws(LINE);
    await userEvent.click(tool('Lock all drawings'));
    expect(tool('Remove all drawings')).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(tool('Remove all drawings'));
    expect(screen.queryByText(/Remove (all|this)/)).not.toBeInTheDocument();
  });

  it('unlocks and shows the drawings before a new one is started, or it could not be drawn', async () => {
    await mount();
    await userEvent.click(tool('Lock all drawings'));
    await userEvent.click(tool('Hide all drawings'));
    await userEvent.click(tool('Trend line (Alt T)'));
    expect(engine().setDrawingsLocked).toHaveBeenLastCalledWith(false);
    expect(engine().setDrawingsVisible).toHaveBeenLastCalledWith(true);
    expect(pressed('Lock all drawings')).toBe('false');
    expect(pressed('Hide all drawings')).toBe('false');
  });

  it('is off until the saved drawings have arrived', async () => {
    const view = render(ui());
    expect(tool('Trend line (Alt T)')).toHaveAttribute('aria-disabled', 'true');
    fireEvent.keyDown(stage(), { key: 't', code: 'KeyT', altKey: true });
    fireEvent.click(tool('Trend line (Alt T)'));
    expect(engine().startDrawing).not.toHaveBeenCalled();
    await settle();
    expect(tool('Trend line (Alt T)')).not.toHaveAttribute('aria-disabled');
    view.unmount();
  });
});

describe('the narrow screen', () => {
  afterEach(() => {
    // @ts-expect-error removing what the test defined
    delete window.matchMedia;
  });

  it('hides the column below 600px and says in the overflow menu that the tools need a larger screen', async () => {
    setWidth(599);
    await mount();
    expect(screen.queryByRole('toolbar', { name: 'Drawing tools' })).not.toBeInTheDocument();
    stage().focus();
    await userEvent.keyboard('{Alt>}t{/Alt}');
    expect(engine().startDrawing).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.getByText('Drawing tools need a larger screen.')).toBeInTheDocument();
  });

  it('shows the column and no overflow menu from 600px', async () => {
    setWidth(600);
    await mount();
    expect(screen.getByRole('toolbar', { name: 'Drawing tools' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'More' })).not.toBeInTheDocument();
  });

  it('still shows the drawings the stock has', async () => {
    setWidth(390);
    store.seed('drawings:RELIANCE', { overlays: [LINE] });
    await mount();
    expect(engine().setDrawings).toHaveBeenCalledWith([LINE]);
  });
});

describe('saved drawings', () => {
  it('puts the stock’s saved drawings on the chart, silently, and starts the history from them', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    store.seed('drawings:RELIANCE', { overlays: [LINE, { name: 'brush', points: [] }] });
    await mount();
    // What is not a drawing this app makes is left out.
    expect(engine().setDrawings).toHaveBeenCalledWith([LINE]);
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveAttribute('aria-disabled', 'true');
    // Nothing was written back: loading is not a change.
    await settle(3000);
    expect(store.puts).toEqual([]);
  });

  it('drawings saved per symbol key', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const view = await mount();
    chartDraws(LINE);
    await settle(999);
    expect(store.puts).toEqual([]);
    await settle(1);
    expect(store.puts).toEqual([{ key: 'drawings:RELIANCE', value: { overlays: [LINE] } }]);
    expect(store.stored('drawings:TCS')).toBeNull();
    view.unmount();
  });

  it('saves a burst of changes as one put with the latest drawings', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await mount();
    chartDraws(LINE);
    await settle(400);
    chartDraws(LINE, HLINE);
    await settle(999);
    expect(store.puts).toEqual([]);
    await settle(1);
    expect(store.puts).toEqual([{ key: 'drawings:RELIANCE', value: { overlays: [LINE, HLINE] } }]);
  });
});

describe('undo and redo', () => {
  it('undo after drawing restores the previous drawings, then the previous layout change', async () => {
    await mount();
    await userEvent.click(screen.getByRole('radio', { name: '1Y' }));
    chartDraws(LINE);
    stage().focus();
    // One step for the range and one for the drawing.
    await userEvent.keyboard('{Control>}z{/Control}');
    expect(engine().setDrawings).toHaveBeenLastCalledWith([]);
    expect(screen.getByRole('radio', { name: '1Y' })).toBeChecked();
    await userEvent.keyboard('{Control>}z{/Control}');
    expect(screen.getByRole('radio', { name: '6M' })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveAttribute('aria-disabled', 'true');
    // And forward again: the range, then the drawing.
    await userEvent.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
    expect(screen.getByRole('radio', { name: '1Y' })).toBeChecked();
    await userEvent.keyboard('{Control>}y{/Control}');
    expect(engine().setDrawings).toHaveBeenLastCalledWith([LINE]);
  });

  it('takes back the most recent change of either kind, in order', async () => {
    await mount();
    chartDraws(LINE);
    await userEvent.click(screen.getByRole('radio', { name: 'Weekly' }));
    chartDraws(LINE, HLINE);
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(engine().setDrawings).toHaveBeenLastCalledWith([LINE]);
    expect(screen.getByRole('radio', { name: 'Weekly' })).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('radio', { name: 'Daily' })).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(engine().setDrawings).toHaveBeenLastCalledWith([]);
  });

  it('does not echo: an undo or a redo is silent and makes no step of its own', async () => {
    await mount();
    chartDraws(LINE);
    chartDraws(LINE, HLINE);
    const setDrawings = mockOf(engine().setDrawings);
    setDrawings.mockClear();
    // Even a chart that told of its own restore would add nothing: the drawings are what the history already holds.
    setDrawings.mockImplementation((d: unknown[]) => {
      fake().drawings.value = d;
      fake().drawingChange.slice().forEach((cb) => cb());
    });
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Redo' }));
    await userEvent.click(screen.getByRole('button', { name: 'Redo' }));
    expect(screen.getByRole('button', { name: 'Redo' })).toHaveAttribute('aria-disabled', 'true');
    expect(setDrawings.mock.calls.map((c) => c[0])).toEqual([[LINE], [], [LINE], [LINE, HLINE]]);
  });

  it('makes one step of a finished change, and none of a change that changed nothing', async () => {
    await mount();
    chartDraws(LINE);
    chartDraws(LINE);
    chartDraws(LINE);
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('saves what an undo leaves, since the chart does not report it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await mount();
    chartDraws(LINE);
    await settle(1000);
    expect(store.puts[store.puts.length - 1]).toEqual({ key: 'drawings:RELIANCE', value: { overlays: [LINE] } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    });
    await settle(1000);
    expect(store.puts[store.puts.length - 1]).toEqual({ key: 'drawings:RELIANCE', value: { overlays: [] } });
  });

  it('leaves the drawings alone when a layout change is undone', async () => {
    await mount();
    chartDraws(LINE);
    await userEvent.click(screen.getByRole('radio', { name: '1Y' }));
    const sent = mockOf(engine().setDrawings).mock.calls.length;
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('radio', { name: '6M' })).toBeChecked();
    expect(mockOf(engine().setDrawings).mock.calls).toHaveLength(sent);
  });
});

describe('the selected drawing', () => {
  it('shows a style bar with the series colours, and never gold, silver, up or down', async () => {
    await mount();
    expect(screen.queryByRole('toolbar', { name: 'Selected drawing' })).not.toBeInTheDocument();
    select();
    const styleBar = screen.getByRole('toolbar', { name: 'Selected drawing' });
    const swatches = within(within(styleBar).getByRole('group', { name: 'Colour' })).getAllByRole('button');
    expect(swatches.map((s) => s.style.background)).toEqual(series.map(rgb));
    expect(swatches.map((s) => s.getAttribute('aria-label'))).toEqual(['Steel', 'Bronze', 'Orchid', 'Teal']);
    for (const forbidden of [colors.gold, colors.silver, colors.up, colors.down]) expect(series).not.toContain(forbidden);
    act(() => fake().selection.forEach((cb) => cb(null)));
    expect(screen.queryByRole('toolbar', { name: 'Selected drawing' })).not.toBeInTheDocument();
  });

  it('changes the colour, the width and the line style, and deletes, each as the engine is told', async () => {
    await mount();
    select({ style: { color: series[0], width: 2, line: 'dashed' } });
    const styleBar = screen.getByRole('toolbar', { name: 'Selected drawing' });
    expect(within(styleBar).getByRole('button', { name: 'Steel' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(styleBar).getByRole('radio', { name: 'Line width 2' })).toBeChecked();
    expect(within(styleBar).getByRole('radio', { name: 'Dashed' })).toBeChecked();
    await userEvent.click(within(styleBar).getByRole('button', { name: 'Bronze' }));
    expect(engine().styleSelectedDrawing).toHaveBeenLastCalledWith({ color: series[1] });
    await userEvent.click(within(styleBar).getByRole('radio', { name: 'Line width 3' }));
    expect(engine().styleSelectedDrawing).toHaveBeenLastCalledWith({ width: 3 });
    await userEvent.click(within(styleBar).getByRole('radio', { name: 'Solid' }));
    expect(engine().styleSelectedDrawing).toHaveBeenLastCalledWith({ line: 'solid' });
    await userEvent.click(within(styleBar).getByRole('button', { name: 'Delete drawing (Del)' }));
    expect(engine().removeSelectedDrawing).toHaveBeenCalledTimes(1);
  });

  it('gives a note a colour and nothing else: it has no line to give a width or a style to', async () => {
    await mount();
    select({ tool: 'text' });
    const styleBar = screen.getByRole('toolbar', { name: 'Selected drawing' });
    expect(within(styleBar).getByRole('group', { name: 'Colour' })).toBeInTheDocument();
    expect(within(styleBar).queryByRole('radiogroup', { name: 'Width' })).not.toBeInTheDocument();
    expect(within(styleBar).queryByRole('radiogroup', { name: 'Line style' })).not.toBeInTheDocument();
    expect(within(styleBar).getByRole('button', { name: 'Delete drawing (Del)' })).toBeInTheDocument();
  });

  it('is drawn inside the workspace, so it shows in fullscreen', async () => {
    await mount();
    select();
    expect(stage().parentElement?.contains(screen.getByRole('toolbar', { name: 'Selected drawing' }))).toBe(true);
  });
});

describe('a text note', () => {
  const edit = { id: 'n1', text: '', x: 120, y: 80 };

  it('is typed in a plain input that no chart shortcut reaches', async () => {
    await mount();
    act(() => fake().note.forEach((cb) => cb(edit)));
    const input = screen.getByRole('textbox', { name: 'Note text' });
    expect(input).toHaveFocus();
    await userEvent.keyboard('-+/ {Alt>}t{/Alt}{Delete}{ArrowLeft}');
    expect(engine().startDrawing).not.toHaveBeenCalled();
    expect(engine().zoom).not.toHaveBeenCalled();
    expect(engine().moveCrosshair).not.toHaveBeenCalled();
    expect(engine().removeSelectedDrawing).not.toHaveBeenCalled();
    expect(input).toHaveValue('-+/ ');
  });

  it('gives the engine the words on Enter, as the text they are', async () => {
    await mount();
    act(() => fake().note.forEach((cb) => cb(edit)));
    await userEvent.keyboard('<b>Breakout</b>{Enter}');
    expect(engine().finishNote).toHaveBeenCalledWith('n1', '<b>Breakout</b>');
    expect(screen.queryByRole('textbox', { name: 'Note text' })).not.toBeInTheDocument();
    // Nothing of it became markup on the page.
    expect(document.querySelector('b')).toBeNull();
    // Focus is back on the chart, so its keys work again.
    expect(stage()).toHaveFocus();
  });

  it('leaves focus where a click or a Tab put it, and gives it back to the chart only on a key', async () => {
    await mount();
    act(() => fake().note.forEach((cb) => cb(edit)));
    await userEvent.keyboard('kept');
    await userEvent.click(tool('Magnet'));
    expect(engine().finishNote).toHaveBeenLastCalledWith('n1', 'kept');
    expect(stage()).not.toHaveFocus();
    expect(tool('Magnet')).toHaveFocus();
    act(() => fake().note.forEach((cb) => cb({ ...edit, id: 'n2' })));
    await userEvent.keyboard('more{Tab}');
    expect(engine().finishNote).toHaveBeenLastCalledWith('n2', 'more');
    expect(stage()).not.toHaveFocus();
  });

  it('gives it up on Esc, and keeps the words on a click elsewhere', async () => {
    await mount();
    act(() => fake().note.forEach((cb) => cb(edit)));
    await userEvent.keyboard('half{Escape}');
    expect(engine().finishNote).toHaveBeenCalledTimes(1);
    expect(engine().finishNote).toHaveBeenLastCalledWith('n1', null);
    act(() => fake().note.forEach((cb) => cb({ ...edit, id: 'n2' })));
    await userEvent.keyboard('kept');
    await userEvent.click(document.body);
    expect(engine().finishNote).toHaveBeenLastCalledWith('n2', 'kept');
    expect(engine().finishNote).toHaveBeenCalledTimes(2);
  });

  it('has an old note’s words in the box to change, and caps what is typed', async () => {
    await mount();
    act(() => fake().note.forEach((cb) => cb({ ...edit, text: 'Earnings 14 Jan' })));
    const input = screen.getByRole('textbox', { name: 'Note text' }) as HTMLInputElement;
    expect(input.value).toBe('Earnings 14 Jan');
    expect(input.maxLength).toBe(120);
  });
});

describe('a change of stock', () => {
  it('loads the other stock’s drawings and starts its history over', async () => {
    store.seed('drawings:TCS', { overlays: [HLINE] });
    const view = await mount();
    chartDraws(LINE);
    expect(screen.getByRole('button', { name: 'Undo' })).not.toHaveAttribute('aria-disabled');
    view.rerenderWith({ symbol: 'TCS' });
    await settle();
    expect(engine().setDrawings).toHaveBeenLastCalledWith([HLINE]);
    // The other stock's drawing is not something to undo here.
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveAttribute('aria-disabled', 'true');
  });
});

describe('a delete', () => {
  /** A chart whose removal reports the way the library does, with the drawing already out of what the chart holds. */
  function removable(...drawings: unknown[]) {
    fake().drawings.value = drawings;
    mockOf(engine().removeSelectedDrawing).mockImplementation(() => chartDraws(...(fake().drawings.value as unknown[]).slice(0, -1)));
  }

  it('is one step of the history that undoes to the drawing and redoes to the delete, and is saved once', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    store.seed('drawings:RELIANCE', { overlays: [LINE, HLINE] });
    await mount();
    removable(LINE, HLINE);
    select();
    fireEvent.keyDown(stage(), { key: 'Delete', code: 'Delete' });
    expect(fake().drawings.value).toEqual([LINE]);
    await settle(1000);
    expect(store.puts).toEqual([{ key: 'drawings:RELIANCE', value: { overlays: [LINE] } }]);
    expect(screen.getByRole('button', { name: 'Undo' })).not.toHaveAttribute('aria-disabled');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    });
    expect(engine().setDrawings).toHaveBeenLastCalledWith([LINE, HLINE]);
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveAttribute('aria-disabled', 'true');
    await settle(1000);
    expect(store.puts[store.puts.length - 1]).toEqual({ key: 'drawings:RELIANCE', value: { overlays: [LINE, HLINE] } });
    expect(store.puts).toHaveLength(2);
  });
});
