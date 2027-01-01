import { describe, expect, it } from 'vitest';
import type { IndicatorConfig } from '../../../lib/prefs/schema';
import type { IndicatorReadouts, IndicatorValue } from '../engine';
import { catalogEntry } from './catalog';
import { announceIndicators, figureReadouts, goldenCrossLine, indicatorCells, magicFormulaLine, piotroskiLine, spikeLine, spikeText } from './readout';

function config(kind: string, params: number[], over: Partial<IndicatorConfig> = {}): IndicatorConfig {
  return { id: kind, kind, params, color: null, width: 1, visible: true, pane: 'own', ...over };
}

const v = (key: string, type: string, value: number | null, title = key): IndicatorValue => ({ key, title, type, value });

describe('spikeText', () => {
  it('says the delivery against its 20-day average in the design\u2019s words', () => {
    expect(spikeText(78.44, 41.2)).toBe('Delivery 78.4% vs 20-day average 41.2%');
    expect(spikeText(78.44, null)).toBe('Delivery 78.4%');
  });
});

describe('figureReadouts', () => {
  const read = (cfg: IndicatorConfig, values: IndicatorValue[], bars = 500) => figureReadouts(cfg, catalogEntry(cfg.kind)!, values, bars);

  it('labels every line of a built-in that has several, with the library\u2019s name or the catalog\u2019s', () => {
    const macd = read(config('macd', [12, 26, 9]), [v('dif', 'line', 1, 'DIF'), v('dea', 'line', 2, 'DEA'), v('macd', 'bar', 3, 'MACD')]);
    expect(macd.map((f) => f.label)).toEqual(['DIF', 'DEA', 'MACD']);
    const boll = read(config('bollinger', [20, 2]), [v('up', 'line', 3, 'UP'), v('mid', 'line', 2, 'MID'), v('dn', 'line', 1, 'DN')]);
    expect(boll.map((f) => f.label)).toEqual(['Upper', 'Middle', 'Lower']);
    const kdj = read(config('kdj', [9, 3, 3]), [v('k', 'line', 1, 'K'), v('d', 'line', 2, 'D'), v('j', 'line', 3, 'J')]);
    expect(kdj.map((f) => f.label)).toEqual(['K', 'D', 'J']);
  });

  it('leaves a single line unlabelled', () => {
    expect(read(config('sma', [50], { pane: 'price' }), [v('ma1', 'line', 5, 'MA50')]).map((f) => f.label)).toEqual([null]);
  });

  it('shows a missing value as no text, never zero', () => {
    expect(read(config('rsi', [14]), [v('rsi1', 'line', null, 'RSI14')])[0].text).toBeNull();
    expect(read(config('rsi', [14]), [v('rsi1', 'line', 0, 'RSI14')])[0].text).toBe('0.00');
  });

  it('holds back only the delivery average while the history is short, and always shows the day\u2019s figure', () => {
    const values = [v('delivery', 'bar', 40), v('average', 'line', null)];
    const short = read(config('delivery_pct', []), values, 10);
    expect(short.map((f) => [f.key, f.text, f.needs])).toEqual([
      ['delivery', '40.0%', null],
      ['average', null, 20],
    ]);
    const long = read(config('delivery_pct', []), [v('delivery', 'bar', 40), v('average', 'line', 38)], 20);
    expect(long.map((f) => [f.key, f.text, f.needs])).toEqual([
      ['delivery', '40.0%', null],
      ['average', '38.0%', null],
    ]);
  });

  it('has no figures for a spike marker, which is said by its own line', () => {
    expect(read(config('delivery_spikes', [], { pane: 'price' }), [v('spike', 'circle', 1)])).toEqual([]);
  });

  it('shows the article count of the news sentiment beside the score', () => {
    const out = read(config('news_sentiment', []), [v('score', 'bar', 0.25), v('count', 'extra', 3)]);
    expect(out.map((f) => f.text)).toEqual(['+0.25', '3 articles']);
  });
});

describe('spikeLine', () => {
  it('is said when the session has a marker, and not otherwise', () => {
    expect(spikeLine([v('spike', 'circle', 100), v('delivery', 'extra', 80), v('average', 'extra', 40)])).toBe(
      'Delivery 80.0% vs 20-day average 40.0%',
    );
    expect(spikeLine([v('spike', 'circle', null), v('delivery', 'extra', null), v('average', 'extra', null)])).toBeNull();
    expect(spikeLine([])).toBeNull();
  });
});

