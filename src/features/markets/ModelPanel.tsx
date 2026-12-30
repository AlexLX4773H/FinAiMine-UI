import { Link } from 'react-router-dom';
import { useCountryPath } from '../../app/country/CountryContext';
import { EmptyState } from '../../components/EmptyState';
import { Change } from '../../components/Change';
import { Missing } from '../../components/Missing';
import { Skeleton } from '../../components/Skeleton';
import type { MarketOverview, OverviewModel, TopEstimate } from '../../data/contract';
import { shortDate } from '../../lib/format';
import { useMoney } from '../../lib/money';
import { Explain } from '../glossary/Explain';
import styles from './ModelPanel.module.css';
import { OverviewPanel } from './Panel';

const NOT_ADVICE = 'Not financial advice.';
const NOT_IN_WAREHOUSE = 'Not in the warehouse yet';
const NOTHING_TO_LIST = 'No stock has an estimate to list right now.';

function Accuracy({ model }: { model: OverviewModel }) {
  const money = useMoney();
  const { test_direction_accuracy_pct: tested, baseline_direction_accuracy_pct: baseline } = model;
  const label = (
    <Explain term="direction_accuracy" value={tested}>
      Direction accuracy
    </Explain>
  );
  if (tested == null && baseline == null) {
    return (
      <p className={styles.line}>
        {label}: <Missing reason={NOT_IN_WAREHOUSE} />
      </p>
    );
  }
  // One of the two can be missing; the one that is there is still shown.
  return (
    <p className={styles.line}>
      {label}
      {': '}
      {tested == null ? <Missing reason={NOT_IN_WAREHOUSE} /> : `${money.num(tested, 1)}% right`}
      {' vs '}
      {baseline == null ? <Missing reason={NOT_IN_WAREHOUSE} /> : `${money.num(baseline, 1)}%`}
      {' '}
      <Explain term="baseline">always guessing up</Explain>
      {' (median across stocks).'}
    </p>
  );
}

function Estimates({ title, glyph, rows }: { title: string; glyph: string; rows: readonly TopEstimate[] }) {
  const countryPath = useCountryPath();
  const money = useMoney();
  return (
    <div className={styles.group}>
      <h3 className={styles.groupTitle}>
        <span className={styles.glyph} data-way={glyph === '\u25B2' ? 'up' : 'down'} aria-hidden="true">
          {glyph}
        </span>
        {title}
      </h3>
      <p className={styles.caption}>Estimate, implied close</p>
      <ul className={styles.rows} aria-label={`${title} estimates`}>
        {rows.map((r) => (
          <li key={r.symbol} className={styles.row}>
            <Link className={styles.symbol} to={countryPath(`/stocks/${encodeURIComponent(r.symbol)}`)} title={r.name}>
              {r.symbol}
            </Link>
            <Change value={r.predicted_return_pct} pct />
            <span className={styles.close} title="Implied close">
              {money.price(r.implied_close)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ModelBody({ model }: { model: OverviewModel }) {
  const countryPath = useCountryPath();
  const money = useMoney();
  const hasLists = model.top_up.length + model.top_down.length > 0;
  return (
    <div className={styles.body}>
      <div className={styles.status}>
        <p className={styles.lead}>
          {`${money.num(model.rows_beating)} of ${money.num(model.rows_total)} stocks beat the baseline (better direction than always guessing "up" and lower error than zero).`}
        </p>
        <Accuracy model={model} />
      </div>
      {!hasLists && <p className={styles.line}>{NOTHING_TO_LIST}</p>}
      {hasLists && (
        <>
          <p className={styles.heading}>
            <Explain term="model_estimate">Largest estimates</Explain>
            {model.as_of_date && <span className={styles.asOf}>{`, model run of ${shortDate(model.as_of_date)}`}</span>}
          </p>
          <div className={styles.groups}>
            {model.top_up.length > 0 && <Estimates title="Largest up" glyph={'\u25B2'} rows={model.top_up} />}
            {model.top_down.length > 0 && <Estimates title="Largest down" glyph={'\u25BC'} rows={model.top_down} />}
          </div>
        </>
      )}
      <Link className={styles.symbol} to={countryPath('/predictions')}>
        See all predictions {'\u2192'}
      </Link>
      <p className={styles.advice}>{NOT_ADVICE}</p>
    </div>
  );
}

function ModelSkeleton() {
  return (
    <div className={`${styles.body} ${styles.reserve}`} aria-hidden="true">
      <Skeleton width="85%" height={20} />
      <Skeleton width="70%" height={20} />
      <Skeleton height={112} />
    </div>
  );
}

const selectModel = (o: MarketOverview) => o.model;

/** The price-direction model, and only while it beats a plain "no change" guess. Estimates are hidden the rest of the time. */
export function ModelPanel() {
  return (
    <OverviewPanel
      name="Model"
      title="Market-wide · next session"
      tileId="markets.model"
      tileLabel="Model"
      select={selectModel}
      isEmpty={(m) => m === null || m.rows_total === 0}
      empty={<EmptyState title="No model estimates yet">Estimates appear after the daily model run has finished.</EmptyState>}
      skeleton={<ModelSkeleton />}
    >
      {(model) => (model ? <ModelBody model={model} /> : null)}
    </OverviewPanel>
  );
}
