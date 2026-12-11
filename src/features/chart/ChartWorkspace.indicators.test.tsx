import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, type ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../styles/tokens.css';
import { lastArg, makeFake, sessions, type Fake } from '../../test/chartFakes';
import { Harness } from '../../test/harness';
import type { Bar } from './bars';
import { ChartWorkspace } from './ChartWorkspace';
import type { ChartEngine } from './engine';
import { chartColors } from './theme';
import type { ChartLayout, IndicatorConfig } from '../../lib/prefs/schema';

const series = chartColors().series;
const HISTORY = sessions('2025-06-02', 400);

let fakes: Fake[];
const factory = vi.fn((_element: HTMLElement): ChartEngine => {
  const fake = makeFake();
  fakes.push(fake);
  return fake.engine;
});

beforeEach(() => {
  fakes = [];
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

function config(over: Partial<IndicatorConfig> = {}): IndicatorConfig {
  return { id: 'sma', kind: 'sma', params: [50], color: null, width: 1, visible: true, pane: 'price', ...over };
}

type Props = Partial<ComponentProps<typeof ChartWorkspace>>;

function ui(props: Props = {}) {
  return (
    <Harness>
      <ChartWorkspace symbol="RELIANCE" bars={HISTORY} createEngine={factory} {...props} />
    </Harness>
  );
}

function mount(props: Props = {}, strict = false) {
  const view = render(strict ? <StrictMode>{ui(props)}</StrictMode> : ui(props));
  return { ...view, rerenderWith: (next: Props) => view.rerender(strict ? <StrictMode>{ui(next)}</StrictMode> : ui(next)) };
}

const stage = () => screen.getByRole('group', { name: 'RELIANCE price chart' });
const root = () => stage().parentElement as HTMLElement;
const engine = () => fakes[0].engine;
const calls = (fn: unknown) => (fn as { mock: { calls: unknown[][] } }).mock.calls;

describe('the indicator menu', () => {
  it('lists the catalog in groups and adds the highlighted one on Enter', async () => {
    mount();
    await userEvent.click(screen.getByRole('button', { name: 'Indicators' }));
    const search = screen.getByRole('combobox', { name: 'Search indicators' });
    expect(search).toHaveFocus();
    for (const group of ['Trend', 'Momentum', 'Volume', 'Volatility', 'FinAiMine', 'More']) {
      expect(screen.getByRole('group', { name: group })).toBeInTheDocument();
    }
    await userEvent.keyboard('rsi{Enter}');
    expect(engine().addIndicator).toHaveBeenCalledTimes(3); // the two defaults, then RSI
    expect(lastArg(engine().addIndicator)).toEqual({
      id: 'rsi',
      kind: 'rsi',
      params: [14],
      color: series[0],
      width: 1,
      visible: true,
      pane: 'own',
    });
    // It stays open for the next one, and says what happened.
    expect(search).toHaveFocus();
    expect(screen.getByText('Added RSI 14')).toBeInTheDocument();
  });

  it('moves through the results with the arrow keys', async () => {
    mount();
    await userEvent.click(screen.getByRole('button', { name: 'Indicators' }));
    await userEvent.keyboard('moving average');
    const options = screen.getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(expect.arrayContaining([expect.stringContaining('SMA'), expect.stringContaining('EMA')]));
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{ArrowDown}');
    expect(options[1]).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('combobox')).toHaveAttribute('aria-activedescendant', options[1].id);
    await userEvent.keyboard('{ArrowUp}{ArrowUp}{ArrowDown}{Enter}');
    expect(lastArg<IndicatorConfig>(engine().addIndicator).kind).toBe('ema');
  });

  it('adds with a click, and again for a second copy with its own id and colour', async () => {
    mount();
    await userEvent.click(screen.getByRole('button', { name: 'Indicators' }));
    await userEvent.click(screen.getByRole('option', { name: /^SMA/ }));
    await userEvent.click(screen.getByRole('option', { name: /^SMA/ }));
    const added = calls(engine().addIndicator).slice(2).map(([c]) => c as IndicatorConfig);
    expect(added.map((c) => [c.id, c.color])).toEqual([
      ['sma', series[0]],
      ['sma_2', series[1]],
    ]);
    expect(screen.getAllByRole('group', { name: /^SMA 20/ })).toHaveLength(2);
    expect(screen.getByRole('option', { name: /SMA.*2 on chart/ })).toBeInTheDocument();
  });

  it('says so when nothing matches', async () => {
    mount();
    await userEvent.click(screen.getByRole('button', { name: 'Indicators' }));
    await userEvent.keyboard('zzz');
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByText('No indicator matches \u201Czzz\u201D')).toBeInTheDocument();
    await userEvent.keyboard('{Enter}');
    expect(engine().addIndicator).toHaveBeenCalledTimes(2);
  });

  it('is opened and focused by / from inside the workspace, and a / typed in the search box is text', async () => {
    mount();
    stage().focus();
    await userEvent.keyboard('/');
    const search = screen.getByRole('combobox', { name: 'Search indicators' });
    expect(search).toHaveFocus();
    expect(search).toHaveValue('');
    await userEvent.keyboard('/');
    expect(search).toHaveValue('/');
  });

  it('pulls focus back to the search box with / when the menu is open and focus is elsewhere in the workspace', async () => {
    mount();
    await userEvent.click(screen.getByRole('button', { name: 'Indicators' }));
    stage().focus();
    await userEvent.keyboard('/');
    expect(screen.getByRole('combobox', { name: 'Search indicators' })).toHaveFocus();
  });

  it('does not take / from anywhere outside the workspace', async () => {
    const other = document.createElement('button');
    document.body.appendChild(other);
    mount();
    other.focus();
    await userEvent.keyboard('/');
    expect(screen.queryByRole('combobox')).toBeNull();
    other.remove();
  });

  it('closes on Escape and starts empty next time', async () => {
    mount();
    await userEvent.click(screen.getByRole('button', { name: 'Indicators' }));
    await userEvent.keyboard('rsi{Escape}');
    expect(screen.queryByRole('combobox')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Indicators' }));
    expect(screen.getByRole('combobox')).toHaveValue('');
  });

  it('is drawn inside the workspace, so it shows in fullscreen', async () => {
    mount();
    await userEvent.click(screen.getByRole('button', { name: 'Indicators' }));
    expect(root().contains(screen.getByRole('listbox'))).toBe(true);
  });
});

describe('the legends', () => {
  it('gives each pane one, and the default layout has the delivery pane and the spike markers', () => {
    mount();
    expect(screen.getByRole('group', { name: 'Delivery %' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Delivery spikes' })).toBeInTheDocument();
    expect(engine().addIndicator).toHaveBeenCalledTimes(2);
    expect(calls(engine().addIndicator).map(([c]) => (c as IndicatorConfig).id)).toEqual(['delivery_pct', 'delivery_spikes']);
  });

  it('names the controls for what they do to which indicator', () => {
    mount({ initial: { indicators: [config()] } });
    const row = within(screen.getByRole('group', { name: 'SMA 50' }));
    expect(row.getByRole('button', { name: 'Hide SMA 50' })).toBeInTheDocument();
    expect(row.getByRole('button', { name: 'Settings for SMA 50' })).toBeInTheDocument();
    expect(row.getByRole('button', { name: 'Remove SMA 50' })).toBeInTheDocument();
  });

  it('hides, shows and removes', async () => {
    mount({ initial: { indicators: [config()] } });
    await userEvent.click(screen.getByRole('button', { name: 'Hide SMA 50' }));
    expect(lastArg<IndicatorConfig>(engine().updateIndicator)).toMatchObject({ id: 'sma', visible: false });
    await userEvent.click(screen.getByRole('button', { name: 'Show SMA 50' }));
    expect(lastArg<IndicatorConfig>(engine().updateIndicator)).toMatchObject({ id: 'sma', visible: true });
    await userEvent.click(screen.getByRole('button', { name: 'Remove SMA 50' }));
    expect(engine().removeIndicator).toHaveBeenCalledWith('sma');
    expect(screen.queryByRole('group', { name: 'SMA 50' })).toBeNull();
  });

  it('shows the values at the crosshair, and a dash where there is none', () => {
    mount({ initial: { indicators: [config({ id: 'rsi', kind: 'rsi', params: [14], pane: 'own' }), config()] } });
    act(() =>
      fakes[0].readouts[0]({
        rsi: [{ key: 'rsi1', type: 'line', value: 71.234 }],
        sma: [{ key: 'ma1', type: 'line', value: null }],
      }),
    );
    expect(within(screen.getByRole('group', { name: 'RSI 14' })).getByText('71.23')).toBeInTheDocument();
    const sma = screen.getByRole('group', { name: 'SMA 50' });
    expect(within(sma).getByText('Not available: Not available for this session')).toBeInTheDocument();
  });

  it('says a delivery spike in the design\u2019s words', () => {
    mount();
    act(() =>
      fakes[0].readouts[0]({
        delivery_spikes: [
          { key: 'spike', type: 'circle', value: 1280 },
          { key: 'delivery', type: 'extra', value: 78.44 },
          { key: 'average', type: 'extra', value: 41.2 },
        ],
      }),
    );
    expect(screen.getByText('Delivery 78.4% vs 20-day average 41.2%')).toBeInTheDocument();
  });

  it('labels the second figure on a line, so two numbers side by side are never a guess', () => {
    mount();
    act(() =>
      fakes[0].readouts[0]({
        delivery_pct: [
          { key: 'delivery', type: 'bar', value: 35.94 },
          { key: 'average', type: 'line', value: 28.4 },
        ],
      }),
    );
    const row = within(screen.getByRole('group', { name: 'Delivery %' }));
    expect(row.getByText('35.9%')).toBeInTheDocument();
    expect(row.getByText('20-day avg')).toBeInTheDocument();
    expect(row.getByText('28.4%')).toBeInTheDocument();
  });

  it('says nothing about a spike on a session that has none', () => {
    mount();
    act(() =>
      fakes[0].readouts[0]({
        delivery_spikes: [
          { key: 'spike', type: 'circle', value: null },
          { key: 'delivery', type: 'extra', value: null },
          { key: 'average', type: 'extra', value: null },
        ],
      }),
    );
    expect(screen.queryByText(/vs 20-day average/)).toBeNull();
  });

  it('says how many sessions an indicator needs when there are fewer', () => {
    mount({ bars: sessions('2026-10-01', 30), initial: { range: 'All', indicators: [config(), config({ id: 'ema', kind: 'ema', params: [20] })] } });
    expect(within(screen.getByRole('group', { name: 'SMA 50' })).getByText('needs 50 sessions')).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'EMA 20' })).queryByText(/needs/)).toBeNull();
  });

  it('puts each legend at the top of its own pane', () => {
    mount({ initial: { indicators: [config(), config({ id: 'rsi', kind: 'rsi', params: [14], pane: 'own' })] } });
    act(() =>
      fakes[0].panes[0]([
        { id: 'price', top: 0, height: 300 },
        { id: 'rsi', top: 310, height: 100 },
      ]),
    );
    const top = (name: string) => (screen.getByRole('group', { name }).parentElement as HTMLElement).style.top;
    expect(top('SMA 50')).toBe('0px');
    expect(top('RSI 14')).toBe('310px');
  });

  it('draws its tooltips inside the workspace, so they show in fullscreen', async () => {
    mount({ initial: { indicators: [config()] } });
    screen.getByRole('button', { name: 'Remove SMA 50' }).focus();
    expect(await within(root()).findByRole('tooltip')).toHaveTextContent('Remove SMA 50');
  });
});

