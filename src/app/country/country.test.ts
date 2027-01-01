import { describe, expect, it } from 'vitest';
import type { Me } from '../../data/contract';
import { canSeePredictions, canSeeUs, normaliseMe, resolveWorkspaceLinks } from '../../data/session';
import { normalisePrefs } from '../../lib/prefs/normalise';
import { DEFAULTS } from '../../lib/prefs/schema';
import { COUNTRIES, countryOf, isCountryId, pathFor, stripCountryPrefix, switchTarget } from './country';

describe('COUNTRIES profiles', () => {
  it('defines India and United States profiles with the required fields', () => {
    expect(COUNTRIES.in).toMatchObject({
      id: 'in',
      label: 'India',
      short: 'IN',
      currency: 'INR',
      timeZone: 'Asia/Kolkata',
      timeLabel: 'IST',
      indexName: 'Nifty 50',
      indexId: 'nifty50',
      exchange: 'NSE',
      hasFunds: true,
      hasPortfolio: true,
      hasDelivery: true,
    });
    expect(COUNTRIES.us).toMatchObject({
      id: 'us',
      label: 'United States',
      short: 'US',
      currency: 'USD',
      timeZone: 'America/New_York',
      timeLabel: 'ET',
      indexName: 'S&P 500',
      indexId: 'sp500',
      hasFunds: false,
      hasPortfolio: false,
      hasDelivery: false,
    });
  });

  it('recognises only valid country ids', () => {
    expect(isCountryId('in')).toBe(true);
    expect(isCountryId('us')).toBe(true);
    for (const bad of ['uk', 'IN', 'US', '', null, undefined, 1]) {
      expect(isCountryId(bad)).toBe(false);
    }
  });
});

describe('countryOf and stripCountryPrefix', () => {
  it('treats only /us and /us/... as US', () => {
    expect(countryOf('/us')).toBe('us');
    expect(countryOf('/us/')).toBe('us');
    expect(countryOf('/us/stocks')).toBe('us');
    expect(countryOf('/us/stocks/AAPL')).toBe('us');

    expect(countryOf('/')).toBe('in');
    expect(countryOf('/stocks/TCS')).toBe('in');
    expect(countryOf('/usage')).toBe('in');
    expect(countryOf('/useful')).toBe('in');
    expect(countryOf('/usa')).toBe('in');
  });

  it('strips /us prefix safely', () => {
    expect(stripCountryPrefix('/us')).toBe('/');
    expect(stripCountryPrefix('/us/')).toBe('/');
    expect(stripCountryPrefix('/us/stocks')).toBe('/stocks');
    expect(stripCountryPrefix('/us/stocks/AAPL')).toBe('/stocks/AAPL');
    expect(stripCountryPrefix('/stocks/TCS')).toBe('/stocks/TCS');
    expect(stripCountryPrefix('/usage')).toBe('/usage');
    expect(stripCountryPrefix('')).toBe('/');
  });
});

describe('pathFor', () => {
  it('builds country-prefixed paths without trailing slash on /us', () => {
    expect(pathFor('in', '/')).toBe('/');
    expect(pathFor('us', '/')).toBe('/us');
    expect(pathFor('us', '/us/')).toBe('/us');
    expect(pathFor('us', '/stocks')).toBe('/us/stocks');
    expect(pathFor('us', '/us/stocks')).toBe('/us/stocks');
    expect(pathFor('in', '/us/stocks')).toBe('/stocks');
    expect(pathFor('in', '/us')).toBe('/');
    expect(pathFor('us', '/stocks/')).toBe('/us/stocks/');
  });

  it('keeps query strings and hashes', () => {
    expect(pathFor('us', '/?range=1Y#top')).toBe('/us?range=1Y#top');
    expect(pathFor('us', '/news?symbols=AAPL')).toBe('/us/news?symbols=AAPL');
    expect(pathFor('in', '/us/news?symbols=TCS#feed')).toBe('/news?symbols=TCS#feed');
  });

  it('keeps /profile as a single shared address', () => {
    expect(pathFor('us', '/profile')).toBe('/profile');
    expect(pathFor('in', '/profile')).toBe('/profile');
    expect(pathFor('us', '/profile?tab=security')).toBe('/profile?tab=security');
  });
});

