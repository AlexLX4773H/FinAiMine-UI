// Portfolios in the sample world: two ready-made, and whatever is uploaded while the page is open. Kept in memory only.

import type {
  HoldingInput,
  MatchCandidate,
  MatchedRow,
  PortfolioHolding,
  PortfolioItem,
  PortfolioOverview,
  TrackingCandidate,
  TrackingRequest,
  TrackingState,
} from '../contract';
import { ActionError, NotFoundError } from '../errors';
import type { DataSource } from '../types';
import { shiftMonths } from '../../lib/isoDate';
import { SAMPLE_AS_OF } from './dates';
import { overview } from './overview';
import { returnsMap } from './returns';
import { r2, sum } from './rng';
import type { World } from './types';

type PortfolioMethods = Pick<
  DataSource,
  'portfolios' | 'portfolio' | 'matchHoldings' | 'trackHoldings' | 'createPortfolio' | 'replaceHoldings' | 'renamePortfolio' | 'deletePortfolio'
>;

interface Tracking {
  requested: (symbol: string) => boolean;
  request: (symbol: string) => Promise<TrackingRequest>;
}

const MAX_PORTFOLIOS = 10;
const MAX_HOLDINGS = 500;
const UPDATED_AT = `${SAMPLE_AS_OF}T14:00:00Z`;

/** Symbol or fund code, units, and what was paid as a share of today's value (null: the file didn't say). */
const READY_MADE: readonly [string, number, number | null][] = [
  ['RELIANCE', 40, 0.82],
  ['HDFCBANK', 60, 0.94],
  ['INFY', 35, 1.12],
  ['TCS', 12, 0.9],
  ['ITC', 200, 0.71],
  ['M&M', 18, 0.64],
  ['TITAN', 10, 1.05],
  ['SUNPHARMA', 25, null],
  ['BEL', 150, 0.52],
  ['900102', 420.512, 0.76],
  ['900103', 1150.004, 0.88],
  ['HAL', 8, 0.9],
];

const SECOND_PORTFOLIO: readonly [string, number, number | null][] = [
  ['INFY', 20, 0.85],
  ['TCS', 6, 0.92],
  ['ITC', 100, 0.78],
  ['900103', 500, 0.9],
];

const words = (text: string) => new Set(text.toLowerCase().match(/[a-z0-9]+/g) ?? []);

