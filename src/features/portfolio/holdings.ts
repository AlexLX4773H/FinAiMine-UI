import type { PortfolioHolding } from '../../data/contract';

/** What a row is called where there is little room: a symbol, or a fund's name without its plan and option. */
export function shortName(h: Pick<PortfolioHolding, 'symbol' | 'name'>): string {
  return h.symbol ?? h.name.split(/\s+-\s+|\s*\(/)[0].replace(/\s+fund$/i, '');
}

/** The holding's own page. Only what is tracked has one. */
export function holdingPage(h: PortfolioHolding): string | null {
  if (h.tracking !== 'configured') return null;
  return h.scheme_code ? `/funds/${encodeURIComponent(h.scheme_code)}` : h.symbol ? `/stocks/${encodeURIComponent(h.symbol)}` : null;
}

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
