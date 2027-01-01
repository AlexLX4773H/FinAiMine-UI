import { describe, expect, it } from 'vitest';
import '../../../styles/tokens.css';
import { chartColors } from '../theme';
import { CATALOG, GROUPS, catalogEntry, formulaKind, formulaName, isFormulaKind, specFor, colorForNew, indicatorTitle, lineColors, nextSeriesColor, paramError, paramErrors } from './catalog';

describe('catalog', () => {
  it('kinds are unique and every FinAiMine kind is custom', () => {
    const kinds = CATALOG.map((e) => e.kind);
    expect(new Set(kinds).size).toBe(kinds.length);
    const engineNames = CATALOG.map((e) => e.engineName);
    expect(new Set(engineNames).size).toBe(engineNames.length);
    const ours = CATALOG.filter((e) => e.group === 'FinAiMine');
    expect(ours.map((e) => e.kind)).toEqual(['delivery_pct', 'delivery_spikes', 'news_sentiment', 'vs_nifty']);
    expect(ours.every((e) => e.source === 'custom')).toBe(true);
    // Everything we register ourselves has the FINAI_ prefix, and nothing built in does.
    expect(CATALOG.filter((e) => e.source === 'custom').every((e) => e.engineName.startsWith('FINAI_'))).toBe(true);
    expect(CATALOG.filter((e) => e.source === 'builtin').some((e) => e.engineName.startsWith('FINAI_'))).toBe(false);
  });

  it('puts every entry in a known group and gives each parameter a label and a bound', () => {
    for (const e of CATALOG) {
      expect(GROUPS).toContain(e.group);
      expect(e.paramLabels).toHaveLength(e.defaults.length);
      expect(e.bounds).toHaveLength(e.defaults.length);
      e.defaults.forEach((value, i) => expect(paramError(e.bounds[i], value)).toBeNull());
    }
  });

  it("uses section 9.1's defaults and the library's names", () => {
    const at = (kind: string) => catalogEntry(kind);
    expect(at('sma')).toMatchObject({ engineName: 'MA', defaults: [20], pane: 'price' });
    expect(at('ema')).toMatchObject({ engineName: 'EMA', defaults: [20], pane: 'price' });
    expect(at('bollinger')).toMatchObject({ engineName: 'BOLL', defaults: [20, 2], pane: 'price' });
    expect(at('rsi')).toMatchObject({ engineName: 'RSI', defaults: [14], pane: 'own' });
    expect(at('macd')).toMatchObject({ engineName: 'MACD', defaults: [12, 26, 9], pane: 'own' });
    expect(at('kdj')).toMatchObject({ engineName: 'KDJ', defaults: [9, 3, 3], pane: 'own' });
    // The library's ROC has a second, averaging line: with one parameter that line has nothing to show.
    expect(at('roc')).toMatchObject({ engineName: 'ROC', defaults: [12, 6] });
    // The library's average-price indicator needs a turnover the warehouse does not have, so it would draw at 0.
    expect(at('avp')).toBeUndefined();
    expect(at('golden_cross')).toMatchObject({
      engineName: 'FINAI_GOLDEN_CROSS',
      group: 'Trend',
      pane: 'price',
      defaults: [50, 200],
      ordered: [[0, 1]],
      source: 'custom',
      term: 'golden_cross',
    });
    expect(at('golden_cross')?.keywords).toEqual(expect.arrayContaining(['crossover', 'death cross', '50 200', 'moving average']));
    expect(at('piotroski')).toMatchObject({
      engineName: 'FINAI_PIOTROSKI',
      group: 'Fundamentals',
      pane: 'own',
      defaults: [],
      source: 'custom',
      term: 'piotroski',
    });
    expect(at('magic_formula')).toMatchObject({
      engineName: 'FINAI_MAGIC_FORMULA',
      group: 'Fundamentals',
      pane: 'own',
      defaults: [],
      source: 'custom',
      term: 'magic_formula',
    });
    expect(GROUPS).toContain('Fundamentals');
    expect(at('delivery_spikes')?.pane).toBe('price');
    expect(at('delivery_pct')?.pane).toBe('own');
    expect(at('nope')).toBeUndefined();
  });

  it('says how many sessions an indicator needs before every line of it has a value', () => {
    const needs = (kind: string, params: number[]) => catalogEntry(kind)?.warmup(params);
    expect(needs('sma', [50])).toBe(50);
    expect(needs('ema', [20])).toBe(20); // the first value is the average of the first 20 closes
    expect(needs('rsi', [14])).toBe(15); // 14 changes need 15 closes
    expect(needs('macd', [12, 26, 9])).toBe(34); // the signal line averages 9 differences, the first at session 26
    expect(needs('macd', [26, 12, 9])).toBe(34);
    expect(needs('atr', [14])).toBe(14); // the first average is of the first 14 true ranges
    expect(needs('trix', [12, 9])).toBe(42); // three smoothings of 12, then an average of 9
    expect(needs('dmi', [14, 6])).toBe(32); // ADX at 27, then ADXR averages it over 6
    expect(needs('dma', [10, 50, 10])).toBe(59);
    expect(needs('mtm', [12, 6])).toBe(18);
    expect(needs('psy', [12, 6])).toBe(17);
    expect(needs('vr', [26, 6])).toBe(31);
    expect(needs('emv', [14, 9])).toBe(15);
    expect(needs('cr', [26, 10, 20, 40, 60])).toBe(85);
    expect(needs('bollinger', [20, 2])).toBe(20);
    expect(needs('golden_cross', [50, 200])).toBe(200);
    expect(needs('cci', [20])).toBe(20);
    expect(needs('wr', [6, 10, 14])).toBe(14);
  });

  it('lets the delivery figure show from the first session and makes only its 20-day average wait', () => {
    const delivery = catalogEntry('delivery_pct');
    expect(delivery?.warmup([])).toBe(1);
    expect(delivery?.figureWarmup.average([])).toBe(20);
    expect(delivery?.figureWarmup.delivery).toBeUndefined();
  });

  it('names the lines of a multi-line indicator in words the chart library does not use', () => {
    expect(catalogEntry('bollinger')?.figureLabels).toEqual({ up: 'Upper', mid: 'Middle', dn: 'Lower' });
  });

  it('gives no colour to an indicator that has none to choose, and none to a comparison line until it is asked', () => {
    const palette = ['steel', 'copper'];
    const color = (kind: string) => colorForNew(catalogEntry(kind)!, [], palette);
    expect(color('sma')).toBe('steel');
    expect(color('delivery_spikes')).toBeNull();
    expect(color('news_sentiment')).toBeNull();
    expect(color('vs_nifty')).toBeNull();
    expect(colorForNew(catalogEntry('sma')!, ['steel'], palette)).toBe('copper');
  });

  it('names an indicator with its parameters', () => {
    expect(indicatorTitle('SMA', [50])).toBe('SMA 50');
    expect(indicatorTitle('MACD', [12, 26, 9])).toBe('MACD 12, 26, 9');
    expect(indicatorTitle('Delivery %', [])).toBe('Delivery %');
  });
});

