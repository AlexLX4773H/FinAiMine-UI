import type { AxisTick, Chart } from 'klinecharts';
import { describe, expect, it } from 'vitest';
import { CHIP_ABOVE, CHIP_BELOW, fixedTicks, ticksClearOfLastPrice } from './kline.axisTicks';

const chartWith = (closes: number[]) => ({ getDataList: () => closes.map((close) => ({ close })) }) as unknown as Chart;
const tick = (coord: number): AxisTick => ({ coord, value: coord, text: `t${coord}` });
// An axis 400px tall that reads 0 to 100: a price p is at y = 400 - 4p.
// `realFrom` is a percent on the percent axis: the filter must read `from` and `range`, which are prices on both.
const range = { from: 0, range: 100, realFrom: -50, realRange: 7 } as never;
const bounding = { height: 400 } as never;
const run = (closes: number[], ticks: AxisTick[]) => ticksClearOfLastPrice(chartWith(closes))({ range, bounding, defaultTicks: ticks });

describe('ticksClearOfLastPrice', () => {
  it('leaves out a tick under the chip and the date line below it, and keeps the others', () => {
    // The last close is 60, so the chip is at y 160: it reaches from 145 down to 193.
    const kept = run([50, 60], [tick(100), tick(144), tick(160), tick(180), tick(193), tick(194), tick(260)]).map((t) => t.coord);
    expect(kept).toEqual([100, 144, 194, 260]);
    expect(CHIP_ABOVE).toBe(15);
    expect(CHIP_BELOW).toBe(33);
  });

  it('keeps every tick when the chip is off the axis, there is no close, or the range is flat', () => {
    const all = [tick(10), tick(200), tick(390)];
    expect(run([250], all)).toEqual(all);
    expect(run([], all)).toEqual(all);
    expect(ticksClearOfLastPrice(chartWith([60]))({ range: { from: 5, range: 0 } as never, bounding, defaultTicks: all })).toEqual(all);
    expect(run([Number.NaN], all)).toEqual(all);
  });
});

describe('fixedTicks', () => {
  it('puts the same labels where their values are, whatever the library would have picked', () => {
    expect(fixedTicks([0, 50, 100])({ range, bounding, defaultTicks: [tick(7)] })).toEqual([
      { text: '0', value: 0, coord: 400 },
      { text: '50', value: 50, coord: 200 },
      { text: '100', value: 100, coord: 0 },
    ]);
  });

  it('keeps the default labels while the axis has no height to its range', () => {
    expect(fixedTicks([5])({ range: { from: 5, range: 0 } as never, bounding, defaultTicks: [tick(7)] })).toEqual([tick(7)]);
  });
});
