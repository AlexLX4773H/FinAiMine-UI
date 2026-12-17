// View as table with indicators on the chart: a column for each figure the legend shows, from the same readings.
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../styles/tokens.css';
import type { IndicatorConfig } from '../../lib/prefs/schema';
import { makeFake, sessions, type Fake } from '../../test/chartFakes';
import { Harness } from '../../test/harness';
import { seededPrefs } from '../../test/seededPrefs';
import { ChartTable } from '../stock/ChartTable';
import { ChartWorkspace } from './ChartWorkspace';
import type { ChartEngine, IndicatorReadouts, IndicatorValue } from './engine';

const HISTORY = sessions('2025-06-02', 120);
const DATES = HISTORY.map((b) => b.date);

let fakes: Fake[];
const factory = vi.fn((_element: HTMLElement): ChartEngine => {
  const fake = makeFake();
  fakes.push(fake);
  return fake.engine;
});

beforeEach(() => {
  fakes = [];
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

const config = (over: Partial<IndicatorConfig>): IndicatorConfig => ({
  id: 'sma',
  kind: 'sma',
  params: [50],
  color: null,
  width: 1,
  visible: true,
  pane: 'price',
  ...over,
});

const line = (key: string, title: string, value: number | null): IndicatorValue => ({ key, title, type: 'line', value });

/** What the engine reads at a date: the SMA and the MACD from 50 sessions in, the formula from the start, nothing for the hidden one. */
function readingsAt(date: string): IndicatorReadouts {
  const i = DATES.indexOf(date);
  const warm = i >= 60;
  return {
    sma: [line('sma', 'SMA', warm ? 100 + i / 100 : null)],
    macd: [line('dif', 'DIF', warm ? 0.5 : null), line('dea', 'DEA', warm ? 0.25 : null)],
    hidden: [line('sma', 'SMA', 7)],
    gap: [line('value', 'value', i === 118 ? null : i / 10)],
  };
}

async function openTable() {
  const prefs = seededPrefs({
    indicators: [
      config({ id: 'sma' }),
      config({ id: 'macd', kind: 'macd', params: [12, 26, 9], pane: 'own' }),
      config({ id: 'hidden', kind: 'sma', params: [20], visible: false }),
      config({ id: 'gap', kind: 'formula:Gap', params: [], formula: { expr: 'close - open', style: 'line' } }),
    ],
  });
  render(
    <Harness controller={prefs.controller}>
      <ChartWorkspace
        symbol="RELIANCE"
        bars={HISTORY}
        createEngine={factory}
        renderTable={({ bars, interval, columns, cell }) => <ChartTable symbol="RELIANCE" interval={interval} bars={bars} columns={columns} cell={cell} />}
      />
    </Harness>,
  );
  const fake = fakes[0];
  vi.mocked(fake.engine.readIndicatorsAt).mockImplementation(readingsAt);
  act(() => fake.range.forEach((cb) => cb({ from: DATES[116], to: DATES[119] })));
  act(() => fake.readouts.forEach((cb) => cb(readingsAt(DATES[119]))));
  await userEvent.click(screen.getByRole('button', { name: 'More' }));
  await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'View as table' }));
  return { fake, table: screen.getByRole('table', { name: /RELIANCE/ }) };
}

describe('view as table with indicators', () => {
  it('adds a column for each visible indicator figure, named as the legend names it, and none for a hidden one', async () => {
    const { table } = await openTable();
    const heads = within(table)
      .getAllByRole('columnheader')
      .map((h) => h.textContent);
    expect(heads.slice(0, 7)).toEqual(['Date', 'Open', 'High', 'Low', 'Close', 'Volume', 'Delivery %']);
    expect(heads.slice(7)).toEqual(['SMA 50', 'MACD 12, 26, 9 DIF', 'MACD 12, 26, 9 DEA', 'Gap']);
  });

  it('reads each cell from the engine at that row, so it is what the legend says at that bar', async () => {
    const { fake, table } = await openTable();
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(1 + 4);
    expect(fake.engine.readIndicatorsAt).toHaveBeenCalledWith(DATES[119]);
    // Row 119 holds 101.19 (100 + 119 / 100), the same text the legend gives for the last bar.
    expect(within(rows[4]).getByText('101.19')).toBeInTheDocument();
    expect(within(rows[4]).getByText('0.50')).toBeInTheDocument();
    expect(within(rows[4]).getByText('0.25')).toBeInTheDocument();
    expect(within(rows[3]).getByText('101.18')).toBeInTheDocument();
  });

  it('shows a dash with its reason where an indicator has no value, and never a zero', async () => {
    const { table } = await openTable();
    const rows = within(table).getAllByRole('row');
    // The formula has no value at session 118 (row 3); the others do.
    expect(within(rows[3]).getAllByText(/Not available/)).toHaveLength(1);
    expect(within(rows[3]).queryByText('0.0000')).toBeNull();
    expect(within(rows[4]).queryAllByText(/Not available/)).toHaveLength(0);
  });
});
