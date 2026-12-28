import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  direction,
  inr,
  inrBig,
  istClock,
  level,
  navFmt,
  newsTime,
  num,
  pct,
  pts,
  sessionDate,
  shares,
  shortDate,
  dateSeenFrom,
  fullDate,
  istDay,
  istToday,
  longDate,
  newsClock,
  signed,
  weekdayDate,
} from './format';

const MINUS = '\u2212';
const MISSING = [null, undefined, NaN, Infinity, -Infinity] as const;

describe('missing numeric values', () => {
  it.each([
    ['inr', (v: number | null | undefined) => inr(v)],
    ['inrBig', (v: number | null | undefined) => inrBig(v)],
    ['shares', (v: number | null | undefined) => shares(v)],
    ['level', (v: number | null | undefined) => level(v)],
    ['navFmt', (v: number | null | undefined) => navFmt(v)],
    ['pct', (v: number | null | undefined) => pct(v)],
    ['pts', (v: number | null | undefined) => pts(v)],
    ['num', (v: number | null | undefined) => num(v, 2)],
  ])('%s gives an em dash for null, undefined, NaN and infinities', (_name, fn) => {
    for (const v of MISSING) expect(fn(v)).toBe('\u2014');
  });
});

describe('inr', () => {
  it('formats rupees with two decimals by default', () => {
    expect(inr(2941.1)).toBe('₹2,941.10');
  });
  it('uses lakh/crore grouping', () => {
    expect(inr(123456.78)).toBe('₹1,23,456.78');
    expect(inr(12345678.9)).toBe('₹1,23,45,678.90');
  });
  it('rounds half away from zero on the shortest decimal', () => {
    expect(inr(1.005)).toBe('₹1.01');
  });
  it('honours the dp argument', () => {
    expect(inr(2941.1, 0)).toBe('₹2,941');
    expect(inr(86.4312, 4)).toBe('₹86.4312');
  });
  it('puts the U+2212 minus before the rupee sign', () => {
    expect(inr(-2941.1)).toBe(`${MINUS}₹2,941.10`);
    expect(inr(-2941.1).includes('-')).toBe(false);
  });
  it('shows no sign when the shown figure is zero', () => {
    expect(inr(0)).toBe('₹0.00');
    expect(inr(-0.001)).toBe('₹0.00');
    expect(inr(-0)).toBe('₹0.00');
  });
});

describe('inrBig', () => {
  it('uses crore with 0 dp from 1000 Cr', () => {
    expect(inrBig(1.9845e13)).toBe('₹19,84,500 Cr');
    expect(inrBig(19845120000000)).toBe('₹19,84,512 Cr');
    expect(inrBig(1e10)).toBe('₹1,000 Cr');
  });
  it('uses crore with 2 dp below 1000 Cr', () => {
    expect(inrBig(426000000)).toBe('₹42.60 Cr');
    expect(inrBig(1e7)).toBe('₹1.00 Cr');
    expect(inrBig(9.99e9)).toBe('₹999.00 Cr');
  });
  it('uses lakh with 1 dp from 1e5', () => {
    expect(inrBig(4260000)).toBe('₹42.6 L');
    expect(inrBig(1e5)).toBe('₹1.0 L');
  });
  it('promotes to crore when lakh rounding would read 100.0 L', () => {
    expect(inrBig(9999999)).toBe('₹1.00 Cr');
    expect(inrBig(9995000)).toBe('₹1.00 Cr');
  });
  it('picks crore dp from the rounded figure at the 1000 Cr boundary', () => {
    expect(inrBig(9999950000)).toBe('₹1,000 Cr');
    expect(inrBig(9999999999)).toBe('₹1,000 Cr');
    expect(inrBig(9999940000)).toBe('₹999.99 Cr');
  });
  it('shows the lakh form when rounding below one lakh would reach 1,00,000', () => {
    expect(inrBig(99999.995)).toBe('₹1.0 L');
    expect(inrBig(99999.994)).toBe('₹99,999.99');
  });
  it('falls back to inr below 1 lakh', () => {
    expect(inrBig(99999.5)).toBe('₹99,999.50');
    expect(inrBig(2941.1)).toBe('₹2,941.10');
  });
  it('signs negatives with U+2212 before the rupee sign', () => {
    expect(inrBig(-426000000)).toBe(`${MINUS}₹42.60 Cr`);
    expect(inrBig(-4260000)).toBe(`${MINUS}₹42.6 L`);
  });
  it('signs a negative roll-over', () => {
    expect(inrBig(-9999999)).toBe(`${MINUS}₹1.00 Cr`);
    expect(inrBig(-99999.995)).toBe(`${MINUS}₹1.0 L`);
  });
});

