// Indian-convention formatters. Pure module, no React.
// Every number formatter returns MISSING for null, undefined, NaN and +/-Infinity.
// Every negative figure uses U+2212, and a figure that rounds to zero shows no sign.

export const MISSING = '\u2014';
export const MINUS = '\u2212';

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const LONG_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const;
const LONG_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

const LAKH = 1e5;
const CRORE = 1e7;
const BIG_CRORE_DP0_FROM = 1000;

export type Direction = 'up' | 'down' | 'flat' | 'none';

const DEFAULT_LOCALE = 'en-IN';
const DEFAULT_TIME_ZONE = 'Asia/Kolkata';
const DEFAULT_TIME_LABEL = 'IST';

const grouping = new Map<string, Intl.NumberFormat>();

export function grouped(dp: number, locale = DEFAULT_LOCALE): Intl.NumberFormat {
  const key = `${locale}:${dp}`;
  let f = grouping.get(key);
  if (!f) {
    f = new Intl.NumberFormat(locale, { minimumFractionDigits: dp, maximumFractionDigits: dp });
    grouping.set(key, f);
  }
  return f;
}

export function isMissing(v: number | null | undefined): v is null | undefined {
  return v == null || !Number.isFinite(v);
}

interface Shown {
  /** Absolute value, grouped and rounded to the requested dp. */
  text: string;
  /** True when the shown figure is not zero. */
  nonZero: boolean;
  negative: boolean;
}

export function show(v: number, dp: number, locale = DEFAULT_LOCALE): Shown {
  const text = grouped(dp, locale).format(Math.abs(v));
  const nonZero = /[1-9]/.test(text);
  return { text, nonZero, negative: v < 0 && nonZero };
}

export function sign(s: Shown, plus: boolean): string {
  if (s.negative) return MINUS;
  return plus && s.nonZero ? '+' : '';
}

export function num(v: number | null | undefined, dp = 0, locale = DEFAULT_LOCALE): string {
  if (isMissing(v)) return MISSING;
  const s = show(v, dp, locale);
  return `${sign(s, false)}${s.text}`;
}

/** A plain figure with an explicit sign, for a change in the figure's own unit (a rupee move, a level move). */
export function signed(v: number | null | undefined, dp = 2, locale = DEFAULT_LOCALE): string {
  if (isMissing(v)) return MISSING;
  const s = show(v, dp, locale);
  return `${sign(s, true)}${s.text}`;
}

export function inr(v: number | null | undefined, dp = 2): string {
  if (isMissing(v)) return MISSING;
  const s = show(v, dp);
  return `${sign(s, false)}₹${s.text}`;
}

/** Rupees with an explicit sign, for a gain or a loss: `+₹1,240.00`. */
export function inrSigned(v: number | null | undefined, dp = 2): string {
  if (isMissing(v)) return MISSING;
  const s = show(v, dp);
  return `${sign(s, true)}₹${s.text}`;
}

function plainNumber(grouped: string): number {
  return Number(grouped.replace(/,/g, ''));
}

/** Crore text; 2 dp, or 0 dp once the rounded figure reaches 1000 Cr. */
function croreText(cr: number): string {
  const two = grouped(2).format(cr);
  return plainNumber(two) >= BIG_CRORE_DP0_FROM ? grouped(0).format(cr) : two;
}

interface Scaled {
  text: string;
  suffix: 'Cr' | 'L';
}

/**
 * Lakh/crore form of `abs`, or null when it is shown plain.
 * Every threshold is judged on the rounded figure, so nothing prints as a
 * boundary value in the wrong unit (`1,00,000`, `100.0 L`, `1,000.00 Cr`).
 * `plainDp` is the dp the plain form would use below one lakh.
 */