describe('switchTarget', () => {
  it('maps matching pages between countries and steps out of details, funds, portfolio and profile', () => {
    expect(switchTarget('/', 'us')).toBe('/us');
    expect(switchTarget('/us', 'in')).toBe('/');
    expect(switchTarget('/us/', 'in')).toBe('/');
    expect(switchTarget('/stocks/TCS', 'us')).toBe('/us/stocks');
    expect(switchTarget('/stocks/TCS/', 'us')).toBe('/us/stocks');
    expect(switchTarget('/stocks', 'us')).toBe('/us/stocks');
    expect(switchTarget('/us/stocks/AAPL', 'in')).toBe('/stocks');
    expect(switchTarget('/news', 'us')).toBe('/us/news');
    expect(switchTarget('/us/news/', 'in')).toBe('/news');
    expect(switchTarget('/predictions', 'us')).toBe('/us/predictions');
    expect(switchTarget('/tracking', 'us')).toBe('/us/tracking');
    expect(switchTarget('/watchlist', 'us')).toBe('/us/watchlist');
    expect(switchTarget('/assistant', 'us')).toBe('/us/assistant');
    expect(switchTarget('/assistant/abc', 'us')).toBe('/us/assistant');
    expect(switchTarget('/us/assistant/abc', 'in')).toBe('/assistant');
    expect(switchTarget('/funds', 'us')).toBe('/us');
    expect(switchTarget('/funds/calculator', 'us')).toBe('/us');
    expect(switchTarget('/funds/119551', 'us')).toBe('/us');
    expect(switchTarget('/portfolio', 'us')).toBe('/us');
    expect(switchTarget('/profile', 'us')).toBe('/us');
    expect(switchTarget('/profile', 'in')).toBe('/');
    expect(switchTarget('/us/funds', 'in')).toBe('/');
    expect(switchTarget('/unknown/page', 'us')).toBe('/us');
  });

  it('drops query strings and hashes when switching countries', () => {
    expect(switchTarget('/news?symbols=TCS#top', 'us')).toBe('/us/news');
    expect(switchTarget('/us/stocks?q=AAPL&f=up', 'in')).toBe('/stocks');
    expect(switchTarget('/funds/calculator?code=119551', 'us')).toBe('/us');
  });
});

describe('us_access session helpers', () => {
  it('copies us_access only when boolean true or false', () => {
    expect(normaliseMe({ username: 'a', role: 'writer', predictions: true, us_access: true }).us_access).toBe(true);
    expect(normaliseMe({ username: 'a', role: 'reader', predictions: true, us_access: false }).us_access).toBe(false);
    expect('us_access' in normaliseMe({ username: 'a', role: 'admin', predictions: true })).toBe(false);
    for (const bad of ['true', 'false', 1, 0, null, {}]) {
      const me = normaliseMe({ username: 'a', role: 'admin', predictions: true, us_access: bad });
      expect('us_access' in me).toBe(false);
      expect(canSeeUs(me)).toBe(false);
    }
  });

  it('canSeeUs is true only when us_access is true', () => {
    expect(canSeeUs(undefined)).toBe(false);
    expect(canSeeUs(null)).toBe(false);
    expect(canSeeUs({ username: 'a', role: 'admin', predictions: true } as Me)).toBe(false);
    expect(canSeeUs({ username: 'a', role: 'admin', predictions: true, us_access: false })).toBe(false);
    expect(canSeeUs({ username: 'a', role: 'reader_plus', predictions: true, us_access: false })).toBe(false);
    expect(canSeeUs({ username: 'a', role: 'reader_plus', predictions: true })).toBe(false);
    expect(canSeeUs({ username: 'a', role: 'reader', predictions: true, us_access: true })).toBe(true);
    expect(canSeeUs({ username: 'a', role: 'writer', predictions: true, us_access: true })).toBe(true);
  });

  it('treats reader_plus like reader for predictions and workspace links', () => {
    expect(normaliseMe({ username: 'a', role: 'reader_plus' }).predictions).toBe(true);
    expect(canSeePredictions({ username: 'a', role: 'reader_plus', predictions: true })).toBe(true);
    expect(canSeePredictions({ username: 'a', role: 'reader_plus', predictions: false })).toBe(false);
    expect(resolveWorkspaceLinks({ username: 'a', role: 'reader_plus', predictions: true }, '')).toEqual({
      homeUrl: '/workspace/',
      wikiOrigin: '',
    });
  });
});

describe('addresses typed in capitals', () => {
  it('reads /US like /us, because the router ignores case', () => {
    expect(countryOf('/US')).toBe('us');
    expect(countryOf('/Us/stocks/AAPL')).toBe('us');
    expect(countryOf('/USAGE')).toBe('in');
    expect(stripCountryPrefix('/US/stocks')).toBe('/stocks');
    expect(stripCountryPrefix('/US/')).toBe('/');
    expect(switchTarget('/US/stocks/AAPL', 'in')).toBe('/stocks');
    expect(pathFor('us', '/US/news?symbols=A')).toBe('/us/news?symbols=A');
  });
});

describe('normalisePrefs country field', () => {
  it('keeps valid country ids and drops invalid ones', () => {
    expect(normalisePrefs({ country: 'us' }).country).toBe('us');
    expect(normalisePrefs({ country: 'in' }).country).toBe('in');
    expect('country' in normalisePrefs(DEFAULTS.prefs)).toBe(false);
    expect('country' in normalisePrefs({ country: 'uk' })).toBe(false);
    expect('country' in normalisePrefs({ country: 42 })).toBe(false);
    expect('country' in normalisePrefs({ country: null })).toBe(false);
  });
});
