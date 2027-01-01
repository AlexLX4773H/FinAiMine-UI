import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, type ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../styles/tokens.css';
import { lastArg, makeFake, sessions, type Fake } from '../../test/chartFakes';
import { fullDate } from '../../lib/format';
import { Harness } from '../../test/harness';
import { seededPrefs, type SeededPrefs } from '../../test/seededPrefs';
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

type Props = Partial<ComponentProps<typeof ChartWorkspace>> & { initial?: Partial<ChartLayout> };

/** The saved layouts the chart starts from and saves to: what the stock has saved is read through `prefs.own()`. */
let prefs: SeededPrefs;

function ui(props: Props = {}) {
  const { initial: _initial, ...rest } = props;
  return (
    <Harness controller={prefs.controller}>
      <ChartWorkspace symbol="RELIANCE" bars={HISTORY} createEngine={factory} {...rest} />
    </Harness>
  );
}

function mount(props: Props = {}, strict = false) {
  prefs = seededPrefs(props.initial);
  const view = render(strict ? <StrictMode>{ui(props)}</StrictMode> : ui(props));
  return { ...view, rerenderWith: (next: Props) => view.rerender(strict ? <StrictMode>{ui(next)}</StrictMode> : ui(next)) };
}

const stage = () => screen.getByRole('group', { name: 'RELIANCE price chart' });
const root = () => stage().parentElement as HTMLElement;
const engine = () => fakes[0].engine;
const calls = (fn: unknown) => (fn as { mock: { calls: unknown[][] } }).mock.calls;

