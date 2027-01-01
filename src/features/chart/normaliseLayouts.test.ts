import { describe, expect, it } from 'vitest';
import '../../styles/tokens.css';
import { DEFAULTS, RANGE_KEYS } from '../../lib/prefs/schema';
import { FUND_LAYOUT, fundLayoutKey } from './fundLayout';
import { nextSeriesColor } from './indicators/catalog';
import { normaliseLayout, normaliseLayouts } from './normaliseLayouts';
import { seriesPalette } from './theme';

const BUILT_IN = DEFAULTS.layouts.default;
const RSI = { id: 'rsi', kind: 'rsi', params: [14], color: null, width: 1, visible: true, pane: 'own' };

describe('normaliseLayout', () => {
  it('gives a good layout back as it is', () => {
    const good = {
      type: 'line',
      range: '1Y',
      interval: 'W',
      indicators: [RSI, { id: 'formula', kind: 'formula:Spread', params: [], color: '#336699', width: 2, visible: false, pane: 'own', formula: { expr: 'close', style: 'histogram' } }],
      compare: ['nifty50', 'TCS'],
      paneHeights: { rsi: 160 },
    };
    expect(normaliseLayout(good)).toEqual(good);
  });

  it('moves a colour the palette used to have to the colour that took its place, so it counts as used', () => {
    const palette = seriesPalette();
    const saved = (id: string, color: string, period: number) => ({ ...RSI, id, kind: 'sma', params: [period], pane: 'price', color });
    const out = normaliseLayout({
      indicators: [
        saved('a', '#6E9BD1', 10),
        saved('b', '#c97b4e', 20),
        saved('c', '#8FC1CF', 30),
        saved('d', '#3FB290', 50),
        saved('e', '#336699', 100),
        saved('f', '#689bd8', 200),
      ],
    });
    expect(out.indicators.map((i) => i.color)).toEqual([palette[0], palette[1], palette[3], palette[3], '#336699', palette[0]]);
    // The moved colours are used, so the next one handed out is the free slot.
    expect(nextSeriesColor(out.indicators.flatMap((i) => (i.color === null ? [] : [i.color])).slice(0, 3), palette)).toBe(palette[2]);
  });

  it('preserves every supported range key including intraday, week, month and year ranges', () => {
    expect(RANGE_KEYS).toEqual(['1D', '2D', '1W', '2W', '1M', '2M', '3M', '6M', 'YTD', '1Y', '2Y', '3Y', '5Y', '10Y', 'All']);
    for (const range of RANGE_KEYS) {
      expect(normaliseLayout({ range }).range).toBe(range);
    }
    // Existing saved layouts keep working with the default staying 6M.
    expect(BUILT_IN.range).toBe('6M');
    expect(normaliseLayout({ type: 'candles', range: '6M', interval: 'D' }).range).toBe('6M');
  });

  it('fills what a partial layout lacks from the built-in default', () => {
    expect(normaliseLayout({ indicators: [RSI] })).toEqual({ ...BUILT_IN, indicators: [RSI] });
    expect(normaliseLayout({ range: '1Y' })).toEqual({ ...BUILT_IN, range: '1Y' });
  });

  it('is the built-in default for anything that is not a layout', () => {
    for (const junk of [null, undefined, 3, 'layout', [], true]) expect(normaliseLayout(junk)).toEqual(BUILT_IN);
  });

  it('replaces a junk field and keeps the rest', () => {
    const out = normaliseLayout({
      type: 'renko',
      range: 7,
      interval: null,
      indicators: 'rsi',
      compare: [3, 'TCS', '', {}],
      paneHeights: { rsi: 'tall', macd: -4, kdj: 120, nan: Number.NaN },
    });
    expect(out).toEqual({ ...BUILT_IN, compare: ['TCS'], paneHeights: { kdj: 120 } });
  });

  it('drops an indicator that cannot be drawn, and repeats of an id', () => {
    const out = normaliseLayout({
      indicators: [
        RSI,
        RSI,
        null,
        'sma',
        { id: 'x', kind: 'no_such_indicator' },
        { id: '', kind: 'sma' },
        { id: 'formula', kind: 'formula:Lost' },
        { id: 'sma', kind: 'sma', params: ['a'], color: 4, width: 9, visible: 'yes', pane: 'sideways' },
      ],
    });
    expect(out.indicators).toEqual([RSI, { id: 'sma', kind: 'sma', params: [20], color: null, width: 1, visible: true, pane: 'price' }]);
  });

  it('collapses exact repeats (same kind and params, or same formula name) to the first while keeping different params', () => {
    const out = normaliseLayout({
      indicators: [
        { id: 'sma_20_a', kind: 'sma', params: [20], color: '#111111', width: 1, visible: true, pane: 'price' },
        { id: 'sma_20_b', kind: 'sma', params: [20], color: '#222222', width: 2, visible: true, pane: 'price' },
        { id: 'sma_50', kind: 'sma', params: [50], color: '#333333', width: 1, visible: true, pane: 'price' },
        { id: 'f1', kind: 'formula:My Signal', params: [], color: '#111111', width: 1, visible: true, pane: 'own', formula: { expr: 'close', style: 'line' } },
        { id: 'f2', kind: 'formula:my  signal', params: [], color: '#222222', width: 2, visible: true, pane: 'price', formula: { expr: 'open', style: 'histogram' } },
      ],
    });
    expect(out.indicators.map((i) => i.id)).toEqual(['sma_20_a', 'sma_50', 'f1']);
    expect(out.indicators[0]).toMatchObject({ color: '#111111', params: [20] });
    expect(out.indicators[2]).toMatchObject({ kind: 'formula:My Signal', formula: { expr: 'close', style: 'line' } });
  });
});

