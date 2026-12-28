import type {
  PredictionBoard,
  PredictionBoardModel,
  PredictionHorizon,
  PredictionHorizonId,
  PredictionLatest,
  PredictionLatestGuess,
  PredictionReason,
  PredictionResult,
  PredictionScore,
  PredictionStockGuess,
  PredictionStockHistory,
  StockForecast,
} from '../contract';
import { NotFoundError } from '../errors';
import { addDays, SAMPLE_AS_OF } from './dates';
import { r2, rngFor } from './rng';
import { SAMPLE_SOURCE, type World } from './types';

export const SAMPLE_HORIZONS: readonly PredictionHorizon[] = [
  { id: '1D', sessions: 1, experimental: false },
  { id: '2D', sessions: 2, experimental: false },
  { id: '1W', sessions: 5, experimental: false },
  { id: '2W', sessions: 10, experimental: false },
  { id: '1M', sessions: 21, experimental: false },
  { id: '3M', sessions: 63, experimental: false },
  { id: '6M', sessions: 126, experimental: true },
  { id: '1Y', sessions: 252, experimental: true },
];

const MODELS = [
  { id: 'pooled-gb', label: 'Market-wide', version: 'v1.0', description: 'One model across all tracked stocks and market moves', active: true },
  { id: 'stock-gb', label: 'Stock-specific', version: 'v1.0', description: 'One model per stock, adding shareholding for 3M–1Y', active: true },
  { id: 'sector-gb', label: 'Sector peers', version: 'v1.0', description: 'One model per sector group using peer moves', active: true },
  { id: 'momentum_v1', label: 'Mean Reversion', version: 'v1.0', description: 'Retired short-term pullback and RSI baseline', active: false },
] as const;

const HORIZON_CALENDAR_DAYS: Record<PredictionHorizonId, number> = {
  '1D': 1,
  '2D': 3,
  '1W': 7,
  '2W': 14,
  '1M': 30,
  '3M': 91,
  '6M': 182,
  '1Y': 365,
};

function makeScore(
  counted: number,
  right: number,
  alwaysUpPct: number | null,
  upSaid: number,
  upRight: number,
  downSaid: number,
  downRight: number,
  mae: number | null,
  pending: number,
  days: number | null,
  stocks: number | null,
  periods: number | null,
  from: string | null,
  to: string | null,
): PredictionScore {
  return {
    counted,
    right,
    right_pct: counted > 0 ? r2((right / counted) * 100) : null,
    always_up_pct: alwaysUpPct,
    up_said: upSaid,
    up_right: upRight,
    down_said: downSaid,
    down_right: downRight,
    mean_abs_error_pct: mae,
    pending,
    days,
    stocks,
    periods,
    from,
    to,
  };
}

export function buildSampleForecasts(seed: number, symbol: string, close: number | null): StockForecast[] | null {
  if (close === null || close <= 0) return null;
  const rand = rngFor(seed, `forecasts:${symbol}`);
  return SAMPLE_HORIZONS.map((h) => {
    const scale = Math.sqrt(h.sessions);
    const predicted = r2((rand() - 0.48) * 1.8 * scale);
    const direction = predicted >= 0 ? 'UP' : 'DOWN';
    return {
      horizon: h.id,
      sessions: h.sessions,
      experimental: h.experimental,
      as_of_date: SAMPLE_AS_OF,
      target_date: addDays(SAMPLE_AS_OF, HORIZON_CALENDAR_DAYS[h.id]),
      direction,
      predicted_return_pct: predicted,
      implied_close: r2(close * (1 + predicted / 100)),
    };
  });
}