function lakhOrCrore(abs: number, plainDp: number): Scaled | null {
  if (abs >= CRORE) return { text: croreText(abs / CRORE), suffix: 'Cr' };
  if (abs < LAKH && plainNumber(grouped(plainDp).format(abs)) < LAKH) return null;
  const lakh = grouped(1).format(abs / LAKH);
  if (lakh === '100.0') return { text: croreText(abs / CRORE), suffix: 'Cr' };
  return { text: lakh, suffix: 'L' };
}

export function inrBig(v: number | null | undefined): string {
  if (isMissing(v)) return MISSING;
  const scaled = lakhOrCrore(Math.abs(v), 2);
  if (!scaled) return inr(v);
  return `${v < 0 ? MINUS : ''}₹${scaled.text} ${scaled.suffix}`;
}

export function shares(v: number | null | undefined): string {
  if (isMissing(v)) return MISSING;
  const scaled = lakhOrCrore(Math.abs(v), 0);
  if (!scaled) return num(v, 0);
  return `${v < 0 ? MINUS : ''}${scaled.text} ${scaled.suffix}`;
}

export function level(v: number | null | undefined, locale = DEFAULT_LOCALE): string {
  return num(v, 2, locale);
}

export function navFmt(v: number | null | undefined): string {
  return inr(v, 4);
}

export function pct(v: number | null | undefined, dp = 2, locale = DEFAULT_LOCALE): string {
  if (isMissing(v)) return MISSING;
  const s = show(v, dp, locale);
  return `${sign(s, true)}${s.text}%`;
}

export function pts(v: number | null | undefined, dp = 2, locale = DEFAULT_LOCALE): string {
  if (isMissing(v)) return MISSING;
  const s = show(v, dp, locale);
  return `${sign(s, true)}${s.text} pts`;
}

/** Direction of the figure as shown at `dp`, so it always agrees with `pct`. */
export function direction(v: number | null | undefined, dp = 2): Direction {
  if (isMissing(v)) return 'none';
  const s = show(v, dp);
  if (!s.nonZero) return 'flat';
  return v < 0 ? 'down' : 'up';
}

// ---- Dates -----------------------------------------------------------------

// The contract: dates are "YYYY-MM-DD"; timestamps are ISO 8601 with "Z" or a +hh:mm offset.
// Anything else is rejected rather than guessed at.
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_INSTANT = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

const zoneFormatters = new Map<string, Intl.DateTimeFormat>();

function partsForZone(timeZone: string): Intl.DateTimeFormat {
  let f = zoneFormatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-IN', {
      timeZone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    zoneFormatters.set(timeZone, f);
  }
  return f;
}

interface Civil {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
}

function civilFromParts(year: number, month: number, day: number): Civil | null {
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    return null;
  }
  return { year, month, day, hour: 0, minute: 0 };
}

function civilInZone(d: Date, timeZone = DEFAULT_TIME_ZONE): Civil {
  const parts = partsForZone(timeZone).formatToParts(d);
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour'), minute: get('minute') };
}

/** A calendar date: "YYYY-MM-DD", or the date part as written in a strict ISO timestamp. */
function toCalendarDate(input: string | null | undefined): Civil | null {
  if (input == null) return null;
  const m = DATE_ONLY.exec(input) ?? (Number.isNaN(Date.parse(input)) ? null : ISO_INSTANT.exec(input));
  if (!m) return null;
  return civilFromParts(Number(m[1]), Number(m[2]), Number(m[3]));
}

function toZoneCivil(input: string | null | undefined, timeZone = DEFAULT_TIME_ZONE): Civil | null {
  if (input == null || !ISO_INSTANT.test(input)) return null;
  const d = new Date(input);
  return Number.isNaN(d.getTime()) ? null : civilInZone(d, timeZone);
}

function weekdayOf(c: Civil): string {
  return WEEKDAYS[new Date(Date.UTC(c.year, c.month - 1, c.day)).getUTCDay()];
}

function two(n: number): string {
  return String(n).padStart(2, '0');
}

