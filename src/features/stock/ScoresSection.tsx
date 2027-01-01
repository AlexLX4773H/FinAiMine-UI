import { Check, Minus, X } from 'lucide-react';
import { useId } from 'react';
import { Skeleton } from '../../components/Skeleton';
import type { MagicFormulaSeries, PiotroskiCheckId, PiotroskiYear, StockDetail, StockScoresResponse } from '../../data/contract';
import { NotFoundError, UnavailableError } from '../../data/errors';
import { useStockScores } from '../../data/queries';
import { fullDate } from '../../lib/format';
import { useMoney } from '../../lib/money';
import { Explain } from '../glossary/Explain';
import { MAGIC_EXCLUDED, MAGIC_UNRANKED, NO_ANNUAL_FIGURES, PIOTROSKI_UNSCORED } from '../glossary/scoreNotes';
import styles from './ScoresSection.module.css';

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

const ETF_PATTERN = /\betf\b/i;

const PIOTROSKI_CHECKS: ReadonlyArray<{ id: PiotroskiCheckId; label: string }> = [
  { id: 'profit', label: 'Positive net profit' },
  { id: 'cash_flow', label: 'Positive operating cash flow' },
  { id: 'roa_up', label: 'Return on assets rose' },
  { id: 'cash_over_profit', label: 'Cash flow beat net profit' },
  { id: 'debt_down', label: 'Long-term debt ratio fell' },
  { id: 'liquidity_up', label: 'Current ratio rose' },
  { id: 'no_new_shares', label: 'No new shares issued' },
  { id: 'margin_up', label: 'Gross margin rose' },
  { id: 'turnover_up', label: 'Asset turnover rose' },
];

export function isEtfDetail(detail: StockDetail): boolean {
  return (
    ETF_PATTERN.test(detail.name) ||
    Boolean(detail.fundamentals?.sector && ETF_PATTERN.test(detail.fundamentals.sector)) ||
    Boolean(detail.fundamentals?.industry && ETF_PATTERN.test(detail.fundamentals.industry))
  );
}

/** A fund is not always named as one: nothing to score, and no earnings of its own either. */
export function hasNothingToScore(detail: StockDetail, scores: StockScoresResponse | undefined): boolean {
  return (
    scores !== undefined &&
    scores.piotroski.length === 0 &&
    scores.magic.points.length === 0 &&
    scores.magic.reason !== 'sector' &&
    (detail.fundamentals?.eps ?? null) === null
  );
}

/** True when the server has no `/scores` route (404 from an older server) or doesn't track the symbol. */
export function isScoresUnavailableError(error: unknown): boolean {
  return error instanceof NotFoundError || (error instanceof UnavailableError && error.status === 404);
}

function yearToLabel(periodEnd: string): string {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(periodEnd);
  if (!match) return `Year to ${periodEnd}`;
  const month = SHORT_MONTHS[Number(match[2]) - 1];
  return month ? `Year to ${month} ${match[1]}` : `Year to ${periodEnd}`;
}

function CheckState({ value }: { value: boolean | null }) {
  if (value === true) {
    return (
      <span className={`${styles.checkState} ${styles.statePass}`}>
        <Check size={14} strokeWidth={1.75} aria-hidden="true" />
        Passed
      </span>
    );
  }
  if (value === false) {
    return (
      <span className={`${styles.checkState} ${styles.stateFail}`}>
        <X size={14} strokeWidth={1.75} aria-hidden="true" />
        Not passed
      </span>
    );
  }
  return (
    <span className={`${styles.checkState} ${styles.stateUnknown}`}>
      <Minus size={14} strokeWidth={1.75} aria-hidden="true" />
      Not known
    </span>
  );
}

