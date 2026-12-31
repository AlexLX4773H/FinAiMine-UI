import { Change } from '../../components/Change';
import { Missing } from '../../components/Missing';
import { Skeleton } from '../../components/Skeleton';
import type { PredictionBoardModel, PredictionHorizonId, PredictionScore } from '../../data/contract';
import { fullDate } from '../../lib/format';
import { useMoney, type NumberText } from '../../lib/money';
import { PanelFrame } from '../markets/Panel';
import {
  firstResultNote,
  formatDiffPts,
  formatRatio,
  MIN_COUNTED_FOR_RANK,
  rankModels,
} from './helpers';
import styles from './Predictions.module.css';

const NO_VALUE = 'Not enough results yet';

function RightCell({ score, live }: { score: PredictionScore; live: boolean }) {
  const money = useMoney();
  if (score.counted === 0) {
    return (
      <td className={styles.num}>
        <span className={`${styles.muted} ${styles.firstNote}`}>{live ? firstResultNote(score, money.num) : 'No past test results'}</span>
      </td>
    );
  }
  if (score.counted < MIN_COUNTED_FOR_RANK) {
    return (
      <td className={styles.num}>
        <span>Too few to judge</span>
        <span className={styles.muted}>{formatRatio(score.right, score.counted, money.num)}</span>
      </td>
    );
  }
  return (
    <td className={styles.num}>
      <span>{score.right_pct === null ? <Missing reason={NO_VALUE} focusable={false} /> : `${money.num(score.right_pct, 1)}%`}</span>
      <span className={styles.muted}>{formatRatio(score.right, score.counted, money.num)}</span>
    </td>
  );
}

function SideRatio({ right, said }: { right: number; said: number }) {
  const money = useMoney();
  if (said === 0) return <Missing reason="No guesses in this direction" focusable={false} />;
  return <>{formatRatio(right, said, money.num)}</>;
}