describe('shares', () => {
  it('uses crore, lakh and plain grouping', () => {
    expect(shares(12400000)).toBe('1.24 Cr');
    expect(shares(3850000)).toBe('38.5 L');
    expect(shares(9800)).toBe('9,800');
  });
  it('promotes to crore when lakh rounding would read 100.0 L', () => {
    expect(shares(9999999)).toBe('1.00 Cr');
  });
  it('shows the lakh form when rounding below one lakh would reach 1,00,000', () => {
    expect(shares(99999.6)).toBe('1.0 L');
    expect(shares(99999.4)).toBe('99,999');
  });
  it('signs negatives with U+2212', () => {
    expect(shares(-12400000)).toBe(`${MINUS}1.24 Cr`);
    expect(shares(-3850000)).toBe(`${MINUS}38.5 L`);
    expect(shares(-9800)).toBe(`${MINUS}9,800`);
    expect(shares(-9999999)).toBe(`${MINUS}1.00 Cr`);
  });
});

describe('level and navFmt', () => {
  it('formats index levels with two decimals', () => {
    expect(level(24310.45)).toBe('24,310.45');
    expect(level(124310.4)).toBe('1,24,310.40');
  });
  it('formats NAV with four decimals', () => {
    expect(navFmt(86.4312)).toBe('₹86.4312');
  });
});

describe('num', () => {
  it('uses en-IN grouping', () => {
    expect(num(123456.78, 2)).toBe('1,23,456.78');
    expect(num(1234567, 0)).toBe('12,34,567');
    expect(num(5, 2)).toBe('5.00');
  });
  it('signs negatives with U+2212', () => {
    expect(num(-1234.5, 1)).toBe(`${MINUS}1,234.5`);
  });
  it('shows no sign for a negative that rounds to zero', () => {
    expect(num(-0.004, 2)).toBe('0.00');
  });
});

describe('pct', () => {
  it('signs positives with +', () => {
    expect(pct(1.24)).toBe('+1.24%');
  });
  it('signs negatives with U+2212', () => {
    expect(pct(-0.814)).toBe(`${MINUS}0.81%`);
    expect(pct(-0.814).includes('-')).toBe(false);
  });
  it('shows zero without a sign', () => {
    expect(pct(0)).toBe('0.00%');
  });
  it('takes its sign from the rounded figure', () => {
    expect(pct(-0.001)).toBe('0.00%');
    expect(pct(0.001)).toBe('0.00%');
    expect(pct(-0.004)).toBe('0.00%');
    expect(pct(0.005)).toBe('+0.01%');
    expect(pct(-0.006)).toBe(`${MINUS}0.01%`);
  });
  it('rounds half away from zero on the shortest decimal', () => {
    expect(pct(0.125)).toBe('+0.13%');
  });
  it('groups large values', () => {
    expect(pct(12345.678)).toBe('+12,345.68%');
  });
  it('honours dp', () => {
    expect(pct(1.236, 1)).toBe('+1.2%');
    expect(pct(-0.04, 1)).toBe('0.0%');
  });
  it('gives an em dash for null', () => {
    expect(pct(null)).toBe('\u2014');
  });
});

