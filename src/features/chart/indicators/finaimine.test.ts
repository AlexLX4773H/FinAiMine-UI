import { registerIndicator } from 'klinecharts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CATALOG } from './catalog';
import {
  atrCalc,
  deliveryCalc,
  obvCalc,
  registerFinAiMineIndicators,
  sentimentCalc,
  spikesCalc,
  versusNiftyCalc,
  volumeCalc,
  windowMean,
  type FinaiFields,
} from './finaimine';

vi.mock('klinecharts', () => ({ registerIndicator: vi.fn() }));

type TestRow = FinaiFields & { timestamp: number; open: number; high: number; low: number; close: number };

function row(over: Partial<TestRow> = {}): TestRow {
  return {
    timestamp: 0,
    open: 100,
    high: 110,
    low: 90,
    close: 105,
    gap: false,
    closeValue: 105,
    volumeValue: 1000,
    delivery_pct: 50,
    delivery_spike: false,
    avg_sentiment: null,
    news_count: null,
    ...over,
  };
}

/** A session with nothing to draw: the library holds its prices at the last close. */
const gap = (over: Partial<TestRow> = {}) => row({ gap: true, closeValue: null, volumeValue: null, delivery_pct: null, ...over });

const many = (n: number, over: (i: number) => Partial<TestRow> = () => ({})) => Array.from({ length: n }, (_, i) => row(over(i)));

describe('windowMean', () => {
  it('needs a full window and at least half of it', () => {
    const values = [1, 2, 3, null, null, null];
    expect(windowMean(values, 1, 3)).toBeNull();
    expect(windowMean(values, 2, 3)).toBe(2);
    expect(windowMean(values, 3, 3)).toBe(2.5);
    expect(windowMean(values, 4, 3)).toBeNull();
    expect(windowMean(values, 5, 3)).toBeNull();
  });
});

describe('delivery %', () => {
  it('is the bar and the mean of the last 20, which waits for 20 sessions', () => {
    const out = deliveryCalc(many(25, (i) => ({ delivery_pct: i + 1 })));
    expect(out[0]).toEqual({ delivery: 1, average: null });
    expect(out[18].average).toBeNull();
    expect(out[19]).toEqual({ delivery: 20, average: 10.5 });
    expect(out[24]).toEqual({ delivery: 25, average: 15.5 });
  });

  it('has no figure for a session with no prices, even if the warehouse has one, and does not average it in', () => {
    const rows = many(21, () => ({ delivery_pct: 40 }));
    rows[20] = gap({ delivery_pct: 90 });
    const out = deliveryCalc(rows);
    expect(out[20]).toEqual({ delivery: null, average: 40 });
  });

  it('leaves a session with no delivery empty, never zero', () => {
    const out = deliveryCalc(many(22, (i) => (i === 21 ? { delivery_pct: null } : { delivery_pct: 40 })));
    expect(out[21].delivery).toBeNull();
    expect(out[21].average).toBe(40);
  });
});

describe('delivery spikes', () => {
  it('marks only the flagged sessions, at the low, with the figures for the tooltip', () => {
    const rows = many(25, (i) => ({ delivery_pct: i === 24 ? 100 : 40, delivery_spike: i === 24, low: 88 + i }));
    const out = spikesCalc(rows.map((r, i) => ({ ...r, low: 88 + i })));
    expect(out.slice(0, 24).every((r) => r.spike === null && r.delivery === null && r.average === null)).toBe(true);
    expect(out[24]).toEqual({ spike: 112, delivery: 100, average: 43 });
  });

  it('has no average to quote this early, and no marker on a session with no prices', () => {
    const early = spikesCalc([row({ delivery_spike: true, delivery_pct: 90 })]);
    expect(early[0]).toEqual({ spike: 90, delivery: 90, average: null });
    expect(spikesCalc([gap({ delivery_spike: true })])[0].spike).toBeNull();
  });

  it('quotes no figures for a flagged session with no prices', () => {
    expect(spikesCalc([gap({ delivery_spike: true, delivery_pct: 90 })])[0]).toEqual({ spike: null, delivery: null, average: null });
  });
});

describe('news sentiment', () => {
  it('reports the score and the article count, and nothing where there is no news', () => {
    const out = sentimentCalc([row({ avg_sentiment: -0.25, news_count: 4 }), row()]);
    expect(out).toEqual([
      { score: -0.25, count: 4 },
      { score: null, count: null },
    ]);
  });

  it('has neither on a session with no prices, even if the warehouse has news for it', () => {
    expect(sentimentCalc([gap({ avg_sentiment: 0.4, news_count: 3 })])).toEqual([{ score: null, count: null }]);
  });
});

