import type {
  PredictionBoardModel,
  PredictionHorizonId,
  PredictionLatestGuess,
  PredictionPrevious,
  PredictionReason,
  PredictionResult,
  PredictionScore,
} from '../../data/contract';
import { num } from '../../lib/format';
import type { NumberText } from '../../lib/money';
import type { CountryId } from '../../app/country/country';

export const MIN_COUNTED_FOR_RANK = 30;
export const NOT_ADVICE = 'Not financial advice.';
export const PREDICTION_DRIFT_NOTE =
  'Every model adjusts for the usual rise in share prices over time. Each can predict either direction, and many stocks can get the same answer. In past tests, longer-term down guesses were wrong more often than right.';

type Guess = Pick<PredictionPrevious, 'direction' | 'predicted_return_pct'>;

/**
 * A US guess shown as 0.00%: the model sees no difference from the stock's usual move. Data still files it as up or
 * down, because a guess needs one to be scored. India's screens keep showing that direction.
 */
export function isFlatGuess(guess: Guess, country: CountryId): boolean {
  return country === 'us' && Math.abs(guess.predicted_return_pct) < 0.005;
}

export function guessWord(guess: Guess, country: CountryId): 'Up' | 'Down' | 'No change' {
  if (isFlatGuess(guess, country)) return 'No change';
  return guess.direction === 'UP' ? 'Up' : 'Down';
}

export function flatNote(count: number, total: number, format: NumberText): string {
  return `For ${format(count)} of the ${format(total)} stocks the model sees no difference from their usual move. They are in neither list.`;
}

/** Whether part of the symbol or the company name is `query`. Most US sites write `BRK.B`; its symbol here is `BRK-B`. */
export function matchesGuess(
  guess: Pick<PredictionLatestGuess, 'symbol' | 'name'>,
  query: string,
  country: CountryId,
): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  const symbol = guess.symbol.toLowerCase();
  if (symbol.includes(needle) || guess.name.toLowerCase().includes(needle)) return true;
  return country === 'us' && symbol.includes(needle.replace('.', '-'));
}

export function matchCountNote(matched: number, total: number, format: NumberText = num): string {
  const noun = total === 1 ? 'guess' : 'guesses';
  const verb = matched === 1 ? 'matches' : 'match';
  return `${format(matched)} of ${format(total)} ${noun} ${verb}`;
}

export interface DirectionConcentration {
  direction: 'up' | 'down';
  count: number;
  total: number;
  all: boolean;
}

/**
 * Reports when at least 90% of 20 or more displayed guesses share one direction.
 * Uses integer comparisons to avoid floating-point rounding at the boundary.
 */
export function directionConcentration(up: number, down: number): DirectionConcentration | null {
  const total = up + down;
  if (total < 20) return null;
  if (up * 10 >= total * 9) return { direction: 'up', count: up, total, all: up === total };
  if (down * 10 >= total * 9) return { direction: 'down', count: down, total, all: down === total };
  return null;
}

export function concentrationNote(info: DirectionConcentration, model: string, format: NumberText = num): string {
  const first = info.all
    ? `All ${format(info.total)} guesses shown point ${info.direction} for this period.`
    : `${format(info.count)} of the ${format(info.total)} guesses shown point ${info.direction} for this period.`;
  if (model !== 'pooled-gb') return first;
  return `${first} The model looks at how the whole market has moved, so many stocks often get the same answer. Read it as one view of the market, not ${format(info.total)} separate signals.`;
}

export const REASON_COPY: Record<Exclude<PredictionReason, null>, string> = {
  repeat: 'A later run the same day; the first one counts',
  late: 'Made after the next trading day had already opened',
  no_price: 'No closing price available for this session',
  price_break: 'A split or corporate action broke the price history',
};

export const RESULT_COPY: Record<PredictionResult, { label: string; glyph: string }> = {
  right: { label: 'Right', glyph: '\u2713' },
  wrong: { label: 'Wrong', glyph: '\u2715' },
  pending: { label: 'Waiting', glyph: '\u25CF' },
  not_counted: { label: 'Not counted', glyph: '\u2014' },
};

export function scoreForHorizon(model: PredictionBoardModel, horizon: PredictionHorizonId): {
  live: PredictionScore;
  backtest: PredictionScore | null;
} | null {
  const found = model.scores.find((s) => s.horizon === horizon);
  return found ? { live: found.live, backtest: found.backtest } : null;
}

export interface RankedModel {
  model: PredictionBoardModel;
  live: PredictionScore;
  backtest: PredictionScore | null;
  /** 1-based rank among models with >= 30 counted real guesses; null otherwise. */
  rank: number | null;
}

/**
 * Sorts and ranks models for one horizon. Only models with at least 30 counted real guesses
 * receive a rank, ordered by real `right_pct` descending.
 */
export function rankModels(models: readonly PredictionBoardModel[], horizon: PredictionHorizonId): RankedModel[] {
  const entries: RankedModel[] = models.flatMap((model) => {
    const score = scoreForHorizon(model, horizon);
    return score ? [{ model, live: score.live, backtest: score.backtest, rank: null }] : [];
  });
  const eligible = entries
    .filter((e) => e.live.counted >= MIN_COUNTED_FOR_RANK && e.live.right_pct !== null)
    .sort((a, b) => (b.live.right_pct as number) - (a.live.right_pct as number) || b.live.counted - a.live.counted);
  eligible.forEach((entry, idx) => {
    entry.rank = idx + 1;
  });
  const rankedIds = new Set(eligible.map((e) => e.model.id));
  const rest = entries.filter((e) => !rankedIds.has(e.model.id));
  return [...eligible, ...rest];
}

export function formatRatio(right: number, counted: number, format: NumberText = num): string {
  return `${format(right)} of ${format(counted)}`;
}

export function formatDiffPts(rightPct: number | null, alwaysUpPct: number | null): number | null {
  if (rightPct === null || alwaysUpPct === null) return null;
  return rightPct - alwaysUpPct;
}

export function formatPreviousGuess(prev: PredictionPrevious | null, country: CountryId): string {
  if (!prev) return 'First guess';
  if (isFlatGuess(prev, country)) return 'was no change';
  const dir = prev.direction === 'UP' ? 'up' : 'down';
  return `was ${dir} ${num(Math.abs(prev.predicted_return_pct), 1)}%`;
}

export function reasonText(reason: PredictionReason): string | null {
  if (reason === null) return null;
  return REASON_COPY[reason];
}

export function firstResultNote(score: PredictionScore, format: NumberText = num): string {
  if (score.pending > 0) {
    return `No real results yet · ${format(score.pending)} waiting for results`;
  }
  return 'No real results yet';
}
