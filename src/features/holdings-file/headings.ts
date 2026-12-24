// The column headings brokers use, and what each one means. Matched whole and only after normalising, so "Quantity
// Pledged" is never taken for "Quantity". Earlier entries win when a table has more than one.

export type Field = 'isin' | 'symbol' | 'exchange' | 'schemeCode' | 'name' | 'quantity' | 'available' | 'pledged' | 'average' | 'total';

const HEADINGS: Record<Field, readonly string[]> = {
  isin: ['isin', 'isin code', 'isin no', 'isin number', 'isin stock symbol', 'isin ucc'],
  symbol: [
    'symbol', 'trading symbol', 'tradingsymbol', 'nse symbol', 'stock symbol', 'ticker', 'instrument', 'scrip id', 'nse code',
    'bse code', 'bse scrip code', 'scrip code',
  ],
  exchange: ['exchange', 'exch'],
  schemeCode: ['amfi code', 'amfi scheme code', 'scheme code'],
  name: [
    'company name', 'stock name', 'security name', 'scrip name', 'scheme name', 'fund name', 'mutual fund name', 'instrument name',
    'share name', 'name of security', 'name of the security', 'name of the company', 'isin description', 'security description', 'company',
    'security', 'scheme', 'mutual fund', 'fund', 'stock', 'scrip', 'name', 'asset name', 'holding', 'particulars',
  ],
  quantity: [
    'total quantity', 'total qty', 'holding quantity', 'holding qty', 'holdings quantity', 'quantity held', 'quantity', 'qty', 'net quantity',
    'net qty', 'no of shares', 'number of shares', 'shares', 'closing unit balance', 'closing units', 'unit balance', 'balance units',
    'total units', 'units held', 'no of units', 'number of units', 'units', 'current balance', 'current bal', 'closing balance', 'balance',
    'total holding', 'holdings',
  ],
  // What is free to sell. It can leave out pledged shares, so it only counts when there is no total.
  available: ['quantity available', 'available quantity', 'available qty', 'qty available', 'free quantity', 'free qty', 'free balance', 'free bal'],
  pledged: ['quantity pledged margin', 'quantity pledged loan', 'quantity pledged', 'pledged quantity', 'pledged qty', 'pledge bal', 'pledge balance'],
  average: [
    'average buy price', 'avg buy price', 'average price', 'avg price', 'average cost price', 'avg cost price', 'average cost', 'avg cost',
    'buy average', 'buy avg', 'buy avg price', 'average rate', 'avg rate', 'average trading price', 'avg trading price', 'average cost per unit',
    'average cost per units', 'average nav', 'avg nav', 'purchase nav', 'purchase price', 'buy price', 'cost price', 'cost per share',
  ],
  total: [
    'invested value', 'invested amount', 'invested', 'total invested', 'amount invested', 'total cost value', 'total cost', 'cost value',
    'cost of acquisition', 'investment value', 'investment amount', 'investment', 'buy value', 'total buy value', 'purchase value',
    'purchase cost', 'purchase amount', 'value at cost', 'holding cost',
  ],
};

/** Any of these beside a holding means the file lists trades, not what is held. */
const TRADE_HEADINGS = new Set([
  'trade id', 'trade no', 'trade type', 'trade date', 'order id', 'order no', 'order type', 'order execution time', 'transaction type',
  'transaction date', 'buy sell', 'strike price', 'option type', 'expiry date',
]);

const RANK = new Map<string, { field: Field; rank: number }>();
for (const field of Object.keys(HEADINGS) as Field[]) HEADINGS[field].forEach((label, rank) => RANK.set(label, { field, rank }));

export function normaliseHeading(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/₹/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/(?:\s+(?:in\s+)?(?:rs|inr|rupees))+$/, '');
}

export function isTradeHeading(text: string): boolean {
  return TRADE_HEADINGS.has(normaliseHeading(text));
}

export interface Columns {
  isin?: number;
  symbol?: number;
  exchange?: number;
  schemeCode?: number;
  name?: number;
  quantity?: number;
  available?: number;
  average?: number;
  total?: number;
  pledged: number[];
}

export interface HeaderMatch {
  columns: Columns;
  /** How many different fields were found. */
  found: number;
  /** Cells that repeat a field already found: a sign that half a heading was read. */
  repeated: number;
}

/** Which column holds what, if this row is a table's heading. */
export function matchHeader(cells: readonly unknown[]): HeaderMatch {
  const columns: Columns = { pledged: [] };
  const best = new Map<Field, number>();
  let repeated = 0;
  cells.forEach((cell, index) => {
    if (typeof cell !== 'string') return;
    const hit = RANK.get(normaliseHeading(cell));
    if (!hit) return;
    if (hit.field === 'pledged') {
      columns.pledged.push(index);
      return;
    }
    const known = best.get(hit.field);
    if (known !== undefined) repeated += 1;
    if (known === undefined || hit.rank < known) {
      best.set(hit.field, hit.rank);
      columns[hit.field] = index;
    }
  });
  return { columns, found: best.size, repeated };
}

export function hasIdentity(c: Columns): boolean {
  return c.isin !== undefined || c.symbol !== undefined || c.schemeCode !== undefined || c.name !== undefined;
}

export function hasQuantity(c: Columns): boolean {
  return c.quantity !== undefined || c.available !== undefined;
}
