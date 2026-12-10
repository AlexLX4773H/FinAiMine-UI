// Indian-convention formatters. Pure module, no React.
// Every number formatter returns MISSING for null, undefined, NaN and +/-Infinity.
// Every negative figure uses U+2212, and a figure that rounds to zero shows no sign.

const MISSING = '\u2014';
const MINUS = '\u2212';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

const LAKH = 1e5;
const CRORE = 1e7;
const BIG_CRORE_DP0_FROM = 1000;

export type Direction = 'up' | 'down' | 'flat' | 'none';

const grouping = new Map<number, Intl.NumberFormat>();

function grouped(dp: number): Intl.NumberFormat {
  let f = grouping.get(dp);
  if (!f) {
    f = new Intl.NumberFormat('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp });
    grouping.set(dp, f);
  }
  return f;
}

function isMissing(v: number | null | undefined): v is null | undefined {
  return v == null || !Number.isFinite(v);
}

interface Shown {
  /** Absolute value, grouped and rounded to the requested dp. */
  text: string;
  /** True when the shown figure is not zero. */
  nonZero: boolean;
  negative: boolean;
}

function show(v: number, dp: number): Shown {
  const text = grouped(dp).format(Math.abs(v));
  const nonZero = /[1-9]/.test(text);
  return { text, nonZero, negative: v < 0 && nonZero };
}

function sign(s: Shown, plus: boolean): string {
  if (s.negative) return MINUS;
  return plus && s.nonZero ? '+' : '';
}

export function num(v: number | null | undefined, dp = 0): string {
  if (isMissing(v)) return MISSING;
  const s = show(v, dp);
  return `${sign(s, false)}${s.text}`;
}

export function inr(v: number | null | undefined, dp = 2): string {
  if (isMissing(v)) return MISSING;
  const s = show(v, dp);
  return `${sign(s, false)}₹${s.text}`;
}

/** Scaled figure with a suffix, e.g. `42.6 L`. Returns null when the lakh figure would round up to 100 L. */
function lakhOrCrore(abs: number): { text: string; suffix: 'Cr' | 'L' } | null {
  if (abs >= CRORE) {
    const cr = abs / CRORE;
    return { text: grouped(cr >= BIG_CRORE_DP0_FROM ? 0 : 2).format(cr), suffix: 'Cr' };
  }
  if (abs >= LAKH) {
    const lakh = grouped(1).format(abs / LAKH);
    // 99.96 L rounds to "100.0 L"; hand it to the crore branch instead.
    if (lakh === '100.0') return { text: grouped(2).format(abs / CRORE), suffix: 'Cr' };
    return { text: lakh, suffix: 'L' };
  }
  return null;
}

export function inrBig(v: number | null | undefined): string {
  if (isMissing(v)) return MISSING;
  const scaled = lakhOrCrore(Math.abs(v));
  if (!scaled) return inr(v);
  return `${v < 0 ? MINUS : ''}₹${scaled.text} ${scaled.suffix}`;
}

export function shares(v: number | null | undefined): string {
  if (isMissing(v)) return MISSING;
  const scaled = lakhOrCrore(Math.abs(v));
  if (!scaled) return num(v, 0);
  return `${v < 0 ? MINUS : ''}${scaled.text} ${scaled.suffix}`;
}

export function level(v: number | null | undefined): string {
  return num(v, 2);
}

export function navFmt(v: number | null | undefined): string {
  return inr(v, 4);
}

export function pct(v: number | null | undefined, dp = 2): string {
  if (isMissing(v)) return MISSING;
  const s = show(v, dp);
  return `${sign(s, true)}${s.text}%`;
}

export function pts(v: number | null | undefined, dp = 2): string {
  if (isMissing(v)) return MISSING;
  const s = show(v, dp);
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

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

const istParts = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

interface Civil {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
}

function civilFromDateOnly(s: string): Civil | null {
  const m = DATE_ONLY.exec(s);
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    return null;
  }
  return { year, month, day, hour: 0, minute: 0 };
}

function civilInIst(d: Date): Civil | null {
  if (Number.isNaN(d.getTime())) return null;
  const parts = istParts.formatToParts(d);
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour'), minute: get('minute') };
}

/** A "YYYY-MM-DD" string is a calendar date; anything else is an instant shown in IST. */
function toCivil(input: string | Date | null | undefined): Civil | null {
  if (input == null || input === '') return null;
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (DATE_ONLY.test(trimmed)) return civilFromDateOnly(trimmed);
    return civilInIst(new Date(trimmed));
  }
  return civilInIst(input);
}

function weekdayOf(c: Civil): string {
  return WEEKDAYS[new Date(Date.UTC(c.year, c.month - 1, c.day)).getUTCDay()];
}

function two(n: number): string {
  return String(n).padStart(2, '0');
}

export function sessionDate(input: string | Date | null | undefined): string {
  const c = toCivil(input);
  if (!c) return MISSING;
  return `${weekdayOf(c)} ${c.day} ${MONTHS[c.month - 1]} ${c.year}`;
}

export function shortDate(input: string | Date | null | undefined): string {
  const c = toCivil(input);
  if (!c) return MISSING;
  return `${c.day} ${MONTHS[c.month - 1]}`;
}

export function newsTime(input: string | Date | null | undefined): string {
  if (input == null || input === '') return MISSING;
  const d = typeof input === 'string' ? new Date(input.trim()) : input;
  const c = civilInIst(d);
  if (!c) return MISSING;
  return `${c.day} ${MONTHS[c.month - 1]}, ${two(c.hour)}:${two(c.minute)} IST`;
}