export function buildSampleBoard(seed: number, world: World): PredictionBoard {
  const models: PredictionBoardModel[] = MODELS.map((m, mi) => ({
    ...m,
    scores: SAMPLE_HORIZONS.map((h) => {
      const rand = rngFor(seed, `board:${m.id}:${h.id}`);
      const isLong = h.id === '6M' || h.id === '1Y';
      const isVeryShort = h.id === '1D' || h.id === '2D' || h.id === '1W';
      // Demonstrate >= 30 ranked (short horizons), < 30 "too few" (mid), and 0 pending (experimental long).
      const counted = isLong ? 0 : isVeryShort ? 90 - mi * 12 : 18 + mi * 3;
      const rightPctBase = isVeryShort ? 0.56 - mi * 0.04 : 0.51;
      const right = Math.round(counted * (rightPctBase + (rand() - 0.5) * 0.04));
      const upSaid = Math.round(counted * 0.62);
      const downSaid = Math.max(0, counted - upSaid);
      const upRight = Math.min(upSaid, Math.round(right * 0.68));
      const downRight = Math.min(downSaid, Math.max(0, right - upRight));
      const live = makeScore(
        counted,
        right,
        counted > 0 ? r2(50.8 + (rand() - 0.5) * 4) : null,
        upSaid,
        upRight,
        downSaid,
        downRight,
        counted > 0 ? r2(1.15 + Math.sqrt(h.sessions) * 0.42 + mi * 0.1) : null,
        world.stocks.length,
        isLong ? 0 : isVeryShort ? 6 : 2,
        world.stocks.length,
        isLong ? null : isVeryShort ? 6 : 2,
        isLong ? null : addDays(SAMPLE_AS_OF, -HORIZON_CALENDAR_DAYS[h.id] - 10),
        addDays(SAMPLE_AS_OF, HORIZON_CALENDAR_DAYS[h.id]),
      );

      const btCounted = 480;
      const btRight = Math.round(btCounted * (0.55 - mi * 0.03 + (rand() - 0.5) * 0.03));
      const btUpSaid = Math.round(btCounted * 0.58);
      const btDownSaid = btCounted - btUpSaid;
      const btUpRight = Math.min(btUpSaid, Math.round(btRight * 0.64));
      const btDownRight = Math.min(btDownSaid, btRight - btUpRight);
      const backtest = makeScore(
        btCounted,
        btRight,
        r2(52.1 + (rand() - 0.5) * 3),
        btUpSaid,
        btUpRight,
        btDownSaid,
        btDownRight,
        r2(1.22 + Math.sqrt(h.sessions) * 0.45 + mi * 0.12),
        0,
        null,
        null,
        24,
        '2025-12-01',
        '2026-11-30',
      );
      return { horizon: h.id, live, backtest };
    }),
  }));

  return {
    as_of: SAMPLE_AS_OF,
    source: SAMPLE_SOURCE,
    default_model: MODELS[0].id,
    horizons: [...SAMPLE_HORIZONS],
    models,
  };
}

export function buildSampleLatest(
  seed: number,
  world: World,
  model?: string,
  horizon: PredictionHorizonId = '1D',
): PredictionLatest {
  const chosenModel = MODELS.find((m) => m.id === model)?.id ?? MODELS[0].id;
  const h = SAMPLE_HORIZONS.find((x) => x.id === horizon) ?? SAMPLE_HORIZONS[0];
  const guesses: PredictionLatestGuess[] = [];
  world.stocks.forEach((s, idx) => {
    if (s.row.close === null) return;
    const rand = rngFor(seed, `latest:${chosenModel}:${h.id}:${s.row.symbol}`);
    const scale = Math.sqrt(h.sessions);
    // Keep the default 1D horizon mixed; give pooled-gb 3M a deterministic concentrated split for Playwright.
    const predicted =
      chosenModel === 'pooled-gb' && h.id === '3M'
        ? idx % 25 === 0
          ? r2(-(0.5 + rand() * 1.6 * scale))
          : r2(0.4 + rand() * 2.1 * scale)
        : r2((rand() - 0.47) * 2.2 * scale);
    const direction = predicted >= 0 ? 'UP' : 'DOWN';
    const hasPrev = rand() > 0.18;
    const prevPred = hasPrev ? r2((rand() - 0.5) * 2.0 * scale) : 0;
    guesses.push({
      symbol: s.row.symbol,
      name: s.row.name,
      logo_url: s.row.logo_url ?? null,
      as_of_date: SAMPLE_AS_OF,
      target_date: addDays(SAMPLE_AS_OF, HORIZON_CALENDAR_DAYS[h.id]),
      direction,
      predicted_return_pct: predicted,
      close: s.row.close,
      implied_close: r2(s.row.close * (1 + predicted / 100)),
      previous: hasPrev
        ? {
            as_of_date: addDays(SAMPLE_AS_OF, -1),
            direction: prevPred >= 0 ? 'UP' : 'DOWN',
            predicted_return_pct: prevPred,
          }
        : null,
    });
  });

  return {
    as_of: SAMPLE_AS_OF,
    source: SAMPLE_SOURCE,
    model: chosenModel,
    horizon: h.id,
    run_at: `${SAMPLE_AS_OF}T18:10:00+05:30`,
    guesses,
  };
}

