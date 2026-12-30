import { useCountry } from '../../app/country/CountryContext';
import { EmptyState } from '../../components/EmptyState';
import { Skeleton } from '../../components/Skeleton';
import { SpikeMark } from '../../components/SpikeMark';
import type { Breadth as BreadthCounts, MarketOverview } from '../../data/contract';
import { useMoney } from '../../lib/money';
import { Explain } from '../glossary/Explain';
import styles from './Breadth.module.css';
import { OverviewPanel } from './Panel';
import { BarLegend, StackedBar } from './StackedBar';

const reported = (b: BreadthCounts) => b.up + b.down + b.unchanged;

function BreadthBody({ breadth }: { breadth: BreadthCounts }) {
  const country = useCountry();
  const money = useMoney();
  const { up, down, unchanged, delivery_spikes: spikes } = breadth;
  if (!reported(breadth)) {
    return <EmptyState title="No one-day returns available">All {money.num(breadth.missing)} tracked stocks lack a one-day return.</EmptyState>;
  }
  return (
    <div className={styles.body}>
      {breadth.missing > 0 && (
        <p className={styles.counts}>
          One-day returns available for {money.num(reported(breadth))} of {money.num(reported(breadth) + breadth.missing)} stocks.
        </p>
      )}
      <p className={styles.counts}>{`${money.num(up)} up · ${money.num(down)} down · ${money.num(unchanged)} unchanged`}</p>
      <StackedBar
        label={`${money.num(up)} up, ${money.num(down)} down, ${money.num(unchanged)} unchanged, out of ${money.num(reported(breadth))} stocks`}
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
      {country.hasDelivery && (
        <p className={styles.spikes}>
          <Explain term="delivery_spike">Delivery spikes</Explain> in the last session:
          <span className={styles.spikeCount}>{money.num(spikes)}</span>
          <SpikeMark label={false} />
        </p>
      )}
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