function ScoreTable({
  label,
  rows,
  selectedModel,
  onSelectModel,
  live,
}: {
  label: string;
  rows: ReadonlyArray<{ model: PredictionBoardModel; score: PredictionScore; rank: number | null }>;
  selectedModel: string;
  onSelectModel: (id: string) => void;
  live: boolean;
}) {
  const money = useMoney();
  return (
    <div className={styles.tableWrap} tabIndex={0} role="region" aria-label={`${label} table`}>
      <table className={styles.table} aria-label={label}>
        <thead>
          <tr>
            {live && <th scope="col">Rank</th>}
            <th scope="col">Model</th>
            <th scope="col" className={styles.num}>Right</th>
            <th scope="col" className={styles.num}>Always up</th>
            <th scope="col" className={styles.num}>Difference</th>
            <th scope="col" className={styles.num}>Up right</th>
            <th scope="col" className={styles.num}>Down right</th>
            <th scope="col" className={styles.num}>Avg error</th>
            {live && <th scope="col" className={styles.num}>Waiting</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ model, score, rank }) => {
            const diff = score.counted >= MIN_COUNTED_FOR_RANK ? formatDiffPts(score.right_pct, score.always_up_pct) : null;
            const selected = model.id === selectedModel;
            return (
              <tr
                key={model.id}
                className={styles.modelRow}
                data-selected={selected ? 'true' : undefined}
                onClick={() => onSelectModel(model.id)}
              >
                {live && <td className={styles.rankCell}>{rank ?? <Missing reason="Needs at least 30 counted guesses to rank" focusable={false} />}</td>}
                <th scope="row">
                  <button
                    type="button"
                    className={styles.modelBtn}
                    aria-pressed={selected}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectModel(model.id);
                    }}
                  >
                    <span>{model.label}</span>
                    {model.active ? (
                      <span className={styles.activeBadge}>Active</span>
                    ) : (
                      <span className={styles.histBadge}>Historical</span>
                    )}
                  </button>
                  <span className={styles.modelMeta}>{`Version ${model.version.replace(/^v/i, '')}`}</span>
                </th>
                <RightCell score={score} live={live} />
                <td className={styles.num}>
                  {score.always_up_pct === null ? <Missing reason={NO_VALUE} focusable={false} /> : `${money.num(score.always_up_pct, 1)}%`}
                </td>
                <td className={styles.num}>
                  {diff === null ? (
                    <Missing reason="Needs at least 30 counted guesses" focusable={false} />
                  ) : (
                    <Change value={diff} pts />
                  )}
                </td>
                <td className={styles.num}>
                  <SideRatio right={score.up_right} said={score.up_said} />
                </td>
                <td className={styles.num}>
                  <SideRatio right={score.down_right} said={score.down_said} />
                </td>
                <td className={styles.num}>
                  {score.mean_abs_error_pct === null ? (
                    <Missing reason={NO_VALUE} focusable={false} />
                  ) : (
                    `${money.num(score.mean_abs_error_pct, 2)}%`
                  )}
                </td>
                {live && <td className={styles.num}>{money.num(score.pending)}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function backtestGroupMeta(rows: ReadonlyArray<{ score: PredictionScore }>, format: NumberText): string {
  const periods = rows.reduce((max, r) => (r.score.periods !== null && r.score.periods > max ? r.score.periods : max), 0);
  const froms = rows.map((r) => r.score.from).filter((d): d is string => d !== null).sort();
  const tos = rows.map((r) => r.score.to).filter((d): d is string => d !== null).sort();
  const from = froms[0] ?? null;
  const to = tos[tos.length - 1] ?? null;
  const parts: string[] = [];
  if (periods > 0) {
    parts.push(`${format(periods)} ${periods === 1 ? 'period' : 'periods'}`);
  }
  if (from && to && from !== to) {
    parts.push(`${fullDate(from)} \u2013 ${fullDate(to)}`);
  } else if (from) {
    parts.push(fullDate(from));
  } else if (to) {
    parts.push(`to ${fullDate(to)}`);
  }
  parts.push('Separate from real guesses');
  return parts.join(' \u00B7 ');
}

function ScoreCardTitle({
  label,
  horizon,
  experimental,
}: {
  label: string;
  horizon: PredictionHorizonId;
  experimental: boolean;
}) {
  return (
    <>
      {`${label} \u00B7 ${horizon}`}
      {experimental && (
        <>
          {' '}
          <span className={styles.badge}>Experimental</span>
        </>
      )}
    </>
  );
}

/** Two separate score cards (real guesses and past-price tests); never mixed or summed. */
export function LeaderboardPanel({
  models,
  horizon,
  experimental,
  selectedModel,
  loading = false,
  onSelectModel,
  onRetry,
}: {
  models: readonly PredictionBoardModel[];
  horizon: PredictionHorizonId;
  experimental: boolean;
  selectedModel: string;
  loading?: boolean;
  onSelectModel: (id: string) => void;
  onRetry: () => void;
}) {
  const money = useMoney();
  const ranked = rankModels(models, horizon);
  const liveRows = ranked.map((r) => ({ model: r.model, score: r.live, rank: r.rank }));
  const backtestRows = ranked.flatMap((r) => (r.backtest ? [{ model: r.model, score: r.backtest, rank: null }] : []));
  const liveDays = liveRows.reduce((max, r) => (r.score.days !== null && r.score.days > max ? r.score.days : max), 0);

  return (
    <>
      <PanelFrame
        name="Real guesses"
        tileId="predictions.live"
        tileLabel="Real guesses"
        title={<ScoreCardTitle label="Real guesses" horizon={horizon} experimental={experimental} />}
        onRetry={onRetry}
      >
        {loading ? (
          <Skeleton height={160} />
        ) : (
          <>
            <p className={styles.boardMeta}>
              {liveDays > 0 ? `${money.num(liveDays)} ${liveDays === 1 ? 'day' : 'days'} tracked · Ranked with 30+ counted` : 'Ranked with 30+ counted'}
            </p>
            <ScoreTable
              label="Real guesses"
              rows={liveRows}
              selectedModel={selectedModel}
              onSelectModel={onSelectModel}
              live
            />
          </>
        )}
      </PanelFrame>

      <PanelFrame
        name="Tested on past prices"
        tileId="predictions.backtest"
        tileLabel="Tested on past prices"
        title={<ScoreCardTitle label="Tested on past prices" horizon={horizon} experimental={experimental} />}
        onRetry={onRetry}
      >
        {loading ? (
          <Skeleton height={160} />
        ) : (
          <>
            <p className={styles.boardMeta}>{backtestGroupMeta(backtestRows, money.num)}</p>
            {backtestRows.length > 0 ? (
              <ScoreTable
                label="Tested on past prices"
                rows={backtestRows}
                selectedModel={selectedModel}
                onSelectModel={onSelectModel}
                live={false}
              />
            ) : (
              <p className={styles.note}>No past-price test results for this horizon.</p>
            )}
          </>
        )}
      </PanelFrame>
    </>
  );
}