describe('pts', () => {
  it('formats signed points', () => {
    expect(pts(0.82)).toBe('+0.82 pts');
    expect(pts(-0.82)).toBe(`${MINUS}0.82 pts`);
  });
  it('shows zero without a sign', () => {
    expect(pts(0)).toBe('0.00 pts');
    expect(pts(-0.001)).toBe('0.00 pts');
  });
});

describe('direction', () => {
  it('classifies by sign', () => {
    expect(direction(1.5)).toBe('up');
    expect(direction(-1.5)).toBe('down');
    expect(direction(0)).toBe('flat');
  });
  it('decides on the value rounded to dp', () => {
    expect(direction(0.001)).toBe('flat');
    expect(direction(-0.001)).toBe('flat');
    expect(direction(0.005)).toBe('up');
    expect(direction(-0.006)).toBe('down');
    expect(direction(0.04, 1)).toBe('flat');
    expect(direction(0.06, 1)).toBe('up');
  });
  it('agrees with pct about what is shown', () => {
    for (const v of [0.001, -0.001, 0.005, -0.005, 1.005, 0, 2.5, -2.5]) {
      const shown = pct(v);
      const expected = shown.startsWith('+') ? 'up' : shown.startsWith(MINUS) ? 'down' : 'flat';
      expect(direction(v)).toBe(expected);
    }
  });
  it('gives none when missing', () => {
    for (const v of MISSING) expect(direction(v)).toBe('none');
  });
});

describe('sessionDate', () => {
  it('formats weekday, day, month and year with no commas', () => {
    expect(sessionDate('2026-12-09')).toBe('Wed 9 Dec 2026');
  });
  it('uses the fixed month table, not ICU', () => {
    expect(sessionDate('2026-09-03')).toBe('Thu 3 Sep 2026');
  });
  it('treats a date-only string as a calendar date', () => {
    expect(sessionDate('2026-01-01')).toBe('Thu 1 Jan 2026');
    expect(sessionDate('2026-12-31')).toBe('Thu 31 Dec 2026');
  });
  it('gives an em dash for missing or unparseable input', () => {
    expect(sessionDate(null)).toBe('\u2014');
    expect(sessionDate(undefined)).toBe('\u2014');
    expect(sessionDate('')).toBe('\u2014');
    expect(sessionDate('not a date')).toBe('\u2014');
    expect(sessionDate('2026-02-30')).toBe('\u2014');
    expect(sessionDate('12')).toBe('\u2014');
  });
  it('uses the date part of an ISO timestamp as written, with no zone shift', () => {
    expect(sessionDate('2026-12-09T18:35:00Z')).toBe('Wed 9 Dec 2026');
    expect(sessionDate('2026-12-09T23:30:00-05:00')).toBe('Wed 9 Dec 2026');
    expect(sessionDate('2026-12-10T00:05:00+05:30')).toBe('Thu 10 Dec 2026');
  });
  it('rejects anything that is not strict ISO', () => {
    for (const bad of ['12', '2026', '2026-12', '9 Dec 2026', 'Dec 9, 2026', '2026-12-09 ', ' 2026-12-09', '2026-12-09T18:42:00', '2026-12-09T18:42', '2026/12/09', '2026-13-01', '2026-12-09T25:00:00Z']) {
      expect(sessionDate(bad)).toBe('\u2014');
      expect(shortDate(bad)).toBe('\u2014');
    }
  });
});

describe('dateSeenFrom', () => {
  it('shows the year only when it is not the year it is read from', () => {
    expect(dateSeenFrom('2026-12-31', '2026-12-24')).toBe('31 Dec');
    expect(dateSeenFrom('2027-12-13', '2026-12-24')).toBe('13 Dec 2027');
    expect(dateSeenFrom('2027-12-13', undefined)).toBe('13 Dec 2027');
    expect(dateSeenFrom(null, '2026-12-24')).toBe(fullDate(null));
  });
});

