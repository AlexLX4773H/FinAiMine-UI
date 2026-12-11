import type { CandleBarColorCallback, KLineData } from 'klinecharts';
import { describe, expect, it } from 'vitest';
import '../../styles/tokens.css';
import catalogSource from './indicators/catalog.ts?raw';
import finaimineSource from './indicators/finaimine.ts?raw';
import klineSource from './kline.ts?raw';
import legendSource from './Legend.tsx?raw';
import themeSource from './theme.ts?raw';
import { candleColors, chartColors, chartStyles, lastPriceLabel, seriesPalette, withAlpha } from './theme';

const HEX = /#[0-9a-f]{3,8}\b/i;

function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function row(over: Partial<KLineData> & { gap?: boolean }): { prev: null; current: KLineData; next: null } {
  return { prev: null, current: { timestamp: 0, open: 100, high: 110, low: 90, close: 100, ...over }, next: null };
}

describe('chart theme', () => {
  it('reads every colour from the tokens', () => {
    const c = chartColors();
    expect(c.up).toBe(token('--up'));
    expect(c.down).toBe(token('--down'));
    expect(c.gold).toBe(token('--gold'));
    expect(c.series).toEqual([token('--series-1'), token('--series-2'), token('--series-3'), token('--series-4')]);
    expect(c.up).not.toBe('');
  });

  it('draws up candles hollow and down candles filled', () => {
    const styles = chartStyles();
    expect(styles.candle?.type).toBe('candle_up_stroke');
    const bar = styles.candle?.bar as CandleBarColorCallback;
    expect(bar(row({ open: 100, close: 105 }))).toEqual({ color: token('--up'), borderColor: token('--up'), wickColor: token('--up') });
    expect(bar(row({ open: 100, close: 95 }))).toEqual({
      color: token('--down'),
      borderColor: token('--down'),
      wickColor: token('--down'),
    });
  });

  it('colours an unchanged bar neutral and draws a gap bar in nothing', () => {
    const bar = candleColors(chartColors());
    expect(bar(row({ open: 100, close: 100 })).borderColor).toBe(token('--silver-dim'));
    expect(bar(row({ gap: true, open: 100, close: 105 }))).toEqual({
      color: 'transparent',
      borderColor: 'transparent',
      wickColor: 'transparent',
    });
  });

  it('puts the grid on --border, the axis text on --silver-dim at 11px and the crosshair on --silver', () => {
    const s = chartStyles();
    expect(s.grid?.horizontal?.color).toBe(token('--border'));
    expect(s.yAxis?.tickText?.color).toBe(token('--silver-dim'));
    expect(s.yAxis?.tickText?.size).toBe(11);
    expect(s.xAxis?.tickText?.color).toBe(token('--silver-dim'));
    expect(s.xAxis?.tickText?.size).toBe(11);
    expect(s.crosshair?.vertical?.line?.color).toBe(token('--silver'));
    expect(s.crosshair?.horizontal?.line?.color).toBe(token('--silver'));
  });

  it('shows the last close with its session on the price label, and nothing pulses', () => {
    const last = chartStyles().candle?.priceMark?.last;
    expect(last?.show).toBe(true);
    expect(last?.extendTexts?.[0]?.position).toBe('below_price');
    expect(last?.extendTexts?.[0]?.updateInterval).toBe(0);
    expect(chartStyles().candle?.area?.point?.animation).toBe(false);
    expect(lastPriceLabel(1285.13, '2026-12-09')).toBe('₹1,285.13 \u00B7 9 Dec');
    expect(lastPriceLabel(null, '2026-12-09')).toBe('\u2014 \u00B7 9 Dec');
  });

  it('hides the library tooltips: the legend is ours', () => {
    const s = chartStyles();
    expect(s.candle?.tooltip?.showRule).toBe('none');
    expect(s.indicator?.tooltip?.showRule).toBe('none');
  });

  it('fails loudly when a token is missing', () => {
    // Detached from the page, nothing is inherited, so the first token read is the one reported.
    expect(() => chartColors(document.createElement('div'))).toThrow('Design token --up is not defined');
  });

  it('has no literal colour in the chart code', () => {
    for (const source of [themeSource, klineSource, catalogSource, finaimineSource, legendSource]) {
      expect(source).not.toMatch(HEX);
      expect(source).not.toMatch(/\brgba?\(|\bhsla?\(/);
    }
  });
});

describe('series palette and bar colours', () => {
  it('reads the series palette from the tokens, in order', () => {
    expect(seriesPalette()).toEqual(chartColors().series);
    expect(seriesPalette()).toHaveLength(4);
  });

  it('fades a token colour for bars without writing a literal one', () => {
    const { gold } = chartColors();
    expect(withAlpha(gold, 0.6)).toBe(`color-mix(in srgb, ${gold} 60%, transparent)`);
  });

  it('colours the library\u2019s own histogram bars from the up and down tokens', () => {
    const { up, down } = chartColors();
    const bars = chartStyles().indicator?.bars?.[0];
    expect(bars?.upColor).toContain(up);
    expect(bars?.downColor).toContain(down);
  });
});
