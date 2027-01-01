import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../styles/tokens.css';
import { lastArg, makeFake, sessions, type Fake } from '../../test/chartFakes';
import { Harness } from '../../test/harness';
import { createMemoryStore, type MemoryStore } from '../../test/memoryStore';
import { DEFAULTS, type ChartLayout, type IndicatorConfig, type SavedFormula } from '../../lib/prefs/schema';
import { ChartWorkspace } from '../chart/ChartWorkspace';
import type { ChartEngine } from '../chart/engine';
import { chartColors } from '../chart/theme';

const HISTORY = sessions('2025-06-02', 400);
const series = chartColors().series;
const EXAMPLE = '(close - sma(close,50)) / atr(14)';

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

afterEach(() => vi.unstubAllGlobals());

type Props = Partial<ComponentProps<typeof ChartWorkspace>> & { initial?: Partial<ChartLayout> };

function saved(over: Partial<SavedFormula> = {}): SavedFormula {
  return { name: 'Momentum', expr: 'pct_change(close, 10)', plotIn: 'own', color: series[0], width: 1, style: 'line', ...over };
}

async function mount({ initial, ...props }: Props = {}, formulas: SavedFormula[] = []) {
  if (formulas.length > 0) store.seed('formulas', { items: formulas });
  if (initial) store.seed('layouts', { ...DEFAULTS.layouts, perSymbol: { RELIANCE: { ...DEFAULTS.layouts.default, ...initial } } });
  // The page mounts the chart once the saved layouts are read.
  store.controller.subscribe('layouts', () => undefined);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const view = render(
    <Harness controller={store.controller}>
      <ChartWorkspace symbol="RELIANCE" bars={HISTORY} createEngine={factory} {...props} />
    </Harness>,
  );
  // The saved formulas arrive from the store.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return view;
}

const engine = () => fakes[0].engine;
const opener = () => screen.getByRole('button', { name: 'Formula' });
const panel = () => screen.getByRole('region', { name: 'Formula editor' });
const expression = () => screen.getByRole('combobox', { name: 'Formula expression' });
const nameField = () => screen.getByRole('textbox', { name: 'Name' });

/** Opens the panel and types an expression into it. */
async function write(user: ReturnType<typeof userEvent.setup>, expr: string, name?: string) {
  if (!screen.queryByRole('region', { name: 'Formula editor' })) await user.click(opener());
  if (name !== undefined) await user.type(nameField(), name);
  await user.type(expression(), expr);
}