export function createSamplePortfolios(get: () => World, candidates: () => TrackingCandidate[], tracking: Tracking): PortfolioMethods {
  let saved: { item: PortfolioItem; holdings: HoldingInput[] }[] | undefined;
  let made = 0;

  // The sample world has no real ISINs: a stock's key carries its symbol.
  const keyOfStock = (symbol: string) => `EQ:${symbol}`;
  const stateOf = (key: string): TrackingState => {
    const id = key.slice(3);
    if (key.startsWith('MF:') || get().stockBySymbol.has(id)) return 'configured';
    return tracking.requested(id) ? 'pending' : 'none';
  };
  const instruments = (): MatchCandidate[] => [
    ...candidates().map((c): MatchCandidate => ({
      key: keyOfStock(c.symbol), type: 'EQUITY', name: c.name, symbol: c.symbol, scheme_code: null, exchange: c.exchange,
      tracking: stateOf(keyOfStock(c.symbol)),
    })),
    ...get().funds.map((f): MatchCandidate => ({
      key: `MF:${f.row.code}`, type: 'MUTUALFUND', name: f.row.name, symbol: null, scheme_code: f.row.code, exchange: 'AMFI',
      tracking: 'configured',
    })),
  ];

  const priceOf = (key: string): number | null =>
    key.startsWith('MF:') ? get().fundByCode.get(key.slice(3))?.row.nav ?? null : get().stockBySymbol.get(key.slice(3))?.row.close ?? null;

  const toInputs = (list: readonly [string, number, number | null][]): HoldingInput[] =>
    list.map(([id, quantity, paid]) => {
      const key = /^\d+$/.test(id) ? `MF:${id}` : keyOfStock(id);
      return { key, quantity, cost: paid === null ? null : r2((priceOf(key) ?? 1000) * quantity * paid) };
    });

  const store = () =>
    (saved ??= [
      {
        item: { id: 'sample-1', name: 'Sample portfolio', version: 1, holdings: READY_MADE.length, updated_at: UPDATED_AT },
        holdings: toInputs(READY_MADE),
      },
      {
        item: { id: 'sample-2', name: 'Long term', version: 1, holdings: SECOND_PORTFOLIO.length, updated_at: UPDATED_AT },
        holdings: toInputs(SECOND_PORTFOLIO),
      },
    ]);

  const find = (id: string, version?: number) => {
    const found = store().find((p) => p.item.id === id);
    if (!found) throw new NotFoundError("This portfolio doesn't exist.");
    if (version !== undefined && found.item.version !== version) {
      throw new ActionError('This portfolio changed in another tab. Reload the page and try again.', 409);
    }
    return found;
  };
  const freeName = (name: string, except?: string) => {
    if (store().some((p) => p.item.id !== except && p.item.name.toLowerCase() === name.toLowerCase())) {
      throw new ActionError('You already have a portfolio with this name.', 409);
    }
    return name;
  };

  const historyOf = (key: string): Map<string, number> => {
    const points = key.startsWith('MF:')
      ? (get().fundByCode.get(key.slice(3))?.nav.points ?? []).map((p) => [p.date, p.nav] as const)
      : (get().stockBySymbol.get(key.slice(3))?.history.bars ?? []).map((b) => [b.date, b.close] as const);
    return new Map(points.filter((p): p is readonly [string, number] => p[1] !== null));
  };

  const holdingOf = ({ key, quantity, cost }: HoldingInput): PortfolioHolding => {
    const info = instruments().find((i) => i.key === key);
    const stockData = get().stockBySymbol.get(key.slice(3));
    const fundData = get().fundByCode.get(key.slice(3));
    const stock = stockData?.row;
    const fund = fundData?.row;
    const price = priceOf(key);
    const pct = (stock ?? fund)?.ret_1d_pct ?? null;
    const value = price === null ? null : r2(price * quantity);
    const change = value === null || pct === null ? null : r2(value - value / (1 + pct / 100));
    const state = stateOf(key);
    const dates = key.startsWith('MF:')
      ? (fundData?.nav.points ?? []).map((p) => p.date)
      : (stockData?.history.bars ?? []).map((b) => b.date);
    const vals = key.startsWith('MF:')
      ? (fundData?.nav.points ?? []).map((p) => p.nav)
      : (stockData?.history.bars ?? []).map((b) => b.close);
    return {
      key,
      type: info?.type ?? 'EQUITY',
      name: info?.name ?? key,
      ticker: info?.symbol ? `${info.symbol}.NS` : null,
      symbol: info?.symbol ?? null,
      scheme_code: info?.scheme_code ?? null,
      logo_url: null,
      quantity,
      cost,
      average_cost: cost === null ? null : r2(cost / quantity),
      price,
      price_date: price === null ? null : stock?.date ?? fund?.nav_date ?? null,
      value,
      weight_pct: null,
      day_change: change,
      day_pct: change === null ? null : pct,
      returns_pct: returnsMap(dates, vals),
      pnl: value === null || cost === null ? null : r2(value - cost),
      pnl_pct: value === null || cost === null || cost === 0 ? null : r2((value / cost - 1) * 100),
      spark_30: (stock ?? fund)?.spark_30 ?? [],
      tracking: state,
      reason: price !== null ? null : state === 'configured' ? 'waiting' : 'not_tracked',
    };
  };

  const overviewOf = (inputs: HoldingInput[]): PortfolioOverview => {
    const rows = inputs.map(holdingOf);
    const priced = rows.filter((r) => r.value !== null);
    const total = priced.length ? r2(sum(priced.map((r) => r.value as number))) : null;
    const moved = priced.filter((r) => r.day_change !== null);
    const change = r2(sum(moved.map((r) => r.day_change as number)));
    const before = sum(moved.map((r) => (r.value as number) - (r.day_change as number)));
    const costed = priced.filter((r) => r.cost !== null);
    const cost = r2(sum(costed.map((r) => r.cost as number)));
    const amount = r2(sum(costed.map((r) => r.pnl as number)));
    for (const row of priced) row.weight_pct = total ? r2(((row.value as number) / total) * 100) : null;

    const histories = priced.map((r) => ({ quantity: r.quantity, prices: historyOf(r.key) }));
    const points = get()
      .niftyBars.filter((b) => b.date >= shiftMonths(SAMPLE_AS_OF, -12))
      .map((bar) => {
        const parts = histories.map((h) => (h.prices.get(bar.date) ?? NaN) * h.quantity);
        const value = sum(parts);
        return { date: bar.date, value: priced.length && Number.isFinite(value) ? r2(value) : null, nifty: bar.close };
      });
    const held = new Set(rows.flatMap((r) => (r.symbol && get().stockBySymbol.has(r.symbol) ? [r.symbol] : [])));
    const sub = overview({
      ...get(),
      stocks: get().stocks.filter((s) => held.has(s.row.symbol)),
      news: get().news.flatMap((n) => {
        const symbols = n.symbols.filter((s) => held.has(s));
        return symbols.length ? [{ ...n, symbols }] : [];
      }),
    });
    return {
      as_of: SAMPLE_AS_OF,
      stock_date: SAMPLE_AS_OF,
      fund_date: rows.some((r) => r.type === 'MUTUALFUND') ? SAMPLE_AS_OF : null,
      holdings_total: rows.length,
      holdings_priced: priced.length,
      value: total,
      day: moved.length ? { change, pct: r2((change / before) * 100), counted: moved.length } : { change: null, pct: null, counted: 0 },
      pnl: costed.length ? { amount, pct: cost ? r2((amount / cost) * 100) : null, cost, counted: costed.length } : { amount: null, pct: null, cost: null, counted: 0 },
      breadth: {
        up: moved.filter((r) => (r.day_change as number) > 0).length,
        down: moved.filter((r) => (r.day_change as number) < 0).length,
        unchanged: moved.filter((r) => r.day_change === 0).length,
        missing: rows.length - moved.length,
      },
      chart: { points: priced.length ? points : [], counted: priced.length, limited_by: null },
      sentiment: held.size ? sub.sentiment : null,
      model: held.size ? sub.model : null,
      holdings: rows.sort((a, b) => (b.value ?? -1) - (a.value ?? -1) || a.name.localeCompare(b.name)),
    };
  };

  const merged = (): HoldingInput[] => {
    const byKey = new Map<string, HoldingInput>();
    for (const holding of store().flatMap((p) => p.holdings)) {
      const known = byKey.get(holding.key);
      byKey.set(holding.key, known
        ? { key: holding.key, quantity: known.quantity + holding.quantity, cost: known.cost === null || holding.cost === null ? null : known.cost + holding.cost }
        : holding);
    }
    return [...byKey.values()];
  };

  return {
    portfolios: async () => ({ portfolios: store().map((p) => ({ ...p.item })), max_portfolios: MAX_PORTFOLIOS, max_holdings: MAX_HOLDINGS }),
    portfolio: async (id) => overviewOf(id === 'all' ? merged() : find(id).holdings),
    matchHoldings: async (rows) => {
      const known = instruments();
      return {
        lists_date: SAMPLE_AS_OF,
        rows: rows.map((q): MatchedRow => {
          const symbol = (q.symbol ?? '').toUpperCase().replace(/\.(NS|BO)$/, '');
          const direct = known.find((i) => (symbol !== '' && i.symbol === symbol) || (q.scheme_code ? i.scheme_code === q.scheme_code : false));
          if (direct) return { row: q.row, status: 'matched', reason: null, exact: true, candidates: [direct] };
          const wanted = words(q.name || symbol);
          const close = known.filter((i) => [...words(i.name)].filter((w) => wanted.has(w)).length >= Math.max(1, wanted.size / 2)).slice(0, 6);
          if (q.isin || close.length === 0) return { row: q.row, status: 'unmatched', reason: 'not_listed', exact: false, candidates: [] };
          return { row: q.row, status: 'choose', reason: 'name_only', exact: close.length === 1, candidates: close };
        }),
      };
    },
    trackHoldings: async (keys) =>
      Promise.all(
        keys.map(async (key) => {
          const before = stateOf(key);
          if (before === 'none') await tracking.request(key.slice(3));
          return { key, status: stateOf(key), created: before === 'none' };
        }),
      ),
    createPortfolio: async (name, holdings) => {
      if (store().length >= MAX_PORTFOLIOS) throw new ActionError(`You can keep up to ${MAX_PORTFOLIOS} portfolios. Delete one first.`, 409);
      made += 1;
      const item: PortfolioItem = { id: `sample-new-${made}`, name: freeName(name), version: 1, holdings: holdings.length, updated_at: UPDATED_AT };
      store().push({ item, holdings });
      return { ...item };
    },
    replaceHoldings: async (id, version, holdings) => {
      const found = find(id, version);
      found.holdings = holdings;
      found.item = { ...found.item, version: version + 1, holdings: holdings.length };
      return { ...found.item };
    },
    renamePortfolio: async (id, version, name) => {
      const found = find(id, version);
      found.item = { ...found.item, name: freeName(name, id), version: version + 1 };
    },
    deletePortfolio: async (id, version) => {
      const found = find(id, version);
      saved = store().filter((p) => p !== found);
    },
  };
}

