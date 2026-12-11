import { describe, expect, it } from 'vitest';
import { isIsoDate, isStale, istDate, weekdaysBetween } from './freshness';

/** Noon UTC is the same calendar day in IST (17:30), so these are unambiguous dates. */
const day = (iso: string) => new Date(`${iso}T12:00:00Z`);

describe('istDate', () => {
  it('is the calendar date in India, not in UTC', () => {
    expect(istDate(new Date('2026-12-10T12:00:00Z'))).toBe('2026-12-10');
    // 19:00 UTC is 00:30 the next day in IST.
    expect(istDate(new Date('2026-12-10T19:00:00Z'))).toBe('2026-12-11');
    // 18:29 UTC is 23:59 in IST, still the same day.
    expect(istDate(new Date('2026-12-10T18:29:59Z'))).toBe('2026-12-10');
    expect(istDate(new Date('2026-12-10T18:30:00Z'))).toBe('2026-12-11');
  });

  it('rolls over a year end', () => {
    expect(istDate(new Date('2026-12-31T20:00:00Z'))).toBe('2027-01-01');
  });
});

describe('isIsoDate', () => {
  it('accepts a real calendar date and nothing else', () => {
    expect(isIsoDate('2026-12-09')).toBe(true);
    for (const bad of ['', '2026-02-30', '2026-13-01', '9 Dec', '2026-12-09T00:00:00Z', ' 2026-12-09', '2026-1-9']) {
      expect(isIsoDate(bad)).toBe(false);
    }
  });
});

describe('weekdaysBetween', () => {
  it('counts Mon to Fri dates strictly between the data date and today', () => {
    expect(weekdaysBetween('2026-12-09', day('2026-12-09'))).toBe(0); // same day
    expect(weekdaysBetween('2026-12-09', day('2026-12-10'))).toBe(0); // next day: nothing in between
    expect(weekdaysBetween('2026-12-09', day('2026-12-11'))).toBe(1); // Thursday
    expect(weekdaysBetween('2026-12-07', day('2026-12-11'))).toBe(3); // Tue, Wed, Thu
  });

  it('skips weekends', () => {
    // Friday data, Monday today: only Saturday and Sunday lie between.
    expect(weekdaysBetween('2026-12-11', day('2026-12-14'))).toBe(0);
    expect(weekdaysBetween('2026-12-11', day('2026-12-12'))).toBe(0);
    expect(weekdaysBetween('2026-12-11', day('2026-12-13'))).toBe(0);
    // Friday data, Tuesday today: Monday lies between.
    expect(weekdaysBetween('2026-12-11', day('2026-12-15'))).toBe(1);
  });

  it('is 0 when the data date is today or later', () => {
    expect(weekdaysBetween('2026-12-20', day('2026-12-10'))).toBe(0);
  });

  it('works out today in IST', () => {
    // 19:00 UTC on Thu 10 Dec is already Fri 11 Dec in India, so Thursday lies between.
    expect(weekdaysBetween('2026-12-09', new Date('2026-12-10T19:00:00Z'))).toBe(1);
    expect(weekdaysBetween('2026-12-09', new Date('2026-12-10T18:00:00Z'))).toBe(0);
  });

  it('refuses a date that is not YYYY-MM-DD instead of guessing', () => {
    expect(() => weekdaysBetween('soon', day('2026-12-10'))).toThrow(RangeError);
  });
});

describe('isStale', () => {
  it('is not stale the next morning', () => {
    // as of Wed 9 Dec, today Thu 10 Dec
    expect(isStale('2026-12-09', day('2026-12-10'))).toBe(false);
  });

  it('is stale once a whole trading day has passed with no data', () => {
    // as of Wed 9 Dec, today Fri 11 Dec
    expect(isStale('2026-12-09', day('2026-12-11'))).toBe(true);
  });

  it('does not count the weekend', () => {
    // as of Fri 11 Dec, today Mon 14 Dec
    expect(isStale('2026-12-11', day('2026-12-14'))).toBe(false);
  });

  it('uses the IST date, so late evening UTC can already be stale', () => {
    expect(isStale('2026-12-09', new Date('2026-12-10T19:00:00Z'))).toBe(true);
    expect(isStale('2026-12-09', new Date('2026-12-10T18:00:00Z'))).toBe(false);
  });
});
