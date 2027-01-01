import { describe, expect, it, vi } from 'vitest';
import type { NewsItem, StockRow } from '../contract';
import { NotFoundError } from '../errors';
import { createSampleSource } from './generate';
import { SAMPLE_EDGE } from './universe';

const source = createSampleSource();
const ANCHOR = '2026-12-09';

async function allNews(q: Parameters<typeof source.news>[0] = {}): Promise<NewsItem[]> {
  const items: NewsItem[] = [];
  let cursor: string | undefined;
  do {
    const page = await source.news({ ...q, limit: 100, cursor });
    items.push(...page.items);
    cursor = page.next_cursor ?? undefined;
  } while (cursor);
  return items;
}

function rowOf(rows: StockRow[], symbol: string): StockRow {
  const row = rows.find((r) => r.symbol === symbol);
  if (!row) throw new Error(`no row for ${symbol}`);
  return row;
}

describe('createSampleSource', () => {
  it('is deterministic for a seed', async () => {
    const a = await createSampleSource(7).stocks();
    const b = await createSampleSource(7).stocks();
    expect(a).toEqual(b);
    expect(await createSampleSource(8).stocks()).not.toEqual(a);
  });

  it('never reads the clock', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2031-05-05T00:00:00Z'));
      const later = await createSampleSource().overview();
      vi.setSystemTime(new Date('2019-01-01T00:00:00Z'));
      const earlier = await createSampleSource().overview();
      expect(later).toEqual(earlier);
      expect(later.as_of).toBe(ANCHOR);
    } finally {
      vi.useRealTimers();
    }
  });

  it('has 50 stocks and nifty spark of 30', async () => {
    const res = await source.stocks();
    expect(res.source).toBe('sample');
    expect(res.as_of).toBe(ANCHOR);
    expect(res.stocks).toHaveLength(50);
    expect(res.nifty_spark_30).toHaveLength(30);
    for (const row of res.stocks) expect(row.spark_30).toHaveLength(30);
    const symbols = res.stocks.map((r) => r.symbol);
    expect(new Set(symbols).size).toBe(50);
    expect(symbols).toEqual([...symbols].sort());
  });

  it('includes the required edge cases', async () => {
    const { stocks } = await source.stocks();

    const noDelivery = rowOf(stocks, SAMPLE_EDGE.noDelivery);
    expect(noDelivery.delivery_pct).toBeNull();
    expect(noDelivery.delivery_avg_20_pct).toBeNull();
    expect(noDelivery.delivery_spike).toBe(false);
    // The null-close stock has no delivery for its empty latest session either.
    expect(stocks.filter((r) => r.delivery_pct === null).map((r) => r.symbol).sort()).toEqual(
      [SAMPLE_EDGE.noDelivery, SAMPLE_EDGE.nullClose].sort(),
    );

    const nullClose = rowOf(stocks, SAMPLE_EDGE.nullClose);
    expect(nullClose.close).toBeNull();
    expect(stocks.filter((r) => r.close === null).map((r) => r.symbol)).toEqual([SAMPLE_EDGE.nullClose]);

    const { funds } = await source.funds();
    expect(funds).toHaveLength(8);
    const shortFund = await source.fund(SAMPLE_EDGE.shortFund);
    expect(shortFund.history_points).toBeGreaterThan(0);
    expect(shortFund.returns.cagr_3y_pct).toBeNull();
    expect(shortFund.returns.cagr_5y_pct).toBeNull();
    expect(shortFund.returns.since_start_pct).not.toBeNull();
    const underThreeYears = [];
    for (const f of funds) {
      const detail = await source.fund(f.code);
      if (detail.returns.cagr_3y_pct === null) underThreeYears.push(f.code);
    }
    expect(underThreeYears).toEqual([SAMPLE_EDGE.shortFund]);

    expect(funds.find((f) => f.code === SAMPLE_EDGE.longNameFund)?.name).toHaveLength(70);
    expect(funds.filter((f) => f.name.length === 70)).toHaveLength(1);

    const shared = (await allNews()).filter((n) => n.url === SAMPLE_EDGE.sharedUrl);
    expect(shared).toHaveLength(1);
    expect(shared[0].symbols).toHaveLength(2);
    const multi = (await allNews()).filter((n) => n.symbols.length > 1);
    expect(multi.map((n) => n.url)).toEqual([SAMPLE_EDGE.sharedUrl]);
  });

  it('never uses 0 for missing', async () => {
    const history = await source.stockHistory(SAMPLE_EDGE.noDelivery);
    expect(history.bars.length).toBeGreaterThan(0);
    for (const bar of history.bars) {
      expect(bar.delivery_pct).toBeNull();
      expect(bar.delivery_spike).toBe(false);
    }
    const detail = await source.stock(SAMPLE_EDGE.noDelivery);
    expect(detail.quote.delivery_pct).toBeNull();
    expect(detail.quote.delivery_qty).toBeNull();
    expect(detail.quote.delivery_avg_20_pct).toBeNull();

    const nullClose = await source.stock(SAMPLE_EDGE.nullClose);
    expect(nullClose.quote.close).toBeNull();
    expect(nullClose.quote.change).toBeNull();
    expect(nullClose.technicals.rsi_14).toBeNull();
    expect(nullClose.model).toBeNull();
    const nullHistory = await source.stockHistory(SAMPLE_EDGE.nullClose);
    expect(nullHistory.bars[nullHistory.bars.length - 1].close).toBeNull();
    expect(nullHistory.bars[nullHistory.bars.length - 1].date).toBe(ANCHOR);

    const { stocks } = await source.stocks();
    for (const row of stocks) {
      if (row.close === null) {
        expect(row.ret_1d_pct).toBeNull();
        expect(row.ret_1y_pct).toBeNull();
        expect(row.pos_52w).toBeNull();
      } else {
        expect(row.delivery_pct === 0).toBe(false);
      }
    }
  });

  it('computes returns with the calendar-window rule from its own history', async () => {
    const { stocks } = await source.stocks();
    const row = rowOf(stocks, 'RELIANCE');
    const { bars } = await source.stockHistory('RELIANCE');
    const closeOnOrBefore = (date: string) => {
      const bar = [...bars].reverse().find((b) => b.date <= date);
      return bar?.close as number;
    };
    const last = bars[bars.length - 1];
    expect(last.date).toBe(ANCHOR);
    expect(row.close).toBe(last.close);
    const pct = (a: number, b: number) => Math.round((a / b - 1) * 10000) / 100;
    expect(row.ret_1d_pct).toBe(pct(last.close as number, bars[bars.length - 2].close as number));
    expect(row.ret_1w_pct).toBe(pct(row.close as number, closeOnOrBefore('2026-12-02')));
    expect(row.ret_1m_pct).toBe(pct(row.close as number, closeOnOrBefore('2026-11-09')));
    expect(row.ret_1y_pct).toBe(pct(row.close as number, closeOnOrBefore('2025-12-09')));

    const nifty = await source.indexHistory();
    const niftyOnOrBefore = (date: string) => [...nifty.bars].reverse().find((b) => b.date <= date)?.close as number;
    const niftyLast = nifty.bars[nifty.bars.length - 1].close as number;
    const niftyPrev = nifty.bars[nifty.bars.length - 2].close as number;
    expect(row.excess_1d_pts).toBe(Math.round((row.ret_1d_pct! - pct(niftyLast, niftyPrev)) * 100) / 100);
    expect(row.excess_1m_pts).toBe(
      Math.round((row.ret_1m_pct! - pct(niftyLast, niftyOnOrBefore('2026-11-09'))) * 100) / 100,
    );
  });

  it('uses Mon-Fri sessions and keeps spark, detail and history consistent', async () => {
    const { stocks, nifty_spark_30 } = await source.stocks();
    const { bars } = await source.stockHistory('INFY');
    for (const bar of bars) {
      const day = new Date(`${bar.date}T00:00:00Z`).getUTCDay();
      expect(day).toBeGreaterThanOrEqual(1);
      expect(day).toBeLessThanOrEqual(5);
    }
    expect(rowOf(stocks, 'INFY').spark_30).toEqual(bars.slice(-30).map((b) => b.close));
    const nifty = await source.indexHistory();
    expect(nifty_spark_30).toEqual(nifty.bars.slice(-30).map((b) => b.close));

    const detail = await source.stock('infy');
    const row = rowOf(stocks, 'INFY');
    expect(detail.symbol).toBe('INFY');
    expect(detail.quote.close).toBe(row.close);
    expect(detail.quote.pos_52w).toBe(row.pos_52w);
    expect(detail.technicals.rsi_14).toBe(row.rsi_14);
    const highs = bars.slice(-250).map((b) => b.high as number);
    expect(detail.quote.week_52_high).toBeGreaterThanOrEqual(Math.max(...highs.slice(-200)));
    expect(row.pos_52w).toBeGreaterThanOrEqual(0);
    expect(row.pos_52w).toBeLessThanOrEqual(1);
    expect(detail.sentiment_daily.length).toBeLessThanOrEqual(7);
    expect(detail.sentiment_daily.map((d) => d.date)).toEqual([...detail.sentiment_daily.map((d) => d.date)].sort());
  });

  it('filters history by an inclusive date range', async () => {
    const { bars } = await source.stockHistory('TCS', { from: '2026-11-02', to: '2026-11-06' });
    expect(bars.map((b) => b.date)).toEqual(['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06']);
    const nifty = await source.indexHistory({ from: '2026-12-08' });
    expect(nifty.bars.map((b) => b.date)).toEqual(['2026-12-08', '2026-12-09']);
  });

  it('throws NotFoundError for an unknown symbol or code', async () => {
    const error = await source.stock('NOPE').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NotFoundError);
    expect((error as NotFoundError).detail).toBe("FinAiMine doesn't track NOPE.");
    await expect(source.fund('000000')).rejects.toBeInstanceOf(NotFoundError);
    await expect(source.fundNav('000000')).rejects.toBeInstanceOf(NotFoundError);
    await expect(source.stockHistory('NOPE')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('obeys the overview contract', async () => {
    const o = await source.overview();
    const { stocks } = await source.stocks();
    expect(o.as_of).toBe(ANCHOR);
    expect(o.nifty.bars_1y.length).toBeGreaterThan(240);
    expect(o.nifty.bars_1y.length).toBeLessThan(270);
    expect(o.breadth.up + o.breadth.down + o.breadth.unchanged + o.breadth.missing).toBe(50);
    expect(o.breadth.delivery_spikes).toBe(stocks.filter((r) => r.delivery_spike).length);
    expect(o.breadth.delivery_spikes).toBeGreaterThan(0);
    expect(o.map).toHaveLength(50);
    for (const list of [o.movers.gainers, o.movers.losers, o.movers.delivery_spikes, o.movers.most_news]) {
      expect(list.length).toBeLessThanOrEqual(10);
    }
    const gains = o.movers.gainers.map((r) => r.ret_1d_pct as number);
    expect(gains).toEqual([...gains].sort((a, b) => b - a));
    const losses = o.movers.losers.map((r) => r.ret_1d_pct as number);
    expect(losses).toEqual([...losses].sort((a, b) => a - b));
    expect(o.movers.delivery_spikes.every((r) => r.delivery_spike)).toBe(true);
    expect(o.sentiment.daily_14).toHaveLength(14);
    expect(o.sentiment.daily_14[13].date).toBe(ANCHOR);
    expect(o.sentiment.most_covered.length).toBeLessThanOrEqual(5);
    expect(o.model).not.toBeNull();
    expect(o.model!.rows_beating).toBeLessThanOrEqual(o.model!.rows_total);
    expect(o.model!.top_up.length).toBeLessThanOrEqual(5);
    expect(o.model!.top_up.every((t) => t.predicted_return_pct > 0)).toBe(true);
    expect(o.model!.top_down.every((t) => t.predicted_return_pct < 0)).toBe(true);
    const withModel = new Set(stocks.filter((r) => r.model !== null).map((r) => r.symbol));
    expect([...o.model!.top_up, ...o.model!.top_down].every((t) => withModel.has(t.symbol))).toBe(true);
  });

  it('serves fund rows, detail and NAV history from one series', async () => {
    const { funds, as_of } = await source.funds();
    expect(as_of).toBe(ANCHOR);
    expect(funds.map((f) => f.name)).toEqual([...funds.map((f) => f.name)].sort());
    const fund = funds[0];
    const nav = await source.fundNav(fund.code);
    const detail = await source.fund(fund.code);
    expect(nav.points[nav.points.length - 1].nav).toBe(fund.nav);
    expect(detail.fund).toEqual(fund);
    expect(detail.history_points).toBe(nav.points.length);
    expect(detail.history_start).toBe(nav.points[0].date);
    expect(fund.spark_30).toEqual(nav.points.slice(-30).map((p) => p.nav));
    expect(detail.returns.cagr_5y_pct).not.toBeNull();
    expect(detail.returns.ret_1y_pct).toBe(fund.ret_1y_pct);
  });

  it('pages news newest first with a stable cursor and a summary of the whole filtered set', async () => {
    const first = await source.news({ limit: 5 });
    expect(first.items).toHaveLength(5);
    expect(first.next_cursor).not.toBeNull();
    expect(first.summary.total).toBeGreaterThan(5);
    const everything = await allNews();
    expect(everything).toHaveLength(first.summary.total);
    expect(new Set(everything.map((n) => n.id)).size).toBe(everything.length);
    for (const n of everything) expect(n.id).toMatch(/^[0-9a-f]{40}$/);
    // Independently computed sha1 of the shared URL.
    expect(everything.find((n) => n.url === SAMPLE_EDGE.sharedUrl)?.id).toBe('8dcb468f61987eb553884820eedc698b259c4845');
    for (let i = 1; i < everything.length; i++) {
      const [a, b] = [everything[i - 1], everything[i]];
      expect(a.published_at_ist >= b.published_at_ist).toBe(true);
    }
    expect(everything.every((n) => n.published_at_ist.endsWith('+05:30'))).toBe(true);
    expect(everything.every((n) => n.snippet.length <= 200)).toBe(true);
    expect(first.summary.bullish + first.summary.bearish + first.summary.neutral).toBeLessThanOrEqual(first.summary.total);
    expect(first.summary.daily_14).toHaveLength(14);
  });

  it('keeps a "from" with no "to" the same length but ends it at the sample date, whatever day the clock says', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      // Long after the sample's last day: a window counted back from the clock would hold nothing.
      vi.setSystemTime(new Date('2027-02-17T06:00:00Z'));
      const week = await allNews();
      const month = await allNews({ from: '2027-01-19' }); // the 30 days ending on 17 Feb 2027
      expect(week.length).toBeGreaterThan(0);
      expect(month.length).toBeGreaterThan(week.length);
      const days = month.map((n) => n.published_at_ist.slice(0, 10)).sort();
      expect(days[days.length - 1]).toBe(ANCHOR);
      expect(days[0]).toBe('2026-11-10');
      // A window that names both ends is taken as written.
      expect((await allNews({ from: '2026-11-01', to: '2026-11-03' })).every((n) => n.published_at_ist.slice(0, 10) <= '2026-11-03')).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('filters news by symbols, sentiment, source and window', async () => {
    const byStock = await allNews({ symbols: ['HDFCBANK'] });
    expect(byStock.length).toBeGreaterThan(0);
    expect(byStock.every((n) => n.symbols.includes('HDFCBANK'))).toBe(true);
    expect(byStock.some((n) => n.url === SAMPLE_EDGE.sharedUrl)).toBe(true);

    const bullish = await allNews({ sentiment: 'bullish' });
    expect(bullish.length).toBeGreaterThan(0);
    expect(bullish.every((n) => n.sentiment_label === 'bullish')).toBe(true);

    const page = await source.news({ limit: 1 });
    const outlet = page.items[0].source;
    expect(page.summary.sources).toContain(outlet);
    expect((await allNews({ source: outlet })).every((n) => n.source === outlet)).toBe(true);

    const week = await allNews();
    expect(week.every((n) => n.published_at_ist.slice(0, 10) >= '2026-12-03')).toBe(true);
    const wider = await allNews({ from: '2026-11-01', to: ANCHOR });
    expect(wider.length).toBeGreaterThan(week.length);
    expect(wider.every((n) => n.published_at_ist.slice(0, 10) >= '2026-11-01')).toBe(true);
  });

  it('finds the index only on "nifty"', async () => {
    for (const q of ['nif', 'NIFTY', 'nifty 50', '  Nifty ']) {
      const { results } = await source.search(q);
      expect(results[0], q).toMatchObject({ kind: 'index', id: 'nifty50', name: 'NIFTY 50' });
    }
    for (const q of ['50', '5', 'index', 'n1']) {
      const { results } = await source.search(q);
      expect(
        results.filter((r) => r.kind === 'index'),
        q,
      ).toEqual([]);
    }
  });

  it('keeps the 14-day chart whole whatever the window or source filter', async () => {
    const byDefault = await source.news({});
    // The default window is 7 days (12-03 to 12-09). Days 8 to 14 back, 11-26 to 12-02, hold real counts.
    const older = byDefault.summary.daily_14.slice(0, 7);
    expect(older.map((d) => d.date)).toEqual([
      '2026-11-26',
      '2026-11-27',
      '2026-11-28',
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
    ]);
    const olderTotal = older.reduce((t, d) => t + d.bullish + d.bearish + d.neutral, 0);
    expect(olderTotal).toBeGreaterThan(0);
    const wide = await allNews({ from: '2026-11-26', to: ANCHOR });
    const labelled = (date: string) => wide.filter((n) => n.published_at_ist.startsWith(date) && n.sentiment_label).length;
    for (const d of byDefault.summary.daily_14) expect(d.bullish + d.bearish + d.neutral).toBe(labelled(d.date));

    // An explicit from/to does not change it either.
    expect((await source.news({ from: ANCHOR, to: ANCHOR })).summary.daily_14).toEqual(byDefault.summary.daily_14);
    expect((await source.news({ from: '2026-11-01', to: '2026-12-02' })).summary.daily_14).toHaveLength(14);

    // Other filters still apply, the source filter included.
    const outlet = byDefault.items[0].source;
    const bySource = await source.news({ source: outlet });
    const expected = (await allNews({ from: '2026-11-26', to: ANCHOR, source: outlet })).filter((n) => n.sentiment_label);
    const total = bySource.summary.daily_14.reduce((t, d) => t + d.bullish + d.bearish + d.neutral, 0);
    expect(total).toBe(expected.length);
    const bank = await source.news({ symbols: ['HDFCBANK'] });
    const bankTotal = bank.summary.daily_14.reduce((t, d) => t + d.bullish + d.bearish + d.neutral, 0);
    expect(bankTotal).toBe((await allNews({ from: '2026-11-26', to: ANCHOR, symbols: ['HDFCBANK'] })).filter((n) => n.sentiment_label).length);
  });

  it('lists every source in the window whatever the source filter', async () => {
    const all = await source.news({});
    expect(all.summary.sources.length).toBeGreaterThan(1);
    const outlet = all.items[0].source;
    const filtered = await source.news({ source: outlet });
    expect(filtered.summary.sources).toEqual(all.summary.sources);
    expect(filtered.summary.total).toBeLessThan(all.summary.total);
    expect(filtered.items.every((n) => n.source === outlet)).toBe(true);

    // The other filters still narrow it.
    const bank = await source.news({ symbols: ['HDFCBANK'] });
    const bankSources = [...new Set((await allNews({ symbols: ['HDFCBANK'] })).map((n) => n.source))].sort();
    expect(bank.summary.sources).toEqual(bankSources);
    expect((await source.news({ symbols: ['HDFCBANK'], source: bankSources[0] })).summary.sources).toEqual(bankSources);
    // Outside the window the sources come from that window only.
    expect((await source.news({ from: '2026-12-09', to: ANCHOR })).summary.sources.length).toBeGreaterThan(0);
  });

  it('writes news in neutral market wording, never attributing events to a company', async () => {
    const headlines = (await allNews({ from: '2026-10-26', to: ANCHOR })).map((n) => n.headline);
    expect(headlines.length).toBeGreaterThan(100);
    const banned = /regulat|probe|fraud|default|lawsuit|notice|penalt|investigat|raid|scam|order|guidance|estimates|appoint|meeting|filing|margin/i;
    for (const h of new Set(headlines)) expect(h, h).not.toMatch(banned);
    const bearish = await allNews({ sentiment: 'bearish', from: '2026-10-26', to: ANCHOR });
    expect(bearish.length).toBeGreaterThan(0);
    for (const n of bearish) {
      if (n.url === SAMPLE_EDGE.sharedUrl) continue;
      expect(n.headline).toMatch(/slip|lower|eases|dips|drifts/);
    }
  });

  it('searches the index, stocks and funds in that order, at most 8 of each', async () => {
    const nifty = await source.search('nif');
    expect(nifty.results[0]).toMatchObject({ kind: 'index', id: 'nifty50', name: 'NIFTY 50' });
    const rel = await source.search('  rel ');
    expect(rel.results.some((r) => r.kind === 'stock' && r.id === 'RELIANCE')).toBe(true);
    const bank = await source.search('bank');
    expect(bank.results.filter((r) => r.kind === 'stock').length).toBeGreaterThan(1);
    expect(bank.results.filter((r) => r.kind === 'stock').length).toBeLessThanOrEqual(8);
    const kinds = bank.results.map((r) => r.kind);
    expect(kinds).toEqual([...kinds].sort((a, b) => ['index', 'stock', 'fund'].indexOf(a) - ['index', 'stock', 'fund'].indexOf(b)));
    expect((await source.search('   ')).results).toEqual([]);
    const byCode = await source.search(SAMPLE_EDGE.longNameFund.slice(0, 4));
    expect(byCode.results.some((r) => r.kind === 'fund' && r.id === SAMPLE_EDGE.longNameFund)).toBe(true);
  });

  it('returns a sample user', async () => {
    expect((await source.me()).role).toBe('admin');
  });

  it('provides synthetic shareholding and financial performance including loss-making, bank, and no-filings cases', async () => {
    const lossFund = (await source.stock(SAMPLE_EDGE.lossMaking)).fundamentals;
    expect(lossFund?.pe).toBeNull();
    expect(lossFund?.eps).toBeLessThan(0);
    expect(lossFund?.roe_pct).toBeLessThan(0);
    const lossSh = await source.stockShareholding(SAMPLE_EDGE.lossMaking);
    expect('quarters' in lossSh).toBe(true);
    if (!('quarters' in lossSh)) throw new Error('Expected India shareholding response');
    expect(lossSh.quarters[0].promoters_pct).toBe(0);
    expect(lossSh.quarters.length).toBeGreaterThanOrEqual(5);
    const lossFp = await source.stockFinancialPerformance(SAMPLE_EDGE.lossMaking);
    expect(lossFp.quarters.some((q) => q.profit !== null && q.profit < 0)).toBe(true);
    expect(lossFp.years.some((y) => y.profit !== null && y.profit < 0)).toBe(true);

    const bankFund = (await source.stock('HDFCBANK')).fundamentals;
    expect(bankFund?.debt_to_equity).toBeNull();

    const emptySh = await source.stockShareholding(SAMPLE_EDGE.noFilings);
    const emptyFp = await source.stockFinancialPerformance(SAMPLE_EDGE.noFilings);
    expect('quarters' in emptySh).toBe(true);
    if (!('quarters' in emptySh)) throw new Error('Expected India shareholding response');
    expect(emptySh.quarters).toEqual([]);
    expect(emptyFp.quarters).toEqual([]);
    expect(emptyFp.years).toEqual([]);
  });

  it('wires calculator sample methods on DataSource', async () => {
    const found = await source.calculatorSearch('Axis');
    expect(found.schemes.length).toBeGreaterThan(0);
    const nav = await source.calculatorNav({ codes: [found.schemes[0].code], start: '2026-01-01', end: '2026-03-31' });
    expect(nav.schemes[0].nav.length).toBeGreaterThan(0);
  });

  it('serves deterministic Piotroski and Magic Formula scores matching stock rows', async () => {
    const { stocks } = await source.stocks();
    const relRow = rowOf(stocks, 'RELIANCE');
    const relScores = await source.stockScores('RELIANCE');
    expect(relScores.symbol).toBe('RELIANCE');
    expect(relScores.source).toBe('sample');
    expect(relScores.piotroski.length).toBeGreaterThanOrEqual(3);
    const latestPio = [...relScores.piotroski].reverse().find((y) => y.known_from <= ANCHOR);
    expect(relRow.f_score).toBe(latestPio?.score ?? null);
    for (const y of relScores.piotroski) {
      const values = Object.values(y.checks);
      expect(values).toHaveLength(9);
      if (values.every((v) => v !== null)) {
        expect(y.score).toBe(values.filter(Boolean).length);
      } else {
        expect(y.score).toBeNull();
      }
    }
    expect(relScores.magic.reason).toBeNull();
    expect(relScores.magic.points.length).toBeGreaterThan(6);
    const lastMagic = relScores.magic.points[relScores.magic.points.length - 1];
    expect(relRow.magic_rank).toBe(lastMagic.rank);
    expect(relRow.magic_ranked).toBe(lastMagic.ranked);
    expect(lastMagic.rank).toBeGreaterThanOrEqual(1);
    expect(lastMagic.rank).toBeLessThanOrEqual(lastMagic.ranked);

    const bankScores = await source.stockScores('HDFCBANK');
    expect(bankScores.piotroski.every((y) => y.score === null)).toBe(true);
    expect(bankScores.magic).toEqual({ reason: 'sector', points: [] });
    expect(rowOf(stocks, 'HDFCBANK').f_score).toBeNull();
    expect(rowOf(stocks, 'HDFCBANK').magic_rank).toBeNull();
    expect(rowOf(stocks, 'HDFCBANK').magic_ranked).toBeNull();

    const powerScores = await source.stockScores('NTPC');
    expect(powerScores.magic).toEqual({ reason: 'sector', points: [] });
    expect(rowOf(stocks, 'NTPC').magic_rank).toBeNull();

    const noFilingsScores = await source.stockScores(SAMPLE_EDGE.noFilings);
    expect(noFilingsScores.piotroski).toEqual([]);
    expect(noFilingsScores.magic).toEqual({ reason: 'no_data', points: [] });

    await expect(source.stockScores('NOPE')).rejects.toBeInstanceOf(NotFoundError);

    const us = createSampleSource(20261209, 'us');
    const aapl = await us.stockScores('AAPL');
    expect(aapl.symbol).toBe('AAPL');
    expect(aapl.piotroski.length).toBeGreaterThanOrEqual(3);
    expect(aapl.magic.reason).toBeNull();
    expect((await us.stockScores('JPM')).magic).toEqual({ reason: 'sector', points: [] });
    expect((await us.stockScores('NEE')).magic).toEqual({ reason: 'sector', points: [] });
  });

  it('expands US sample to 503 stocks only when sessionStorage finaimine:sample-us-stocks is 503', async () => {
    sessionStorage.removeItem('finaimine:sample-us-stocks');
    const baseUs = await createSampleSource(20261209, 'us').stocks();
    expect(baseUs.stocks).toHaveLength(20);

    sessionStorage.setItem('finaimine:sample-us-stocks', '503');
    try {
      const largeUsSource = createSampleSource(20261209, 'us');
      const largeUs = await largeUsSource.stocks();
      expect(largeUs.stocks).toHaveLength(503);
      expect(largeUs.stocks.some((s) => s.symbol === 'ZZ001')).toBe(true);
      expect(largeUs.stocks.some((s) => s.symbol === 'ZZ483')).toBe(true);
      expect(largeUs.stocks.some((s) => s.market_cap === null)).toBe(true);
      const lengths = new Set(largeUs.stocks.map((s) => s.name.length));
      expect(lengths.size).toBeGreaterThan(5);
      const ov = await largeUsSource.overview();
      expect(ov.map).toHaveLength(503);
    } finally {
      sessionStorage.removeItem('finaimine:sample-us-stocks');
    }
  });
});