export function sessionDate(input: string | null | undefined): string {
  const c = toCalendarDate(input);
  if (!c) return MISSING;
  return `${weekdayOf(c)} ${c.day} ${MONTHS[c.month - 1]} ${c.year}`;
}

export function shortDate(input: string | null | undefined): string {
  const c = toCalendarDate(input);
  if (!c) return MISSING;
  return `${c.day} ${MONTHS[c.month - 1]}`;
}

/** `9 Dec 2026`: a date with its year and no weekday. */
export function fullDate(input: string | null | undefined): string {
  const c = toCalendarDate(input);
  if (!c) return MISSING;
  return `${c.day} ${MONTHS[c.month - 1]} ${c.year}`;
}

/** `9 Dec`, or `9 Dec 2027` when the year isn't the one of `from`, the date it is read against. */
export function dateSeenFrom(input: string | null | undefined, from: string | null | undefined): string {
  return toCalendarDate(input)?.year === toCalendarDate(from)?.year ? shortDate(input) : fullDate(input);
}

/** `Wed 9 Dec`: a session date without the year, for the top bar. */
export function weekdayDate(input: string | null | undefined): string {
  const c = toCalendarDate(input);
  if (!c) return MISSING;
  return `${weekdayOf(c)} ${c.day} ${MONTHS[c.month - 1]}`;
}

/** 24-hour timestamp in the given time zone (defaults to IST). Needs a strict ISO timestamp with "Z" or an explicit offset. */
export function newsTime(
  input: string | null | undefined,
  timeZone = DEFAULT_TIME_ZONE,
  timeLabel = DEFAULT_TIME_LABEL,
): string {
  const c = toZoneCivil(input, timeZone);
  if (!c) return MISSING;
  return `${c.day} ${MONTHS[c.month - 1]}, ${two(c.hour)}:${two(c.minute)} ${timeLabel}`;
}

/** 24-hour `HH:MM` in the given time zone (defaults to IST). Needs a strict ISO timestamp with "Z" or an explicit offset. */
export function newsClock(input: string | null | undefined, timeZone = DEFAULT_TIME_ZONE): string {
  const c = toZoneCivil(input, timeZone);
  if (!c) return MISSING;
  return `${two(c.hour)}:${two(c.minute)}`;
}

function dayKey(c: Civil): string {
  return `${String(c.year).padStart(4, '0')}-${two(c.month)}-${two(c.day)}`;
}

/** The calendar day (`YYYY-MM-DD`) a strict ISO timestamp falls on in `timeZone` (defaults to IST). */
export function istDay(input: string | null | undefined, timeZone = DEFAULT_TIME_ZONE): string | null {
  const c = toZoneCivil(input, timeZone);
  return c ? dayKey(c) : null;
}

/** The calendar day (`YYYY-MM-DD`) of a moment in `timeZone` (defaults to IST), today's unless one is given. */
export function istToday(now: Date = new Date(), timeZone = DEFAULT_TIME_ZONE): string {
  return dayKey(civilInZone(now, timeZone));
}

/** `Wednesday 9 December`: a calendar date spelt out, for the heading over a day of news. */
export function longDate(input: string | null | undefined): string {
  const c = toCalendarDate(input);
  if (!c) return MISSING;
  return `${LONG_WEEKDAYS[new Date(Date.UTC(c.year, c.month - 1, c.day)).getUTCDay()]} ${c.day} ${LONG_MONTHS[c.month - 1]}`;
}

/** 24-hour `HH:MM` in `timeZone` (defaults to IST), from an epoch in milliseconds. Zero is "never", as react-query's `dataUpdatedAt` uses it. */
export function istClock(epochMs: number | null | undefined, timeZone = DEFAULT_TIME_ZONE): string {
  if (isMissing(epochMs) || epochMs <= 0) return MISSING;
  const d = new Date(epochMs);
  if (Number.isNaN(d.getTime())) return MISSING;
  const c = civilInZone(d, timeZone);
  return `${two(c.hour)}:${two(c.minute)}`;
}