describe('announceIndicators', () => {
  const readouts: IndicatorReadouts = {
    sma: [v('ma1', 'line', 1250.5, 'MA50')],
    macd: [v('dif', 'line', 0.5, 'DIF'), v('dea', 'line', null, 'DEA'), v('macd', 'bar', 0.4, 'MACD')],
  };

  it('names each visible indicator and its figures, with the short labels where there are several', () => {
    const said = announceIndicators([config('sma', [50], { pane: 'price' }), config('macd', [12, 26, 9])], readouts, 500);
    expect(said).toBe('SMA 50 1,250.50. MACD 12, 26, 9 DIF 0.50, DEA no value, MACD 0.40');
  });

  it('leaves out a hidden indicator and one that has nothing to say', () => {
    expect(announceIndicators([config('sma', [50], { visible: false })], readouts, 500)).toBe('');
    expect(announceIndicators([config('delivery_spikes', [], { pane: 'price' })], { delivery_spikes: [v('spike', 'circle', null)] }, 500)).toBe('');
  });

  it('says when an indicator is still waiting for sessions', () => {
    expect(announceIndicators([config('sma', [50])], readouts, 30)).toBe('SMA 50 needs 50 sessions');
  });
});

describe('indicatorCells', () => {
  it('gives each visible figure a column named as the legend names it, with the legend\u2019s text', () => {
    const configs = [config('sma', [50], { pane: 'price' }), config('macd', [12, 26, 9]), config('rsi', [14], { visible: false })];
    const readouts: IndicatorReadouts = {
      sma: [v('sma', 'line', 101.234, 'SMA')],
      macd: [v('dif', 'line', 0.5, 'DIF'), v('dea', 'line', null, 'DEA')],
      rsi: [v('rsi', 'line', 55, 'RSI')],
    };
    expect(indicatorCells(configs, readouts, 500)).toEqual([
      { id: 'sma:sma', label: 'SMA 50', text: '101.23' },
      { id: 'macd:dif', label: 'MACD 12, 26, 9 DIF', text: '0.50' },
      { id: 'macd:dea', label: 'MACD 12, 26, 9 DEA', text: null },
    ]);
  });

  it('leaves out what the table already has as a column: the delivery % and its spikes', () => {
    const configs = [config('delivery_pct', []), config('delivery_spikes', [], { pane: 'price' })];
    expect(indicatorCells(configs, { delivery_pct: [v('delivery', 'line', 50)], delivery_spikes: [] }, 500)).toEqual([]);
  });

  it('formats Golden Cross, Piotroski and Magic Formula legends and table cells', () => {
    const mar2026 = Date.UTC(2026, 2, 31);
    const nov12 = Date.UTC(2026, 10, 12);
    expect(goldenCrossLine([v('lastCross', 'extra', 1), v('lastCrossTimestamp', 'extra', nov12)])).toBe('Golden cross 12 Nov 2026');
    expect(goldenCrossLine([v('lastCross', 'extra', -1), v('lastCrossTimestamp', 'extra', nov12)])).toBe('Death cross 12 Nov 2026');
    expect(goldenCrossLine([v('lastCross', 'extra', null), v('lastCrossTimestamp', 'extra', null)])).toBeNull();

    expect(piotroskiLine([v('score', 'line', 7), v('periodEnd', 'extra', mar2026)])).toBe('7 of 9 · year to Mar 2026');
    expect(piotroskiLine([v('score', 'line', null), v('periodEnd', 'extra', null)])).toBeNull();

    expect(
      magicFormulaLine([
        v('percentile', 'line', 76.6),
        v('rank', 'extra', 12),
        v('ranked', 'extra', 48),
        v('earningsYield', 'extra', 6.1),
        v('returnOnCapital', 'extra', 34.0),
      ]),
    ).toBe('rank 12 of 48 · earnings yield 6.1% · return on capital 34.0%');

    const cells = indicatorCells(
      [
        config('golden_cross', [50, 200], { pane: 'price' }),
        config('piotroski', []),
        config('magic_formula', []),
      ],
      {
        golden_cross: [
          v('fast', 'line', 1234.5),
          v('slow', 'line', 1200.2),
          v('cross', 'extra', 1),
          v('lastCross', 'extra', 1),
          v('lastCrossTimestamp', 'extra', nov12),
        ],
        piotroski: [v('score', 'line', 7), v('periodEnd', 'extra', mar2026)],
        magic_formula: [
          v('percentile', 'line', 76.6),
          v('rank', 'extra', 12),
          v('ranked', 'extra', 48),
          v('earningsYield', 'extra', 6.1),
          v('returnOnCapital', 'extra', 34.0),
        ],
      },
      500,
    );
    expect(cells).toEqual([
      { id: 'golden_cross:fast', label: 'Golden Cross 50, 200 SMA 50', text: '1,234.50' },
      { id: 'golden_cross:slow', label: 'Golden Cross 50, 200 SMA 200', text: '1,200.20' },
      { id: 'piotroski:score', label: 'Piotroski F-score', text: '7 of 9' },
      { id: 'magic_formula:percentile', label: 'Magic Formula', text: '12 of 48' },
    ]);
  });
});
