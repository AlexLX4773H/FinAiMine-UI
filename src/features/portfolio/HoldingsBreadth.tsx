import { EmptyState } from '../../components/EmptyState';
import type { PortfolioOverview } from '../../data/contract';
import { num } from '../../lib/format';
import breadth from '../markets/Breadth.module.css';
import { PanelFrame } from '../markets/Panel';
import { BarLegend, StackedBar } from '../markets/StackedBar';

/** How many holdings rose and fell on their latest day. */
export function HoldingsBreadth({ data, onRetry }: { data: PortfolioOverview; onRetry: () => void }) {
  const { up, down, unchanged, missing } = data.breadth;
  const counted = up + down + unchanged;
  return (
    <PanelFrame name="Holdings breadth" title="Up and down" tileId="portfolio.breadth" tileLabel="Up and down" onRetry={onRetry}>
      {counted === 0 ? (
        <EmptyState title="No day changes yet">They appear once your holdings have two days of prices.</EmptyState>
      ) : (
        <div className={breadth.body}>
          <p className={breadth.counts}>{`${num(up)} up · ${num(down)} down · ${num(unchanged)} unchanged`}</p>
          <StackedBar
            label={`${num(up)} up, ${num(down)} down, ${num(unchanged)} unchanged, out of ${num(counted)} holdings`}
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
          {missing > 0 && <p className={breadth.counts}>{`${num(missing)} of ${num(counted + missing)} ${missing === 1 ? 'has' : 'have'} no day change yet.`}</p>}
        </div>
      )}
    </PanelFrame>
  );
}