const NOT_COUNTED_REASONS: readonly Exclude<PredictionReason, null>[] = ['repeat', 'late', 'no_price', 'price_break'];

export function buildSampleStockPredictions(
  seed: number,
  world: World,
  symbol: string,
  model?: string,
  horizon: PredictionHorizonId = '1D',
): PredictionStockHistory {
  const stock = world.stockBySymbol.get(symbol.toUpperCase());
  if (!stock) throw new NotFoundError(`FinAiMine doesn't track ${symbol}.`);
  const chosenModel = MODELS.find((m) => m.id === model)?.id ?? MODELS[0].id;
  const h = SAMPLE_HORIZONS.find((x) => x.id === horizon) ?? SAMPLE_HORIZONS[0];
  const rand = rngFor(seed, `stock-pred:${chosenModel}:${h.id}:${stock.row.symbol}`);
  const baseClose = stock.row.close ?? 1000;

  const guesses: PredictionStockGuess[] = [];
  const totalRuns = 12;
  let counted = 0;
  let right = 0;
  let upSaid = 0;
  let upRight = 0;
  let downSaid = 0;
  let downRight = 0;
  let pending = 0;
  let absErrSum = 0;

  for (let i = 0; i < totalRuns; i += 1) {
    const madeDate = addDays(SAMPLE_AS_OF, -i);
    const targetDate = addDays(madeDate, HORIZON_CALENDAR_DAYS[h.id]);
    const predicted = r2((rand() - 0.46) * 2.4 * Math.sqrt(h.sessions));
    const direction = predicted >= 0 ? 'UP' : 'DOWN';
    const close = r2(baseClose * (1 + (rand() - 0.5) * 0.06));
    let result: PredictionResult;
    let reason: PredictionReason = null;
    let realized: number | null = null;

    if (i === 0 || i === 1) {
      result = 'pending';
      pending += 1;
    } else if (i >= 2 && i <= 5) {
      // Ensure every not-counted reason is represented in sample data.
      result = 'not_counted';
      reason = NOT_COUNTED_REASONS[i - 2];
      realized = reason === 'no_price' ? null : r2((rand() - 0.5) * 3.0);
    } else {
      realized = r2((rand() - 0.45) * 3.2 * Math.sqrt(h.sessions));
      const actualUp = realized >= 0;
      const hit = (direction === 'UP' && actualUp) || (direction === 'DOWN' && !actualUp);
      result = hit ? 'right' : 'wrong';
      counted += 1;
      absErrSum += Math.abs(realized - predicted);
      if (hit) right += 1;
      if (direction === 'UP') {
        upSaid += 1;
        if (hit) upRight += 1;
      } else {
        downSaid += 1;
        if (hit) downRight += 1;
      }
    }

    guesses.push({
      as_of_date: madeDate,
      issued_at: `${madeDate}T18:${String(10 + (i % 4) * 5).padStart(2, '0')}:00+05:30`,
      target_date: targetDate,
      target_final: i !== 0,
      direction,
      predicted_return_pct: predicted,
      close,
      implied_close: r2(close * (1 + predicted / 100)),
      realized_return_pct: realized,
      result,
      reason,
    });
  }

  return {
    symbol: stock.row.symbol,
    name: stock.row.name,
    model: chosenModel,
    horizon: h.id,
    source: SAMPLE_SOURCE,
    score: makeScore(
      counted,
      right,
      counted > 0 ? 50.0 : null,
      upSaid,
      upRight,
      downSaid,
      downRight,
      counted > 0 ? r2(absErrSum / counted) : null,
      pending,
      totalRuns,
      1,
      totalRuns,
      guesses[guesses.length - 1]?.as_of_date ?? null,
      guesses[0]?.target_date ?? null,
    ),
    guesses,
  };
}
