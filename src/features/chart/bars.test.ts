import { describe, expect, it } from 'vitest';
import { aggregate, alignNifty, historyMonths, sameBars, rangeAvailable, sliceRange, unavailableReason, type Bar } from './bars';

function bar(date: string, over: Partial<Bar> = {}): Bar {
  return {
    date,
    open: 100,
    high: 110,
    low: 90,
    close: 105,
    volume: 1000,
    delivery_pct: 50,
    delivery_spike: false,
    avg_sentiment: null,
    news_count: null,
    ...over,
  };
}

/** One bar per calendar day (weekends too), so a range test can count exactly. */
function daily(from: string, to: string): Bar[] {
  const out: Bar[] = [];
  const end = Date.parse(`${to}T00:00:00Z`);
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= end; t += 86_400_000) {
    out.push(bar(new Date(t).toISOString().slice(0, 10)));
  }
  return out;
}

describe('aggregate', () => {
  it('weekly aggregate OHLCV', () => {
    // Mon 7 Dec 2026 to Fri 11 Dec 2026.
    const week = [
      bar('2026-12-07', { open: 100, high: 104, low: 98, close: 103, volume: 10 }),
      bar('2026-12-08', { open: 103, high: 109, low: 101, close: 108, volume: 20 }),
      bar('2026-12-09', { open: 108, high: 108, low: 95, close: 96, volume: 30 }),
      bar('2026-12-10', { open: 96, high: 99, low: 94, close: 98, volume: 40 }),
      bar('2026-12-11', { open: 98, high: 102, low: 97, close: 101, volume: 50 }),
    ];
    const out = aggregate(week, 'W');
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ date: '2026-12-11', open: 100, high: 109, low: 94, close: 101, volume: 150 });
  });

  it('aggregate keeps nulls as nulls', () => {
    const week = [
      bar('2026-12-07', { open: null, high: null, low: null, close: null, volume: null, delivery_pct: null }),
      bar('2026-12-08', { open: null, high: null, low: null, close: null, volume: null, delivery_pct: null }),
    ];
    const [w] = aggregate(week, 'W');
    expect(w).toMatchObject({ open: null, high: null, low: null, close: null, volume: null, delivery_pct: null });
  });

  it('takes the last non-null close and the first non-null open of a week with holes', () => {
    const week = [
      bar('2026-12-07', { open: null, close: 103 }),
      bar('2026-12-08', { open: 103, close: 108 }),
      bar('2026-12-09', { open: 108, close: null }),
    ];
    const [w] = aggregate(week, 'W');
    expect(w.open).toBe(103);
    expect(w.close).toBe(108);
    expect(w.date).toBe('2026-12-09');
  });

  it('monthly spike if any day spiked', () => {
    const month = [
      bar('2026-11-02', { delivery_spike: false }),
      bar('2026-11-17', { delivery_spike: true }),
      bar('2026-11-30', { delivery_spike: false }),
      bar('2026-12-01', { delivery_spike: false }),
    ];
    const out = aggregate(month, 'M');
    expect(out.map((b) => [b.date, b.delivery_spike])).toEqual([
      ['2026-11-30', true],
      ['2026-12-01', false],
    ]);
  });

  it('averages delivery_pct over the days that have it', () => {
    const [w] = aggregate(
      [
        bar('2026-12-07', { delivery_pct: 40 }),
        bar('2026-12-08', { delivery_pct: null }),
        bar('2026-12-09', { delivery_pct: 60 }),
      ],
      'W',
    );
    expect(w.delivery_pct).toBe(50);
  });

  it('weeks run Monday to Sunday, so a Sunday belongs to the week that it ends', () => {
    const out = aggregate(
      [bar('2026-12-04'), bar('2026-12-06'), bar('2026-12-07'), bar('2026-12-13'), bar('2026-12-14')],
      'W',
    );
    // Fri 4 + Sun 6 are one week (Mon 30 Nov to Sun 6 Dec); Mon 7 + Sun 13 are the next; Mon 14 starts another.
    expect(out.map((b) => b.date)).toEqual(['2026-12-06', '2026-12-13', '2026-12-14']);
  });

  it('puts a week that crosses a month or a year end together, and a month on its own calendar', () => {
    const crossing = [bar('2026-12-30'), bar('2026-12-31'), bar('2027-01-01'), bar('2027-01-04')];
    expect(aggregate(crossing, 'W').map((b) => b.date)).toEqual(['2027-01-01', '2027-01-04']);
    expect(aggregate(crossing, 'M').map((b) => b.date)).toEqual(['2026-12-31', '2027-01-04']);
  });

  it('leaves daily bars as they are', () => {
    const days = [bar('2026-12-07'), bar('2026-12-08')];
    expect(aggregate(days, 'D')).toEqual(days);
  });

  it('returns nothing for nothing', () => {
    expect(aggregate([], 'W')).toEqual([]);
  });
});

