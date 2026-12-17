import { describe, expect, it } from 'vitest';
import {
  MAX_COMPARE,
  NIFTY_ID,
  alignToBars,
  assignColors,
  compareTarget,
  firstVisibleIndex,
  fundCompareId,
  pctChange,
  rebase,
  referenceIndex,
  sanitizeCompare,
} from './compare';

const PALETTE = ['#689BD8', '#C97B4E', '#B27CC8', '#3FB290'];
const SILVER = '#C0C0C0';

const pts = (...closes: (number | null)[]) =>
  closes.map((close, i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, close }));

describe('rebase', () => {
  it('rebase starts at 0', () => {
    const out = rebase(pts(200, 210, 190), '2026-12-01');
    expect(out.map((p) => p.pct)).toEqual([0, 5, -5]);
    expect(out.map((p) => p.date)).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
  });

  it('rebase skips leading nulls', () => {
    const out = rebase(pts(null, null, 50, 55), '2026-12-01');
    expect(out.map((p) => p.pct)).toEqual([null, null, 0, 10]);
  });

  it('rebase keeps gaps null', () => {
    const out = rebase(pts(100, null, 120), '2026-12-01');
    expect(out.map((p) => p.pct)).toEqual([0, null, 20]);
  });

  it('measures from the first close on or after the start date, and puts earlier dates on the same scale', () => {
    const out = rebase(pts(80, 100, 110), '2026-12-02');
    expect(out[0].pct).toBeCloseTo(-20, 10);
    expect(out[1].pct).toBe(0);
    expect(out[2].pct).toBeCloseTo(10, 10);
  });

  it('is all null when no close is on or after the start date, and never a flat 0', () => {
    expect(rebase(pts(100, 110), '2027-01-01').map((p) => p.pct)).toEqual([null, null]);
    expect(rebase([], '2026-12-01')).toEqual([]);
  });

  it('is null, not a number, from a base of 0', () => {
    expect(rebase(pts(0, 5), '2026-12-01').map((p) => p.pct)).toEqual([null, null]);
  });
});

describe('pctChange and referenceIndex', () => {
  it('gives null for anything missing', () => {
    expect(pctChange(null, 100)).toBeNull();
    expect(pctChange(100, null)).toBeNull();
    expect(pctChange(110, 100)).toBeCloseTo(10, 10);
  });

  it('finds the first index with a close, and -1 when none has', () => {
    const closes = [null, null, 7, 8];
    expect(referenceIndex((i) => closes[i] ?? null, 0, 3)).toBe(2);
    expect(referenceIndex((i) => closes[i] ?? null, 3, 3)).toBe(3);
    expect(referenceIndex((i) => closes[i] ?? null, 0, 1)).toBe(-1);
  });
});

describe('firstVisibleIndex', () => {
  it('skips the bars whose centre is left of the plot, and no more', () => {
    // Bars are 10px apart; bar 5 is centred at x = 5 - 12 + ... : x(i) = (i - 7) * 10 + 4.
    const x = (i: number) => (i - 7) * 10 + 4;
    expect(firstVisibleIndex(3, 40, x)).toBe(7);
  });

  it('keeps the first bar when it is already in view, and never goes past the last', () => {
    expect(firstVisibleIndex(0, 10, () => 3)).toBe(0);
    expect(firstVisibleIndex(2, 5, () => -50)).toBe(4);
  });

  it('keeps the library’s bar when it cannot tell where a bar is', () => {
    expect(firstVisibleIndex(4, 20, () => null)).toBe(4);
  });
});

