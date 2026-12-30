// SAMPLE US UNIVERSE. Real S&P 500 constituents across multiple sectors.
// Every figure built on them (prices, returns, news, sentiment, filings, model estimates) is synthetic.

export interface UsUniverseStock {
  symbol: string;
  name: string;
  exchange: 'NASDAQ' | 'NYSE';
  sector: string;
  industry: string;
  sectorPe: number;
  basePrice: number;
  sharesOutstanding: number;
  /** When true, synthetic large-sample stock omits market cap and/or extra figures to test missing states. */
  synthetic?: boolean;
  missingMarketCap?: boolean;
  missingPe?: boolean;
  missingTech?: boolean;
}

export const SAMPLE_US_STOCKS: readonly UsUniverseStock[] = [
  { symbol: 'AAPL', name: 'Apple Inc.', exchange: 'NASDAQ', sector: 'Information Technology', industry: 'Consumer Electronics', sectorPe: 31.2, basePrice: 235, sharesOutstanding: 15.1e9 },
  { symbol: 'MSFT', name: 'Microsoft Corporation', exchange: 'NASDAQ', sector: 'Information Technology', industry: 'Software', sectorPe: 31.2, basePrice: 430, sharesOutstanding: 7.43e9 },
  { symbol: 'NVDA', name: 'NVIDIA Corporation', exchange: 'NASDAQ', sector: 'Information Technology', industry: 'Semiconductors', sectorPe: 31.2, basePrice: 138, sharesOutstanding: 24.5e9 },
  { symbol: 'GOOGL', name: 'Alphabet Inc.', exchange: 'NASDAQ', sector: 'Communication Services', industry: 'Interactive Media', sectorPe: 21.8, basePrice: 185, sharesOutstanding: 12.3e9 },
  { symbol: 'META', name: 'Meta Platforms Inc.', exchange: 'NASDAQ', sector: 'Communication Services', industry: 'Interactive Media', sectorPe: 21.8, basePrice: 605, sharesOutstanding: 2.53e9 },
  { symbol: 'AMZN', name: 'Amazon.com Inc.', exchange: 'NASDAQ', sector: 'Consumer Discretionary', industry: 'Internet Retail', sectorPe: 27.4, basePrice: 222, sharesOutstanding: 10.5e9 },
  { symbol: 'TSLA', name: 'Tesla Inc.', exchange: 'NASDAQ', sector: 'Consumer Discretionary', industry: 'Auto Manufacturers', sectorPe: 27.4, basePrice: 365, sharesOutstanding: 3.2e9 },
  { symbol: 'BRK-B', name: 'Berkshire Hathaway Inc.', exchange: 'NYSE', sector: 'Financials', industry: 'Multi-Sector Holdings', sectorPe: 16.5, basePrice: 465, sharesOutstanding: 2.15e9 },
  { symbol: 'JPM', name: 'JPMorgan Chase & Co.', exchange: 'NYSE', sector: 'Financials', industry: 'Diversified Banks', sectorPe: 16.5, basePrice: 242, sharesOutstanding: 2.82e9 },
  { symbol: 'V', name: 'Visa Inc.', exchange: 'NYSE', sector: 'Financials', industry: 'Payment Processing', sectorPe: 16.5, basePrice: 312, sharesOutstanding: 2.0e9 },
  { symbol: 'LLY', name: 'Eli Lilly and Company', exchange: 'NYSE', sector: 'Health Care', industry: 'Pharmaceuticals', sectorPe: 23.1, basePrice: 810, sharesOutstanding: 0.95e9 },
  { symbol: 'UNH', name: 'UnitedHealth Group Inc.', exchange: 'NYSE', sector: 'Health Care', industry: 'Managed Health Care', sectorPe: 23.1, basePrice: 540, sharesOutstanding: 0.92e9 },
  { symbol: 'JNJ', name: 'Johnson & Johnson', exchange: 'NYSE', sector: 'Health Care', industry: 'Pharmaceuticals', sectorPe: 23.1, basePrice: 152, sharesOutstanding: 2.41e9 },
  { symbol: 'XOM', name: 'Exxon Mobil Corporation', exchange: 'NYSE', sector: 'Energy', industry: 'Integrated Oil & Gas', sectorPe: 13.8, basePrice: 114, sharesOutstanding: 4.38e9 },
  { symbol: 'CVX', name: 'Chevron Corporation', exchange: 'NYSE', sector: 'Energy', industry: 'Integrated Oil & Gas', sectorPe: 13.8, basePrice: 155, sharesOutstanding: 1.81e9 },
  { symbol: 'PG', name: 'Procter & Gamble Co.', exchange: 'NYSE', sector: 'Consumer Staples', industry: 'Household Products', sectorPe: 22.9, basePrice: 171, sharesOutstanding: 2.36e9 },
  { symbol: 'KO', name: 'The Coca-Cola Company', exchange: 'NYSE', sector: 'Consumer Staples', industry: 'Beverages', sectorPe: 22.9, basePrice: 64, sharesOutstanding: 4.31e9 },
  { symbol: 'CAT', name: 'Caterpillar Inc.', exchange: 'NYSE', sector: 'Industrials', industry: 'Heavy Machinery', sectorPe: 20.4, basePrice: 388, sharesOutstanding: 0.48e9 },
  { symbol: 'GE', name: 'GE Aerospace', exchange: 'NYSE', sector: 'Industrials', industry: 'Aerospace & Defense', sectorPe: 20.4, basePrice: 179, sharesOutstanding: 1.08e9 },
  { symbol: 'NEE', name: 'NextEra Energy Inc.', exchange: 'NYSE', sector: 'Utilities', industry: 'Electric Utilities', sectorPe: 18.6, basePrice: 74, sharesOutstanding: 2.05e9 },
];

