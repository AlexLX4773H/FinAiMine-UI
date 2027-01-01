import type { CountryId } from '../../app/country/country';
import { fullDate, inr, level, navFmt, num, pct, pts } from '../../lib/format';
import { usd } from '../../lib/money';
import type {
  ChatContext,
  ChatMessage,
  ChatSession,
  ChatStep,
  SourceRef,
} from '../contract';
import { BusyError, NotFoundError, UnavailableError, UsAccessDeniedError } from '../errors';
import { US_ACCESS_DENIED_MESSAGE } from '../session';
import { SAMPLE_AS_OF } from '../sample/dates';
import { overview } from '../sample/overview';
import { diff, valueOnOrBefore, windowReturn } from '../sample/returns';
import { r2 } from '../sample/rng';
import { sampleUsAccess } from '../sample/role';
import type { World } from '../sample/types';
import { SAMPLE_US_COUNT_STORAGE_KEY } from '../sample/usUniverse';
import { buildUsWorld, newYorkOffset, usOverview, type UsWorld } from '../sample/usWorld';
import { buildWorld } from '../sample/world';
import type { ChatSource } from './types';

const PAGE_SIZE = 30;
const NORMAL_THINK_MS = 400;
const SLOW_THINK_MS = 5000;
const STEP_MS = 500;
const NORMAL_TOKEN_MS = 25;
const SLOW_TOKEN_MS = 250;
const IST_OFFSET_MS = 330 * 60_000;
const SAMPLE_USD_INR = 84.5;

interface PlannedStep {
  tool: string;
  label: string;
  source: string;
  as_of: string;
}

interface ScriptedReply {
  steps: PlannedStep[];
  text: string;
  crossCountry?: boolean;
}

interface StoredSession {
  session: ChatSession;
  messages: ChatMessage[];
  seq: number;
}

const nyPartsFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function isoIst(ms: number): string {
  const ist = new Date(ms + IST_OFFSET_MS);
  return `${ist.toISOString().slice(0, 19)}+05:30`;
}

function isoNy(ms: number): string {
  const parts = nyPartsFmt.formatToParts(new Date(ms));
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '00';
  const datePart = `${get('year')}-${get('month')}-${get('day')}`;
  const timePart = `${get('hour')}:${get('minute')}:${get('second')}`;
  return `${datePart}T${timePart}${newYorkOffset(datePart)}`;
}

function isoForMarket(ms: number, market: CountryId): string {
  return market === 'us' ? isoNy(ms) : isoIst(ms);
}

