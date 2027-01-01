import { registerIndicator } from 'klinecharts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CATALOG } from './catalog';
import {
  atrCalc,
  deliveryCalc,
  goldenCrossCalc,
  magicFormulaCalc,
  obvCalc,
  piotroskiCalc,
  registerFinAiMineIndicators,
  scoresShouldUpdate,
  sentimentCalc,
  spikesCalc,
  versusNiftyCalc,
  versusNiftyShouldUpdate,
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

/** What the registration test saw registered: the library keeps these, so a later test can try them. */
let registeredTemplates: Array<Parameters<typeof registerIndicator>[0]> = [];

describe('registration', () => {
  beforeEach(() => vi.mocked(registerIndicator).mockClear());

  it('registers every custom catalog entry once, under the catalog name', () => {
    registerFinAiMineIndicators();
    registerFinAiMineIndicators();
    registeredTemplates = vi.mocked(registerIndicator).mock.calls.map(([template]) => template);
    const names = registeredTemplates.map((template) => template.name);
    const custom = CATALOG.filter((e) => e.source === 'custom').map((e) => e.engineName);
    expect([...names].sort()).toEqual([...custom].sort());
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('vs Nifty in the library', () => {
  /**
   * The parts of the library's `overrideIndicator` that decide this: a changed `extendData` is merged into the old one key
   * by key, the old one is kept to compare with, and `shouldUpdate` decides whether the result is calculated again.
   */
  const DAY = 86_400_000;
  type Template = Parameters<typeof registerIndicator>[0];
  const template = (): Template => {
    const found = registeredTemplates.find((t) => t.name === 'FINAI_VS_NIFTY');
    if (!found) throw new Error('not registered');
    return found;
  };

  function mini(t: Template, rows: ReturnType<typeof row>[], extendData: Record<string, unknown>) {
    const merge = (into: Record<string, unknown>, from: Record<string, unknown>) => {
      for (const [key, value] of Object.entries(from)) {
        const here = into[key];
        if (value && typeof value === 'object' && here && typeof here === 'object') merge(here as Record<string, unknown>, value as Record<string, unknown>);
        else into[key] = value && typeof value === 'object' ? structuredClone(value) : value;
      }
    };
    const indicator = { ...t, figures: structuredClone((t.figures ?? []).map(({ styles: _styles, ...figure }) => figure)), calcParams: t.calcParams ?? [], extendData: structuredClone(extendData), result: [] as unknown[] } as unknown as {
      calc: (list: unknown[], i: unknown) => unknown[];
      calcParams: unknown[];
      figures: unknown[];
      shouldUpdate: (a: unknown, b: unknown) => { calc: boolean; draw: boolean };
      extendData: Record<string, unknown>;
      result: unknown[];
    };
    const calc = () => {
      indicator.result = indicator.calc(rows, indicator);
    };
    calc();
    return {
      ratios: () => (indicator.result as Array<{ ratio: number | null }>).map((r) => r.ratio),
      override(next: Record<string, unknown>) {
        const prev = {
          calcParams: structuredClone(indicator.calcParams),
          figures: structuredClone(indicator.figures),
          calc: indicator.calc,
          extendData: structuredClone(indicator.extendData),
        };
        merge(indicator.extendData, next);
        const check = indicator.shouldUpdate(prev, indicator);
        if (check.calc) calc();
        return check;
      },
    };
  }

  const stock = [100, 110, 121, 133, 146].map((close, i) => row({ timestamp: i * DAY, closeValue: close }));
  const closes = (...values: number[]) => Object.fromEntries(values.map((v, i) => [i * DAY, v]));
  const style = (over: Record<string, unknown>) => ({ anchor: null, nifty: {}, niftyVersion: 0, ...over });

  it('is calculated again when the window starts on a different session', () => {
    const line = mini(template(), stock, style({ nifty: closes(100, 100, 100, 100, 100), niftyVersion: 1 }));
    expect(line.ratios()[0]).toBe(100);
    expect(line.override({ anchor: 2 * DAY }).calc).toBe(true);
    // The line reads 100 at the session the window opened on, as the legend says.
    expect(line.ratios()[2]).toBeCloseTo(100, 9);
    expect(line.ratios()[4]).toBeCloseTo(120.66, 1);
    expect(line.override({ anchor: 1 * DAY }).calc).toBe(true);
    expect(line.ratios()[1]).toBeCloseTo(100, 9);
    expect(line.override({ anchor: null }).calc).toBe(true);
    expect(line.ratios()[0]).toBe(100);
  });

  it('fills in when the index arrives after the line was made', () => {
    const line = mini(template(), stock, style({}));
    expect(line.ratios()).toEqual([null, null, null, null, null]);
    expect(line.override({ nifty: closes(100, 100, 100, 100, 100), niftyVersion: 1 }).calc).toBe(true);
    expect(line.ratios()[0]).toBe(100);
    expect(line.ratios()[4]).toBeCloseTo(146, 9);
  });

  it('forgets a session the index no longer has, which the library would otherwise keep', () => {
    const line = mini(template(), stock, style({ nifty: closes(100, 100, 100, 100, 100), niftyVersion: 1 }));
    line.override({ nifty: { [DAY]: null, [2 * DAY]: null }, niftyVersion: 2 });
    expect(line.ratios()).toEqual([100, null, null, expect.closeTo(133, 6), expect.closeTo(146, 6)]);
  });

  it('only redraws when the paint changes', () => {
    const line = mini(template(), stock, style({ nifty: closes(100, 100, 100, 100, 100), niftyVersion: 1 }));
    expect(line.override({ color: '#abcdef', width: 2 })).toEqual({ calc: false, draw: true });
  });
});

describe('versusNiftyShouldUpdate', () => {
  const base = { calcParams: [], figures: [{ key: 'ratio' }], calc: () => [] };

  it('calculates again for a new anchor or a new version of the index, and for what the library already checks', () => {
    const prev = { ...base, extendData: { anchor: 1, niftyVersion: 1 } };
    expect(versusNiftyShouldUpdate(prev, { ...prev, extendData: { anchor: 2, niftyVersion: 1 } }).calc).toBe(true);
    expect(versusNiftyShouldUpdate(prev, { ...prev, extendData: { anchor: 1, niftyVersion: 2 } }).calc).toBe(true);
    expect(versusNiftyShouldUpdate(prev, { ...prev, extendData: { anchor: null, niftyVersion: 1 } }).calc).toBe(true);
    expect(versusNiftyShouldUpdate(prev, { ...prev, calcParams: [5] }).calc).toBe(true);
    expect(versusNiftyShouldUpdate(prev, { ...prev, calc: () => [] }).calc).toBe(true);
    expect(versusNiftyShouldUpdate(prev, { ...prev, extendData: { anchor: 1, niftyVersion: 1, color: 'x' } })).toEqual({ calc: false, draw: true });
  });
});

describe('goldenCrossCalc', () => {
  const DAY = 86_400_000;
  const fromCloses = (closes: Array<number | null>) =>
    closes.map((c, i) =>
      c === null
        ? gap({ timestamp: i * DAY })
        : row({ timestamp: i * DAY, close: c, closeValue: c }),
    );

  it('computes fast and slow simple averages of existing closes and leaves a gap null', () => {
    const rows = fromCloses([10, 20, null, 30, 40]);
    const out = goldenCrossCalc(rows, 2, 3);
    expect(out.map((r) => r.fast)).toEqual([null, 15, null, 25, 35]);
    expect(out.map((r) => r.slow)).toEqual([null, null, null, 20, 30]);
  });

  it('marks golden and death crosses and tracks the latest cross up to each bar', () => {
    // fast=2, slow=3
    // closes: 10,10,10, 20,20, 5,5
    // i=2: f=10, s=10
    // i=3: f=15, s=13.33 -> above (was equal, no prior sign -> no cross)
    // wait: start below first!
    const rows = fromCloses([30, 20, 10, 10, 20, 30, 30, 10, 5]);
    const out = goldenCrossCalc(rows, 2, 3);
    const goldenIdx = out.findIndex((r) => r.cross === 1);
    const deathIdx = out.findIndex((r) => r.cross === -1);
    expect(goldenIdx).toBeGreaterThan(2);
    expect(deathIdx).toBeGreaterThan(goldenIdx);
    // Before golden cross: no last cross
    expect(out[goldenIdx - 1].lastCross).toBeNull();
    // From golden cross until before death cross: golden cross
    expect(out[goldenIdx].lastCross).toBe(1);
    expect(out[goldenIdx].lastCrossTimestamp).toBe(rows[goldenIdx].timestamp);
    expect(out[deathIdx - 1].lastCross).toBe(1);
    // From death cross on: death cross
    expect(out[deathIdx].lastCross).toBe(-1);
    expect(out[deathIdx].lastCrossTimestamp).toBe(rows[deathIdx].timestamp);
  });

  it('does not treat touching without crossing or jumping across a gap as a cross', () => {
    // Touching from below: below -> equal -> below
    // fast=2, slow=3: [30, 10, 10] -> f=10, s=16.67 (below); next=20 -> f=15, s=13.33 (wait); pick exact numbers:
    // [20, 10, 10] -> i=2: f=10, s=40/3=13.33 (below)
    // next 10 -> i=3: f=10, s=10 (equal!)
    // next 0 -> i=4: f=5, s=20/3=6.67 (below!)
    const touch = goldenCrossCalc(fromCloses([20, 10, 10, 10, 0]), 2, 3);
    expect(touch[2].fast!).toBeLessThan(touch[2].slow!);
    expect(touch[3].fast!).toBeCloseTo(touch[3].slow!, 9);
    expect(touch[4].fast!).toBeLessThan(touch[4].slow!);
    expect(touch.every((r) => r.cross === null)).toBe(true);

    // Gap between below and above: no cross because neighbours don't both have both averages.
    const acrossGap = goldenCrossCalc(fromCloses([20, 10, 10, null, 30]), 2, 3);
    expect(acrossGap[2].fast!).toBeLessThan(acrossGap[2].slow!);
    expect(acrossGap[3].fast).toBeNull();
    expect(acrossGap[4].fast!).toBeGreaterThan(acrossGap[4].slow!);
    expect(acrossGap.every((r) => r.cross === null)).toBe(true);
  });
});

describe('piotroskiCalc', () => {
  const ts = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
  const blankChecks = {
    profit: true,
    cash_flow: true,
    roa_up: true,
    cash_over_profit: true,
    debt_down: true,
    liquidity_up: true,
    no_new_shares: true,
    margin_up: false,
    turnover_up: false,
  };
  const years = [
    { period_end: '2024-03-31', known_from: '2024-05-20', known_from_estimated: false, score: 5, checks: blankChecks },
    { period_end: '2025-03-31', known_from: '2025-05-15', known_from_estimated: false, score: 7, checks: blankChecks },
  ];

  it('never shows a score before known_from and drops it over 18 months past period_end', () => {
    const dates = ['2024-05-19', '2024-05-20', '2025-05-14', '2025-05-15', '2026-09-30', '2026-10-01'];
    const rows = dates.map((d) => row({ timestamp: ts(d) }));
    const out = piotroskiCalc(rows, years);
    expect(out.map((r) => r.score)).toEqual([null, 5, 5, 7, 7, null]);
    expect(out[1].periodEnd).toBe(ts('2024-03-31'));
    expect(out[3].periodEnd).toBe(ts('2025-03-31'));
    expect(out[5].periodEnd).toBeNull();
  });

  it('does not fall back to an older year when the newest known year has score null', () => {
    const rows = [row({ timestamp: ts('2026-06-01') })];
    const out = piotroskiCalc(rows, [
      ...years,
      { period_end: '2026-03-31', known_from: '2026-05-20', known_from_estimated: false, score: null, checks: blankChecks },
    ]);
    expect(out[0].score).toBeNull();
  });
});

describe('magicFormulaCalc', () => {
  const ts = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
  const points = [
    { date: '2026-10-30', rank: 12, ranked: 48, earnings_yield_pct: 6.1, return_on_capital_pct: 34.0 },
    { date: '2026-12-31', rank: 1, ranked: 48, earnings_yield_pct: 9.2, return_on_capital_pct: 51.0 },
  ];

  it('computes (ranked - rank) / (ranked - 1) * 100 and expires points older than 45 days', () => {
    const dates = ['2026-10-29', '2026-10-30', '2026-12-14', '2026-12-15', '2026-12-31'];
    const rows = dates.map((d) => row({ timestamp: ts(d) }));
    const out = magicFormulaCalc(rows, points);
    expect(out[0].percentile).toBeNull();
    expect(out[1].percentile).toBeCloseTo(((48 - 12) / 47) * 100, 6);
    expect(out[1].rank).toBe(12);
    expect(out[1].ranked).toBe(48);
    expect(out[2].percentile).toBeCloseTo(((48 - 12) / 47) * 100, 6); // 45 days after 2026-10-30
    expect(out[3].percentile).toBeNull(); // 46 days after 2026-10-30
    expect(out[4].percentile).toBe(100);
  });

  it('returns null when ranked <= 1', () => {
    const out = magicFormulaCalc([row({ timestamp: ts('2026-12-31') })], [
      { date: '2026-12-31', rank: 1, ranked: 1, earnings_yield_pct: 5, return_on_capital_pct: 10 },
    ]);
    expect(out[0].percentile).toBeNull();
  });
});

describe('scoresShouldUpdate', () => {
  const base = { calcParams: [], figures: [{ key: 'score' }], calc: () => [] };

  it('recalculates when scoresVersion changes and only redraws on paint changes', () => {
    const prev = { ...base, extendData: { scoresVersion: 1, color: 'a', width: 1 } };
    expect(scoresShouldUpdate(prev, { ...prev, extendData: { scoresVersion: 2, color: 'a', width: 1 } })).toEqual({ calc: true, draw: true });
    expect(scoresShouldUpdate(prev, { ...prev, extendData: { scoresVersion: 1, color: 'b', width: 2 } })).toEqual({ calc: false, draw: true });
  });
});
