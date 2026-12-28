import { EmptyState } from '../../components/EmptyState';
import { Skeleton } from '../../components/Skeleton';
import { SpikeMark } from '../../components/SpikeMark';
import type { Breadth as BreadthCounts, MarketOverview } from '../../data/contract';
import { num } from '../../lib/format';
import { Explain } from '../glossary/Explain';
import styles from './Breadth.module.css';
import { OverviewPanel } from './Panel';
import { BarLegend, StackedBar } from './StackedBar';

const reported = (b: BreadthCounts) => b.up + b.down + b.unchanged;

function BreadthBody({ breadth }: { breadth: BreadthCounts }) {
  const { up, down, unchanged, delivery_spikes: spikes } = breadth;
  if (!reported(breadth)) {
    return <EmptyState title="No one-day returns available">All {num(breadth.missing)} tracked stocks lack a one-day return.</EmptyState>;
  }
  return (
    <div className={styles.body}>
      {breadth.missing > 0 && (
        <p className={styles.counts}>
          One-day returns available for {num(reported(breadth))} of {num(reported(breadth) + breadth.missing)} stocks.
        </p>
      )}
      <p className={styles.counts}>{`${num(up)} up · ${num(down)} down · ${num(unchanged)} unchanged`}</p>
      <StackedBar
        label={`${num(up)} up, ${num(down)} down, ${num(unchanged)} unchanged, out of ${num(reported(breadth))} stocks`}
        segments={[
          { key: 'up', tone: 'up', count: up },
          { key: 'down', tone: 'down', count: down },
          { key: 'unchanged', tone: 'neutral', count: unchanged },
        ]}
      />
      <BarLegend
        items={[
          { key: 'up', tone: 'up', label: 'Up' },
          { key: 'down', tone: 'down', label: 'Down' },
          { key: 'unchanged', tone: 'neutral', label: 'Unchanged' },
        ]}
      />
      <p className={styles.spikes}>
        <Explain term="delivery_spike">Delivery spikes</Explain> in the last session:
        <span className={styles.spikeCount}>{num(spikes)}</span>
        <SpikeMark label={false} />
      </p>
    </div>
  );
}

function BreadthSkeleton() {
  return (
    <div className={`${styles.body} ${styles.reserve}`} aria-hidden="true">
      <Skeleton width="70%" height={20} />
      <Skeleton height={28} />
      <Skeleton width="55%" height={20} />
    </div>
  );
}

const selectBreadth = (o: MarketOverview) => o.breadth;

/** How many of the 50 rose, fell or held, and how many saw a delivery spike. */
export function Breadth() {
  return (
    <OverviewPanel
      name="Breadth"
      title="Breadth"
      tileId="markets.breadth"
      tileLabel="Breadth"
      select={selectBreadth}
      isEmpty={(b) => reported(b) === 0 && !b.missing}
      empty={<EmptyState title="No session to count yet">The count appears once a trading session is in the warehouse.</EmptyState>}
      skeleton={<BreadthSkeleton />}
    >
      {(breadth) => <BreadthBody breadth={breadth} />}
    </OverviewPanel>
  );
}