describe('alignToBars', () => {
  it('matches a daily series to daily bars by date', () => {
    const dates = ['2026-12-01', '2026-12-02', '2026-12-03'];
    expect(alignToBars(dates, pts(10, 11, 12))).toEqual([10, 11, 12]);
  });

  it('leaves a bar with no point null, and carries nothing over', () => {
    const dates = ['2026-12-01', '2026-12-02', '2026-12-03'];
    expect(alignToBars(dates, [{ date: '2026-12-01', close: 10 }, { date: '2026-12-03', close: 12 }])).toEqual([10, null, 12]);
  });

  it('takes the last point of a weekly bar’s span, whatever day the series has', () => {
    const weeks = ['2026-12-04', '2026-12-11'];
    const nav = [
      { date: '2026-12-04', close: 1 },
      { date: '2026-12-05', close: 2 },
      { date: '2026-12-08', close: 3 },
      { date: '2026-12-11', close: 4 },
    ];
    expect(alignToBars(weeks, nav)).toEqual([1, 4]);
  });

  it('keeps a null last point of the span null instead of reaching back for an older one', () => {
    expect(alignToBars(['2026-12-02'], [{ date: '2026-12-01', close: 5 }, { date: '2026-12-02', close: null }])).toEqual([null]);
  });

  it('gives the points before the first bar to no bar', () => {
    expect(alignToBars(['2026-12-05', '2026-12-06'], [{ date: '2026-12-01', close: 5 }, { date: '2026-12-06', close: 6 }])).toEqual([null, 6]);
  });
});

describe('ids', () => {
  it('names what an id is', () => {
    expect(compareTarget('nifty50')).toEqual({ kind: 'nifty' });
    expect(compareTarget('TCS')).toEqual({ kind: 'stock', symbol: 'TCS' });
    expect(compareTarget(fundCompareId('120503'))).toEqual({ kind: 'fund', code: '120503' });
  });

  it('keeps at most four, drops repeats, blanks and the stock itself', () => {
    expect(sanitizeCompare(['tcs', 'TCS', ' ', 'INFY', 'RELIANCE'], 'reliance')).toEqual(['TCS', 'INFY']);
    expect(sanitizeCompare(['A', 'B', 'C', 'D', 'E'])).toEqual(['A', 'B', 'C', 'D']);
    expect(sanitizeCompare(['A', 'B', 'C', 'D', 'E']).length).toBe(MAX_COMPARE);
  });

  it('does not change the case of the Nifty or a fund code', () => {
    expect(sanitizeCompare([NIFTY_ID, 'fund:ABC'])).toEqual([NIFTY_ID, 'fund:ABC']);
  });
});

describe('assignColors', () => {
  it('gives the Nifty silver, and the rest the series palette in order', () => {
    const colors = assignColors(['TCS', NIFTY_ID, 'INFY'], new Map(), PALETTE, SILVER);
    expect(colors.get(NIFTY_ID)).toBe(SILVER);
    expect(colors.get('TCS')).toBe(PALETTE[0]);
    expect(colors.get('INFY')).toBe(PALETTE[1]);
  });

  it('never gives silver to anything but the Nifty', () => {
    const colors = assignColors(['A', 'B', 'C', 'D'], new Map(), PALETTE, SILVER);
    expect([...colors.values()]).toEqual(PALETTE);
  });

  it('keeps clear of the colours already on the price pane', () => {
    const colors = assignColors(['A', 'B'], new Map(), PALETTE, SILVER, [PALETTE[0], PALETTE[1]]);
    expect([...colors.values()]).toEqual([PALETTE[2], PALETTE[3]]);
    // Once every colour is taken it starts again at the least used, as the palette does.
    const crowded = assignColors(['A'], new Map(), PALETTE, SILVER, PALETTE);
    expect(PALETTE).toContain(crowded.get('A'));
  });

  it('keeps the colour of a series that stays when another is taken off', () => {
    const first = assignColors(['A', 'B', 'C'], new Map(), PALETTE, SILVER);
    const second = assignColors(['A', 'C'], first, PALETTE, SILVER);
    expect(second.get('C')).toBe(first.get('C'));
    const third = assignColors(['A', 'C', 'D'], second, PALETTE, SILVER);
    expect(third.get('D')).toBe(first.get('B'));
  });
});
