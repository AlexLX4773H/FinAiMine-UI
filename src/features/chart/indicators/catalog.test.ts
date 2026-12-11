import { describe, expect, it } from 'vitest';
import '../../../styles/tokens.css';
import { chartColors } from '../theme';
import { CATALOG, GROUPS, catalogEntry, indicatorTitle, lineColors, nextSeriesColor, paramError } from './catalog';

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
    expect(at('delivery_spikes')?.pane).toBe('price');
    expect(at('delivery_pct')?.pane).toBe('own');
    expect(at('nope')).toBeUndefined();
  });

  it('says how many sessions an indicator needs', () => {
    expect(catalogEntry('sma')?.warmup([50])).toBe(50);
    expect(catalogEntry('rsi')?.warmup([14])).toBe(15);
    expect(catalogEntry('macd')?.warmup([12, 26, 9])).toBe(34);
    expect(catalogEntry('delivery_pct')?.warmup([])).toBe(20);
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

  it('colours an indicator\'s lines: the chosen colour first, the palette after it', () => {
    const [steel, copper, orchid] = colors.series;
    expect(lineColors(null, 3)).toEqual([steel, copper, orchid]);
    expect(lineColors(orchid, 3)).toEqual([orchid, copper, orchid]);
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