function PiotroskiBlock({ detail, years }: { detail: StockDetail; years: readonly PiotroskiYear[] }) {
  const headingId = useId();
  // The newest year whose results were out by the session on screen, as in the stock list.
  const asOf = detail.as_of;
  const latest = years.filter((y) => asOf === null || y.known_from <= asOf).pop() ?? null;
  const knownText = latest
    ? `Known from ${fullDate(latest.known_from)}${latest.known_from_estimated ? ' (estimated)' : ''}`
    : null;

  return (
    <div className={styles.group} role="group" aria-labelledby={headingId}>
      <div className={styles.groupHead}>
        <h3 id={headingId} className={styles.groupTitle}>
          <Explain term="piotroski">Piotroski F-score</Explain>
        </h3>
      </div>
      {latest === null ? (
        <p className={styles.note}>{NO_ANNUAL_FIGURES}</p>
      ) : (
        <>
          <div className={styles.headline}>
            {latest.score !== null ? (
              <span className={styles.score}>{`${latest.score} of 9`}</span>
            ) : (
              <p className={styles.note}>{PIOTROSKI_UNSCORED}</p>
            )}
            <p className={styles.meta}>{`${yearToLabel(latest.period_end)} · ${knownText}`}</p>
          </div>
          <ul className={styles.checks} aria-label="Piotroski checks">
            {PIOTROSKI_CHECKS.map(({ id, label }) => (
              <li key={id} className={styles.checkRow}>
                <span className={styles.checkLabel}>{label}</span>
                <CheckState value={latest.checks[id]} />
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function MagicBlock({ magic, hasYears }: { magic: MagicFormulaSeries; hasYears: boolean }) {
  const headingId = useId();
  const money = useMoney();
  const latest = magic.points.length > 0 ? magic.points[magic.points.length - 1] : null;

  return (
    <div className={styles.group} role="group" aria-labelledby={headingId}>
      <div className={styles.groupHead}>
        <h3 id={headingId} className={styles.groupTitle}>
          <Explain term="magic_formula">Magic Formula</Explain>
        </h3>
      </div>
      {magic.reason === 'sector' ? (
        <p className={styles.note}>{MAGIC_EXCLUDED}</p>
      ) : latest === null ? (
        <p className={styles.note}>{hasYears ? MAGIC_UNRANKED : NO_ANNUAL_FIGURES}</p>
      ) : magic.reason === 'no_data' ? (
        <>
          <p className={styles.note}>{MAGIC_UNRANKED}</p>
          <p className={styles.meta}>{`Last ranked on ${fullDate(latest.date)}: rank ${latest.rank} of ${latest.ranked}`}</p>
        </>
      ) : (
        <>
          <div className={styles.headline}>
            <span className={styles.score}>{`Rank ${latest.rank} of ${latest.ranked}`}</span>
          </div>
          <dl className={styles.list}>
            <div className={styles.row}>
              <dt className={styles.rowLabel}>Earnings yield</dt>
              <dd className={styles.rowValue}>{`${money.num(latest.earnings_yield_pct, 1)}%`}</dd>
            </div>
            <div className={styles.row}>
              <dt className={styles.rowLabel}>Return on capital</dt>
              <dd className={styles.rowValue}>{`${money.num(latest.return_on_capital_pct, 1)}%`}</dd>
            </div>
            <div className={styles.row}>
              <dt className={styles.rowLabel}>Ranking day</dt>
              <dd className={styles.rowValue}>{fullDate(latest.date)}</dd>
            </div>
          </dl>
        </>
      )}
    </div>
  );
}

/** Piotroski F-score and Magic Formula rankings inside the Stock Details dock. */
export function ScoresSection({ detail, enabled }: { detail: StockDetail; enabled: boolean }) {
  const query = useStockScores(detail.symbol, enabled);

  if (query.isLoading) {
    return (
      <div className={styles.root} role="status" aria-busy="true" aria-label="Loading scores">
        <Skeleton height={52} />
        <Skeleton height={160} />
        <Skeleton height={72} />
      </div>
    );
  }

  if (query.isError) {
    if (isScoresUnavailableError(query.error)) return null;
    return (
      <div className={styles.errorRow}>
        <p className={styles.note}>Scores couldn&apos;t be loaded right now.</p>
        <button type="button" className={styles.textBtn} onClick={() => void query.refetch()}>
          Try again
        </button>
      </div>
    );
  }

  const data = query.data;
  if (!data) return null;

  return (
    <div className={styles.root}>
      <PiotroskiBlock detail={detail} years={data.piotroski} />
      <MagicBlock magic={data.magic} hasYears={data.piotroski.length > 0} />
    </div>
  );
}