describe('vs Nifty', () => {
  /** Sessions one day apart, with the index's closes by timestamp. */
  const DAY = 86_400_000;
  const at = (i: number, over: Partial<TestRow> = {}) => row({ timestamp: i * DAY, ...over });
  const index = (...closes: Array<number | undefined>) =>
    Object.fromEntries(closes.flatMap((c, i) => (c === undefined ? [] : [[i * DAY, c] as [number, number]])));

  it('is the stock over the Nifty, rebased to 100 at the first session with both', () => {
    const out = versusNiftyCalc(
      [at(0, { closeValue: 100 }), at(1, { closeValue: 200 }), at(2, { closeValue: 220 }), at(3, { closeValue: 220 })],
      index(undefined, 20_000, 20_000, 22_000),
    );
    expect(out[0].ratio).toBeNull();
    expect(out[1].ratio).toBe(100);
    expect(out[2].ratio).toBeCloseTo(110, 9);
    expect(out[3].ratio).toBeCloseTo(100, 9);
  });

  it('rebases to the first session of the window it is given, and leaves the sessions before it on the same scale', () => {
    const rows = [at(0, { closeValue: 100 }), at(1, { closeValue: 110 }), at(2, { closeValue: 132 }), at(3, { closeValue: 121 })];
    const nifty = index(1000, 1000, 1100, 1100);
    expect(versusNiftyCalc(rows, nifty, 2 * DAY).map((r) => r.ratio?.toFixed(2))).toEqual(['83.33', '91.67', '100.00', '91.67']);
    expect(versusNiftyCalc(rows, nifty, null).map((r) => r.ratio?.toFixed(2))).toEqual(['100.00', '110.00', '120.00', '110.00']);
  });

  it('starts from the first session at or after the window that has both closes', () => {
    const rows = [at(0, { closeValue: 100 }), at(1, { closeValue: 110 }), at(2, { closeValue: 120 })];
    // The window opens on session 1, which the index has no close for: the next session is the base.
    const out = versusNiftyCalc(rows, index(1000, undefined, 1000), DAY);
    expect(out.map((r) => r.ratio?.toFixed(2) ?? null)).toEqual(['83.33', null, '100.00']);
  });

  it('gives null, not a held value, where the Nifty or the stock has no close', () => {
    const out = versusNiftyCalc(
      [at(0, { closeValue: 200 }), at(1, { closeValue: 210 }), gap({ timestamp: 2 * DAY }), at(3, { closeValue: 210 })],
      index(20_000, undefined, 20_100, 21_000),
    );
    expect(out.map((r) => r.ratio)).toEqual([100, null, null, 100]);
  });

  it('has nothing to draw when no session has both', () => {
    expect(versusNiftyCalc([at(0), at(1)], index()).map((r) => r.ratio)).toEqual([null, null]);
  });
});

describe('ATR', () => {
  it('is Wilder smoothing from the first full period', () => {
    // Every session has a range of 10 and no gap against the last close, so the true range is always 10.
    const out = atrCalc(many(6, () => ({ high: 105, low: 95, closeValue: 100, close: 100 })), 3);
    expect(out.map((r) => r.atr)).toEqual([null, null, 10, 10, 10, 10]);
  });

  it('counts a gap against the last close in the true range', () => {
    const out = atrCalc(
      [
        row({ high: 105, low: 95, closeValue: 100 }),
        row({ high: 125, low: 115, closeValue: 120 }), // true range is 25: high 125 against a close of 100
      ],
      2,
    );
    expect(out[1].atr).toBe((10 + 25) / 2);
  });

  it('has no value on a session with no prices, and picks up again after it', () => {
    const rows = [
      ...many(3, () => ({ high: 105, low: 95, closeValue: 100, close: 100 })),
      gap(),
      ...many(2, () => ({ high: 105, low: 95, closeValue: 100, close: 100 })),
    ];
    const out = atrCalc(rows, 2).map((r) => r.atr);
    expect(out[3]).toBeNull();
    expect(out[2]).toBe(10);
    expect(out[4]).toBe(10);
  });
});

describe('volume', () => {
  it('draws no bar where there is no volume, and averages the ones that exist', () => {
    const rows = [100, 200, null, 400].map((v) => row({ volumeValue: v }));
    const out = volumeCalc(rows, 2);
    expect(out.map((r) => r.volume)).toEqual([100, 200, null, 400]);
    expect(out.map((r) => r.average)).toEqual([null, 150, 200, 400]);
  });

  it('draws no bar on a session with no prices, even if the warehouse has a volume', () => {
    expect(volumeCalc([gap({ volumeValue: 500 })], 1)[0].volume).toBeNull();
  });

  it('colours by direction', () => {
    const out = volumeCalc([row({ open: 100, close: 110 }), row({ open: 110, close: 100 }), row({ open: 100, close: 100 })], 1);
    expect(out.map((r) => r.direction)).toEqual([1, -1, 0]);
  });
});

describe('OBV', () => {
  it('adds the volume on an up close and takes it off on a down close', () => {
    const closes = [100, 110, 105, 105, 120];
    const out = obvCalc(
      closes.map((c) => row({ closeValue: c, close: c, volumeValue: 10 })),
      2,
    );
    expect(out.map((r) => r.obv)).toEqual([0, 10, 0, 0, 10]);
  });

  it('breaks the line at a session with no volume and does not count it as zero', () => {
    const rows = [
      row({ closeValue: 100, volumeValue: 10 }),
      row({ closeValue: 110, volumeValue: 10 }),
      row({ closeValue: 120, volumeValue: null }),
      row({ closeValue: 130, volumeValue: 10 }),
    ];
    const out = obvCalc(rows, 1).map((r) => r.obv);
    expect(out).toEqual([0, 10, null, 20]);
  });

  it('breaks the line on a session with no prices', () => {
    const out = obvCalc([row({ closeValue: 100 }), gap(), row({ closeValue: 110, volumeValue: 10 })], 1).map((r) => r.obv);
    expect(out).toEqual([0, null, 10]);
  });
});

describe('registration', () => {
  beforeEach(() => vi.mocked(registerIndicator).mockClear());

  it('registers every custom catalog entry once, under the catalog name', () => {
    registerFinAiMineIndicators();
    registerFinAiMineIndicators();
    const names = vi.mocked(registerIndicator).mock.calls.map(([template]) => template.name);
    const custom = CATALOG.filter((e) => e.source === 'custom').map((e) => e.engineName);
    expect([...names].sort()).toEqual([...custom].sort());
    expect(new Set(names).size).toBe(names.length);
  });
});
