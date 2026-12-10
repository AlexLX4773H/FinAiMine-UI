import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  direction,
  inr,
  inrBig,
  level,
  navFmt,
  newsTime,
  num,
  pct,
  pts,
  sessionDate,
  shares,
  shortDate,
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
  });
  it('falls back to inr below 1 lakh', () => {
    expect(inrBig(99999.5)).toBe('₹99,999.50');
    expect(inrBig(2941.1)).toBe('₹2,941.10');
  });
  it('signs negatives with U+2212 before the rupee sign', () => {
    expect(inrBig(-426000000)).toBe(`${MINUS}₹42.60 Cr`);
    expect(inrBig(-4260000)).toBe(`${MINUS}₹42.6 L`);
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
  });
  it('shows an instant as its IST calendar day', () => {
    expect(sessionDate('2026-12-09T18:35:00Z')).toBe('Thu 10 Dec 2026');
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
  });
});

describe('date-only strings do not shift with the machine time zone', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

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
  it('gives an em dash for missing or unparseable input', () => {
    expect(newsTime(null)).toBe('\u2014');
    expect(newsTime(undefined)).toBe('\u2014');
    expect(newsTime('garbage')).toBe('\u2014');
  });
});