describe('normalising twice', () => {
  const inputs: Record<string, unknown> = {
    partial: { default: { type: 'area' }, perSymbol: { TCS: { indicators: [RSI] } }, named: [{ name: 'A', layout: { interval: 'W' } }] },
    junk: {
      default: 'x',
      perSymbol: { TCS: { type: 'renko', indicators: [null, 7, { id: 'rsi' }, { id: 'sma', kind: 'sma', params: ['a'], width: 9 }], paneHeights: 'tall', compare: [1, 'tcs'] }, INFY: 3 },
      named: [{ name: 4, layout: {} }, { name: ' Ok ', layout: { range: 'forever' } }, { name: 'ok', layout: {} }, null],
    },
    full: {
      default: { type: 'line', range: '1Y', interval: 'W', indicators: [RSI], compare: ['nifty50'], paneHeights: { rsi: 120 } },
      perSymbol: { TCS: { ...BUILT_IN, indicators: [RSI, { id: 'formula', kind: 'formula:S', params: [], color: '#336699', width: 2, visible: false, pane: 'own', formula: { expr: 'close', style: 'histogram' } }] } },
      named: [{ name: 'Full', layout: { ...BUILT_IN, paneHeights: { a: 1 } } }],
    },
    nothing: undefined,
    wrongShape: [1, 2],
  };

  it.each(Object.entries(inputs))('changes nothing more the second time: %s', (_name, input) => {
    const once = normaliseLayouts(input);
    expect(normaliseLayouts(once)).toEqual(once);
    // Each layout in it too, on its own.
    expect(normaliseLayout(once.default)).toEqual(once.default);
    Object.values(once.perSymbol).forEach((layout) => expect(normaliseLayout(layout)).toEqual(layout));
  });
});

describe('normaliseLayouts', () => {
  it('is the defaults for nothing, and for junk', () => {
    for (const junk of [null, undefined, 'x', 4, []]) {
      expect(normaliseLayouts(junk)).toEqual({ default: BUILT_IN, perSymbol: {}, named: [] });
    }
  });

  it('defaults a missing named list and a missing record of stocks', () => {
    const out = normaliseLayouts({ default: { type: 'area' } });
    expect(out.named).toEqual([]);
    expect(out.perSymbol).toEqual({});
    expect(out.default).toEqual({ ...BUILT_IN, type: 'area' });
  });

  it('repairs every layout in it, and drops entries that are not layouts', () => {
    const out = normaliseLayouts({
      default: { range: '3M' },
      perSymbol: { TCS: { indicators: [RSI] }, INFY: 'junk', WIPRO: null },
      named: [
        { name: ' Morning ', layout: { type: 'line' } },
        { name: 'morning', layout: {} },
        { name: '', layout: {} },
        { name: 'No layout' },
        { layout: {} },
        'junk',
      ],
    });
    expect(out.default.range).toBe('3M');
    expect(Object.keys(out.perSymbol)).toEqual(['TCS']);
    expect(out.perSymbol.TCS).toEqual({ ...BUILT_IN, indicators: [RSI] });
    expect(out.named).toEqual([{ name: 'Morning', layout: { ...BUILT_IN, type: 'line' } }]);
  });
});

describe('a fund layout in the saved layouts', () => {
  const FORMULA = { id: 'formula', kind: 'formula:Spread', params: [], color: '#336699', width: 1, visible: true, pane: 'own', formula: { expr: 'close', style: 'line' } };
  const KEY = fundLayoutKey('122639');

  it('is kept under its own key as it is, and a good one comes out equal', () => {
    const own = { type: 'area', range: '3Y', interval: 'D', indicators: [FORMULA], compare: [], paneHeights: { formula: 140 } };
    const out = normaliseLayouts({ default: { range: '1M' }, perSymbol: { RELIANCE: { range: '5Y' }, [KEY]: own }, named: [] });
    expect(out.perSymbol[KEY]).toEqual(own);
    // A stock's layout and the stock default are not touched by it, nor it by them.
    expect(out.perSymbol.RELIANCE).toEqual({ ...BUILT_IN, range: '5Y' });
    expect(out.default).toEqual({ ...BUILT_IN, range: '1M' });
    expect(normaliseLayouts(out)).toEqual(out);
  });

  it('is repaired from the fund layout, never from the stock default', () => {
    const out = normaliseLayouts({ perSymbol: { [KEY]: { range: '3M', indicators: 'rsi', compare: 'nifty50' } } });
    expect(out.perSymbol[KEY]).toEqual({ ...FUND_LAYOUT, range: '3M' });
    expect(out.perSymbol[KEY].indicators).toEqual([]);
    expect(out.perSymbol[KEY].compare).toEqual(['nifty50']);
  });

  it('keeps a Nifty reference the user took off off', () => {
    expect(normaliseLayouts({ perSymbol: { [KEY]: { compare: [] } } }).perSymbol[KEY].compare).toEqual([]);
  });

  it('is an area at a daily bar size, with no intraday range and only formulas for indicators, whatever was saved', () => {
    const out = normaliseLayouts({ perSymbol: { [KEY]: { type: 'candles', range: '1D', interval: 'W', indicators: [RSI, FORMULA, { id: 'delivery_pct', kind: 'delivery_pct', pane: 'own' }] } } });
    expect(out.perSymbol[KEY]).toMatchObject({ type: 'area', range: '1Y', interval: 'D' });
    expect(out.perSymbol[KEY].indicators.map((i) => i.id)).toEqual(['formula']);
  });

  it('is the fund layout for anything under the key that is not a layout', () => {
    expect(normaliseLayouts({ perSymbol: { [KEY]: 'junk' } }).perSymbol).toEqual({});
  });
});
