import type { KLineData } from 'klinecharts';
import { describe, expect, it, vi } from 'vitest';
import type { SavedFormula } from '../../lib/prefs/schema';
import type { FinaiFields } from '../chart/indicators/finaimine';
import { formulaCalc, formulaShouldUpdate, registerFormulaIndicator } from './registerFormula';

const registered = vi.hoisted(() => [] as Array<{ name: string; figures: Array<{ key: string; type: string }>; series: string }>);
vi.mock('klinecharts', () => ({
  registerIndicator: (indicator: (typeof registered)[number]) => registered.push(indicator),
}));

type Row = KLineData & FinaiFields;

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 0, 5);

function rows(closes: Array<number | null>, over: (i: number) => Partial<Row> = () => ({})): Row[] {
  return closes.map((close, i) => ({
    timestamp: T0 + i * DAY,
    open: close ?? 0,
    high: close === null ? 0 : close + 2,
    low: close === null ? 0 : close - 2,
    close: close ?? 0,
    volume: 1000 + i,
    gap: close === null,
    closeValue: close,
    volumeValue: 1000 + i,
    delivery_pct: 50 + i,
    delivery_spike: false,
    avg_sentiment: null,
    news_count: null,
    ...over(i),
  }));
}

const values = (out: Array<{ v: number | null }>) => out.map((r) => r.v);

describe("formulaCalc over a fund's NAV", () => {
  const navRows = (navs: Array<number | null>) => rows(navs, () => ({ closeOnly: true, volumeValue: null, delivery_pct: null }));

  it('sees the close as the NAV and the other prices as missing', () => {
    expect(values(formulaCalc(navRows([86.4, 86.5]), 'close', {}))).toEqual([86.4, 86.5]);
    expect(values(formulaCalc(navRows([86.4, 86.5]), 'open', {}))).toEqual([null, null]);
    expect(values(formulaCalc(navRows([86.4, 86.5]), 'high - low', {}))).toEqual([null, null]);
    expect(values(formulaCalc(navRows([86.4, 86.5]), 'volume', {}))).toEqual([null, null]);
  });

  it('still works on a stock row, whose open, high and low are figures', () => {
    expect(values(formulaCalc(rows([10, 11]), 'high - low', {}))).toEqual([4, 4]);
  });
});

describe('formulaCalc', () => {
  it('gives a gap, never a zero, over too few bars', () => {
    expect(values(formulaCalc(rows([10, 11, 12]), 'sma(close, 5)', {}))).toEqual([null, null, null]);
    expect(values(formulaCalc(rows([10, 11, 12, 13]), 'sma(close, 2)', {}))).toEqual([null, 10.5, 11.5, 12.5]);
  });

  it('runs the formula over the whole history it is given, so the first bars of a window are not warming up', () => {
    const closes = Array.from({ length: 60 }, (_, i) => 100 + i);
    const out = values(formulaCalc(rows(closes), '(close - sma(close, 50)) / atr(14)', {}));
    expect(out.slice(0, 49).every((v) => v === null)).toBe(true);
    expect(out[49]).not.toBeNull();
    expect(out.every((v) => v === null || Number.isFinite(v))).toBe(true);
  });

  it('leaves a session with no prices as a break in every price series, and does not carry a value over it', () => {
    const out = values(formulaCalc(rows([10, null, 12]), 'close', {}));
    expect(out).toEqual([10, null, 12]);
    // The held open, high and low a gap row carries are not figures either.
    expect(values(formulaCalc(rows([10, null, 12]), 'high - low', {}))).toEqual([4, null, 4]);
  });

  it('reads the volume and the delivery % the warehouse has, and a missing one is a gap', () => {
    const data = rows([10, 11, 12], (i) => (i === 1 ? { volumeValue: null, delivery_pct: null } : {}));
    expect(values(formulaCalc(data, 'volume', {}))).toEqual([1000, null, 1002]);
    expect(values(formulaCalc(data, 'delivery_pct', {}))).toEqual([50, null, 52]);
  });

  it('aligns the Nifty by session timestamp, with a gap where the index has no close', () => {
    const nifty = { [T0]: 20_000, [T0 + 2 * DAY]: 20_100, [T0 + DAY]: null };
    expect(values(formulaCalc(rows([10, 11, 12]), 'nifty', nifty))).toEqual([20_000, null, 20_100]);
    expect(values(formulaCalc(rows([10, 11, 12]), 'close / nifty * 1000', nifty))[0]).toBeCloseTo(0.5);
  });

  it('is all gaps for a formula that does not compile, and never throws', () => {
    expect(values(formulaCalc(rows([10, 11]), 'clse', {}))).toEqual([null, null]);
    expect(values(formulaCalc(rows([10, 11]), '', {}))).toEqual([null, null]);
  });

  it('lets only finite numbers through', () => {
    const out = values(formulaCalc(rows([10, 0, 12]), '1 / (close - 10) + log(close - 10)', {}));
    expect(out.every((v) => v === null || Number.isFinite(v))).toBe(true);
    expect(out[0]).toBeNull();
  });
});

describe('formulaShouldUpdate', () => {
  const same = { calcParams: [], figures: [], calc: () => [], extendData: { expr: 'close', niftyVersion: 1 } };
  it('recalculates when the expression or the index changed, and only redraws for a colour', () => {
    expect(formulaShouldUpdate(same, { ...same, extendData: { expr: 'open', niftyVersion: 1 } })).toEqual({ calc: true, draw: true });
    expect(formulaShouldUpdate(same, { ...same, extendData: { expr: 'close', niftyVersion: 2 } })).toEqual({ calc: true, draw: true });
    expect(formulaShouldUpdate(same, { ...same, extendData: { expr: 'close', niftyVersion: 1, color: '#fff' } })).toEqual({ calc: false, draw: true });
  });
});

describe('registerFormulaIndicator', () => {
  const formula: SavedFormula = { name: 'Gap to average', expr: 'close - sma(close, 5)', plotIn: 'own', color: '#6e9bd1', width: 1, style: 'line' };

  it('answers with the kind the layout keeps, and registers the line and the histogram once', () => {
    expect(registerFormulaIndicator(formula)).toBe('formula:Gap to average');
    expect(registerFormulaIndicator({ ...formula, name: 'Other', style: 'histogram' })).toBe('formula:Other');
    const names = registered.map((r) => r.name);
    expect(names).toEqual(['FINAI_FORMULA', 'FINAI_FORMULA_HIST']);
  });

  it('draws one figure: a line, or bars for a histogram, and none of it is tied to the price scale', () => {
    const [line, histogram] = registered;
    expect(line.figures).toMatchObject([{ key: 'v', type: 'line' }]);
    expect(histogram.figures).toMatchObject([{ key: 'v', type: 'bar' }]);
    expect(line.series).toBe('normal');
  });
});
