// SAMPLE UNIVERSE. The stock names are real Nifty 50 constituents and the fund names are real scheme names,
// but every number built on them (prices, NAVs, returns, news, sentiment, model estimates) is synthetic
// and has nothing to do with the real market. Fund codes are placeholders, not AMFI scheme codes.
// The UI marks sample mode with the ribbon "SAMPLE DATA — not real prices".

export interface UniverseStock {
  symbol: string;
  name: string;
}

export interface UniverseFund {
  code: string;
  name: string;
}

export const SAMPLE_STOCKS: readonly UniverseStock[] = [
  { symbol: 'ADANIENT', name: 'Adani Enterprises' },
  { symbol: 'ADANIPORTS', name: 'Adani Ports and SEZ' },
  { symbol: 'APOLLOHOSP', name: 'Apollo Hospitals Enterprise' },
  { symbol: 'ASIANPAINT', name: 'Asian Paints' },
  { symbol: 'AXISBANK', name: 'Axis Bank' },
  { symbol: 'BAJAJ-AUTO', name: 'Bajaj Auto' },
  { symbol: 'BAJAJFINSV', name: 'Bajaj Finserv' },
  { symbol: 'BAJFINANCE', name: 'Bajaj Finance' },
  { symbol: 'BEL', name: 'Bharat Electronics' },
  { symbol: 'BHARTIARTL', name: 'Bharti Airtel' },
  { symbol: 'CIPLA', name: 'Cipla' },
  { symbol: 'COALINDIA', name: 'Coal India' },
  { symbol: 'DRREDDY', name: "Dr. Reddy's Laboratories" },
  { symbol: 'EICHERMOT', name: 'Eicher Motors' },
  { symbol: 'ETERNAL', name: 'Eternal' },
  { symbol: 'GRASIM', name: 'Grasim Industries' },
  { symbol: 'HCLTECH', name: 'HCL Technologies' },
  { symbol: 'HDFCBANK', name: 'HDFC Bank' },
  { symbol: 'HDFCLIFE', name: 'HDFC Life Insurance' },
  { symbol: 'HEROMOTOCO', name: 'Hero MotoCorp' },
  { symbol: 'HINDALCO', name: 'Hindalco Industries' },
  { symbol: 'HINDUNILVR', name: 'Hindustan Unilever' },
  { symbol: 'ICICIBANK', name: 'ICICI Bank' },
  { symbol: 'INDUSINDBK', name: 'IndusInd Bank' },
  { symbol: 'INFY', name: 'Infosys' },
  { symbol: 'ITC', name: 'ITC' },
  { symbol: 'JIOFIN', name: 'Jio Financial Services' },
  { symbol: 'JSWSTEEL', name: 'JSW Steel' },
  { symbol: 'KOTAKBANK', name: 'Kotak Mahindra Bank' },
  { symbol: 'LT', name: 'Larsen & Toubro' },
  { symbol: 'M&M', name: 'Mahindra & Mahindra' },
  { symbol: 'MARUTI', name: 'Maruti Suzuki India' },
  { symbol: 'NESTLEIND', name: 'Nestle India' },
  { symbol: 'NTPC', name: 'NTPC' },
  { symbol: 'ONGC', name: 'Oil and Natural Gas Corporation' },
  { symbol: 'POWERGRID', name: 'Power Grid Corporation of India' },
  { symbol: 'RELIANCE', name: 'Reliance Industries' },
  { symbol: 'SBILIFE', name: 'SBI Life Insurance' },
  { symbol: 'SBIN', name: 'State Bank of India' },
  { symbol: 'SHRIRAMFIN', name: 'Shriram Finance' },
  { symbol: 'SUNPHARMA', name: 'Sun Pharmaceutical Industries' },
  { symbol: 'TATACONSUM', name: 'Tata Consumer Products' },
  { symbol: 'TATAMOTORS', name: 'Tata Motors' },
  { symbol: 'TATASTEEL', name: 'Tata Steel' },
  { symbol: 'TCS', name: 'Tata Consultancy Services' },
  { symbol: 'TECHM', name: 'Tech Mahindra' },
  { symbol: 'TITAN', name: 'Titan Company' },
  { symbol: 'TRENT', name: 'Trent' },
  { symbol: 'ULTRACEMCO', name: 'UltraTech Cement' },
  { symbol: 'WIPRO', name: 'Wipro' },
];

export const SAMPLE_FUNDS: readonly UniverseFund[] = [
  { code: '900101', name: 'Axis Bluechip Fund - Direct Plan - Growth' },
  { code: '900102', name: 'HDFC Flexi Cap Fund - Direct Plan - Growth' },
  { code: '900103', name: 'ICICI Prudential Nifty 50 Index Fund - Direct Plan - Growth' },
  { code: '900104', name: 'Kotak Emerging Equity Fund - Direct Plan - Growth' },
  { code: '900105', name: 'Mirae Asset Large Cap Fund - Direct Plan - Growth' },
  { code: '900106', name: 'Motilal Oswal Midcap Fund - Direct Plan - Growth' },
  { code: '900107', name: 'Nippon India Small Cap Fund - Direct Plan - Growth' },
  // Exactly 70 characters, to exercise truncation in tables and cards.
  { code: '900108', name: 'Aditya Birla Sun Life Digital India Fund - Direct Plan - Growth Option' },
];

/** The deliberate edge cases. Tests and screens find them through these constants, never by index. */
export const SAMPLE_EDGE = {
  /** A stock with no delivery data at all: every delivery field is null. */
  noDelivery: 'JIOFIN',
  /** A stock whose latest session has a null close (and null prices and volume). */
  nullClose: 'SHRIRAMFIN',
  /** A Swiggy-like loss-making company with 0% promoters and negative earnings/profit. */
  lossMaking: 'ETERNAL',
  /** An ETF-like instrument with no shareholding or financial result filings. */
  noFilings: 'JIOFIN',
  /** A fund with under 3 years of NAV history: no 3-year or 5-year CAGR. */
  shortFund: '900106',
  /** The fund whose name is exactly 70 characters. */
  longNameFund: '900108',
  /** One news URL linked to two stocks (HDFCBANK and ICICIBANK). */
  sharedUrl: 'https://sample.finaimine.test/news/private-lenders-credit-growth-sector-note',
} as const;

export const SHARED_URL_SYMBOLS: readonly [string, string] = ['HDFCBANK', 'ICICIBANK'];

export const SAMPLE_NEWS_SOURCES: readonly string[] = [
  'Demo Business Desk',
  'Example Wire',
  'Placeholder Post',
  'Sample Markets Daily',
  'Test Ticker',
];