describe('series palette', () => {
  const colors = chartColors();

  it('hands colours out in order and cycles', () => {
    const [steel, copper, orchid, ice] = colors.series;
    expect(nextSeriesColor([])).toBe(steel);
    expect(nextSeriesColor([steel])).toBe(copper);
    expect(nextSeriesColor([steel, copper])).toBe(orchid);
    expect(nextSeriesColor([steel, copper, orchid])).toBe(ice);
    // All four in use: it starts again at the first.
    expect(nextSeriesColor([steel, copper, orchid, ice])).toBe(steel);
    expect(nextSeriesColor([steel, copper, orchid, ice, steel])).toBe(copper);
  });

  it('keeps every series colour clear of the up and down colours (OKLab x100, at least 12 apart)', () => {
    // A line a user draws must not read as "gains" or "losses". The floor is the one the palette was chosen to; a colour
    // that drifts nearer fails here (design 6.1).
    const oklabDistance = (a: string, b: string): number => {
      const lab = (hex: string): number[] => {
        const [r, g, bl] = [1, 3, 5].map((i) => {
          const c = parseInt(hex.slice(i, i + 2), 16) / 255;
          return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
        const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * bl);
        const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * bl);
        const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * bl);
        return [
          0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
          1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
          0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
        ];
      };
      const [x, y] = [lab(a), lab(b)];
      return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
    };
    for (const series of colors.series) {
      expect(oklabDistance(series, colors.up), `${series} against up`).toBeGreaterThanOrEqual(12);
      expect(oklabDistance(series, colors.down), `${series} against down`).toBeGreaterThanOrEqual(12);
    }
  });

  it('fills the colour a removed series left free', () => {
    const [steel, , orchid] = colors.series;
    expect(nextSeriesColor([steel, orchid])).toBe(colors.series[1]);
  });

  it('palette never yields reserved colours', () => {
    const reserved = [colors.gold, colors.silver, colors.up, colors.down].map((c) => c.toLowerCase());
    let used: string[] = [];
    for (let i = 0; i < 25; i += 1) {
      const next = nextSeriesColor(used);
      expect(reserved).not.toContain(next.toLowerCase());
      expect(colors.series).toContain(next);
      used = [...used, next];
    }
  });

  it('colours an indicator\'s lines: the chosen colour first, the rest of the palette after it', () => {
    const [steel, copper, orchid, ice] = colors.series;
    expect(lineColors(null, 3)).toEqual([steel, copper, orchid]);
    expect(lineColors(orchid, 3)).toEqual([orchid, steel, copper]);
    expect(lineColors(copper, 4)).toEqual([copper, steel, orchid, ice]);
  });

  it('never gives two lines of one indicator the same colour while the palette lasts', () => {
    for (const chosen of [null, ...colors.series]) {
      const four = lineColors(chosen, colors.series.length);
      expect(new Set(four.map((c) => c.toLowerCase())).size).toBe(colors.series.length);
    }
  });

  it('takes a colour outside the palette as it is, and starts the palette from its beginning after it', () => {
    const [steel, copper, orchid] = colors.series;
    expect(lineColors('custom', 3, colors.series)).toEqual(['custom', steel, copper]);
    expect(lineColors(null, 1, [orchid])).toEqual([orchid]);
  });
});

