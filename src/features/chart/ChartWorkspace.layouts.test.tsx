import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../styles/tokens.css';
import { DEFAULTS, type ChartLayout, type IndicatorConfig, type LayoutsState } from '../../lib/prefs/schema';
import { lastArg, makeFake, sessions, type Fake } from '../../test/chartFakes';
import { Harness } from '../../test/harness';
import { createMemoryStore, type MemoryStore } from '../../test/memoryStore';
import { ChartWorkspace } from './ChartWorkspace';
import type { ChartEngine } from './engine';
import { NAME_REQUIRED, nameTaken } from './useLayouts';

const HISTORY = sessions('2025-06-02', 400);
const BUILT_IN = DEFAULTS.layouts.default;
const own = (patch: Partial<ChartLayout>): ChartLayout => ({ ...BUILT_IN, ...patch });
const sma = (over: Partial<IndicatorConfig> = {}): IndicatorConfig => ({
  id: 'sma',
  kind: 'sma',
  params: [50],
  color: null,
  width: 1,
  visible: true,
  pane: 'price',
  ...over,
});
const rsi = (): IndicatorConfig => ({ id: 'rsi', kind: 'rsi', params: [14], color: null, width: 1, visible: true, pane: 'own' });
const formulaConfig = (name: string, expr: string): IndicatorConfig => ({
  id: 'formula',
  kind: `formula:${name}`,
  params: [],
  color: '#6E9BD1',
  width: 1,
  visible: true,
  pane: 'own',
  formula: { expr, style: 'line' },
});

const MORNING = own({ type: 'line', range: '1Y', indicators: [sma()] });
const WEEKLY = own({ interval: 'W', range: '5Y', indicators: [rsi()], paneHeights: { rsi: 180 } });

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

const saved = () => store.controller.snapshot('layouts').value as LayoutsState;
const engine = () => fakes[0].engine;
const calls = (fn: unknown) => (fn as { mock: { calls: unknown[][] } }).mock.calls;
const stage = () => screen.getByRole('group', { name: 'RELIANCE price chart' });
const root = () => stage().parentElement as HTMLElement;
const layoutButton = () => screen.getByRole('button', { name: 'Layout' });
const menu = () => screen.getByRole('menu');
const panel = () => screen.getByRole('dialog');

/** The page mounts the chart once the saved layouts are read, so they are read before this one is. */
async function mount(seed: Partial<LayoutsState> = {}) {
  store.seed('layouts', { ...DEFAULTS.layouts, ...seed });
  store.controller.subscribe('layouts', () => undefined);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  render(
    <Harness controller={store.controller}>
      <ChartWorkspace symbol="RELIANCE" bars={HISTORY} createEngine={factory} />
    </Harness>,
  );
}

async function openMenu() {
  await userEvent.click(layoutButton());
  return menu();
}

const NAMED = [
  { name: 'Morning', layout: MORNING },
  { name: 'Weekly', layout: WEEKLY },
];