describe('fullDate', () => {
  it('writes the day, the month and the year, without the weekday', () => {
    expect(fullDate('2026-12-09')).toBe('9 Dec 2026');
    expect(fullDate('2026-01-03')).toBe('3 Jan 2026');
  });

  it('is a dash for a missing or malformed date', () => {
    expect(fullDate(null)).toBe('\u2014');
    expect(fullDate('2026-13-40')).toBe('\u2014');
  });
});

describe('shortDate', () => {
  it('formats day and month', () => {
    expect(shortDate('2026-12-09')).toBe('9 Dec');
    expect(shortDate('2026-09-03')).toBe('3 Sep');
  });
  it('gives an em dash for missing or unparseable input', () => {
    expect(shortDate(null)).toBe('\u2014');
    expect(shortDate(undefined)).toBe('\u2014');
    expect(shortDate('nope')).toBe('\u2014');
    expect(shortDate('2026-12-09T18:35:00Z')).toBe('9 Dec');
  });
});

describe('date-only strings do not shift with the machine time zone', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  // Switching TZ at runtime only works in Vitest's default `forks` pool; the offset test below guards that.
  it.each(['Pacific/Kiritimati', 'Pacific/Pago_Pago', 'America/Los_Angeles', 'Asia/Kolkata', 'UTC'])(
    'holds under TZ=%s',
    (tz) => {
      vi.stubEnv('TZ', tz);
      expect(sessionDate('2026-01-01')).toBe('Thu 1 Jan 2026');
      expect(sessionDate('2026-12-09')).toBe('Wed 9 Dec 2026');
      expect(shortDate('2026-01-01')).toBe('1 Jan');
      expect(shortDate('2026-03-01')).toBe('1 Mar');
    },
  );

  it('the TZ switch really changes the local offset', () => {
    vi.stubEnv('TZ', 'Pacific/Kiritimati');
    const a = new Date(2026, 0, 1).getTimezoneOffset();
    vi.stubEnv('TZ', 'Pacific/Pago_Pago');
    const b = new Date(2026, 0, 1).getTimezoneOffset();
    expect(a).not.toBe(b);
  });
});

describe('newsTime', () => {
  it('keeps an IST offset as IST', () => {
    expect(newsTime('2026-12-09T18:42:00+05:30')).toBe('9 Dec, 18:42 IST');
  });
  it('converts UTC to IST', () => {
    expect(newsTime('2026-12-09T13:12:00Z')).toBe('9 Dec, 18:42 IST');
  });
  it('uses 24-hour time just after midnight IST', () => {
    expect(newsTime('2026-12-09T18:35:00Z')).toBe('10 Dec, 00:05 IST');
  });
  it('rolls the date at IST midnight', () => {
    expect(newsTime('2026-12-09T18:29:00Z')).toBe('9 Dec, 23:59 IST');
  });
  it('uses the fixed month table', () => {
    expect(newsTime('2026-09-03T05:00:00Z')).toBe('3 Sep, 10:30 IST');
  });
  it('accepts fractional seconds and minute-only times', () => {
    expect(newsTime('2026-12-09T13:12:00.123Z')).toBe('9 Dec, 18:42 IST');
    expect(newsTime('2026-12-09T13:12Z')).toBe('9 Dec, 18:42 IST');
  });
  it('needs an explicit offset or Z', () => {
    expect(newsTime('2026-12-09T18:42:00')).toBe('\u2014');
    expect(newsTime('2026-12-09T18:42')).toBe('\u2014');
  });
  it('rejects date-only and loose strings', () => {
    expect(newsTime('2026-12-09')).toBe('\u2014');
    expect(newsTime('12')).toBe('\u2014');
    expect(newsTime('Dec 9 2026 18:42 UTC')).toBe('\u2014');
    expect(newsTime('2026-12-09 18:42:00Z')).toBe('\u2014');
    expect(newsTime('2026-13-09T18:42:00Z')).toBe('\u2014');
  });
  it('gives an em dash for missing or unparseable input', () => {
    expect(newsTime(null)).toBe('\u2014');
    expect(newsTime(undefined)).toBe('\u2014');
    expect(newsTime('garbage')).toBe('\u2014');
  });
});

