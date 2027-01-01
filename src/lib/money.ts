import { useMemo } from 'react';
import { type Country } from '../app/country/country';
import { useCountry } from '../app/country/CountryContext';
import {
  grouped,
  inr,
  inrBig,
  inrSigned,
  isMissing,
  level,
  MINUS,
  MISSING,
  num,
  pct,
  pts,
  shares,
  show,
  sign,
  signed,
} from './format';

const US_LOCALE = 'en-US';

const US_UNITS = [
  { divisor: 1e12, suffix: 'T' as const },
  { divisor: 1e9, suffix: 'B' as const },
  { divisor: 1e6, suffix: 'M' as const },
  { divisor: 1e3, suffix: 'K' as const },
];

function plainValue(formatted: string): number {
  return Number(formatted.replace(/,/g, ''));
}

export function usd(v: number | null | undefined, dp = 2): string {
  if (isMissing(v)) return MISSING;
  const s = show(v, dp, US_LOCALE);
  return `${sign(s, false)}$${s.text}`;
}

function usdSigned(v: number | null | undefined, dp = 2): string {
  if (isMissing(v)) return MISSING;
  const s = show(v, dp, US_LOCALE);
  return `${sign(s, true)}$${s.text}`;
}

/**
 * Formats a scaled value with US suffixes (M/B/T, plus K for shares).
 * Thresholds are judged on the rounded figure so nothing prints as `$1,000.0M` or `100.00M`.
 */
function scaleUs(abs: number, units: typeof US_UNITS): { text: string; suffix: 'K' | 'M' | 'B' | 'T' } | null {
  const smallest = units[units.length - 1];
  if (abs < smallest.divisor) return null;

  let idx = units.findIndex((u) => abs >= u.divisor);
  if (idx < 0) return null;

  while (idx >= 0) {
    const unit = units[idx];
    const scaled = abs / unit.divisor;
    const two = grouped(2, US_LOCALE).format(scaled);
    if (plainValue(two) < 100) {
      return { text: two, suffix: unit.suffix };
    }
    const one = grouped(1, US_LOCALE).format(scaled);
    if (plainValue(one) < 1000) {
      return { text: one, suffix: unit.suffix };
    }
    if (idx === 0) {
      // 1,000 T and above: no decimals.
      return { text: grouped(0, US_LOCALE).format(scaled), suffix: unit.suffix };
    }
    idx -= 1;
  }
  return null;
}

const US_MONEY_UNITS = US_UNITS.slice(0, 3); // T, B, M

function usdBig(v: number | null | undefined): string {
  if (isMissing(v)) return MISSING;
  const abs = Math.abs(v);
  // Check plain rounding rollover into $1.00M.
  if (abs < 1e6 && plainValue(grouped(2, US_LOCALE).format(abs)) < 1e6) {
    return usd(v, 2);
  }
  const scaled = scaleUs(Math.max(abs, 1e6), US_MONEY_UNITS);
  if (!scaled) return usd(v, 2);
  const nonZero = /[1-9]/.test(scaled.text);
  return `${v < 0 && nonZero ? MINUS : ''}$${scaled.text}${scaled.suffix}`;
}

function usShares(v: number | null | undefined): string {
  if (isMissing(v)) return MISSING;
  const abs = Math.abs(v);
  // Check plain rounding rollover into 1.00K.
  if (abs < 1e3 && plainValue(grouped(0, US_LOCALE).format(abs)) < 1e3) {
    return num(v, 0, 'en-US');
  }
  const scaled = scaleUs(Math.max(abs, 1e3), US_UNITS);
  if (!scaled) return num(v, 0, 'en-US');
  const nonZero = /[1-9]/.test(scaled.text);
  return `${v < 0 && nonZero ? MINUS : ''}${scaled.text}${scaled.suffix}`;
}

/** A plain figure as text. A helper outside a component takes one, so the caller decides whose digit grouping it uses. */
export type NumberText = (v: number | null | undefined, dp?: number) => string;

export interface MoneyFormatters {
  price: (v: number | null | undefined, dp?: number) => string;
  signed: (v: number | null | undefined, dp?: number) => string;
  big: (v: number | null | undefined) => string;
  shares: (v: number | null | undefined) => string;
  num: NumberText;
  signedNum: (v: number | null | undefined, dp?: number) => string;
  level: (v: number | null | undefined) => string;
  pct: (v: number | null | undefined, dp?: number) => string;
  pts: (v: number | null | undefined, dp?: number) => string;
}

const INDIA_MONEY: MoneyFormatters = {
  price: inr,
  signed: inrSigned,
  big: inrBig,
  shares,
  num: (v, dp = 0) => num(v, dp, 'en-IN'),
  signedNum: (v, dp = 2) => signed(v, dp, 'en-IN'),
  level: (v) => level(v, 'en-IN'),
  pct: (v, dp = 2) => pct(v, dp, 'en-IN'),
  pts: (v, dp = 2) => pts(v, dp, 'en-IN'),
};

const US_MONEY: MoneyFormatters = {
  price: usd,
  signed: usdSigned,
  big: usdBig,
  shares: usShares,
  num: (v, dp = 0) => num(v, dp, 'en-US'),
  signedNum: (v, dp = 2) => signed(v, dp, 'en-US'),
  level: (v) => level(v, 'en-US'),
  pct: (v, dp = 2) => pct(v, dp, 'en-US'),
  pts: (v, dp = 2) => pts(v, dp, 'en-US'),
};

/** Returns the currency and number formatters for a country. Pure, no global state. */
export function moneyFor(country: Country): MoneyFormatters {
  return country.currency === 'USD' ? US_MONEY : INDIA_MONEY;
}

/** Returns the currency and number formatters for the active route's country. */
export function useMoney(): MoneyFormatters {
  const country = useCountry();
  return useMemo(() => moneyFor(country), [country]);
}