describe('the settings', () => {
  async function open() {
    await userEvent.click(screen.getByRole('button', { name: 'Settings for SMA 50' }));
    return screen.getByRole('group', { name: 'SMA 50 settings' });
  }

  it('opens inside the workspace, with the parameters, the palette, the width and the visibility', async () => {
    mount({ initial: { indicators: [config({ color: series[1] })] } });
    const settings = await open();
    expect(root().contains(settings)).toBe(true);
    expect(within(settings).getByLabelText('Period')).toHaveValue(50);
    const colours = within(settings).getAllByRole('radio', { name: /Steel|Copper|Orchid|Ice/ });
    expect(colours.map((c) => c.getAttribute('aria-label'))).toEqual(['Steel', 'Copper', 'Orchid', 'Ice']);
    expect(within(settings).getByRole('radio', { name: 'Copper' })).toBeChecked();
    expect(within(settings).getByRole('radio', { name: 'Line width 1' })).toBeChecked();
    expect(within(settings).getByRole('button', { name: 'Visible' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('applies a valid period at once', async () => {
    mount({ initial: { indicators: [config()] } });
    const settings = await open();
    const period = within(settings).getByLabelText('Period');
    await userEvent.clear(period);
    await userEvent.type(period, '20');
    expect(lastArg<IndicatorConfig>(engine().updateIndicator)).toMatchObject({ id: 'sma', params: [20] });
    expect(screen.getByRole('group', { name: 'SMA 20' })).toBeInTheDocument();
  });

  it('names the bound when a period is out of range, and does not apply it', async () => {
    mount({ initial: { indicators: [config()] } });
    const settings = await open();
    const period = within(settings).getByLabelText('Period');
    await userEvent.clear(period);
    expect(await within(settings).findByRole('alert')).toHaveTextContent('Enter a whole number from 1 to 500');
    expect(period).toHaveAttribute('aria-invalid', 'true');
    await userEvent.type(period, '501');
    expect(within(settings).getByRole('alert')).toHaveTextContent('Enter a whole number from 1 to 500');
    await userEvent.clear(period);
    await userEvent.type(period, '2.5');
    expect(within(settings).getByRole('alert')).toHaveTextContent('Enter a whole number from 1 to 500');
    // Typing 501 passes through 5 and 50, which are fine; 501 and 2.5 are never applied.
    const applied = calls(engine().updateIndicator).map(([c]) => (c as IndicatorConfig).params[0]);
    expect(applied.length).toBeGreaterThan(0);
    expect(applied.every((n) => Number.isInteger(n) && n >= 1 && n <= 500)).toBe(true);
    expect(applied).not.toContain(501);
    expect(screen.getByRole('group', { name: 'SMA 2' })).toBeInTheDocument();
  });

  it('chooses a colour from the palette, a width and the visibility', async () => {
    mount({ initial: { indicators: [config()] } });
    const settings = await open();
    await userEvent.click(within(settings).getByRole('radio', { name: 'Orchid' }));
    expect(lastArg<IndicatorConfig>(engine().updateIndicator)).toMatchObject({ color: series[2] });
    await userEvent.click(within(settings).getByRole('radio', { name: 'Line width 2' }));
    expect(lastArg<IndicatorConfig>(engine().updateIndicator)).toMatchObject({ width: 2 });
    await userEvent.click(within(settings).getByRole('button', { name: 'Visible' }));
    expect(lastArg<IndicatorConfig>(engine().updateIndicator)).toMatchObject({ visible: false });
  });

  it('offers no colour or width where they mean nothing', async () => {
    mount();
    await userEvent.click(screen.getByRole('button', { name: 'Settings for Delivery spikes' }));
    const settings = screen.getByRole('group', { name: 'Delivery spikes settings' });
    expect(within(settings).queryByRole('radiogroup')).toBeNull();
    expect(within(settings).queryByRole('radio')).toBeNull();
    expect(within(settings).getByRole('button', { name: 'Visible' })).toBeInTheDocument();
  });

  it('takes typing a period as one step in the history', async () => {
    mount({ initial: { indicators: [config()] } });
    const settings = await open();
    const period = within(settings).getByLabelText('Period');
    await userEvent.clear(period);
    await userEvent.type(period, '30');
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(lastArg<IndicatorConfig>(engine().updateIndicator)).toMatchObject({ params: [50] });
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveAttribute('aria-disabled', 'true');
  });
});

describe('undo and redo', () => {
  async function addRsi() {
    await userEvent.click(screen.getByRole('button', { name: 'Indicators' }));
    await userEvent.keyboard('rsi{Enter}{Escape}');
  }

  it('are off until there is something to go back to', () => {
    mount();
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: 'Redo' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('take an added indicator off the chart and put it back', async () => {
    mount();
    await addRsi();
    const undo = screen.getByRole('button', { name: 'Undo' });
    expect(undo).not.toHaveAttribute('aria-disabled');
    await userEvent.click(undo);
    expect(engine().removeIndicator).toHaveBeenCalledWith('rsi');
    expect(screen.queryByRole('group', { name: 'RSI 14' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Redo' }));
    expect(lastArg<IndicatorConfig>(engine().addIndicator)).toMatchObject({ id: 'rsi', kind: 'rsi' });
    expect(screen.getByRole('group', { name: 'RSI 14' })).toBeInTheDocument();
  });

  it('answer Ctrl Z, Ctrl Shift Z, Cmd Z and Ctrl Y while focus is in the workspace', async () => {
    mount();
    await addRsi();
    stage().focus();
    await userEvent.keyboard('{Control>}z{/Control}');
    expect(screen.queryByRole('group', { name: 'RSI 14' })).toBeNull();
    await userEvent.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
    expect(screen.getByRole('group', { name: 'RSI 14' })).toBeInTheDocument();
    await userEvent.keyboard('{Meta>}z{/Meta}');
    expect(screen.queryByRole('group', { name: 'RSI 14' })).toBeNull();
    await userEvent.keyboard('{Control>}y{/Control}');
    expect(screen.getByRole('group', { name: 'RSI 14' })).toBeInTheDocument();
  });

  it('leave a text field its own undo', async () => {
    mount();
    await addRsi();
    await userEvent.click(screen.getByRole('button', { name: 'Indicators' }));
    expect(screen.getByRole('combobox')).toHaveFocus();
    await userEvent.keyboard('{Control>}z{/Control}');
    expect(screen.getByRole('group', { name: 'RSI 14' })).toBeInTheDocument();
  });

  it('are not heard from outside the workspace', async () => {
    const other = document.createElement('button');
    document.body.appendChild(other);
    mount();
    await addRsi();
    other.focus();
    await userEvent.keyboard('{Control>}z{/Control}');
    expect(screen.getByRole('group', { name: 'RSI 14' })).toBeInTheDocument();
    other.remove();
  });

  it('cover the range, the interval and the type as well', async () => {
    mount();
    await userEvent.click(screen.getByRole('radio', { name: '1M' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Weekly' }));
    expect(screen.getByRole('radio', { name: '1M' })).toBeChecked();
    stage().focus();
    await userEvent.keyboard('{Control>}z{/Control}');
    expect(screen.getByRole('radio', { name: 'Daily' })).toBeChecked();
    await userEvent.keyboard('{Control>}z{/Control}');
    expect(screen.getByRole('radio', { name: '6M' })).toBeChecked();
  });

  it('never reload the bars, so the zoom stays', async () => {
    mount();
    const before = calls(engine().setBars).length;
    await addRsi();
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await userEvent.click(screen.getByRole('button', { name: 'Redo' }));
    await userEvent.click(screen.getByRole('button', { name: 'Hide Delivery %' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove Delivery %' }));
    expect(calls(engine().setBars)).toHaveLength(before);
  });
});

describe('feeding the chart bars', () => {
  it('does not send the same bars again after a refetch that changed nothing', () => {
    const view = mount();
    expect(engine().setBars).toHaveBeenCalledTimes(1);
    view.rerenderWith({ bars: HISTORY.map((b) => ({ ...b })) });
    expect(engine().setBars).toHaveBeenCalledTimes(1);
    view.rerenderWith({ bars: HISTORY });
    expect(engine().setBars).toHaveBeenCalledTimes(1);
  });

  it('sends them when a figure changed, or a session arrived', () => {
    const view = mount();
    const next = HISTORY.map((b) => ({ ...b }));
    next[next.length - 1].close = 999;
    view.rerenderWith({ bars: next });
    expect(engine().setBars).toHaveBeenCalledTimes(2);
    const longer = [...next, { ...next[next.length - 1], date: '2027-01-30' } as Bar];
    view.rerenderWith({ bars: longer });
    expect(engine().setBars).toHaveBeenCalledTimes(3);
  });

  it('sends them again to a new chart, as under StrictMode', () => {
    mount({}, true);
    expect(fakes.filter((f) => f.alive.value)).toHaveLength(1);
    expect(fakes[fakes.length - 1].engine.setBars).toHaveBeenCalled();
  });

  it('puts the Nifty close on the bar with the same date, and nothing where the index has none', () => {
    const last = HISTORY[HISTORY.length - 1].date;
    const before = HISTORY[HISTORY.length - 2].date;
    mount({ nifty: [{ date: last, close: 24_100 }, { date: before, close: null }] });
    const shown = lastArg<Bar[]>(engine().setBars);
    expect(shown[shown.length - 1].nifty).toBe(24_100);
    expect(shown[shown.length - 2].nifty).toBeNull();
    expect(shown[0].nifty).toBeNull();
  });

  it('sends the bars again once the Nifty arrives, because the figures did change', () => {
    const view = mount();
    view.rerenderWith({ nifty: [{ date: HISTORY[HISTORY.length - 1].date, close: 24_100 }] });
    expect(engine().setBars).toHaveBeenCalledTimes(2);
  });
});

describe('saving the layout', () => {
  it('reports each change, and not the layout it started from', async () => {
    const onLayoutChange = vi.fn();
    mount({ onLayoutChange }, true);
    expect(onLayoutChange).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('radio', { name: '1Y' }));
    expect(onLayoutChange).toHaveBeenCalledTimes(1);
    expect(lastArg<ChartLayout>(onLayoutChange)).toMatchObject({ range: '1Y', interval: 'D', type: 'candles' });
    stage().focus();
    await userEvent.keyboard('{Control>}z{/Control}');
    expect(onLayoutChange).toHaveBeenCalledTimes(2);
    expect(lastArg<ChartLayout>(onLayoutChange).range).toBe('6M');
  });

  it('carries the indicators with their settings', async () => {
    const onLayoutChange = vi.fn();
    mount({ onLayoutChange, initial: { indicators: [config()] } });
    await userEvent.click(screen.getByRole('button', { name: 'Hide SMA 50' }));
    expect(lastArg<ChartLayout>(onLayoutChange).indicators).toEqual([config({ visible: false })]);
  });

  it('starts from the saved layout it is given', () => {
    mount({ initial: { range: '1Y', interval: 'W', type: 'line', indicators: [] } });
    expect(screen.getByRole('radio', { name: '1Y' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Weekly' })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Chart type: Line' })).toBeInTheDocument();
    expect(engine().addIndicator).not.toHaveBeenCalled();
  });

  it('keeps a pane height the user dragged, and gives a saved one to the chart', () => {
    const onLayoutChange = vi.fn();
    mount({
      onLayoutChange,
      initial: { indicators: [config({ id: 'rsi', kind: 'rsi', params: [14], pane: 'own' })], paneHeights: { rsi: 140 } },
    });
    expect(engine().setPaneHeight).toHaveBeenCalledWith('rsi', 140);
    act(() => fakes[0].resize[0]('rsi', 180));
    expect(lastArg<ChartLayout>(onLayoutChange).paneHeights).toEqual({ rsi: 180 });
    // What the chart reported is not sent back to it.
    expect(engine().setPaneHeight).toHaveBeenCalledTimes(1);
  });
});