export const EXTRA_SAMPLE_US_CANDIDATES = [
  { symbol: 'AMD', name: 'Advanced Micro Devices Inc.', exchange: 'NASDAQ', type: 'EQUITY' },
  { symbol: 'NFLX', name: 'Netflix Inc.', exchange: 'NASDAQ', type: 'EQUITY' },
  { symbol: 'ORCL', name: 'Oracle Corporation', exchange: 'NYSE', type: 'EQUITY' },
  { symbol: 'DIS', name: 'The Walt Disney Company', exchange: 'NYSE', type: 'EQUITY' },
] as const;

export const SAMPLE_US_NEWS_SOURCES: readonly string[] = [
  'Demo Street Wire',
  'Example Business Desk',
  'Placeholder Financial Post',
  'Sample Market Watch',
  'Test Ticker US',
];

const SYNTH_PREFIXES = [
  'Alder',
  'Ashford',
  'Bayview',
  'Birchwood',
  'Bluewater',
  'Bridgeport',
  'Caldwell',
  'Cedarhurst',
  'Clearwater',
  'Copperfield',
  'Crestline',
  'Cumberland',
  'Deerfield',
  'Eastgate',
  'Elmhurst',
  'Fairview',
  'Fieldstone',
  'Granite',
  'Greenbrier',
  'Harborview',
  'Hawthorne',
  'Highland',
  'Ironwood',
  'Kensington',
  'Lakewood',
  'Linden',
  'Maplewood',
  'Meadowbrook',
  'Meridian',
  'Millbrook',
  'Northbridge',
  'Oakridge',
  'Overlook',
  'Peak Valley',
  'Pinecrest',
  'Redwood',
  'Ridgeway',
  'Riverbend',
  'Stonehaven',
  'Westbrook',
] as const;

const SYNTH_FORMS = [
  'Co',
  'Corp.',
  'Group',
  'Bancorp',
  'Holdings Inc.',
  'Energy Partners',
  'Logistics Systems',
  'Precision Components Group',
  'Regional Financial Corporation',
  'Industrial Materials & Supply Holdings Inc.',
] as const;

const SYNTH_SECTORS = [
  { sector: 'Information Technology', industry: 'Software', sectorPe: 31.2 },
  { sector: 'Financials', industry: 'Regional Banks', sectorPe: 16.5 },
  { sector: 'Health Care', industry: 'Medical Devices', sectorPe: 23.1 },
  { sector: 'Industrials', industry: 'Machinery', sectorPe: 20.4 },
  { sector: 'Consumer Discretionary', industry: 'Specialty Retail', sectorPe: 27.4 },
  { sector: 'Consumer Staples', industry: 'Packaged Foods', sectorPe: 22.9 },
  { sector: 'Energy', industry: 'Oil & Gas Exploration', sectorPe: 13.8 },
  { sector: 'Utilities', industry: 'Electric Utilities', sectorPe: 18.6 },
  { sector: 'Communication Services', industry: 'Telecom Services', sectorPe: 21.8 },
  { sector: 'Materials', industry: 'Chemicals', sectorPe: 19.2 },
] as const;

/**
 * Key in sessionStorage that expands the US sample universe from 20 to 503 synthetic stocks.
 * Only read inside the sample data source, which is tree-shaken out of API builds.
 */
export const SAMPLE_US_COUNT_STORAGE_KEY = 'finaimine:sample-us-stocks';

/** Returns the 20 base US sample stocks, or pads to `totalCount` (e.g. 503) with synthetic ZZ001… entries. */
export function usSampleUniverse(totalCount?: number): readonly UsUniverseStock[] {
  if (!totalCount || totalCount <= SAMPLE_US_STOCKS.length) return SAMPLE_US_STOCKS;
  const extraCount = totalCount - SAMPLE_US_STOCKS.length;
  const extras: UsUniverseStock[] = [];
  for (let i = 0; i < extraCount; i += 1) {
    const seq = i + 1;
    const prefix = SYNTH_PREFIXES[i % SYNTH_PREFIXES.length];
    const form = SYNTH_FORMS[(Math.floor(i / SYNTH_PREFIXES.length) * 3 + i) % SYNTH_FORMS.length];
    const sec = SYNTH_SECTORS[i % SYNTH_SECTORS.length];
    const basePrice = 18 + ((i * 73) % 640) + (i % 7 === 0 ? 0.5 : 0);
    // Spread market caps across orders of magnitude so the top-100 treemap cutoff is clear.
    const sharesOutstanding = (0.04 + ((extraCount - i) / extraCount) * 1.4) * 1e9;
    extras.push({
      symbol: `ZZ${String(seq).padStart(3, '0')}`,
      name: `${prefix} ${form}`,
      exchange: i % 2 === 0 ? 'NASDAQ' : 'NYSE',
      sector: sec.sector,
      industry: sec.industry,
      sectorPe: sec.sectorPe,
      basePrice,
      sharesOutstanding,
      synthetic: true,
      missingMarketCap: seq % 40 === 0,
      missingPe: seq % 45 === 0,
      missingTech: seq % 50 === 0,
    });
  }
  return [...SAMPLE_US_STOCKS, ...extras];
}