describe('the indicator menu', () => {
  it('is the toolbar\'s primary action: a "+" and the gold fill, with the same accessible name', () => {
    mount();
    const trigger = screen.getByRole('button', { name: 'Indicators' });
    expect(trigger.querySelector('svg')).not.toBeNull();
    expect(trigger.className).toMatch(/primary/);
    // The other tools are not primary.
    expect(screen.getByRole('button', { name: 'Formula' }).className).not.toMatch(/primary/);
  });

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

  it('toggles on click: adds when off the chart, removes when on, and marks aria-checked', async () => {
    mount();
    await userEvent.click(screen.getByRole('button', { name: 'Indicators' }));
    const smaOption = () => screen.getByRole('option', { name: /^SMA/ });
    expect(smaOption()).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(smaOption());
    expect(lastArg<IndicatorConfig>(engine().addIndicator)).toMatchObject({ id: 'sma', kind: 'sma', color: series[0] });
    expect(smaOption()).toHaveAttribute('aria-checked', 'true');
    expect(smaOption()).toHaveTextContent('On chart');
    expect(screen.getByText('Added SMA 20')).toBeInTheDocument();

    // Clicking again removes it in one undo step.
    await userEvent.click(smaOption());
    expect(engine().removeIndicator).toHaveBeenCalledWith('sma');
    expect(screen.queryByRole('group', { name: /^SMA 20/ })).toBeNull();
    expect(smaOption()).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText('Removed SMA 20')).toBeInTheDocument();

    // One undo puts it back.
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('group', { name: /^SMA 20/ })).toBeInTheDocument();
  });

  it('shows "2 on chart" for legacy different-parameter copies and removes both on one click (one undo step)', async () => {
    mount({
      initial: {
        indicators: [
          config({ id: 'sma', kind: 'sma', params: [20], color: series[0] }),
          config({ id: 'sma_2', kind: 'sma', params: [50], color: series[1] }),
        ],
      },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Indicators' }));
    const opt = screen.getByRole('option', { name: /SMA.*2 on chart/ });
    expect(opt).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(opt);
    expect(screen.queryByRole('group', { name: /^SMA / })).toBeNull();
    expect(engine().removeIndicator).toHaveBeenCalledWith('sma');
    expect(engine().removeIndicator).toHaveBeenCalledWith('sma_2');
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getAllByRole('group', { name: /^SMA / })).toHaveLength(2);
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
        rsi: [{ key: 'rsi1', title: 'rsi1', type: 'line', value: 71.234 }],
        sma: [{ key: 'ma1', title: 'ma1', type: 'line', value: null }],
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
          { key: 'spike', title: 'spike', type: 'circle', value: 1280 },
          { key: 'delivery', title: 'delivery', type: 'extra', value: 78.44 },
          { key: 'average', title: 'average', type: 'extra', value: 41.2 },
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
          { key: 'delivery', title: 'delivery', type: 'bar', value: 35.94 },
          { key: 'average', title: 'average', type: 'line', value: 28.4 },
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
          { key: 'spike', title: 'spike', type: 'circle', value: null },
          { key: 'delivery', title: 'delivery', type: 'extra', value: null },
          { key: 'average', title: 'average', type: 'extra', value: null },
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

  it('keeps a pane legend unseen until the chart has said where its pane is, so it never jumps down from the top', () => {
    mount({ initial: { indicators: [config(), config({ id: 'rsi', kind: 'rsi', params: [14], pane: 'own' })] } });
    const legend = (name: string) => screen.getByRole('group', { name }).parentElement as HTMLElement;
    expect(legend('RSI 14')).toHaveAttribute('data-placed', 'false');
    expect(legend('RSI 14')).not.toBeVisible();
    act(() =>
      fakes[0].panes[0]([
        { id: 'price', top: 0, height: 300 },
        { id: 'rsi', top: 310, height: 100 },
      ]),
    );
    expect(legend('RSI 14')).not.toHaveAttribute('data-placed');
    expect(legend('RSI 14')).toBeVisible();
    expect(legend('SMA 50')).toBeVisible();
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
    const colours = within(settings).getAllByRole('radio', { name: /Steel|Bronze|Orchid|Teal/ });
    expect(colours.map((c) => c.getAttribute('aria-label'))).toEqual(['Steel', 'Bronze', 'Orchid', 'Teal']);
    expect(within(settings).getByRole('radio', { name: 'Bronze' })).toBeChecked();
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

  it('gives the chart all of the history, and tells it where the range starts', () => {
    mount({ initial: { range: '1M', indicators: [] } });
    expect(lastArg<Bar[]>(engine().setBars)).toHaveLength(HISTORY.length);
    const from = lastArg<string>(engine().setRange);
    // About a month of sessions, counted back from the last bar.
    const inRange = HISTORY.filter((b) => b.date >= from);
    expect(inRange.length).toBeGreaterThan(15);
    expect(inRange.length).toBeLessThan(25);
    expect(from).toBe(inRange[0].date);
  });

  it('moves the view when the range changes, and never sends bars', async () => {
    mount({ initial: { indicators: [] } });
    const before = calls(engine().setBars).length;
    await userEvent.click(screen.getByRole('radio', { name: '1M' }));
    const month = lastArg<string>(engine().setRange);
    await userEvent.click(screen.getByRole('radio', { name: '1Y' }));
    const year = lastArg<string>(engine().setRange);
    expect(year < month).toBe(true);
    await userEvent.click(screen.getByRole('radio', { name: 'All' }));
    expect(lastArg<string>(engine().setRange)).toBe(HISTORY[0].date);
    expect(calls(engine().setBars)).toHaveLength(before);
  });

  it('gives the chart all of the history at the chosen bar size', async () => {
    mount({ initial: { indicators: [] } });
    await userEvent.click(screen.getByRole('radio', { name: 'Weekly' }));
    const weekly = lastArg<Bar[]>(engine().setBars);
    expect(weekly.length).toBeGreaterThan(50);
    expect(weekly.length).toBeLessThan(HISTORY.length / 4);
    expect(weekly[0].date <= HISTORY[6].date).toBe(true);
  });

  it('hands the Nifty closes to the chart by date, and leaves them out of the bars', () => {
    const last = HISTORY[HISTORY.length - 1].date;
    const before = HISTORY[HISTORY.length - 2].date;
    mount({ nifty: [{ date: last, close: 24_100 }, { date: before, close: null }] });
    const closes = lastArg<Map<string, number>>(engine().setNifty);
    expect(closes.get(last)).toBe(24_100);
    expect(closes.has(before)).toBe(false);
    expect(lastArg<Bar[]>(engine().setBars)[0]).not.toHaveProperty('nifty');
  });

  it('does not reload the bars or move the view when the Nifty arrives or is fetched again', () => {
    const view = mount();
    const bars = calls(engine().setBars).length;
    const ranges = calls(engine().setRange).length;
    view.rerenderWith({ nifty: [{ date: HISTORY[HISTORY.length - 1].date, close: 24_100 }] });
    view.rerenderWith({ nifty: [{ date: HISTORY[HISTORY.length - 1].date, close: 24_150 }] });
    expect(calls(engine().setBars)).toHaveLength(bars);
    expect(calls(engine().setRange)).toHaveLength(ranges);
    expect(lastArg<Map<string, number>>(engine().setNifty).get(HISTORY[HISTORY.length - 1].date)).toBe(24_150);
  });
});

describe('saving the layout', () => {
  it('reports each change, and not the layout it started from', async () => {
    mount({}, true);
    expect(prefs.own()).toBeUndefined();
    await userEvent.click(screen.getByRole('radio', { name: '1Y' }));
    expect(prefs.own()).toMatchObject({ range: '1Y', interval: 'D', type: 'candles' });
    stage().focus();
    await userEvent.keyboard('{Control>}z{/Control}');
    expect(prefs.own()?.range).toBe('6M');
  });

  it('carries the indicators with their settings', async () => {
    mount({ initial: { indicators: [config()] } });
    await userEvent.click(screen.getByRole('button', { name: 'Hide SMA 50' }));
    expect(prefs.own()?.indicators).toEqual([config({ visible: false })]);
  });

  it('starts from the saved layout it is given', () => {
    mount({ initial: { range: '1Y', interval: 'W', type: 'line', indicators: [] } });
    expect(screen.getByRole('radio', { name: '1Y' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Weekly' })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Chart type: Line' })).toBeInTheDocument();
    expect(engine().addIndicator).not.toHaveBeenCalled();
  });

  it('keeps a pane height the user dragged, and gives a saved one to the chart', () => {
    mount({
      initial: { indicators: [config({ id: 'rsi', kind: 'rsi', params: [14], pane: 'own' })], paneHeights: { rsi: 140 } },
    });
    expect(engine().setPaneHeight).toHaveBeenCalledWith('rsi', 140);
    act(() => fakes[0].resize[0]({ rsi: 180 }));
    expect(prefs.own()?.paneHeights).toEqual({ rsi: 180 });
    // What the chart reported is not sent back to it.
    expect(engine().setPaneHeight).toHaveBeenCalledTimes(1);
  });
});

const macd = () => config({ id: 'macd', kind: 'macd', params: [12, 26, 9], pane: 'own' });

describe('the legends after a review', () => {
  it('has the warm-up of the whole history, whatever range is chosen', () => {
    mount({ initial: { range: '1M', indicators: [config()] } });
    expect(within(screen.getByRole('group', { name: 'SMA 50' })).queryByText(/needs/)).toBeNull();
  });

  it('counts the sessions it needs against all of them at the chosen bar size', () => {
    // 400 daily sessions are about 80 weeks: an SMA 100 has its warm-up in daily bars and not in weekly ones.
    mount({ initial: { interval: 'W', indicators: [config({ params: [100] })] } });
    expect(within(screen.getByRole('group', { name: 'SMA 100' })).getByText('needs 100 sessions')).toBeInTheDocument();
  });

  it('shows the day\u2019s delivery from the first session and makes only its average wait', () => {
    mount({ bars: sessions('2026-10-01', 10), initial: { range: 'All' } });
    act(() =>
      fakes[0].readouts[0]({
        delivery_pct: [
          { key: 'delivery', title: 'Delivery %', type: 'bar', value: 35.94 },
          { key: 'average', title: '20-day average', type: 'line', value: null },
        ],
      }),
    );
    const row = within(screen.getByRole('group', { name: 'Delivery %' }));
    expect(row.getByText('35.9%')).toBeInTheDocument();
    expect(row.getByText('20-day avg')).toBeInTheDocument();
    expect(row.getByText('needs 20 sessions')).toBeInTheDocument();
    expect(row.queryByText(/Not available/)).toBeNull();
  });

  it('names each line of a multi-line indicator, so none is told apart by colour alone', () => {
    mount({ initial: { indicators: [macd(), config({ id: 'bollinger', kind: 'bollinger', params: [20, 2] }), config()] } });
    act(() =>
      fakes[0].readouts[0]({
        macd: [
          { key: 'dif', title: 'DIF', type: 'line', value: 0.52 },
          { key: 'dea', title: 'DEA', type: 'line', value: 0.31 },
          { key: 'macd', title: 'MACD', type: 'bar', value: 0.42 },
        ],
        bollinger: [
          { key: 'up', title: 'UP', type: 'line', value: 2_510 },
          { key: 'mid', title: 'MID', type: 'line', value: 2_400 },
          { key: 'dn', title: 'DN', type: 'line', value: 2_290 },
        ],
        sma: [{ key: 'ma1', title: 'MA50', type: 'line', value: 2_380 }],
      }),
    );
    const m = within(screen.getByRole('group', { name: 'MACD 12, 26, 9' }));
    expect(['DIF', 'DEA'].map((t) => m.getByText(t).textContent)).toEqual(['DIF', 'DEA']);
    // The histogram is called MACD too: once in the indicator's name and once for the figure.
    expect(m.getAllByText('MACD')).toHaveLength(2);
    const b = within(screen.getByRole('group', { name: 'Bollinger Bands 20, 2' }));
    expect(['Upper', 'Middle', 'Lower'].map((t) => b.getByText(t).textContent)).toEqual(['Upper', 'Middle', 'Lower']);
    // A single line has nothing to be told apart from.
    expect(within(screen.getByRole('group', { name: 'SMA 50' })).queryByText('MA50')).toBeNull();
  });

  it('gives its second line the colour of neither the first nor itself twice', () => {
    mount({ initial: { indicators: [config({ id: 'macd', kind: 'macd', params: [12, 26, 9], pane: 'own', color: series[2] })] } });
    act(() =>
      fakes[0].readouts[0]({
        macd: [
          { key: 'dif', title: 'DIF', type: 'line', value: 0.52 },
          { key: 'dea', title: 'DEA', type: 'line', value: 0.31 },
        ],
      }),
    );
    const dots = Array.from(screen.getByRole('group', { name: 'MACD 12, 26, 9' }).querySelectorAll<HTMLElement>('span[aria-hidden="true"]'))
      .map((d) => d.style.background)
      .filter(Boolean);
    expect(dots).toHaveLength(2);
    expect(new Set(dots).size).toBe(2);
  });

  it('says what the vs Nifty line was rebased to', () => {
    const vs = config({ id: 'vs_nifty', kind: 'vs_nifty', params: [], pane: 'own' });
    mount({ nifty: HISTORY.map((b) => ({ date: b.date, close: 24_000 })), initial: { range: '1M', indicators: [vs] } });
    act(() => fakes[0].readouts[0]({ vs_nifty: [{ key: 'ratio', title: 'vs Nifty', type: 'line', value: 103.4 }] }));
    const from = lastArg<string>(engine().setRange);
    expect(within(screen.getByRole('group', { name: 'vs Nifty' })).getByText(`Rebased to 100 at ${fullDate(from)}`)).toBeInTheDocument();
  });

  it('says it from the first bar of the new range when the range changes', async () => {
    const vs = config({ id: 'vs_nifty', kind: 'vs_nifty', params: [], pane: 'own' });
    mount({ nifty: HISTORY.map((b) => ({ date: b.date, close: 24_000 })), initial: { range: '1M', indicators: [vs] } });
    const month = lastArg<string>(engine().setRange);
    await userEvent.click(screen.getByRole('radio', { name: '1Y' }));
    const year = lastArg<string>(engine().setRange);
    expect(year).not.toBe(month);
    const row = within(screen.getByRole('group', { name: 'vs Nifty' }));
    expect(row.getByText(`Rebased to 100 at ${fullDate(year)}`)).toBeInTheDocument();
  });

  it('starts from the first bar that has an index close, not the first bar', () => {
    const vs = config({ id: 'vs_nifty', kind: 'vs_nifty', params: [], pane: 'own' });
    const [, second] = HISTORY.slice(-3);
    mount({
      nifty: [{ date: second.date, close: 24_000 }, { date: HISTORY[HISTORY.length - 1].date, close: 24_100 }],
      initial: { range: '1M', indicators: [vs] },
    });
    const row = within(screen.getByRole('group', { name: 'vs Nifty' }));
    expect(row.getByText(`Rebased to 100 at ${fullDate(second.date)}`)).toBeInTheDocument();
  });

  it('has nothing to say about a rebase until the index has loaded', () => {
    const vs = config({ id: 'vs_nifty', kind: 'vs_nifty', params: [], pane: 'own' });
    mount({ initial: { indicators: [vs] } });
    expect(screen.queryByText(/Rebased to 100/)).toBeNull();
  });
});

describe('the announcement', () => {
  function moveTo(values: Record<string, Parameters<Fake['readouts'][number]>[0][string]>) {
    (engine().moveCrosshair as ReturnType<typeof vi.fn>).mockImplementation(() => {
      fakes[0].crosshair.forEach((cb) =>
        cb({ date: '2026-12-09', values: { open: 1, high: 2, low: 1, close: 1285.13, volume: 1, delivery_pct: null } }),
      );
      fakes[0].readouts.forEach((cb) => cb(values));
    });
  }

  it('says the visible indicators\u2019 values after the date and close, with their short labels', async () => {
    mount({ initial: { indicators: [config(), macd(), config({ id: 'rsi', kind: 'rsi', params: [14], pane: 'own', visible: false })] } });
    moveTo({
      sma: [{ key: 'ma1', title: 'MA50', type: 'line', value: 1_250.5 }],
      macd: [
        { key: 'dif', title: 'DIF', type: 'line', value: 0.52 },
        { key: 'dea', title: 'DEA', type: 'line', value: null },
        { key: 'macd', title: 'MACD', type: 'bar', value: 0.42 },
      ],
      rsi: [{ key: 'rsi1', title: 'RSI14', type: 'line', value: 61 }],
    });
    stage().focus();
    await userEvent.keyboard('{ArrowLeft}');
    const said = screen.getByRole('status').textContent ?? '';
    expect(said).toContain('Wed 9 Dec 2026, close \u20B91,285.13');
    expect(said).toContain('SMA 50 1,250.50');
    expect(said).toContain('MACD 12, 26, 9 DIF 0.52, DEA no value, MACD 0.42');
    // A hidden indicator is not on screen, so it is not said.
    expect(said).not.toContain('RSI');
  });

  it('says how many sessions an indicator is still waiting for, and a spike in the design\u2019s words', async () => {
    mount({ bars: sessions('2026-10-01', 30), initial: { range: 'All', indicators: [config(), config({ id: 'delivery_spikes', kind: 'delivery_spikes', params: [], pane: 'price' })] } });
    moveTo({
      sma: [{ key: 'ma1', title: 'MA50', type: 'line', value: null }],
      delivery_spikes: [
        { key: 'spike', title: 'Spike', type: 'circle', value: 1280 },
        { key: 'delivery', title: 'delivery', type: 'extra', value: 78.44 },
        { key: 'average', title: 'average', type: 'extra', value: 41.2 },
      ],
    });
    stage().focus();
    await userEvent.keyboard('{ArrowLeft}');
    const said = screen.getByRole('status').textContent ?? '';
    expect(said).toContain('SMA 50 needs 50 sessions');
    expect(said).toContain('Delivery spikes: Delivery 78.4% vs 20-day average 41.2%');
  });

  it('says only the session when no indicator has anything to add, and does not announce a pointer move', () => {
    mount({ initial: { indicators: [] } });
    act(() => fakes[0].crosshair[0]({ date: '2026-12-09', values: { open: 1, high: 2, low: 1, close: 5, volume: 1, delivery_pct: null } }));
    expect(screen.getByRole('status')).toHaveTextContent('');
  });
});

describe('pane heights and undo', () => {
  const rsi = () => config({ id: 'rsi', kind: 'rsi', params: [14], pane: 'own' });

  it('gives the pane its starting height back when the first drag is undone', async () => {
    mount({ initial: { indicators: [rsi()] } });
    act(() => fakes[0].resize[0]({ rsi: 180 }));
    expect(engine().setPaneHeight).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(engine().setPaneHeight).toHaveBeenLastCalledWith('rsi', null);
    await userEvent.click(screen.getByRole('button', { name: 'Redo' }));
    expect(engine().setPaneHeight).toHaveBeenLastCalledWith('rsi', 180);
  });

  it('makes two separate drags two steps', async () => {
    mount({ initial: { indicators: [rsi()] } });
    act(() => fakes[0].resize[0]({ rsi: 180 }));
    act(() => fakes[0].resize[0]({ rsi: 120 }));
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(engine().setPaneHeight).toHaveBeenLastCalledWith('rsi', 180);
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(engine().setPaneHeight).toHaveBeenLastCalledWith('rsi', null);
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('forgets a pane\u2019s height when its indicator is removed, and has it again when the removal is undone', async () => {
    mount({ initial: { indicators: [rsi()], paneHeights: { rsi: 140 } } });
    await userEvent.click(screen.getByRole('button', { name: 'Remove RSI 14' }));
    expect(prefs.own()?.paneHeights).toEqual({});
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(prefs.own()?.paneHeights).toEqual({ rsi: 140 });
    // The pane comes back with the height it had.
    expect(engine().setPaneHeight).toHaveBeenLastCalledWith('rsi', 140);
  });
});

describe('what a new indicator is given', () => {
  async function add(search: string) {
    await userEvent.click(screen.getByRole('button', { name: 'Indicators' }));
    await userEvent.keyboard(`${search}{Enter}{Escape}`);
    return lastArg<IndicatorConfig>(engine().addIndicator);
  }

  it('is the next palette colour, but none for an indicator that has no colour to choose', async () => {
    mount({ initial: { indicators: [] } });
    expect((await add('sma')).color).toBe(series[0]);
    expect((await add('ema')).color).toBe(series[1]);
    expect((await add('delivery spikes')).color).toBeNull();
    expect((await add('news sentiment')).color).toBeNull();
  });

  it('is silver for the comparison with the index, until a colour is chosen', async () => {
    mount({ initial: { indicators: [] } });
    expect((await add('vs nifty')).color).toBeNull();
    // It did not use up a palette colour: the next series still gets the first.
    expect((await add('sma')).color).toBe(series[0]);
  });
});

describe('focus', () => {
  it('goes back to the chart when Escape closes a menu that / opened there', async () => {
    mount();
    stage().focus();
    await userEvent.keyboard('/');
    expect(screen.getByRole('combobox', { name: 'Search indicators' })).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(stage()).toHaveFocus();
  });

  it('goes back to the button when the menu was opened from it', async () => {
    mount();
    const button = screen.getByRole('button', { name: 'Indicators' });
    await userEvent.click(button);
    await userEvent.keyboard('{Escape}');
    expect(button).toHaveFocus();
  });

  it('names the settings dialog for the indicator it is for', async () => {
    mount({ initial: { indicators: [config()] } });
    await userEvent.click(screen.getByRole('button', { name: 'Settings for SMA 50' }));
    expect(screen.getByRole('dialog', { name: 'Settings for SMA 50' })).toBeInTheDocument();
  });
});

describe('settings that depend on each other', () => {
  async function openMacd() {
    mount({ initial: { indicators: [macd()] } });
    await userEvent.click(screen.getByRole('button', { name: 'Settings for MACD 12, 26, 9' }));
    return screen.getByRole('group', { name: 'MACD 12, 26, 9 settings' });
  }

  it('names the rule when the fast average is not shorter than the slow one, and does not apply it', async () => {
    const settings = await openMacd();
    const fast = within(settings).getByLabelText('Fast');
    await userEvent.clear(fast);
    await userEvent.type(fast, '30');
    expect(await within(settings).findByRole('alert')).toHaveTextContent('Fast must be less than Slow (26)');
    expect(fast).toHaveAttribute('aria-invalid', 'true');
    const applied = calls(engine().updateIndicator).map(([c]) => (c as IndicatorConfig).params);
    expect(applied.every(([f, sl]) => f < sl)).toBe(true);
    expect(applied).not.toContainEqual([30, 26, 9]);
  });

  it('applies the set again once it is in order', async () => {
    const settings = await openMacd();
    const slow = within(settings).getByLabelText('Slow');
    await userEvent.clear(slow);
    await userEvent.type(slow, '40');
    expect(lastArg<IndicatorConfig>(engine().updateIndicator)).toMatchObject({ params: [12, 40, 9] });
    expect(within(settings).queryByRole('alert')).toBeNull();
  });
});