describe('weekdayDate', () => {
  it('formats weekday, day and month', () => {
    expect(weekdayDate('2026-12-09')).toBe('Wed 9 Dec');
    expect(weekdayDate('2026-12-05')).toBe('Sat 5 Dec');
  });
  it('gives an em dash for missing or unparseable input', () => {
    expect(weekdayDate(null)).toBe('\u2014');
    expect(weekdayDate('nope')).toBe('\u2014');
  });
});

describe('signed', () => {
  it('shows the sign of a plain figure, with a true minus', () => {
    expect(signed(12.5)).toBe('+12.50');
    expect(signed(-1234.5, 1)).toBe(`${MINUS}1,234.5`);
  });
  it('shows no sign when the figure rounds to zero', () => {
    expect(signed(0)).toBe('0.00');
    expect(signed(-0.004)).toBe('0.00');
  });
  it('gives an em dash for missing input', () => {
    for (const v of MISSING) expect(signed(v)).toBe('\u2014');
  });
});

describe('istClock', () => {
  it('formats an epoch in milliseconds as 24-hour HH:MM in India', () => {
    expect(istClock(Date.UTC(2026, 11, 9, 12, 32))).toBe('18:02');
  });
  it('uses 00, not 24, just after midnight in India', () => {
    expect(istClock(Date.UTC(2026, 11, 9, 18, 35))).toBe('00:05');
  });
  it('pads single digits', () => {
    expect(istClock(Date.UTC(2026, 11, 9, 3, 34))).toBe('09:04');
  });
  it('gives an em dash for missing input', () => {
    for (const v of MISSING) expect(istClock(v)).toBe('\u2014');
    expect(istClock(0)).toBe('\u2014');
  });
});

describe('istDay', () => {
  it('names the IST calendar day of an instant, whatever offset it is written in', () => {
    expect(istDay('2026-12-09T23:59:59+05:30')).toBe('2026-12-09');
    expect(istDay('2026-12-10T00:00:01+05:30')).toBe('2026-12-10');
    expect(istDay('2026-12-09T18:29:59Z')).toBe('2026-12-09');
    expect(istDay('2026-12-09T18:30:00Z')).toBe('2026-12-10');
    expect(istDay('2026-12-09T20:00:00-05:00')).toBe('2026-12-10');
  });
  it('is null for anything that is not a strict instant', () => {
    expect(istDay('2026-12-09T18:42:00')).toBeNull();
    expect(istDay('2026-12-09')).toBeNull();
    expect(istDay(null)).toBeNull();
    expect(istDay('soon')).toBeNull();
  });
});

describe('istToday', () => {
  it('is the IST date of the moment given, not the machine\'s', () => {
    expect(istToday(new Date('2026-12-09T18:29:59Z'))).toBe('2026-12-09');
    expect(istToday(new Date('2026-12-09T18:30:00Z'))).toBe('2026-12-10');
  });
});

describe('longDate', () => {
  it('spells the weekday and month out', () => {
    expect(longDate('2026-12-09')).toBe('Wednesday 9 December');
    expect(longDate('2026-12-10')).toBe('Thursday 10 December');
  });
  it('is a dash for a date that does not exist', () => {
    expect(longDate('2026-02-30')).toBe('\u2014');
    expect(longDate(null)).toBe('\u2014');
  });
});

describe('newsClock', () => {
  it('is the IST clock time alone', () => {
    expect(newsClock('2026-12-09T13:12:00Z')).toBe('18:42');
    expect(newsClock('2026-12-09T18:35:00Z')).toBe('00:05');
  });
  it('is a dash without an offset', () => {
    expect(newsClock('2026-12-09T18:42:00')).toBe('\u2014');
  });
});
