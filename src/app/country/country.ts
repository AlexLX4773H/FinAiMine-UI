export type CountryId = 'in' | 'us';

export interface Country {
  id: CountryId;
  label: string;
  short: string;
  currency: 'INR' | 'USD';
  timeZone: string;
  timeLabel: 'IST' | 'ET';
  indexName: string;
  indexShort: string;
  indexId: 'nifty50' | 'sp500';
  exchange: string;
  hasFunds: boolean;
  hasPortfolio: boolean;
  hasDelivery: boolean;
}

export const COUNTRIES: Record<CountryId, Country> = {
  in: {
    id: 'in',
    label: 'India',
    short: 'IN',
    currency: 'INR',
    timeZone: 'Asia/Kolkata',
    timeLabel: 'IST',
    indexName: 'Nifty 50',
    indexShort: 'Nifty 50',
    indexId: 'nifty50',
    exchange: 'NSE',
    hasFunds: true,
    hasPortfolio: true,
    hasDelivery: true,
  },
  us: {
    id: 'us',
    label: 'United States',
    short: 'US',
    currency: 'USD',
    timeZone: 'America/New_York',
    timeLabel: 'ET',
    indexName: 'S&P 500',
    indexShort: 'S&P 500',
    indexId: 'sp500',
    exchange: 'NYSE / Nasdaq',
    hasFunds: false,
    hasPortfolio: false,
    hasDelivery: false,
  },
};

export const COUNTRY_IDS: readonly CountryId[] = ['in', 'us'];

/** Tracks whether the initial landing-page country redirect check has run in this browser tab session. */
export const COUNTRY_VISIT_KEY = 'finaimine:country-visited';

export function isCountryId(value: unknown): value is CountryId {
  return value === 'in' || value === 'us';
}

/** Only `/us` or `/us/...` belongs to the United States; paths such as `/usage` or `/useful` stay India. */
export function countryOf(pathname: string): CountryId {
  return pathname === '/us' || pathname.startsWith('/us/') ? 'us' : 'in';
}

/** Removes a leading `/us` segment, returning `/` for `/us` or `/us/`. */
export function stripCountryPrefix(pathname: string): string {
  if (pathname === '/us' || pathname === '/us/') return '/';
  if (pathname.startsWith('/us/')) return pathname.slice(3);
  return pathname === '' ? '/' : pathname;
}

function splitPath(raw: string): { pathname: string; suffix: string } {
  const qIndex = raw.indexOf('?');
  const hIndex = raw.indexOf('#');
  const cut = qIndex === -1 ? hIndex : hIndex === -1 ? qIndex : Math.min(qIndex, hIndex);
  if (cut === -1) return { pathname: raw, suffix: '' };
  return { pathname: raw.slice(0, cut), suffix: raw.slice(cut) };
}

/**
 * Formats an app path for a given country, keeping query strings and hashes.
 * `/profile` is shared across both countries and never prefixed with `/us`.
 */
export function pathFor(country: CountryId, path: string): string {
  const { pathname, suffix } = splitPath(path);
  const withSlash = pathname.startsWith('/') ? pathname : `/${pathname}`;
  const base = stripCountryPrefix(withSlash);
  const trimmed = base.length > 1 ? base.replace(/\/+$/, '') : base;
  if (trimmed === '/profile') {
    return `${base}${suffix}`;
  }
  if (country === 'in') {
    return `${base}${suffix}`;
  }
  return base === '/' ? `/us${suffix}` : `/us${base}${suffix}`;
}

/**
 * Where switching countries from `pathname` lands. Query strings and hashes are dropped
 * because filters, symbols and chats of one country do not apply to the other.
 */
export function switchTarget(pathname: string, to: CountryId): string {
  const { pathname: rawPath } = splitPath(pathname);
  const withSlash = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
  const base = stripCountryPrefix(withSlash);
  const path = base.length > 1 ? base.replace(/\/+$/, '') : base;

  if (path === '/') return pathFor(to, '/');
  if (path === '/stocks' || path.startsWith('/stocks/')) return pathFor(to, '/stocks');
  if (path === '/news') return pathFor(to, '/news');
  if (path === '/predictions') return pathFor(to, '/predictions');
  if (path === '/tracking') return pathFor(to, '/tracking');
  if (path === '/watchlist') return pathFor(to, '/watchlist');
  if (path === '/assistant' || path.startsWith('/assistant/')) return pathFor(to, '/assistant');

  // Funds, Funds Calculator, Portfolio, Profile and unknown paths land on the target country's Markets page.
  return pathFor(to, '/');
}