describe('the formula panel', () => {
  it('shows error with caret position', async () => {
    const user = userEvent.setup();
    await mount();
    await write(user, 'clse + 1');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent("Unknown name 'clse' at character 1. Did you mean close?");
    const caret = screen.getByTestId('formula-caret');
    expect(caret).toHaveAttribute('data-pos', '1');
    expect(caret.textContent).toBe('^');
    // The error is what the input is described by, and the input says it is wrong.
    expect(expression()).toHaveAttribute('aria-describedby', alert.id);
    expect(expression()).toHaveAttribute('aria-invalid', 'true');

    // An unfinished formula puts the caret one past the end.
    await user.clear(expression());
    await user.type(expression(), 'close +');
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Expected a value at character 8.'));
    expect(screen.getByTestId('formula-caret')).toHaveAttribute('data-pos', '8');
    expect(screen.getByTestId('formula-caret').textContent).toBe(`${' '.repeat(7)}^`);
  });

  it('save adds to My formulas', async () => {
    const user = userEvent.setup();
    await mount();
    await write(user, 'close - sma(close, 20)', 'Gap to average');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // It is on the chart, in its own pane, as one new indicator...
    const config = lastArg<IndicatorConfig>(engine().addIndicator);
    expect(config).toMatchObject({
      kind: 'formula:Gap to average',
      pane: 'own',
      color: series[0],
      width: 1,
      visible: true,
      formula: { expr: 'close - sma(close, 20)', style: 'line' },
    });
    expect(screen.queryByRole('region', { name: 'Formula editor' })).toBeNull();

    // ...kept for the user, and offered in the indicator menu.
    await store.controller.flushAll();
    expect(store.stored('formulas')).toEqual({
      items: [{ name: 'Gap to average', expr: 'close - sma(close, 20)', plotIn: 'own', color: series[0], width: 1, style: 'line' }],
    });
    await user.click(screen.getByRole('button', { name: 'Indicators' }));
    const group = screen.getByRole('group', { name: 'My formulas' });
    expect(within(group).getByRole('option', { name: /Gap to average/ })).toBeInTheDocument();
    expect(within(group).getByRole('option', { name: /Gap to average/ })).toHaveTextContent('On chart');
  });

  it('duplicate name refused with copy', async () => {
    const user = userEvent.setup();
    await mount({}, [saved()]);
    await write(user, 'close', ' momentum ');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('You already have a formula called Momentum.');
    expect(nameField()).toHaveAttribute('aria-invalid', 'true');
    expect(nameField()).toHaveAttribute('aria-describedby', alert.id);
    expect(nameField()).toHaveFocus();
    // Nothing was plotted or saved, and the panel is still open to fix it.
    expect(engine().addIndicator).toHaveBeenCalledTimes(2);
    await store.controller.flushAll();
    expect(store.puts.filter((p) => p.key === 'formulas')).toHaveLength(0);
    expect(panel()).toBeInTheDocument();
    // A different name is accepted.
    await user.clear(nameField());
    await user.type(nameField(), 'Momentum 2');
    expect(screen.queryByText(/You already have/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(lastArg(engine().addIndicator)).toMatchObject({ kind: 'formula:Momentum 2' });
  });

  it.each([
    ['another case', 'MOMENTUM'],
    ['spaces around', '   Momentum\t '],
    ['spaces inside', 'Fast  momentum'],
  ])('name uniqueness ignores case and whitespace: %s', async (_label, typed) => {
    const user = userEvent.setup();
    await mount({}, [saved({ name: typed === 'Fast  momentum' ? 'fast momentum' : 'Momentum' })]);
    await write(user, 'close', typed);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/^You already have a formula called (Momentum|fast momentum)\.$/);
    expect(engine().addIndicator).toHaveBeenCalledTimes(2);
  });

  it('typing / in the editor does not open indicator search', async () => {
    const user = userEvent.setup();
    await mount();
    await user.click(opener());
    await user.type(expression(), 'close / 2');
    expect(expression()).toHaveValue('close / 2');
    expect(screen.queryByRole('combobox', { name: 'Search indicators' })).toBeNull();
    // And the name field is text as well.
    await user.type(nameField(), 'a/b');
    expect(nameField()).toHaveValue('a/b');
    expect(screen.queryByRole('combobox', { name: 'Search indicators' })).toBeNull();
  });

  it('keeps the chart’s keys out of the editor: Delete, Alt+T and Ctrl+Z are the text field’s', async () => {
    const user = userEvent.setup();
    await mount();
    await user.click(screen.getByRole('button', { name: 'Indicators' }));
    await user.keyboard('rsi{Enter}{Escape}');
    expect(engine().addIndicator).toHaveBeenCalledTimes(3);
    await user.click(opener());
    act(() => fakes[0].selection[0]({ id: 'd1', tool: 'trend', style: { color: series[0], width: 1, line: 'solid' } }));
    await user.type(expression(), 'close + 1');
    await user.keyboard('{Delete}{Alt>}t{/Alt}{Control>}z{/Control}');
    expect(engine().removeSelectedDrawing).not.toHaveBeenCalled();
    expect(engine().startDrawing).not.toHaveBeenCalled();
    expect(engine().removeIndicator).not.toHaveBeenCalled();
  });

  it('plots a preview 250 ms after the last keystroke, and only when it compiles', async () => {
    const user = userEvent.setup({ delay: null });
    await mount();
    await user.click(opener());
    const preview = engine().previewFormula as ReturnType<typeof vi.fn>;
    await user.type(expression(), EXAMPLE);
    const typedAt = performance.now();
    expect(preview).not.toHaveBeenCalledWith(expect.objectContaining({ expr: EXAMPLE }));
    await waitFor(() => expect(preview).toHaveBeenLastCalledWith(expect.objectContaining({ expr: EXAMPLE, plotIn: 'own', style: 'line', width: 1 })));
    expect(performance.now() - typedAt).toBeGreaterThanOrEqual(240);
  });

  it('keeps the last good preview while the text is wrong mid-typing, and takes it away when the box is emptied', async () => {
    const user = userEvent.setup({ delay: null });
    await mount();
    await user.click(opener());
    const preview = engine().previewFormula as ReturnType<typeof vi.fn>;
    await user.type(expression(), EXAMPLE);
    await waitFor(() => expect(preview).toHaveBeenLastCalledWith(expect.objectContaining({ expr: EXAMPLE })));
    // What does not compile yet says why under the input, and the chart does not blink: it still shows the last good one.
    await user.type(expression(), ' +');
    expect(await screen.findByRole('alert')).toHaveTextContent('Expected a value');
    expect(preview).not.toHaveBeenCalledWith(null);
    expect(preview).toHaveBeenLastCalledWith(expect.objectContaining({ expr: EXAMPLE }));
    await user.clear(expression());
    await waitFor(() => expect(preview).toHaveBeenLastCalledWith(null));
  });

  it('follows the name after the pause too, not on each key', async () => {
    const user = userEvent.setup({ delay: null });
    await mount();
    await user.click(opener());
    const preview = engine().previewFormula as ReturnType<typeof vi.fn>;
    await user.type(expression(), 'close');
    await waitFor(() => expect(preview).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'close' })));
    const calls = preview.mock.calls.length;
    await user.type(nameField(), 'Gap');
    expect(preview.mock.calls.length).toBe(calls);
    await waitFor(() => expect(preview).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'Gap' })));
    expect(preview.mock.calls.length).toBe(calls + 1);
  });

  it('names Apply once after what is in the box now, even when it is clicked before the pause is over', async () => {
    const user = userEvent.setup({ delay: null });
    await mount();
    await write(user, 'close');
    await user.click(screen.getByRole('button', { name: 'Apply once' }));
    expect(lastArg(engine().addIndicator)).toMatchObject({ kind: 'formula:close', formula: { expr: 'close' } });
    expect(screen.getByRole('group', { name: 'close' })).toBeInTheDocument();
  });

  it('names Apply once after the edit, not after what the preview last showed', async () => {
    const user = userEvent.setup({ delay: null });
    await mount();
    await write(user, 'close');
    await waitFor(() => expect(engine().previewFormula).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'close' })));
    await user.type(expression(), ' + open');
    await user.click(screen.getByRole('button', { name: 'Apply once' }));
    expect(lastArg(engine().addIndicator)).toMatchObject({ kind: 'formula:close + open', formula: { expr: 'close + open' } });
  });

  it('cuts a long label short, and keeps the whole expression', async () => {
    const user = userEvent.setup({ delay: null });
    await mount();
    const long = 'close + close + close + close + close + close + close';
    await write(user, long);
    await user.click(screen.getByRole('button', { name: 'Apply once' }));
    const config = lastArg<IndicatorConfig>(engine().addIndicator);
    expect(config.formula?.expr).toBe(long);
    expect(config.kind.length).toBeLessThanOrEqual('formula:'.length + 40);
    expect(config.kind.endsWith('…')).toBe(true);
  });

  it('takes as long an expression as the compiler does', async () => {
    const user = userEvent.setup({ delay: null });
    await mount();
    await user.click(opener());
    expect(expression()).toHaveAttribute('maxlength', '500');
  });

  it('makes no history entry for a preview, one for Apply once, and takes the preview away', async () => {
    const user = userEvent.setup({ delay: null });
    await mount();
    await user.click(opener());
    const undo = screen.getByRole('button', { name: 'Undo' });
    expect(undo).toHaveAttribute('aria-disabled', 'true');
    await user.type(expression(), 'close - sma(close, 5)');
    await waitFor(() => expect(engine().previewFormula).toHaveBeenLastCalledWith(expect.objectContaining({ expr: 'close - sma(close, 5)' })));
    await user.click(screen.getByRole('radio', { name: 'Histogram' }));
    await waitFor(() => expect(engine().previewFormula).toHaveBeenLastCalledWith(expect.objectContaining({ style: 'histogram' })));
    // Many previews, no layout change, nothing to undo.
    expect(undo).toHaveAttribute('aria-disabled', 'true');
    expect(engine().addIndicator).toHaveBeenCalledTimes(2);

    await user.click(screen.getByRole('button', { name: 'Apply once' }));
    expect(lastArg(engine().addIndicator)).toMatchObject({
      id: 'formula',
      kind: 'formula:close - sma(close, 5)',
      pane: 'own',
      formula: { expr: 'close - sma(close, 5)', style: 'histogram' },
    });
    expect(undo).not.toHaveAttribute('aria-disabled');
    expect(engine().previewFormula).toHaveBeenLastCalledWith(null);
    expect(screen.queryByRole('region', { name: 'Formula editor' })).toBeNull();
    // Apply once plots it and does not keep it.
    await store.controller.flushAll();
    expect(store.puts.filter((p) => p.key === 'formulas')).toHaveLength(0);
    // One undo takes it off the chart again.
    await user.click(undo);
    expect(engine().removeIndicator).toHaveBeenCalledWith('formula');
  });

  it('closing the panel without applying removes the preview and leaves the layout alone', async () => {
    const user = userEvent.setup({ delay: null });
    await mount();
    await user.click(opener());
    await user.type(expression(), 'close');
    await waitFor(() => expect(engine().previewFormula).toHaveBeenLastCalledWith(expect.objectContaining({ expr: 'close' })));
    await user.click(screen.getByRole('button', { name: 'Close formula editor' }));
    expect(engine().previewFormula).toHaveBeenLastCalledWith(null);
    expect(engine().addIndicator).toHaveBeenCalledTimes(2);
    expect(opener()).toHaveFocus();
  });

  it('Esc closes the panel and returns focus to its opener; with a suggestion list open it closes the list first', async () => {
    const user = userEvent.setup({ delay: null });
    await mount();
    await user.click(opener());
    expect(opener()).toHaveAttribute('aria-expanded', 'true');
    expect(expression()).toHaveFocus();
    await user.type(expression(), 'sm');
    expect(screen.getByRole('listbox', { name: 'Suggestions' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(panel()).toBeInTheDocument();
    expect(expression()).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('region', { name: 'Formula editor' })).toBeNull();
    expect(opener()).toHaveFocus();
    expect(opener()).toHaveAttribute('aria-expanded', 'false');
    expect(engine().previewFormula).toHaveBeenLastCalledWith(null);
  });

  it('is not a modal: the chart and the toolbar stay reachable behind it', async () => {
    const user = userEvent.setup();
    await mount();
    await user.click(opener());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(panel()).not.toHaveAttribute('aria-modal');
    await user.click(screen.getByRole('button', { name: 'Indicators' }));
    expect(screen.getByRole('combobox', { name: 'Search indicators' })).toHaveFocus();
  });

  it('offers fields and functions as a combobox, and Enter takes the highlighted one', async () => {
    const user = userEvent.setup({ delay: null });
    await mount();
    await user.click(opener());
    expect(expression()).toHaveAttribute('aria-autocomplete', 'list');
    expect(expression()).toHaveAttribute('aria-expanded', 'false');
    await user.type(expression(), 'c');
    const list = screen.getByRole('listbox', { name: 'Suggestions' });
    expect(expression()).toHaveAttribute('aria-expanded', 'true');
    expect(expression()).toHaveAttribute('aria-controls', list.id);
    const options = within(list).getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual([expect.stringContaining('close'), expect.stringContaining('change')]);
    expect(options[0]).toHaveAccessibleName(/close.*field/i);
    expect(options[1]).toHaveAccessibleName(/change.*function/i);
    expect(expression()).toHaveAttribute('aria-activedescendant', options[0].id);
    await user.keyboard('{ArrowDown}');
    expect(expression()).toHaveAttribute('aria-activedescendant', options[1].id);
    expect(options[1]).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{Enter}');
    expect(expression()).toHaveValue('change(');
    expect(screen.queryByRole('listbox')).toBeNull();
    // A click takes one too, and focus stays in the editor.
    await user.type(expression(), 'nif');
    await user.click(screen.getByRole('option', { name: /nifty/i }));
    expect(expression()).toHaveValue('change(nifty');
    expect(expression()).toHaveFocus();
  });

  it('does not add a line break: a formula is one expression', async () => {
    const user = userEvent.setup({ delay: null });
    await mount();
    await user.click(opener());
    await user.type(expression(), 'close{Enter}+ 1');
    expect(expression()).toHaveValue('close+ 1');
  });

  it('starts 220px high and is resized with the arrow keys on its separator', async () => {
    const user = userEvent.setup();
    await mount();
    await user.click(opener());
    expect(panel()).toHaveStyle({ height: '220px' });
    const bar = screen.getByRole('separator', { name: 'Resize formula editor' });
    expect(bar).toHaveAttribute('aria-orientation', 'horizontal');
    expect(bar).toHaveAttribute('aria-valuenow', '220');
    expect(bar).toHaveAttribute('tabindex', '0');
    bar.focus();
    await user.keyboard('{ArrowUp}');
    expect(bar).toHaveAttribute('aria-valuenow', '236');
    expect(panel()).toHaveStyle({ height: '236px' });
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(bar).toHaveAttribute('aria-valuenow', '204');
    await user.keyboard('{Home}');
    expect(bar).toHaveAttribute('aria-valuenow', bar.getAttribute('aria-valuemin'));
    await user.keyboard('{End}');
    expect(bar).toHaveAttribute('aria-valuenow', bar.getAttribute('aria-valuemax'));
    // The chart's arrow keys do not move the crosshair from here.
    expect(engine().moveCrosshair).not.toHaveBeenCalled();
  });

  it('will not plot what does not compile, and says why', async () => {
    const user = userEvent.setup();
    await mount();
    await write(user, 'clse', 'Typo');
    await user.click(screen.getByRole('button', { name: 'Apply once' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Unknown name 'clse'");
    expect(engine().addIndicator).toHaveBeenCalledTimes(2);
    expect(expression()).toHaveFocus();
    await user.clear(expression());
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Type a formula to plot.');
  });

  it('asks for a name to save, and not to apply once', async () => {
    const user = userEvent.setup();
    await mount();
    await write(user, 'close');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Give the formula a name to save it.');
    expect(nameField()).toHaveFocus();
    expect(engine().addIndicator).toHaveBeenCalledTimes(2);
  });

  it('plots in the price pane when asked, with the chosen colour and width', async () => {
    const user = userEvent.setup();
    await mount();
    await user.click(opener());
    await user.click(screen.getByRole('radio', { name: 'Price pane' }));
    await user.click(screen.getByRole('radio', { name: 'Bronze' }));
    await user.click(screen.getByRole('radio', { name: 'Line width 2' }));
    await user.type(expression(), 'sma(close, 20)');
    await user.click(screen.getByRole('button', { name: 'Apply once' }));
    expect(lastArg(engine().addIndicator)).toMatchObject({ pane: 'price', color: series[1], width: 2 });
  });
});

describe('My formulas in the indicator menu', () => {
  it('lists the saved formulas on any stock, and adds one with a click as one step', async () => {
    const user = userEvent.setup();
    await mount({ symbol: 'TCS' }, [saved(), saved({ name: 'Range', expr: 'high - low', plotIn: 'price', style: 'histogram', color: series[2] })]);
    await user.click(screen.getByRole('button', { name: 'Indicators' }));
    const group = screen.getByRole('group', { name: 'My formulas' });
    expect(within(group).getAllByRole('option').map((o) => o.textContent)).toEqual(['Momentum', 'Range']);
    await user.click(within(group).getByRole('option', { name: 'Range' }));
    expect(lastArg(engine().addIndicator)).toEqual({
      id: 'formula',
      kind: 'formula:Range',
      params: [],
      color: series[2],
      width: 1,
      visible: true,
      pane: 'price',
      formula: { expr: 'high - low', style: 'histogram' },
    });
    expect(within(group).getByRole('option', { name: /Range/ })).toHaveTextContent('On chart');
    expect(within(group).getByRole('option', { name: /Range/ })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('button', { name: 'Undo' })).not.toHaveAttribute('aria-disabled');

    // Clicking the saved formula again removes it in one undo step.
    await user.click(within(group).getByRole('option', { name: /Range/ }));
    expect(engine().removeIndicator).toHaveBeenCalledWith('formula');
    expect(within(group).getByRole('option', { name: /^Range$/ })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText('Removed Range')).toBeInTheDocument();
  });

  it('replaces a same-named formula in place from the Formula panel, keeping its id, pane height and one undo step', async () => {
    const user = userEvent.setup({ delay: null });
    await mount({
      initial: {
        indicators: [
          {
            id: 'formula',
            kind: 'formula:Gap',
            params: [],
            color: series[0],
            width: 1,
            visible: true,
            pane: 'own',
            formula: { expr: 'close - open', style: 'line' },
          },
        ],
        paneHeights: { formula: 170 },
      },
    });
    await write(user, 'high - low', 'Gap');
    await user.click(screen.getByRole('button', { name: 'Apply once' }));
    expect(engine().removeIndicator).not.toHaveBeenCalled();
    expect(lastArg<IndicatorConfig>(engine().updateIndicator)).toEqual({
      id: 'formula',
      kind: 'formula:Gap',
      params: [],
      color: series[1],
      width: 1,
      visible: true,
      pane: 'own',
      formula: { expr: 'high - low', style: 'line' },
    });
    expect(store.controller.snapshot('layouts').value.perSymbol.RELIANCE.paneHeights).toEqual({ formula: 170 });
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(lastArg<IndicatorConfig>(engine().updateIndicator)).toMatchObject({
      id: 'formula',
      formula: { expr: 'close - open', style: 'line' },
    });
  });

  it('is found by the search box, and added with Enter', async () => {
    const user = userEvent.setup();
    await mount({}, [saved({ name: 'Gap to average' })]);
    await user.click(screen.getByRole('button', { name: 'Indicators' }));
    await user.keyboard('gap');
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Gap to average']);
    await user.keyboard('{Enter}');
    expect(lastArg(engine().addIndicator)).toMatchObject({ kind: 'formula:Gap to average' });
  });

  it('says how to make one when there are none', async () => {
    const user = userEvent.setup();
    await mount();
    await user.click(screen.getByRole('button', { name: 'Indicators' }));
    const group = screen.getByRole('group', { name: 'My formulas' });
    expect(group).toHaveTextContent('None saved yet. Write one with Formula.');
  });
});

describe('a formula on the chart', () => {
  const broken: IndicatorConfig = {
    id: 'formula',
    kind: 'formula:Broken',
    params: [],
    color: series[0],
    width: 1,
    visible: true,
    pane: 'own',
    formula: { expr: 'clse - 1', style: 'line' },
  };

  it('that no longer compiles shows its error in the legend, and does not crash the chart', async () => {
    await mount({ initial: { indicators: [broken] } });
    expect(engine().addIndicator).toHaveBeenCalledWith(broken);
    const row = screen.getByRole('group', { name: 'Broken' });
    expect(row).toHaveTextContent("Unknown name 'clse' at character 1. Did you mean close?");
    // The rest of the chart is there.
    expect(screen.getByRole('group', { name: 'RELIANCE price chart' })).toBeInTheDocument();
  });

  it('that compiles shows its name and its value, and a missing one as a dash', async () => {
    await mount({ initial: { indicators: [{ ...broken, formula: { expr: 'close', style: 'line' } }] } });
    const row = screen.getByRole('group', { name: 'Broken' });
    expect(row).not.toHaveTextContent('Unknown name');
    act(() => fakes[0].readouts[0]({ formula: [{ key: 'v', title: 'Formula', type: 'line', value: 1.2345 }] }));
    expect(within(row).getByText('1.23')).toBeInTheDocument();
    act(() => fakes[0].readouts[0]({ formula: [{ key: 'v', title: 'Formula', type: 'line', value: null }] }));
    expect(within(row).queryByText('0.00')).toBeNull();
    expect(within(row).getByText(/Not available/)).toBeInTheDocument();
  });
});

describe('the preview on the chart', () => {
  const PREVIEW = 'finai_formula_preview';

  it('has a legend row with its name and its value, marked as a preview, and none of the layout’s controls', async () => {
    const user = userEvent.setup({ delay: null });
    await mount();
    await write(user, 'close - sma(close, 5)', 'Gap');
    await waitFor(() => expect(screen.getByRole('group', { name: 'Gap (preview)' })).toBeInTheDocument());
    const row = screen.getByRole('group', { name: 'Gap (preview)' });
    expect(row).toHaveTextContent('Gap');
    expect(row).toHaveTextContent('Preview');
    expect(within(row).queryByRole('button')).toBeNull();
    act(() => fakes[0].readouts[0]({ [PREVIEW]: [{ key: 'v', title: 'Formula', type: 'line', value: 2.5 }] }));
    expect(within(row).getByText('2.50')).toBeInTheDocument();
    act(() => fakes[0].readouts[0]({ [PREVIEW]: [{ key: 'v', title: 'Formula', type: 'line', value: null }] }));
    expect(within(row).getByText(/Not available/)).toBeInTheDocument();
    // It is not in the layout: nothing to undo, nothing added.
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveAttribute('aria-disabled', 'true');
    expect(engine().addIndicator).toHaveBeenCalledTimes(2);
  });

  it('is named after the expression when the formula has no name, and is gone when the panel closes', async () => {
    const user = userEvent.setup({ delay: null });
    await mount();
    await write(user, 'close');
    expect(await screen.findByRole('group', { name: 'close (preview)' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close formula editor' }));
    expect(screen.queryByRole('group', { name: /preview/ })).toBeNull();
  });

  it('is not shown for text that does not compile and has had no good preview', async () => {
    const user = userEvent.setup({ delay: null });
    await mount();
    await write(user, 'clse');
    await screen.findByRole('alert');
    expect(screen.queryByRole('group', { name: /preview/ })).toBeNull();
  });
});

describe('the suggestion count in the live region', () => {
  const said = () => within(panel()).getAllByRole('status').map((s) => s.textContent).join('');

  it('is not said while the user is typing, and is said once they pause', async () => {
    const user = userEvent.setup();
    await mount();
    await write(user, 'cl');
    // Typed just now: the list is open, but a screen reader is not told its length for each key.
    expect(screen.getAllByRole('option').length).toBeGreaterThan(0);
    expect(said()).toBe('');

    await waitFor(() => expect(said()).toMatch(/^\d+ suggestions?$/), { timeout: 2000 });
    const count = screen.getAllByRole('option').length;
    expect(said()).toBe(`${count} ${count === 1 ? 'suggestion' : 'suggestions'}`);
  });

  it('says nothing once the list is closed', async () => {
    const user = userEvent.setup();
    await mount();
    await write(user, 'cl');
    await waitFor(() => expect(said()).not.toBe(''), { timeout: 2000 });
    await user.keyboard('{Escape}');
    await waitFor(() => expect(said()).toBe(''), { timeout: 2000 });
  });
});