describe('sliceRange', () => {
  const bars = daily('2025-01-01', '2026-12-09');

  it('sliceRange 6M uses calendar months from last bar', () => {
    const out = sliceRange(bars, '6M');
    expect(out[0].date).toBe('2026-06-09');
    expect(out[out.length - 1].date).toBe('2026-12-09');
  });

  it('clamps the day when the target month is shorter', () => {
    const march = daily('2025-01-01', '2026-03-31');
    expect(sliceRange(march, '1M')[0].date).toBe('2026-02-28');
  });

  it('YTD starts at first session of the year', () => {
    // 1 and 2 Jan are holidays in this history, so the first session of 2026 is Mon 5 Jan.
    const sessions = bars.filter((b) => !['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04'].includes(b.date));
    expect(sliceRange(sessions, 'YTD')[0].date).toBe('2026-01-05');
  });

  it('All is everything and an empty history is empty', () => {
    expect(sliceRange(bars, 'All')).toHaveLength(bars.length);
    expect(sliceRange([], '6M')).toEqual([]);
  });

  it('counts 6M back from 31 Aug to the last day of February', () => {
    expect(sliceRange(daily('2025-01-01', '2026-08-31'), '6M')[0].date).toBe('2026-02-28');
  });

  it('counts 1Y back from a leap day to 28 Feb of the year before', () => {
    expect(sliceRange(daily('2026-01-01', '2028-02-29'), '1Y')[0].date).toBe('2027-02-28');
  });

  it('1Y and 5Y count back whole years of months', () => {
    expect(sliceRange(bars, '1Y')[0].date).toBe('2025-12-09');
    expect(sliceRange(daily('2020-01-01', '2026-12-09'), '5Y')[0].date).toBe('2021-12-09');
  });
});

describe('rangeAvailable', () => {
  it('rangeAvailable false when history shorter', () => {
    const eightMonths = daily('2026-04-01', '2026-12-09');
    expect(rangeAvailable(eightMonths, '6M')).toBe(true);
    expect(rangeAvailable(eightMonths, '1Y')).toBe(false);
    expect(rangeAvailable(eightMonths, '3Y')).toBe(false);
    expect(rangeAvailable(eightMonths, 'All')).toBe(true);
  });

  it('YTD and All need only some history, and nothing is available without bars', () => {
    expect(rangeAvailable([bar('2026-12-09')], 'YTD')).toBe(true);
    expect(rangeAvailable([], 'All')).toBe(false);
    expect(rangeAvailable([], '1M')).toBe(false);
  });

  it('a week of slack lets a history that starts just after the boundary count', () => {
    // 6M back from 9 Dec is 9 Jun; history that starts on Thu 11 Jun (after a weekend and a holiday) still covers it.
    expect(rangeAvailable(daily('2026-06-11', '2026-12-09'), '6M')).toBe(true);
    expect(rangeAvailable(daily('2026-06-20', '2026-12-09'), '6M')).toBe(false);
  });
});

describe('the reason a range is unavailable', () => {
  it('counts whole months of history', () => {
    expect(historyMonths(daily('2025-10-09', '2026-12-09'))).toBe(14);
    expect(historyMonths(daily('2026-04-15', '2026-12-09'))).toBe(7);
  });

  it('says how many months there are', () => {
    expect(unavailableReason(daily('2025-10-09', '2026-12-09'))).toBe('Only 14 months of history');
  });

  it('uses the singular for one month and a plain sentence for less', () => {
    expect(unavailableReason(daily('2026-11-09', '2026-12-09'))).toBe('Only 1 month of history');
    expect(unavailableReason(daily('2026-12-01', '2026-12-09'))).toBe('Less than 1 month of history');
  });
});

describe('alignNifty', () => {
  it('puts the Nifty close on the bar with the same date, and null where the index has none', () => {
    const bars = [bar('2026-12-07'), bar('2026-12-08'), bar('2026-12-09')];
    const out = alignNifty(bars, [
      { date: '2026-12-07', close: 24_000 },
      { date: '2026-12-08', close: null },
      { date: '2026-12-10', close: 24_200 },
    ]);
    expect(out.map((b) => b.nifty)).toEqual([24_000, null, null]);
    // The input is left alone.
    expect(bars[0].nifty).toBeUndefined();
  });

  it('returns the same bars while the index has not loaded', () => {
    const bars = [bar('2026-12-07')];
    expect(alignNifty(bars, undefined)).toBe(bars);
  });

  it('takes the Nifty close of the last session in a week', () => {
    const week = alignNifty(
      [bar('2026-12-07'), bar('2026-12-08'), bar('2026-12-09')],
      [
        { date: '2026-12-07', close: 24_000 },
        { date: '2026-12-08', close: 24_100 },
        { date: '2026-12-09', close: null },
      ],
    );
    expect(aggregate(week, 'W')[0].nifty).toBeNull();
    expect(aggregate(week.slice(0, 2), 'W')[0].nifty).toBe(24_100);
  });
});

describe('sameBars', () => {
  it('is true for the same list and for a copy with the same figures', () => {
    const bars = [bar('2026-12-07'), bar('2026-12-08')];
    expect(sameBars(bars, bars)).toBe(true);
    expect(sameBars(bars, bars.map((b) => ({ ...b })))).toBe(true);
  });

  it('is false when the length, a date or any figure differs', () => {
    const bars = [bar('2026-12-07'), bar('2026-12-08')];
    expect(sameBars(bars, bars.slice(0, 1))).toBe(false);
    expect(sameBars(bars, [bars[0], bar('2026-12-09')])).toBe(false);
    expect(sameBars(bars, [bars[0], bar('2026-12-08', { close: 106 })])).toBe(false);
    expect(sameBars(bars, [bars[0], bar('2026-12-08', { nifty: 24_000 })])).toBe(false);
  });

  it('treats a missing nifty and a null one as the same', () => {
    expect(sameBars([bar('2026-12-07')], [bar('2026-12-07', { nifty: null })])).toBe(true);
  });
});
