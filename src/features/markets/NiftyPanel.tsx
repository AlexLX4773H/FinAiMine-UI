import { useCallback, useMemo, useState } from 'react';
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
import { IndexSwitch } from './IndexSwitch';
import indexStyles from './IndexSwitch.module.css';
import { barsInRange, effectiveRange, isAvailable, RANGES, type RangeId } from './niftyRange';
import styles from './NiftyPanel.module.css';
import { OverviewPanel } from './Panel';
import { resolveMarketIndex, useMarketIndex, type ResolvedMarketIndex } from './useMarketIndex';

const DEFAULT_RANGE: RangeId = '3M';
const CHART_HEIGHT = 168;
const SHORT_HISTORY = 'Longer ranges need more history than the warehouse has so far.';

interface IndexSlice extends ResolvedMarketIndex {
  isMain: boolean;
}

function Figures({ index }: { index: NiftyOverview }) {
  const money = useMoney();
  return (
    <div className={styles.figures}>
      <div className={styles.figure}>
        <span className={styles.caption}>
          <Explain term="close">Close</Explain>
        </span>
        <span className={styles.level}>
          {index.close == null ? <Missing reason="No close for the latest session yet" /> : money.level(index.close)}
        </span>
      </div>
      <div className={styles.figure}>
        <span className={styles.caption}>
          <Explain term="day_change" value={index.change_pct}>
            Day change
          </Explain>
        </span>
        <span className={styles.move}>
          <Change value={index.change} />
          <Change value={index.change_pct} pct glyph />
        </span>
      </div>
    </div>
  );
}

function IndexBody({ index, indexName, range }: { index: NiftyOverview; indexName: string; range: RangeId }) {
  const money = useMoney();
  const points = useMemo(() => {
    return barsInRange(index.bars_1y, range).map((b) => ({ date: b.date, value: b.close }));
  }, [index.bars_1y, range]);
  return (
    <div className={styles.body}>
      <Figures index={index} />
      {points.some((p) => p.value != null) ? (
        <MiniAreaChart
          points={points}
          label={`${indexName} close`}
          formatValue={money.level}
          formatDate={sessionDate}
          formatTick={(v) => money.num(v, 0)}
          height={CHART_HEIGHT}
        />
      ) : (
        <EmptyState title="No index history yet">{`The chart appears once the warehouse holds ${indexName} closes.`}</EmptyState>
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

/** The chosen index: its level and day's move, and its closes over a range you choose. On this chart the index is the subject, so it is gold. */
export function NiftyPanel() {
  const { country, requestedId, resolved, setIndex } = useMarketIndex();
  const [range, setRange] = useState<RangeId>(DEFAULT_RANGE);
  const indexName = resolved?.name ?? country.indexName;
  const select = useCallback(
    (o: MarketOverview): IndexSlice => resolveMarketIndex(o, country, requestedId),
    [country, requestedId],
  );
  const hasMapStocks = Boolean(resolved && !resolved.isMain && resolved.hasMapStocks);
  return (
    <OverviewPanel
      name={indexName}
      title={indexName}
      tileId="markets.nifty"
      tileLabel={indexName}
      className={styles.panel}
      select={select}
      isEmpty={(s) => s.data.close == null && s.data.bars_1y.length === 0}
      keepActionWhenEmpty
      empty={
        hasMapStocks ? (
          <EmptyState title={`No ${indexName} prices yet`}>
            {`Prices appear once the warehouse holds a session for ${indexName}. The map below still shows its stocks.`}
          </EmptyState>
        ) : (
          <EmptyState title={`No ${indexName} data yet`}>The index appears once the warehouse holds a session.</EmptyState>
        )
      }
      skeleton={<NiftySkeleton />}
      action={(slice, empty) => {
        if (!slice.hasChoice && empty) return null;
        return (
          <div className={indexStyles.controls}>
            {slice.hasChoice && <IndexSwitch options={slice.options} value={slice.id} onValueChange={setIndex} />}
            {!empty && (
              <div className={styles.ranges}>
                <Segmented
                  label="Range"
                  value={effectiveRange(slice.data.bars_1y, range) ?? range}
                  onValueChange={setRange}
                  options={RANGES.map((r) => ({ value: r.value, label: r.label, disabled: !isAvailable(slice.data.bars_1y, r.months) }))}
                />
              </div>
            )}
          </div>
        );
      }}
    >
      {(slice) => (
        <>
          <IndexBody index={slice.data} indexName={slice.name} range={range} />
          {RANGES.some((r) => !isAvailable(slice.data.bars_1y, r.months)) && <p className={styles.note}>{SHORT_HISTORY}</p>}
        </>
      )}
    </OverviewPanel>
  );
}
