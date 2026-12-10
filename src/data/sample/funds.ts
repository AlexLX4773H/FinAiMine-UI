// Builds one fund's NAV series, then its row, detail and NAV history from that series.

import type { FundRow, NavPoint } from '../contract';
import { SAMPLE_AS_OF } from './dates';
import { gaussian, r2, rngFor, walk } from './rng';
import { previousReturn, windowCagr, windowReturn } from './returns';
import { SAMPLE_SOURCE, SPARK_LEN, type FundData, type Series } from './types';
import { SAMPLE_EDGE, type UniverseFund } from './universe';

const SHORT_FUND_SESSIONS = 435; // about 20 months

export function buildFund(seed: number, info: UniverseFund, allDates: string[], niftyLog: number[]): FundData {
  const rand = rngFor(seed, `fund:${info.code}`);
  const n = info.code === SAMPLE_EDGE.shortFund ? SHORT_FUND_SESSIONS : allDates.length;
  const dates = allDates.slice(-n);
  const market = niftyLog.slice(-n);
  const tracker = info.name.includes('Nifty 50 Index');
  const beta = tracker ? 0.99 : 0.7 + rand() * 0.45;
  const idio = tracker ? 0.0003 : 0.003 + rand() * 0.005;
  const drift = tracker ? 0.00025 : 0.0002 + rand() * 0.0004;
  const endNav = Math.exp(Math.log(15) + rand() * Math.log(60));
  const nav: Series = walk(
    market.map((m) => drift + beta * m + idio * gaussian(rand)),
    endNav,
    4,
  );

  const last = n - 1;
  const row: FundRow = {
    code: info.code,
    name: info.name,
    nav: nav[last],
    nav_date: dates[last],
    ret_1d_pct: previousReturn(nav),
    ret_1m_pct: windowReturn(dates, nav, { months: 1 }),
    ret_6m_pct: windowReturn(dates, nav, { months: 6 }),
    ret_1y_pct: windowReturn(dates, nav, { months: 12 }),
    cagr_3y_pct: windowCagr(dates, nav, 3),
    spark_30: nav.slice(-SPARK_LEN),
  };
  return {
    row,
    detail: {
      as_of: SAMPLE_AS_OF,
      source: SAMPLE_SOURCE,
      fund: row,
      returns: {
        ret_1m_pct: row.ret_1m_pct,
        ret_3m_pct: windowReturn(dates, nav, { months: 3 }),
        ret_6m_pct: row.ret_6m_pct,
        ret_1y_pct: row.ret_1y_pct,
        cagr_3y_pct: row.cagr_3y_pct,
        cagr_5y_pct: windowCagr(dates, nav, 5),
        since_start_pct: r2(((nav[last] as number) / (nav[0] as number) - 1) * 100),
      },
      history_start: dates[0],
      history_points: n,
    },
    nav: {
      as_of: SAMPLE_AS_OF,
      source: SAMPLE_SOURCE,
      code: info.code,
      points: dates.map((date, i): NavPoint => ({ date, nav: nav[i] })),
    },
  };
}