describe('the Layout menu', () => {
  it('opens from the toolbar into the workspace, with the four things the design lists', async () => {
    await mount({ named: NAMED });
    // While a menu is open the rest of the page is hidden from the accessibility tree, so the root is found first.
    const workspace = root();
    const open = await openMenu();
    // Drawn inside the workspace's root, so it shows in fullscreen too.
    expect(workspace.contains(open)).toBe(true);
    expect(within(open).getByRole('menuitem', { name: /^Save as default for all stocks/ })).toBeInTheDocument();
    expect(within(open).getByRole('menuitem', { name: 'Save as named layout…' })).toBeInTheDocument();
    expect(within(open).getByRole('menuitem', { name: /^Reset this chart/ })).toBeInTheDocument();
    expect(within(open).getByRole('menuitemradio', { name: 'Morning' })).toBeInTheDocument();
    expect(within(open).getByRole('menuitemradio', { name: 'Weekly' })).toBeInTheDocument();
  });

  it('gives every control a name, the rename and delete buttons by the layout they belong to', async () => {
    await mount({ named: NAMED });
    const open = await openMenu();
    const items = [...within(open).getAllByRole('menuitem'), ...within(open).getAllByRole('menuitemradio')];
    expect(items).toHaveLength(9);
    items.forEach((item) => expect(item).toHaveAccessibleName());
    expect(within(open).getByRole('menuitem', { name: 'Rename Morning' })).toBeInTheDocument();
    expect(within(open).getByRole('menuitem', { name: 'Delete Weekly' })).toBeInTheDocument();
  });

  it('moves with the arrow keys, and Esc closes it and puts focus back on the button', async () => {
    await mount({ named: NAMED });
    layoutButton().focus();
    await userEvent.keyboard('{Enter}');
    const open = menu();
    // The first choice is off here (the chart is already the default), so the keys start on the next.
    expect(within(open).getByRole('menuitem', { name: 'Save as named layout…' })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(within(open).getByRole('menuitemradio', { name: 'Morning' })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(within(open).getByRole('menuitem', { name: 'Rename Morning' })).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(layoutButton()).toHaveFocus();
  });

  it('marks the named layout the chart is exactly as', async () => {
    await mount({ named: NAMED, perSymbol: { RELIANCE: WEEKLY } });
    const open = await openMenu();
    expect(within(open).getByRole('menuitemradio', { name: 'Weekly' })).toBeChecked();
    expect(within(open).getByRole('menuitemradio', { name: 'Morning' })).not.toBeChecked();
  });

  it('says why a choice is off: the chart already is the default', async () => {
    await mount();
    const open = await openMenu();
    expect(within(open).getByRole('menuitem', { name: /Save as default for all stocks/ })).toHaveAttribute('aria-disabled', 'true');
    expect(within(open).getByText('Current default')).toBeInTheDocument();
    expect(within(open).getByRole('menuitem', { name: /Reset this chart/ })).toHaveAttribute('aria-disabled', 'true');
    expect(within(open).getByText('Already the default')).toBeInTheDocument();
  });

  it('saves the chart as the default, for the stocks that have no layout of their own', async () => {
    await mount({ perSymbol: { RELIANCE: MORNING } });
    await userEvent.click(await within(await openMenu()).findByRole('menuitem', { name: 'Save as default for all stocks' }));
    expect(saved().default).toEqual(MORNING);
    expect(saved().perSymbol).toEqual({ RELIANCE: MORNING });
    expect(screen.getByRole('status')).toHaveTextContent('Saved as your default layout');
    expect(layoutButton()).toHaveFocus();
  });
});

describe('saving a named layout', () => {
  async function openSaveAs() {
    await userEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Save as named layout…' }));
    return panel();
  }

  it('asks for the name in a labelled field and saves the chart under it', async () => {
    await mount({ perSymbol: { RELIANCE: MORNING } });
    const dialog = await openSaveAs();
    const field = within(dialog).getByRole('textbox', { name: 'Name' });
    expect(field).toHaveFocus();
    expect(root().contains(dialog)).toBe(true);
    await userEvent.type(field, '  Swing  {Enter}');
    expect(saved().named).toEqual([{ name: 'Swing', layout: MORNING }]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(layoutButton()).toHaveFocus();
  });

  it('refuses an empty name, and one that is taken in any case, with the reason beside the field', async () => {
    await mount({ named: NAMED });
    const dialog = await openSaveAs();
    const field = within(dialog).getByRole('textbox', { name: 'Name' });
    await userEvent.type(field, '   {Enter}');
    expect(within(dialog).getByRole('alert')).toHaveTextContent(NAME_REQUIRED);
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveAccessibleDescription(NAME_REQUIRED);
    // Typing again clears it; a name that differs only in case is the same name.
    await userEvent.clear(field);
    expect(within(dialog).queryByRole('alert')).toBeNull();
    await userEvent.type(field, 'mORNING{Enter}');
    expect(within(dialog).getByRole('alert')).toHaveTextContent(nameTaken('mORNING'));
    expect(saved().named.map((n) => n.name)).toEqual(['Morning', 'Weekly']);
    // The panel stays, so the name can be fixed; Esc leaves it.
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(layoutButton()).toHaveFocus();
  });

  it('types letters and chart shortcut keys into the field, and starts nothing', async () => {
    await mount();
    const dialog = await openSaveAs();
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Name' }), '/tz 1');
    expect(within(dialog).getByRole('textbox', { name: 'Name' })).toHaveValue('/tz 1');
    expect(screen.queryByRole('combobox', { name: 'Search indicators' })).toBeNull();
    expect(engine().startDrawing).not.toHaveBeenCalled();
  });
});

describe('renaming and removing', () => {
  it('renames in a field that starts with the name, and refuses another layout’s name', async () => {
    await mount({ named: NAMED });
    await userEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Rename Weekly' }));
    const field = within(panel()).getByRole('textbox', { name: 'Name' });
    expect(field).toHaveValue('Weekly');
    expect(field).toHaveFocus();
    await userEvent.clear(field);
    await userEvent.type(field, 'morning{Enter}');
    expect(within(panel()).getByRole('alert')).toHaveTextContent(nameTaken('morning'));
    expect(saved().named.map((n) => n.name)).toEqual(['Morning', 'Weekly']);
    await userEvent.clear(field);
    await userEvent.type(field, 'Long term{Enter}');
    expect(saved().named).toEqual([
      { name: 'Morning', layout: MORNING },
      { name: 'Long term', layout: WEEKLY },
    ]);
    expect(layoutButton()).toHaveFocus();
  });

  it('asks Keep or Remove before a layout is deleted', async () => {
    await mount({ named: NAMED });
    await userEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Delete Morning' }));
    const dialog = panel();
    expect(dialog).toHaveAccessibleName('Remove Morning');
    expect(dialog).toHaveAccessibleDescription('Remove the layout “Morning”?');
    // It opens on Keep, so a stray Enter loses nothing.
    expect(within(dialog).getByRole('button', { name: 'Keep' })).toHaveFocus();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep' }));
    expect(saved().named).toHaveLength(2);
    expect(layoutButton()).toHaveFocus();

    await userEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Delete Morning' }));
    await userEvent.click(within(panel()).getByRole('button', { name: 'Remove' }));
    expect(saved().named).toEqual([{ name: 'Weekly', layout: WEEKLY }]);
    expect(screen.getByRole('status')).toHaveTextContent('Removed Morning');
  });
});

describe('applying a layout', () => {
  it('changes the chart and not its bars, when the bar size is the same', async () => {
    await mount({ named: NAMED });
    expect(calls(engine().setBars)).toHaveLength(1);
    const zoomSets = calls(engine().setRange).length;
    await userEvent.click(within(await openMenu()).getByRole('menuitemradio', { name: 'Morning' }));
    expect(screen.getByRole('button', { name: 'Chart type: Line' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: '1Y' })).toBeChecked();
    expect(lastArg(engine().setType)).toBe('line');
    // The same daily bars: nothing is sent, and the zoom is the user's own.
    expect(calls(engine().setBars)).toHaveLength(1);
    // The range moved the window (it is a different range); nothing else touched it.
    expect(calls(engine().setRange).length).toBe(zoomSets + 1);
    expect(engine().scrollToEnd).not.toHaveBeenCalled();
    // The indicators follow: the defaults go, the layout's come.
    expect(calls(engine().removeIndicator).map((c) => c[0])).toEqual(['delivery_pct', 'delivery_spikes']);
    expect(lastArg(engine().addIndicator)).toEqual(sma());
  });

  it('sends bars again only when the bar size changes', async () => {
    await mount({ named: NAMED });
    await userEvent.click(within(await openMenu()).getByRole('menuitemradio', { name: 'Weekly' }));
    expect(calls(engine().setBars)).toHaveLength(2);
    expect(lastArg(engine().setBarSize)).toBe('W');
  });

  it('is one step: Ctrl Z brings the whole chart back', async () => {
    await mount({ named: NAMED });
    await userEvent.click(within(await openMenu()).getByRole('menuitemradio', { name: 'Morning' }));
    stage().focus();
    await userEvent.keyboard('{Control>}z{/Control}');
    expect(screen.getByRole('button', { name: 'Chart type: Candles' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: '6M' })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('gives the saved pane heights to the chart, and saves only the heights the user dragged', async () => {
    await mount({ named: NAMED });
    await userEvent.click(within(await openMenu()).getByRole('menuitemradio', { name: 'Weekly' }));
    expect(engine().setPaneHeight).toHaveBeenCalledWith('rsi', 180);
    // The chart squeezes a pane on a short window and tells the legends where the panes are; neither is a drag.
    act(() => fakes[0].panes.forEach((cb) => cb([{ id: 'price', top: 0, height: 200 }, { id: 'rsi', top: 200, height: 56 }])));
    expect(saved().perSymbol.RELIANCE.paneHeights).toEqual({ rsi: 180 });
  });

  it('puts a formula on the chart as the layout holds it, and makes it again when another takes its id', async () => {
    const first = own({ indicators: [formulaConfig('Spread', 'close - sma(close, 20)')] });
    const second = own({ indicators: [formulaConfig('Ratio', 'close / sma(close, 20)')] });
    await mount({
      perSymbol: { RELIANCE: first },
      named: [{ name: 'Ratio', layout: second }],
    });
    expect(lastArg(engine().addIndicator)).toEqual(first.indicators[0]);
    await userEvent.click(within(await openMenu()).getByRole('menuitemradio', { name: 'Ratio' }));
    // Another formula under the same id is not an update of the first: it is removed and made.
    expect(calls(engine().removeIndicator).map((c) => c[0])).toEqual(['formula']);
    expect(lastArg(engine().addIndicator)).toEqual(second.indicators[0]);
    expect(engine().updateIndicator).not.toHaveBeenCalled();
  });
});

describe('resetting the chart', () => {
  it('asks first, then goes back to the default as one undoable step, and leaves the drawings alone', async () => {
    await mount({ default: MORNING, perSymbol: { RELIANCE: WEEKLY } });
    await userEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Reset this chart' }));
    const dialog = panel();
    expect(dialog).toHaveAccessibleName('Reset this chart');
    expect(within(dialog).getByText('Drawings stay. You can undo this.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Keep' })).toHaveFocus();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep' }));
    expect(saved().perSymbol.RELIANCE).toEqual(WEEKLY);

    await userEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Reset this chart' }));
    await userEvent.click(within(panel()).getByRole('button', { name: 'Reset' }));
    expect(saved().perSymbol).toEqual({});
    expect(screen.getByRole('radio', { name: '1Y' })).toBeChecked();
    expect(engine().clearDrawings).not.toHaveBeenCalled();
    expect(engine().setDrawings).toHaveBeenCalledTimes(1); // the saved drawings, put on at the start

    stage().focus();
    await userEvent.keyboard('{Control>}z{/Control}');
    expect(screen.getByRole('radio', { name: 'Weekly' })).toBeChecked();
    expect(saved().perSymbol.RELIANCE).toEqual(WEEKLY);
    expect(engine().setDrawings).toHaveBeenCalledTimes(1);
  });
});
