import { useMemo, useState } from 'react';
import { useCountry } from '../../app/country/CountryContext';
import { Change } from '../../components/Change';
import { EmptyState } from '../../components/EmptyState';
import { MiniAreaChart } from '../../components/MiniAreaChart';
import { Missing } from '../../components/Missing';
import { Segmented } from '../../components/Segmented';
import { Skeleton } from '../../components/Skeleton';
import type { MarketOverview, NiftyOverview } from '../../data/contract';
import { sessionDate } from '../../lib/format';
import { useMoney } from '../../lib/money';
import { Explain } from '../glossary/Explain';
import { barsInRange, effectiveRange, isAvailable, RANGES, type RangeId } from './niftyRange';
import styles from './NiftyPanel.module.css';
import { OverviewPanel } from './Panel';

const DEFAULT_RANGE: RangeId = '3M';
const CHART_HEIGHT = 168;
const SHORT_HISTORY = 'Longer ranges need more history than the warehouse has so far.';

function Figures({ nifty }: { nifty: NiftyOverview }) {
  const money = useMoney();
  return (
    <div className={styles.figures}>
      <div className={styles.figure}>
        <span className={styles.caption}>
          <Explain term="close">Close</Explain>
        </span>
        <span className={styles.level}>
          {nifty.close == null ? <Missing reason="No close for the latest session yet" /> : money.level(nifty.close)}
        </span>
      </div>
      <div className={styles.figure}>
        <span className={styles.caption}>
          <Explain term="day_change" value={nifty.change_pct}>
            Day change
          </Explain>
        </span>
        <span className={styles.move}>
          <Change value={nifty.change} />
          <Change value={nifty.change_pct} pct glyph />
        </span>
      </div>
    </div>
  );
}

function NiftyBody({ nifty, range }: { nifty: NiftyOverview; range: RangeId }) {
  const country = useCountry();
  const money = useMoney();
  const points = useMemo(() => {
    return barsInRange(nifty.bars_1y, range).map((b) => ({ date: b.date, value: b.close }));
  }, [nifty.bars_1y, range]);
  return (
    <div className={styles.body}>
      <Figures nifty={nifty} />
      {points.some((p) => p.value != null) ? (
        <MiniAreaChart
          points={points}
          label={`${country.indexName} close`}
          formatValue={money.level}
          formatDate={sessionDate}
          formatTick={(v) => money.num(v, 0)}
          height={CHART_HEIGHT}
        />
      ) : (
        <EmptyState title="No index history yet">{`The chart appears once the warehouse holds ${country.indexName} closes.`}</EmptyState>
      )}
    </div>
  );
}

function NiftySkeleton() {
  return (
    <div className={`${styles.body} ${styles.reserve}`} aria-hidden="true">
      <div className={styles.figures}>
        <Skeleton width={120} height={44} />
        <Skeleton width={140} height={44} />
      </div>
      <Skeleton height={CHART_HEIGHT + 20} />
    </div>
  );
}

const selectNifty = (o: MarketOverview) => o.nifty;

/** The index: its level and day's move, and its closes over a range you choose. On this chart the index is the subject, so it is gold. */
export function NiftyPanel() {
  const country = useCountry();
  const [range, setRange] = useState<RangeId>(DEFAULT_RANGE);
  return (
    <OverviewPanel
      name={country.indexName}
      title={country.indexName}
      tileId="markets.nifty"
      tileLabel={country.indexName}
      className={styles.panel}
      select={selectNifty}
      isEmpty={(n) => n.close == null && n.bars_1y.length === 0}
      empty={<EmptyState title={`No ${country.indexName} data yet`}>The index appears once the warehouse holds a session.</EmptyState>}
      skeleton={<NiftySkeleton />}
      action={(nifty) => (
        <div className={styles.ranges}>
          <Segmented
            label="Range"
            value={effectiveRange(nifty.bars_1y, range) ?? range}
            onValueChange={setRange}
            options={RANGES.map((r) => ({ value: r.value, label: r.label, disabled: !isAvailable(nifty.bars_1y, r.months) }))}
          />
        </div>
      )}
    >
      {(nifty) => (
        <>
          <NiftyBody nifty={nifty} range={range} />
          {RANGES.some((r) => !isAvailable(nifty.bars_1y, r.months)) && <p className={styles.note}>{SHORT_HISTORY}</p>}
        </>
      )}
    </OverviewPanel>
  );
}
