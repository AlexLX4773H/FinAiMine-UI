import { useMemo, useState } from 'react';
import { Change } from '../../components/Change';
import { EmptyState } from '../../components/EmptyState';
import { MiniAreaChart } from '../../components/MiniAreaChart';
import { Missing } from '../../components/Missing';
import { Segmented } from '../../components/Segmented';
import { Skeleton } from '../../components/Skeleton';
import type { MarketOverview, NiftyOverview } from '../../data/contract';
import { level, num, sessionDate } from '../../lib/format';
import { Explain } from '../glossary/Explain';
import { barsFor, isAvailable, RANGES, type RangeId } from './niftyRange';
import styles from './NiftyPanel.module.css';
import { OverviewPanel } from './Panel';

const DEFAULT_RANGE: RangeId = '3M';
const CHART_HEIGHT = 168;
const SHORT_HISTORY = 'Longer ranges need more history than the warehouse has so far.';

/** The range to draw: the one asked for if the history reaches back that far, else the longest that does, else all of it. */
function effectiveRange(bars: NiftyOverview['bars_1y'], wanted: RangeId): RangeId | null {
  const available = RANGES.filter((r) => isAvailable(bars, r.months));
  if (available.some((r) => r.value === wanted)) return wanted;
  return available.length > 0 ? available[available.length - 1].value : null;
}

function Figures({ nifty }: { nifty: NiftyOverview }) {
  return (
    <div className={styles.figures}>
      <div className={styles.figure}>
        <span className={styles.caption}>
          <Explain term="close">Close</Explain>
        </span>
        <span className={styles.level}>
          {nifty.close == null ? <Missing reason="No close for the latest session yet" /> : level(nifty.close)}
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
  const points = useMemo(() => {
    const months = RANGES.find((r) => r.value === effectiveRange(nifty.bars_1y, range))?.months;
    const bars = months === undefined ? nifty.bars_1y : barsFor(nifty.bars_1y, months);
    return bars.map((b) => ({ date: b.date, value: b.close }));
  }, [nifty.bars_1y, range]);
  return (
    <div className={styles.body}>
      <Figures nifty={nifty} />
      {points.some((p) => p.value != null) ? (
        <MiniAreaChart
          points={points}
          label="Nifty 50 close"
          formatValue={level}
          formatDate={sessionDate}
          formatTick={(v) => num(v, 0)}
          height={CHART_HEIGHT}
        />
      ) : (
        <EmptyState title="No index history yet">The chart appears once the warehouse holds Nifty 50 closes.</EmptyState>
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
  const [range, setRange] = useState<RangeId>(DEFAULT_RANGE);
  return (
    <OverviewPanel
      name="Nifty 50"
      title="Nifty 50"
      className={styles.panel}
      select={selectNifty}
      isEmpty={(n) => n.close == null && n.bars_1y.length === 0}
      empty={<EmptyState title="No Nifty 50 data yet">The index appears once the warehouse holds a session.</EmptyState>}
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
