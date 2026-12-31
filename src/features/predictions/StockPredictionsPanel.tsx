import type { Ref } from 'react';
import { Link } from 'react-router-dom';
import type { CountryId } from '../../app/country/country';
import { useCountry, useCountryPath } from '../../app/country/CountryContext';
import { Change } from '../../components/Change';
import { EmptyState } from '../../components/EmptyState';
import { Missing } from '../../components/Missing';
import { PanelError } from '../../components/PanelError';
import { Skeleton } from '../../components/Skeleton';
import type { PredictionHorizonId, PredictionStockGuess, PredictionStockHistory } from '../../data/contract';
import { dateSeenFrom } from '../../lib/format';
import { useMoney, type MoneyFormatters } from '../../lib/money';
import { PanelFrame } from '../markets/Panel';
import { formatRatio, guessWord, isFlatGuess, MIN_COUNTED_FOR_RANK, reasonText, RESULT_COPY } from './helpers';
import styles from './Predictions.module.css';

function changeFromBefore(current: PredictionStockGuess, previous: PredictionStockGuess | undefined, money: MoneyFormatters, country: CountryId): string {
  if (!previous) return 'First guess';
  const dir = previous.direction === 'UP' ? 'up' : 'down';
  if (previous.direction === current.direction && Math.abs(previous.predicted_return_pct - current.predicted_return_pct) < 0.05) {
    return 'Same as before';
  }
  if (isFlatGuess(previous, country)) return 'was no change';
  return `was ${dir} ${money.num(Math.abs(previous.predicted_return_pct), 1)}%`;
}

/** History for one stock and horizon: visual strip of outcomes plus every run with plain-word reasons. */
export function StockPredictionsPanel({
  symbol,
  horizon,
  modelLabel,
  history,
  loading = false,
  error,
  headingRef,
  onClear,
  onRetry,
}: {
  symbol?: string;
  horizon?: PredictionHorizonId;
  modelLabel?: string;
  history?: PredictionStockHistory | null;
  loading?: boolean;
  error?: unknown;
  headingRef?: Ref<HTMLHeadingElement>;
  onClear: () => void;
  onRetry: () => void;
}) {
  const { id: country } = useCountry();
  const countryPath = useCountryPath();
  const money = useMoney();
  const titleSymbol = history?.symbol ?? symbol ?? '';
  const titleHorizon = history?.horizon ?? horizon ?? '';
  const score = history?.score;
  const guesses = history?.guesses ?? [];
  const oldestFirst = [...guesses].reverse();
  const newest = guesses[0]?.as_of_date;
  const summary = !score
    ? ''
    : score.counted === 0
      ? score.pending > 0
        ? `No counted results yet · ${money.num(score.pending)} waiting`
        : 'No counted results yet'
      : score.counted < MIN_COUNTED_FOR_RANK
        ? `${formatRatio(score.right, score.counted, money.num)} right (too few to judge)`
        : `${money.num(score.right_pct, 1)}% right (${formatRatio(score.right, score.counted, money.num)})`;

  return (
    <PanelFrame
      name="Stock guess history"
      tileId="predictions.history"
      tileLabel="Guess history"
      title={`${titleSymbol} · ${titleHorizon} guess history`}
      headingRef={headingRef}
      headingTabIndex={-1}
      action={
        <div className={styles.stockActions}>
          {titleSymbol && (
            <Link className={styles.textLink} to={countryPath(`/stocks/${encodeURIComponent(titleSymbol)}`)}>
              Open chart
            </Link>
          )}
          <button type="button" className={styles.guessSymbol} onClick={onClear}>
            Close
          </button>
        </div>
      }
      onRetry={onRetry}
    >
      {error && !history ? (
        <PanelError error={error} onRetry={onRetry} />
      ) : loading || !history ? (
        <Skeleton height={220} />
      ) : (
        <>
          <div className={styles.stockHead}>
            <p className={styles.stockSummary}>
              {[history.name, modelLabel, summary].filter(Boolean).join(' \u00B7 ')}
            </p>
          </div>

          {guesses.length === 0 ? (
            <EmptyState title="No guesses for this stock yet">Runs appear here once the model covers {history.symbol}.</EmptyState>
          ) : (
            <>
          <ul className={styles.strip} aria-label="Guess outcomes over time, oldest to newest">
            {oldestFirst.map((g, idx) => {
              const info = RESULT_COPY[g.result];
              const reason = reasonText(g.reason);
              const label = `${dateSeenFrom(g.as_of_date, newest)} for ${dateSeenFrom(g.target_date, newest)}: ${guessWord(g, country)}, ${info.label}${reason ? ` (${reason})` : ''}`;
              return (
                <li key={`${g.as_of_date}-${g.issued_at}-${idx}`} className={styles.dot} data-result={g.result} title={label} aria-label={label}>
                  {info.glyph}
                </li>
              );
            })}
          </ul>

          <div className={styles.tableWrap} tabIndex={0} role="region" aria-label={`${history.symbol} guesses table`}>
            <table className={styles.table} aria-label={`${history.symbol} guesses`}>
              <thead>
                <tr>
                  <th scope="col">Made on</th>
                  <th scope="col">For</th>
                  <th scope="col">Guess</th>
                  <th scope="col">Change from before</th>
                  <th scope="col">Result</th>
                  <th scope="col" className={styles.num}>What really happened</th>
                </tr>
              </thead>
              <tbody>
                {guesses.map((g, idx) => {
                  const info = RESULT_COPY[g.result];
                  const reason = reasonText(g.reason);
                  const prior = guesses[idx + 1];
                  return (
                    <tr key={`${g.as_of_date}-${g.issued_at}-${idx}`}>
                      <td>{dateSeenFrom(g.as_of_date, newest)}</td>
                      <td>
                        {dateSeenFrom(g.target_date, newest)}
                        {!g.target_final && <span className={styles.muted}>Estimated date</span>}
                      </td>
                      <td>
                        <span className={styles.guessPrimary}>
                          <span>{guessWord(g, country)}</span>
                          <Change value={g.predicted_return_pct} pct glyph />
                        </span>
                        <span className={styles.muted}>{`Implied ${money.price(g.implied_close)}`}</span>
                        {isFlatGuess(g, country) && (
                          <span className={styles.muted}>{`Scored as ${g.direction === 'UP' ? 'up' : 'down'}`}</span>
                        )}
                      </td>
                      <td>{changeFromBefore(g, prior, money, country)}</td>
                      <td className={styles.resultCell}>
                        <span className={styles.resultBadge} data-result={g.result}>
                          <span aria-hidden="true">{info.glyph}</span>
                          <span>{info.label}</span>
                        </span>
                        {reason && <span className={styles.muted}>{reason}</span>}
                      </td>
                      <td className={styles.num}>
                        {g.realized_return_pct === null ? (
                          <Missing reason={g.result === 'pending' ? 'Target session has not closed yet' : (reason ?? 'Price unavailable')} focusable={false} />
                        ) : (
                          <Change value={g.realized_return_pct} pct glyph />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
            </>
          )}
        </>
      )}
    </PanelFrame>
  );
}
