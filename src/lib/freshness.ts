// How old the data is. Pure module, no React.
// "Today" is always the calendar date in India (IST), because that is the market the data describes.

import { DAY_MS } from './isoDate';

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

const DEFAULT_TIME_ZONE = 'Asia/Kolkata';

const dayFormatters = new Map<string, Intl.DateTimeFormat>();

function dayFormatter(timeZone: string): Intl.DateTimeFormat {
  let f = dayFormatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    dayFormatters.set(timeZone, f);
  }
  return f;
}

/** Midnight UTC of a "YYYY-MM-DD" calendar date, or null when it is not a real date. */
function dayStart(iso: string): number | null {
  const m = ISO_DATE.exec(iso);
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ms = Date.UTC(year, month - 1, day);
  const back = new Date(ms);
  const real = back.getUTCFullYear() === year && back.getUTCMonth() === month - 1 && back.getUTCDate() === day;
  return real ? ms : null;
}

export function isIsoDate(value: string): boolean {
  return dayStart(value) !== null;
}

/** Today's date in `timeZone` (defaults to India/IST) as "YYYY-MM-DD". */
export function istDate(today: Date, timeZone = DEFAULT_TIME_ZONE): string {
  const part = (type: Intl.DateTimeFormatPartTypes) => dayFormatter(timeZone).formatToParts(today).find((p) => p.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/** Mon to Fri dates strictly between `fromIso` and today's date in `timeZone` (defaults to IST). Throws a RangeError for a date that is not "YYYY-MM-DD". */
export function weekdaysBetween(fromIso: string, today: Date, timeZone = DEFAULT_TIME_ZONE): number {
  const from = dayStart(fromIso);
  if (from === null) throw new RangeError(`Not a YYYY-MM-DD date: ${fromIso}`);
  const to = dayStart(istDate(today, timeZone));
  if (to === null) throw new RangeError('Today is not a valid date');
  let count = 0;
  for (let ms = from + DAY_MS; ms < to; ms += DAY_MS) {
    const dow = new Date(ms).getUTCDay();
    if (dow !== 0 && dow !== 6) count += 1;
  }
  return count;
}

/**
 * True when a whole trading day has passed without data. Market holidays are not known here, so a holiday
 * counts as a trading day and the notice can show one day early.
 */
export function isStale(asOf: string, today: Date, timeZone = DEFAULT_TIME_ZONE): boolean {
  return weekdaysBetween(asOf, today, timeZone) >= 1;
}
