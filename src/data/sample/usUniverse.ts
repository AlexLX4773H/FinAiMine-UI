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