function sampleUsTargetCount(): number | undefined {
  try {
    if (typeof sessionStorage !== 'undefined' && sessionStorage.getItem(SAMPLE_US_COUNT_STORAGE_KEY) === '503') {
      return 503;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function isSlowMode(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('sampleChat') === 'slow';
}

function makeTitle(raw: string): string {
  const clean = raw.trim().replace(/\s+/g, ' ');
  if (clean.length <= 60) return clean;
  const slice = clean.slice(0, 60);
  const space = slice.lastIndexOf(' ');
  const head = space > 0 ? slice.slice(0, space) : slice;
  return `${head}…`;
}

function tokenize(text: string): string[] {
  return text.match(/\S+[ \t]*|\n+|[ \t]+/g) ?? [];
}

function waitMs(ms: number, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function cloneSession(s: ChatSession): ChatSession {
  return { ...s, context: s.context ? { ...s.context } : null };
}

function cloneMessage(m: ChatMessage): ChatMessage {
  return {
    ...m,
    steps: m.steps.map((step) => ({ ...step })),
    sources: m.sources.map((ref) => ({ ...ref })),
    context: m.context ? { ...m.context } : null,
    ...(m.suggestions ? { suggestions: [...m.suggestions] } : {}),
  };
}

function sampleSuggestionsFor(market: CountryId, asked: Set<string>, context: ChatContext | null): string[] {
  const pool =
    market === 'us'
      ? [
          ...(context?.kind === 'stock'
            ? [
                `How did ${context.symbol} compare with the S&P 500 this month?`,
                `What does recent news say about ${context.symbol}?`,
                `How volatile has ${context.symbol} been lately?`,
              ]
            : []),
          'Which S&P 500 sectors led this month?',
          'How did AAPL compare with MSFT this year?',
          'What does a high RSI reading suggest?',
          'What are the risks of chasing a sharp rally?',
        ]
      : [
          ...(context?.kind === 'stock'
            ? [
                `How did ${context.symbol} compare with the Nifty 50 this month?`,
                `What does recent news say about ${context.symbol}?`,
                `How does ${context.symbol}'s delivery % compare with its 20-day average?`,
              ]
            : []),
          'Which Nifty 50 stocks showed delivery spikes today?',
          "Compare the tracked funds' 1-year returns.",
          'What does delivery % tell me about a move?',
          'How did HDFCBANK compare with ICICIBANK this month?',
        ];
  const out: string[] = [];
  for (const q of pool) {
    if (out.length >= 3) break;
    const norm = q.trim().toLowerCase();
    if (asked.has(norm) || out.some((item) => item.toLowerCase() === norm)) continue;
    out.push(q);
  }
  return out;
}

function collectSources(steps: ChatStep[]): SourceRef[] {
  const seen = new Set<string>();
  const out: SourceRef[] = [];
  for (const step of steps) {
    if (step.state !== 'done' || !step.source) continue;
    for (const rawTable of step.source.split(',')) {
      const table = rawTable.trim();
      if (!table) continue;
      const key = `${table}|${step.as_of ?? ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ table, as_of: step.as_of });
    }
  }
  return out;
}

function ytdReturn(dates: string[], closes: (number | null)[]): number | null {
  const end = closes[closes.length - 1];
  if (end === null || end === undefined) return null;
  const startYear = SAMPLE_AS_OF.slice(0, 4);
  const priorYearEnd = `${Number(startYear) - 1}-12-31`;
  const base = valueOnOrBefore(dates, closes, priorYearEnd);
  return base === null || base <= 0 ? null : r2((end / base - 1) * 100);
}

function relianceReply(world: World): ScriptedReply {
  const rel = world.stockBySymbol.get('RELIANCE');
  const niftyDates = world.niftyBars.map((b) => b.date);
  const niftyCloses = world.niftyBars.map((b) => b.close);
  const niftyClose = niftyCloses[niftyCloses.length - 1] ?? null;

  if (!rel) {
    return {
      steps: [{ tool: 'get_stock', label: 'Reading RELIANCE', source: 'gold_stock_features', as_of: SAMPLE_AS_OF }],
      text: `Over the sample year to ${fullDate(SAMPLE_AS_OF)}, RELIANCE data was unavailable in the sample world.`,
    };
  }

  const relDates = rel.history.bars.map((b) => b.date);
  const relCloses = rel.history.bars.map((b) => b.close);

  const rel1m = rel.row.ret_1m_pct;
  const nifty1m = windowReturn(niftyDates, niftyCloses, { months: 1 });
  const ex1m = diff(rel1m, nifty1m);

  const relYtd = ytdReturn(relDates, relCloses);
  const niftyYtd = ytdReturn(niftyDates, niftyCloses);
  const exYtd = diff(relYtd, niftyYtd);

  const rel1y = rel.row.ret_1y_pct;
  const nifty1y = windowReturn(niftyDates, niftyCloses, { months: 12 });
  const ex1y = diff(rel1y, nifty1y);

  const ytdVerdict =
    exYtd === null
      ? 'Year-to-date excess return could not be computed.'
      : exYtd >= 0
        ? `RELIANCE led the index by ${pts(exYtd)} year to date.`
        : `RELIANCE trailed the index by ${pts(exYtd)} year to date.`;

  const lines = [
    `Over the sample year to ${fullDate(SAMPLE_AS_OF)}, Reliance Industries (RELIANCE) finished at ${inr(rel.row.close)} while the Nifty 50 ended at ${level(niftyClose)}.`,
    '',
    ytdVerdict,
    '',
    '| Window | RELIANCE | NIFTY 50 | vs Nifty |',
    '| --- | ---: | ---: | ---: |',
    `| 1 month | ${pct(rel1m)} | ${pct(nifty1m)} | ${pts(ex1m)} |`,
    `| Year to date | ${pct(relYtd)} | ${pct(niftyYtd)} | ${pts(exYtd)} |`,
    `| 1 year | ${pct(rel1y)} | ${pct(nifty1y)} | ${pts(ex1y)} |`,
    '',
    `In the latest session (${fullDate(SAMPLE_AS_OF)}), RELIANCE moved ${pct(rel.row.ret_1d_pct)} (${pts(rel.row.excess_1d_pts)} vs Nifty) with delivery at ${num(rel.row.delivery_pct, 1)}% against a 20-session average of ${num(rel.row.delivery_avg_20_pct, 1)}%.`,
  ];

  return {
    steps: [
      { tool: 'get_stock', label: 'Reading RELIANCE', source: 'gold_stock_features', as_of: SAMPLE_AS_OF },
      {
        tool: 'get_price_history',
        label: 'Reading RELIANCE and Nifty 50 prices, 1 year',
        source: 'gold_stock_features',
        as_of: SAMPLE_AS_OF,
      },
    ],
    text: lines.join('\n'),
  };
}

function fundsReply(world: World): ScriptedReply {
  const sorted = [...world.funds].sort((a, b) => {
    const ac = a.row.cagr_3y_pct;
    const bc = b.row.cagr_3y_pct;
    if (ac === null && bc === null) return a.row.name.localeCompare(b.row.name);
    if (ac === null) return 1;
    if (bc === null) return -1;
    return bc - ac;
  });

  const rows = sorted.map(
    ({ row }) =>
      `| ${row.name} | ${row.code} | ${navFmt(row.nav)} | ${pct(row.ret_1y_pct)} | ${pct(row.cagr_3y_pct)} |`,
  );

  const missingCagr = sorted.filter((f) => f.row.cagr_3y_pct === null);
  const missingNote =
    missingCagr.length > 0
      ? `\n\n${missingCagr
          .map(
            (f) =>
              `${f.row.name} (${f.row.code}) shows — for 3-year annualised return because its NAV history starts on ${fullDate(f.detail.history_start)} (${f.detail.history_points} sessions, under 3 years).`,
          )
          .join(' ')}`
      : '';

  const text = [
    `Across the ${sorted.length} tracked mutual funds as of ${fullDate(SAMPLE_AS_OF)}, here is how 3-year annualised returns compare alongside latest NAVs and 1-year returns:`,
    '',
    '| Scheme | Code | NAV | 1Y return | 3Y annualised |',
    '| --- | --- | ---: | ---: | ---: |',
    ...rows,
  ].join('\n') + missingNote;

  return {
    steps: [{ tool: 'get_funds', label: 'Reading tracked mutual funds', source: 'silver_mutual_funds', as_of: SAMPLE_AS_OF }],
    text,
  };
}

function topDeliverySpikes(world: World) {
  return world.stocks
    .filter((s) => s.row.delivery_spike && s.row.delivery_pct !== null && s.row.delivery_avg_20_pct !== null)
    .sort(
      (a, b) =>
        (b.row.delivery_pct as number) / (b.row.delivery_avg_20_pct as number) -
        (a.row.delivery_pct as number) / (a.row.delivery_avg_20_pct as number),
    );
}

function deliveryMeaningReply(world: World): ScriptedReply {
  const spikes = topDeliverySpikes(world);
  const missingCount = world.stocks.filter((s) => s.row.delivery_pct === null).length;

  const leader = spikes[0];
  const example = leader
    ? `On ${fullDate(SAMPLE_AS_OF)}, ${spikes.length} Nifty 50 stocks showed a delivery spike (at least 1.5 times their 20-session average), led by ${leader.row.symbol} at ${num(leader.row.delivery_pct, 1)}% against a 20-session average of ${num(leader.row.delivery_avg_20_pct, 1)}% (close ${inr(leader.row.close)}, ${pct(leader.row.ret_1d_pct)}).`
    : `On ${fullDate(SAMPLE_AS_OF)}, no Nifty 50 stock crossed 1.5 times its 20-session delivery average.`;

  const missingLine =
    missingCount > 0
      ? ` Stocks without NSE delivery data (${missingCount} in this sample) stay marked — rather than zero.`
      : '';

  return {
    steps: [
      { tool: 'screen_stocks', label: 'Reading Nifty 50 delivery figures', source: 'gold_stock_features', as_of: SAMPLE_AS_OF },
    ],
    text: [
      'Delivery % is the share of all shares traded in an NSE session that buyers settled into their demat accounts and held overnight, rather than squaring off the same day.',
      '',
      'A high delivery reading shows heavier settled ownership on that day, not which way the price will move next; both institutional buying and institutional selling settle into delivery.',
      '',
      `${example}${missingLine}`,
    ].join('\n'),
  };
}

function deliverySpikeRisksReply(world: World): ScriptedReply {
  const spikes = topDeliverySpikes(world).slice(0, 3);

  const examples =
    spikes.length > 0
      ? `\n\nIn the sample close of ${fullDate(SAMPLE_AS_OF)}, top delivery spikes included ${spikes
          .map(
            (s) =>
              `${s.row.symbol} (${inr(s.row.close)}, ${pct(s.row.ret_1d_pct)}, delivery ${num(s.row.delivery_pct, 1)}% vs ${num(s.row.delivery_avg_20_pct, 1)}% 20D avg)`,
          )
          .join('; ')}.`
      : '';

  return {
    steps: [
      { tool: 'screen_stocks', label: 'Screening Nifty 50 delivery spikes', source: 'gold_stock_features', as_of: SAMPLE_AS_OF },
      { tool: 'get_news', label: 'Checking recent news on spike stocks', source: 'silver_news', as_of: SAMPLE_AS_OF },
    ],
    text: [
      'Buying solely because a stock printed a big delivery spike carries three main risks:',
      '',
      '1. **Heavy delivery happens on selling days too:** block exits or institutional distribution into retail demand still settle into demat accounts, so high delivery % often pairs with falling prices.',
      '2. **One-off flow reversals:** spikes driven by index rebalancing, F&O expiry adjustments, or bulk deals frequently cool back toward the 20-session average the next session.',
      '3. **Chasing stretched moves:** when a spike occurs after a sharp rally, late buyers face pullback risk if follow-through demand fades.',
    ].join('\n') + examples,
  };
}

function genericReply(world: World, context: ChatContext | null): ScriptedReply {
  if (context?.kind === 'stock') {
    const stock = world.stockBySymbol.get(context.symbol.toUpperCase());
    if (stock) {
      return {
        steps: [
          {
            tool: 'get_stock',
            label: `Reading ${stock.row.symbol}`,
            source: 'gold_stock_features',
            as_of: SAMPLE_AS_OF,
          },
        ],
        text: `${stock.row.name} (${stock.row.symbol}) closed at ${inr(stock.row.close)} on ${fullDate(SAMPLE_AS_OF)} (${pct(stock.row.ret_1d_pct)}, ${pts(stock.row.excess_1d_pts)} vs Nifty). 1-month return is ${pct(stock.row.ret_1m_pct)}, RSI 14 is ${num(stock.row.rsi_14, 1)}, and delivery is ${num(stock.row.delivery_pct, 1)}%.`,
      };
    }
  }

  if (context?.kind === 'funds') {
    return fundsReply(world);
  }

  const mkt = overview(world);
  return {
    steps: [
      {
        tool: 'get_market_overview',
        label: 'Reading the market overview',
        source: 'gold_stock_features',
        as_of: SAMPLE_AS_OF,
      },
    ],
    text: `In the sample data for ${fullDate(SAMPLE_AS_OF)}, the Nifty 50 closed at ${level(mkt.nifty.close)} (${pct(mkt.nifty.change_pct)}), with ${mkt.breadth.up} Nifty 50 stocks up, ${mkt.breadth.down} down, ${mkt.breadth.unchanged} unchanged${mkt.breadth.missing ? `, ${mkt.breadth.missing} without a one-day return` : ''}, and ${mkt.breadth.delivery_spikes} delivery spikes.`,
  };
}

function usAaplReply(usWorld: UsWorld): ScriptedReply {
  const aapl = usWorld.stockBySymbol.get('AAPL');
  const spDates = usWorld.indexBars.map((b) => b.date);
  const spCloses = usWorld.indexBars.map((b) => b.close);
  const spClose = spCloses[spCloses.length - 1] ?? null;

  if (!aapl) {
    return {
      steps: [{ tool: 'get_stock', label: 'Reading AAPL', source: 'us_gold_stock_features', as_of: SAMPLE_AS_OF }],
      text: `Over the sample year to ${fullDate(SAMPLE_AS_OF)}, AAPL data was unavailable in the sample data.`,
    };
  }

  const dates = aapl.history.bars.map((b) => b.date);
  const closes = aapl.history.bars.map((b) => b.close);

  const aapl1m = aapl.row.ret_1m_pct;
  const sp1m = windowReturn(spDates, spCloses, { months: 1 });
  const ex1m = diff(aapl1m, sp1m);

  const aaplYtd = ytdReturn(dates, closes);
  const spYtd = ytdReturn(spDates, spCloses);
  const exYtd = diff(aaplYtd, spYtd);

  const aapl1y = aapl.row.ret_1y_pct;
  const sp1y = windowReturn(spDates, spCloses, { months: 12 });
  const ex1y = diff(aapl1y, sp1y);

  const ytdVerdict =
    exYtd === null
      ? 'Year-to-date excess return could not be computed.'
      : exYtd >= 0
        ? `AAPL led the S&P 500 by ${pts(exYtd, 2, 'en-US')} year to date.`
        : `AAPL trailed the S&P 500 by ${pts(exYtd, 2, 'en-US')} year to date.`;

  const lines = [
    `Over the sample year to ${fullDate(SAMPLE_AS_OF)}, Apple Inc. (AAPL) finished at ${usd(aapl.row.close)} while the S&P 500 ended at ${level(spClose, 'en-US')}.`,
    '',
    ytdVerdict,
    '',
    '| Window | AAPL | S&P 500 | vs S&P 500 |',
    '| --- | ---: | ---: | ---: |',
    `| 1 month | ${pct(aapl1m, 2, 'en-US')} | ${pct(sp1m, 2, 'en-US')} | ${pts(ex1m, 2, 'en-US')} |`,
    `| Year to date | ${pct(aaplYtd, 2, 'en-US')} | ${pct(spYtd, 2, 'en-US')} | ${pts(exYtd, 2, 'en-US')} |`,
    `| 1 year | ${pct(aapl1y, 2, 'en-US')} | ${pct(sp1y, 2, 'en-US')} | ${pts(ex1y, 2, 'en-US')} |`,
    '',
    `In the latest session (${fullDate(SAMPLE_AS_OF)}), AAPL moved ${pct(aapl.row.ret_1d_pct, 2, 'en-US')} (${pts(aapl.row.excess_1d_pts, 2, 'en-US')} vs S&P 500).`,
  ];

  return {
    steps: [
      { tool: 'get_stock', label: 'Reading AAPL', source: 'us_gold_stock_features', as_of: SAMPLE_AS_OF },
      {
        tool: 'get_price_history',
        label: 'Reading AAPL and S&P 500 prices, 1 year',
        source: 'us_gold_stock_features',
        as_of: SAMPLE_AS_OF,
      },
    ],
    text: lines.join('\n'),
  };
}

function usTopGainersReply(usWorld: UsWorld): ScriptedReply {
  const leaders = [...usWorld.stocks]
    .filter((s) => s.row.ret_1m_pct !== null)
    .sort((a, b) => (b.row.ret_1m_pct as number) - (a.row.ret_1m_pct as number))
    .slice(0, 5);

  const rows = leaders.map(
    ({ row }) =>
      `| ${row.symbol} | ${row.name} | ${usd(row.close)} | ${pct(row.ret_1m_pct, 2, 'en-US')} | ${pts(row.excess_1m_pts, 2, 'en-US')} |`,
  );

  const text = [
    `Across ${num(usWorld.stocks.length, 0, 'en-US')} tracked US stocks as of ${fullDate(SAMPLE_AS_OF)}, these five posted the largest 1-month gains:`,
    '',
    '| Symbol | Company | Close | 1M return | vs S&P 500 |',
    '| --- | --- | ---: | ---: | ---: |',
    ...rows,
  ].join('\n');

  return {
    steps: [
      {
        tool: 'screen_stocks',
        label: 'Screening US stocks by 1-month return',
        source: 'us_gold_stock_features',
        as_of: SAMPLE_AS_OF,
      },
    ],
    text,
  };
}

function usRsiReply(usWorld: UsWorld): ScriptedReply {
  const sample = usWorld.stockBySymbol.get('AAPL') ?? usWorld.stocks[0];
  const example = sample
    ? `On ${fullDate(SAMPLE_AS_OF)}, ${sample.row.symbol} closed at ${usd(sample.row.close)} (${pct(sample.row.ret_1d_pct, 2, 'en-US')}) with a 14-day RSI of ${num(sample.row.rsi_14, 1, 'en-US')}.`
    : `As of ${fullDate(SAMPLE_AS_OF)}, RSI readings are computed from the last 14 US trading sessions.`;

  return {
    steps: [
      {
        tool: 'get_stock',
        label: 'Reading sample RSI readings',
        source: 'us_gold_stock_features',
        as_of: SAMPLE_AS_OF,
      },
    ],
    text: [
      'RSI (Relative Strength Index) measures the speed and size of recent price moves on a scale from 0 to 100 over 14 trading sessions.',
      '',
      'Readings above 70 often reflect strong recent buying momentum, while readings below 30 reflect heavy recent selling. Neither guarantees a reversal: trending stocks can stay high or low for weeks.',
      '',
      example,
    ].join('\n'),
  };
}

function usSharpRiseRisksReply(usWorld: UsWorld): ScriptedReply {
  const gainers = [...usWorld.stocks]
    .filter((s) => s.row.ret_1m_pct !== null)
    .sort((a, b) => (b.row.ret_1m_pct as number) - (a.row.ret_1m_pct as number))
    .slice(0, 3);

  const examples =
    gainers.length > 0
      ? `\n\nIn the sample close of ${fullDate(SAMPLE_AS_OF)}, the steepest 1-month climbers included ${gainers
          .map(
            (s) =>
              `${s.row.symbol} (${usd(s.row.close)}, ${pct(s.row.ret_1m_pct, 2, 'en-US')} 1M, RSI ${num(s.row.rsi_14, 1, 'en-US')})`,
          )
          .join('; ')}.`
      : '';

  return {
    steps: [
      {
        tool: 'screen_stocks',
        label: 'Screening top US gainers',
        source: 'us_gold_stock_features',
        as_of: SAMPLE_AS_OF,
      },
      {
        tool: 'get_news',
        label: 'Checking recent US headlines',
        source: 'us_silver_news',
        as_of: SAMPLE_AS_OF,
      },
    ],
    text: [
      'Buying immediately after a sharp rally carries three common risks:',
      '',
      '1. **Short-term pullbacks:** early buyers often lock in gains after a fast run-up, leaving late entries exposed to sudden dips.',
      '2. **Expectations already priced in:** headlines and upgrades may already sit in the price, so merely good news can disappoint.',
      '3. **Wider swings:** stocks moving fast on the way up tend to swing further on the way down, making position sizing harder.',
    ].join('\n') + examples,
  };
}

function crossCountryRelianceOnUs(world: World): ScriptedReply {
  const rel = world.stockBySymbol.get('RELIANCE');
  const closeInr = rel?.row.close ?? 0;
  const closeUsd = r2(closeInr / SAMPLE_USD_INR);
  const ret1d = rel?.row.ret_1d_pct ?? null;
  const ret1m = rel?.row.ret_1m_pct ?? null;

  return {
    crossCountry: true,
    steps: [
      {
        tool: 'get_stock',
        label: 'Reading RELIANCE from India data',
        source: 'gold_stock_features',
        as_of: SAMPLE_AS_OF,
      },
      {
        tool: 'get_fx_rate',
        label: 'Reading USD/INR rate',
        source: 'us_silver_fx_rates',
        as_of: SAMPLE_AS_OF,
      },
    ],
    text: [
      `RELIANCE is on the India screen, not the US screen. Using the sample USD/INR rate of ${num(SAMPLE_USD_INR, 2, 'en-US')} on ${fullDate(SAMPLE_AS_OF)}, here is its latest snapshot in US dollars:`,
      '',
      `- **Close (${fullDate(SAMPLE_AS_OF)}):** ${usd(closeUsd)} (${inr(closeInr)})`,
      `- **1-day return:** ${pct(ret1d, 2, 'en-US')} (returns stay in the stock's own currency)`,
      `- **1-month return:** ${pct(ret1m, 2, 'en-US')}`,
    ].join('\n'),
  };
}

function crossCountryAppleOnIndia(usWorld: UsWorld): ScriptedReply {
  const aapl = usWorld.stockBySymbol.get('AAPL');
  const closeUsd = aapl?.row.close ?? 0;
  const closeInr = r2(closeUsd * SAMPLE_USD_INR);
  const ret1d = aapl?.row.ret_1d_pct ?? null;
  const ret1m = aapl?.row.ret_1m_pct ?? null;

  return {
    crossCountry: true,
    steps: [
      {
        tool: 'get_stock',
        label: 'Reading AAPL from US data',
        source: 'us_gold_stock_features',
        as_of: SAMPLE_AS_OF,
      },
      {
        tool: 'get_fx_rate',
        label: 'Reading USD/INR rate',
        source: 'silver_fx_rates',
        as_of: SAMPLE_AS_OF,
      },
    ],
    text: [
      `AAPL (Apple Inc.) is on the US screen, not the India screen. Using the sample USD/INR rate of ${num(SAMPLE_USD_INR, 2)} on ${fullDate(SAMPLE_AS_OF)}, here is its latest snapshot in rupees:`,
      '',
      `- **Close (${fullDate(SAMPLE_AS_OF)}):** ${inr(closeInr)} (${usd(closeUsd)})`,
      `- **1-day return:** ${pct(ret1d)} (returns stay in the stock's own currency)`,
      `- **1-month return:** ${pct(ret1m)}`,
    ].join('\n'),
  };
}

function usGenericReply(usWorld: UsWorld, context: ChatContext | null): ScriptedReply {
  if (context?.kind === 'stock') {
    const stock = usWorld.stockBySymbol.get(context.symbol.toUpperCase());
    if (stock) {
      return {
        steps: [
          {
            tool: 'get_stock',
            label: `Reading ${stock.row.symbol}`,
            source: 'us_gold_stock_features',
            as_of: SAMPLE_AS_OF,
          },
        ],
        text: `${stock.row.name} (${stock.row.symbol}) closed at ${usd(stock.row.close)} on ${fullDate(SAMPLE_AS_OF)} (${pct(stock.row.ret_1d_pct, 2, 'en-US')}, ${pts(stock.row.excess_1d_pts, 2, 'en-US')} vs S&P 500). 1-month return is ${pct(stock.row.ret_1m_pct, 2, 'en-US')} and RSI 14 is ${num(stock.row.rsi_14, 1, 'en-US')}.`,
      };
    }
  }

  const mkt = usOverview(usWorld);
  return {
    steps: [
      {
        tool: 'get_market_overview',
        label: 'Reading the US market overview',
        source: 'us_gold_stock_features',
        as_of: SAMPLE_AS_OF,
      },
    ],
    text: `In the sample data for ${fullDate(SAMPLE_AS_OF)}, the S&P 500 closed at ${level(mkt.nifty.close, 'en-US')} (${pct(mkt.nifty.change_pct, 2, 'en-US')}), with ${num(mkt.breadth.up, 0, 'en-US')} of ${num(usWorld.stocks.length, 0, 'en-US')} tracked US stocks up, ${num(mkt.breadth.down, 0, 'en-US')} down, and ${num(mkt.breadth.unchanged, 0, 'en-US')} unchanged${mkt.breadth.missing ? `, ${num(mkt.breadth.missing, 0, 'en-US')} without a one-day return` : ''}.`,
  };
}

function selectUsReply(
  usWorld: UsWorld,
  world: World,
  text: string,
  context: ChatContext | null,
): ScriptedReply {
  const norm = text.trim().replace(/\s+/g, ' ').toLowerCase();
  if (norm.includes('reliance')) {
    return crossCountryRelianceOnUs(world);
  }
  if (
    norm === 'how did aapl do against the s&p 500 this year?' ||
    (norm.includes('aapl') && norm.includes('s&p'))
  ) {
    return usAaplReply(usWorld);
  }
  if (
    norm === 'which stocks gained most this month?' ||
    (norm.includes('gained') && norm.includes('month'))
  ) {
    return usTopGainersReply(usWorld);
  }
  if (norm === 'what does rsi tell me?' || norm.includes('rsi')) {
    return usRsiReply(usWorld);
  }
  if (
    norm === 'what are the risks of buying after a sharp rise?' ||
    (norm.includes('risks') && norm.includes('sharp rise'))
  ) {
    return usSharpRiseRisksReply(usWorld);
  }
  return usGenericReply(usWorld, context);
}

function selectReply(world: World, text: string, context: ChatContext | null): ScriptedReply {
  const norm = text.trim().replace(/\s+/g, ' ').toLowerCase();
  if (
    norm === 'how did reliance do against the nifty this year?' ||
    (norm.includes('reliance') && norm.includes('nifty'))
  ) {
    return relianceReply(world);
  }
  if (
    norm === "compare the tracked funds' 3-year returns." ||
    (norm.includes('funds') && norm.includes('3-year'))
  ) {
    return fundsReply(world);
  }
  if (
    norm === 'what does delivery % tell me?' ||
    (norm.includes('delivery %') && norm.includes('tell me'))
  ) {
    return deliveryMeaningReply(world);
  }
  if (
    norm === 'what are the risks of buying after a big delivery spike?' ||
    (norm.includes('risks') && norm.includes('delivery spike'))
  ) {
    return deliverySpikeRisksReply(world);
  }
  return genericReply(world, context);
}

export function createSampleChatSource(seed = 20261209): ChatSource {
  // Read when the page opens as well as at each send: the first question of a new chat moves the address to /assistant/:id,
  // which drops `?sampleChat=slow` before the stream has started.
  const slowAtOpen = isSlowMode();
  let world: World | undefined;
  let usWorld: UsWorld | undefined;
  let usWorldCount: number | undefined;
  const getWorld = (): World => (world ??= buildWorld(seed));
  const getUsWorld = (): UsWorld => {
    const wanted = sampleUsTargetCount();
    if (!usWorld || usWorldCount !== wanted) {
      usWorld = buildUsWorld(seed, wanted);
      usWorldCount = wanted;
    }
    return usWorld;
  };

  const sessions = new Map<string, StoredSession>();
  const activeRuns = new Set<string>();
  let nextSessionId = 1;
  let nextMessageId = 1;
  let seqCounter = 1;

  const requireSession = (id: string): StoredSession => {
    const entry = sessions.get(id);
    if (!entry || (entry.session.market === 'us' && !sampleUsAccess())) throw new NotFoundError('No such chat.');
    return entry;
  };

  return {
    status: async () => ({
      provider: 'ollama',
      model: 'qwen3.5:latest',
      available: true,
      loaded: true,
    }),

    listSessions: async (cursor, market) => {
      const targetMarket = market ?? 'in';
      if (targetMarket === 'us' && !sampleUsAccess()) return { sessions: [], next_cursor: null };
      const ordered = [...sessions.values()]
        .filter((s) => (s.session.market ?? 'in') === targetMarket)
        .sort((a, b) => b.session.updated_at.localeCompare(a.session.updated_at) || b.seq - a.seq)
        .map((s) => cloneSession(s.session));
      const offset = cursor ? Math.max(0, Number.parseInt(cursor, 10) || 0) : 0;
      const page = ordered.slice(offset, offset + PAGE_SIZE);
      const next = offset + PAGE_SIZE < ordered.length ? String(offset + PAGE_SIZE) : null;
      return { sessions: page, next_cursor: next };
    },

    createSession: async (context, market) => {
      const targetMarket: CountryId = market === 'us' ? 'us' : 'in';
      if (targetMarket === 'us' && !sampleUsAccess()) throw new UsAccessDeniedError(US_ACCESS_DENIED_MESSAGE);
      const now = isoForMarket(Date.now(), targetMarket);
      const id = `sample-chat-${nextSessionId++}`;
      const session: ChatSession = {
        id,
        title: 'New chat',
        ...(targetMarket === 'us' ? { market: 'us' } : {}),
        context: context ? { ...context } : null,
        created_at: now,
        updated_at: now,
        message_count: 0,
      };
      sessions.set(id, { session, messages: [], seq: seqCounter++ });
      return cloneSession(session);
    },

    getSession: async (id) => {
      const entry = requireSession(id);
      return {
        session: cloneSession(entry.session),
        messages: entry.messages.map((message) => {
          if (!message.cross_country || sampleUsAccess()) return cloneMessage(message);
          return { ...message, text: US_ACCESS_DENIED_MESSAGE, steps: [], sources: [], cross_country: false };
        }),
      };
    },

    renameSession: async (id, title) => {
      const entry = requireSession(id);
      const clean = title.trim().slice(0, 80);
      if (!clean) throw new UnavailableError('Chat title cannot be empty.', 422);
      entry.session.title = clean;
      entry.session.updated_at = isoForMarket(Date.now(), entry.session.market ?? 'in');
      entry.seq = seqCounter++;
      return cloneSession(entry.session);
    },

    deleteSession: async (id) => {
      requireSession(id);
      sessions.delete(id);
    },

    async *send(id, text, context, signal) {
      const entry = requireSession(id);
      const market: CountryId = entry.session.market ?? 'in';
      const trimmed = text.trim();
      if (!trimmed) throw new UnavailableError('Question cannot be empty.', 422);
      if (activeRuns.has(id)) throw new BusyError('This chat is already answering.', 409);

      activeRuns.add(id);
      const startedAt = Date.now();
      const slow = slowAtOpen || isSlowMode();
      const thinkMs = slow ? SLOW_THINK_MS : NORMAL_THINK_MS;
      const tokenMs = slow ? SLOW_TOKEN_MS : NORMAL_TOKEN_MS;
      const isFirstTurn = entry.session.message_count === 0;

      const userMessage: ChatMessage = {
        id: `sample-msg-${nextMessageId++}`,
        role: 'user',
        text: trimmed,
        status: 'complete',
        steps: [],
        sources: [],
        context: context ? { ...context } : null,
        created_at: isoForMarket(startedAt, market),
        elapsed_ms: null,
      };
      const assistantMessageId = `sample-msg-${nextMessageId++}`;

      const completedSteps: ChatStep[] = [];
      let textSoFar = '';
      let stopped = signal.aborted;

      try {
        if (signal.aborted) return;
        yield { event: 'accepted', data: { user_message: cloneMessage(userMessage), assistant_message_id: assistantMessageId } };
        if (signal.aborted) stopped = true;

        const norm = trimmed.replace(/\s+/g, ' ').toLowerCase();
        const reply =
          market === 'us'
            ? selectUsReply(getUsWorld(), getWorld(), trimmed, context)
            : norm.includes('apple') || /\baapl\b/.test(norm)
              ? sampleUsAccess()
                ? crossCountryAppleOnIndia(getUsWorld())
                : { steps: [], text: US_ACCESS_DENIED_MESSAGE }
              : selectReply(getWorld(), trimmed, context);

        const checkAccess = () => {
          if ((market === 'us' || reply.crossCountry) && !sampleUsAccess()) {
            throw new UsAccessDeniedError(US_ACCESS_DENIED_MESSAGE);
          }
        };
        if (!stopped) {
          yield { event: 'status', data: { phase: 'thinking' } };
          if (!(await waitMs(thinkMs, signal)) || signal.aborted) {
            stopped = true;
          }
        }

        if (!stopped) {
          for (let i = 0; i < reply.steps.length; i++) {
            if (signal.aborted) {
              stopped = true;
              break;
            }
            checkAccess();
            const plan = reply.steps[i];
            const step: ChatStep = {
              id: `step-${i + 1}`,
              tool: plan.tool,
              label: plan.label,
              state: 'running',
              source: null,
              as_of: null,
            };
            completedSteps.push(step);
            yield { event: 'step', data: { ...step } };

            if (!(await waitMs(STEP_MS, signal)) || signal.aborted) {
              step.state = 'failed';
              stopped = true;
              break;
            }
            checkAccess();
            step.state = 'done';
            step.source = plan.source;
            step.as_of = plan.as_of;
            yield { event: 'step', data: { ...step } };
          }
        }

        if (!stopped) {
          yield { event: 'status', data: { phase: 'writing' } };
          if (signal.aborted) stopped = true;
        }

        if (!stopped) {
          for (const token of tokenize(reply.text)) {
            if (!(await waitMs(tokenMs, signal))) {
              stopped = true;
              break;
            }
            checkAccess();
            textSoFar += token;
            yield { event: 'token', data: { text: token } };
            if (signal.aborted) {
              stopped = true;
              break;
            }
          }
        }

        checkAccess();
        if (isFirstTurn) {
          entry.session.title = makeTitle(trimmed);
          if (!stopped) yield { event: 'title', data: { title: entry.session.title } };
        }

        const finishedAt = Date.now();
        const assistantMessage: ChatMessage = {
          id: assistantMessageId,
          role: 'assistant',
          text: textSoFar,
          status: stopped ? 'stopped' : 'complete',
          steps: completedSteps.map((s) => ({ ...s })),
          sources: collectSources(completedSteps),
          context: null,
          ...(reply.crossCountry ? { cross_country: true } : {}),
          created_at: isoForMarket(finishedAt, market),
          elapsed_ms: Math.max(0, finishedAt - startedAt),
        };

        entry.messages.push(userMessage, assistantMessage);
        entry.session.message_count = entry.messages.length;
        entry.session.updated_at = assistantMessage.created_at;
        entry.seq = seqCounter++;

        if (!stopped) {
          yield { event: 'done', data: { message: cloneMessage(assistantMessage) } };
        }
      } finally {
        activeRuns.delete(id);
      }
    },

    suggestions: async (sessionId, messageId) => {
      const entry = requireSession(sessionId);
      const target = entry.messages.find((m) => m.id === messageId && m.role === 'assistant');
      if (!target || target.status !== 'complete') return [];
      if (target.suggestions && target.suggestions.length > 0) return [...target.suggestions];
      const asked = new Set(
        entry.messages.filter((m) => m.role === 'user').map((m) => m.text.trim().toLowerCase()),
      );
      const targetIndex = entry.messages.indexOf(target);
      const priorUser = targetIndex > 0 ? entry.messages[targetIndex - 1] : undefined;
      const list = sampleSuggestionsFor(
        entry.session.market ?? 'in',
        asked,
        priorUser?.context ?? entry.session.context,
      );
      target.suggestions = list;
      return [...list];
    },
  };
}
