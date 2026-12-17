// A fund with every figure present, and a NAV history to go with it, for the tests of the funds pages. Tests override what they care about.
import type { FundDetail, FundNav, FundReturns, FundRow, NavPoint } from '../data/contract';

export const LONG_NAME = 'Aditya Birla Sun Life Digital India Fund - Direct Plan - Growth Option';

export function fundRow(over: Partial<FundRow> = {}): FundRow {
  return {
    code: '900101',
    name: 'Axis Bluechip Fund - Direct Plan - Growth',
    nav: 86.4312,
    nav_date: '2026-12-08',
    ret_1d_pct: 0.31,
    ret_1m_pct: 2.1,
    ret_6m_pct: 7.8,
    ret_1y_pct: 14.2,
    cagr_3y_pct: 21.4,
    spark_30: [84, 84.5, 85, 85.2, 86.4312],
    ...over,
  };
}

export const RETURNS: FundReturns = {
  ret_1m_pct: 2.1,
  ret_3m_pct: 4.6,
  ret_6m_pct: 7.8,
  ret_1y_pct: 14.2,
  cagr_3y_pct: 21.4,
  cagr_5y_pct: 17.9,
  since_start_pct: 96.31,
};

export function fundDetail(over: Partial<FundRow> = {}, returns: Partial<FundReturns> = {}): FundDetail {
  return {
    as_of: '2026-12-08',
    source: 'test',
    fund: fundRow(over),
    returns: { ...RETURNS, ...returns },
    history_start: '2021-02-01',
    history_points: 1480,
  };
}

/** Weekdays from `from`, one NAV each, rising by `step` a day from `start`. `shape` can replace any NAV. */
export function navPoints(from: string, count: number, start = 50, step = 0.1, shape: (i: number, nav: number) => number | null = (_, nav) => nav): NavPoint[] {
  const out: NavPoint[] = [];
  let t = Date.parse(`${from}T00:00:00Z`);
  while (out.length < count) {
    const day = new Date(t).getUTCDay();
    if (day !== 0 && day !== 6) {
      const i = out.length;
      out.push({ date: new Date(t).toISOString().slice(0, 10), nav: shape(i, Math.round((start + step * i) * 10_000) / 10_000) });
    }
    t += 86_400_000;
  }
  return out;
}

export function fundNav(points: NavPoint[], code = '900101'): FundNav {
  return { as_of: points[points.length - 1]?.date ?? null, source: 'test', code, points };
}