describe('paramErrors', () => {
  const macd = catalogEntry('macd')!;

  it('says nothing about a set of parameters that is in order', () => {
    expect(paramErrors(macd, [12, 26, 9])).toEqual([null, null, null]);
  });

  it('names the rule when the fast average is not shorter than the slow one', () => {
    expect(paramErrors(macd, [30, 26, 9])).toEqual(['Fast must be less than Slow (26)', null, null]);
    expect(paramErrors(macd, [26, 26, 9])[0]).toBe('Fast must be less than Slow (26)');
    expect(paramErrors(catalogEntry('golden_cross')!, [200, 200])).toEqual(['Fast must be less than Slow (200)', null]);
    expect(paramErrors(catalogEntry('ao')!, [34, 5])).toEqual(['Short must be less than Long (5)', null]);
  });

  it('puts a bound before a rule, and one parameter\u2019s error does not hide another\u2019s', () => {
    expect(paramErrors(macd, [0, 26, 501])).toEqual(['Enter a whole number from 1 to 500', null, 'Enter a whole number from 1 to 500']);
  });

  it('has no rule for an indicator that has none', () => {
    expect(paramErrors(catalogEntry('rsi')!, [14])).toEqual([null]);
  });
});

describe('paramError', () => {
  it('names the bound that was broken', () => {
    const period = { min: 1, max: 500, integer: true };
    expect(paramError(period, 0)).toBe('Enter a whole number from 1 to 500');
    expect(paramError(period, 501)).toBe('Enter a whole number from 1 to 500');
    expect(paramError(period, 2.5)).toBe('Enter a whole number from 1 to 500');
    expect(paramError(period, Number.NaN)).toBe('Enter a whole number from 1 to 500');
    expect(paramError(period, 50)).toBeNull();
    const multiplier = { min: 0.1, max: 10, integer: false };
    expect(paramError(multiplier, 2.5)).toBeNull();
    expect(paramError(multiplier, 11)).toBe('Enter a number from 0.1 to 10');
  });
});

describe('formulas in the catalog', () => {
  const base = { id: 'formula', params: [], color: null, width: 1 as const, visible: true, pane: 'own' as const };

  it('names a formula by its kind and back', () => {
    expect(formulaKind('RSI cross')).toBe('formula:RSI cross');
    expect(isFormulaKind('formula:RSI cross')).toBe(true);
    expect(isFormulaKind('rsi')).toBe(false);
    expect(formulaName('formula:RSI cross')).toBe('RSI cross');
    // A name may hold a colon.
    expect(formulaName(formulaKind('a: b'))).toBe('a: b');
  });

  it('describes a formula for the legend and the chart: its own name, a line or a histogram, its pane', () => {
    const line = specFor({ ...base, kind: 'formula:Gap', formula: { expr: 'close', style: 'line' } });
    expect(line).toMatchObject({ label: 'Gap', engineName: 'FINAI_FORMULA', source: 'custom', pane: 'own', colorable: true, widthable: true, defaults: [] });
    const bars = specFor({ ...base, pane: 'price', kind: 'formula:Gap', formula: { expr: 'close', style: 'histogram' } });
    expect(bars).toMatchObject({ engineName: 'FINAI_FORMULA_HIST', pane: 'price', widthable: false });
  });

  it('still answers for a formula saved with no expression, and for a table kind as before', () => {
    expect(specFor({ ...base, kind: 'formula:Old' })?.engineName).toBe('FINAI_FORMULA');
    expect(specFor({ ...base, kind: 'rsi' })).toBe(catalogEntry('rsi'));
    expect(specFor({ ...base, kind: 'from_the_future' })).toBeUndefined();
  });
});
