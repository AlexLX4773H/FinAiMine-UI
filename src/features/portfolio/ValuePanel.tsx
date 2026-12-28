import { useMemo, useState } from 'react';
import { Change } from '../../components/Change';
import { EmptyState } from '../../components/EmptyState';
import { MiniAreaChart } from '../../components/MiniAreaChart';
import { Missing } from '../../components/Missing';
import { Segmented } from '../../components/Segmented';
import type { PortfolioOverview, PortfolioPoint } from '../../data/contract';
import { inr, inrBig, num, sessionDate } from '../../lib/format';
import { Explain } from '../glossary/Explain';
import { barsInRange, effectiveRange, isAvailable, RANGES, type RangeId } from '../markets/niftyRange';
import nifty from '../markets/NiftyPanel.module.css';
import { PanelFrame } from '../markets/Panel';
import { plural } from './holdings';
import styles from './Portfolio.module.css';

const CHART_HEIGHT = 168;
const NO_PRICE = 'No holding has a recent price yet';

/** The Nifty 50 as if it had started the range at the portfolio's own value. */
export function rebasedNifty(points: readonly PortfolioPoint[]): (number | null)[] {
  const start = points.find((p) => p.value !== null && p.nifty !== null && p.nifty > 0);
  if (!start) return points.map(() => null);
  const factor = (start.value as number) / (start.nifty as number);
  return points.map((p) => (p.nifty === null ? null : p.nifty * factor));
}

function Figures({ data }: { data: PortfolioOverview }) {
  const { day, pnl } = data;
  const costNote =
    pnl.cost === null
      ? 'No holding has both a recent price and a known cost.'
      : pnl.counted < data.holdings_total
        ? `Invested and profit or loss cover ${num(pnl.counted)} of ${plural(data.holdings_total, 'holding', 'holdings')}: only those with both a price and a known cost.`
        : null;
  return (
    <div className={styles.figuresBlock}>
      <div className={`${nifty.figures} ${styles.figures}`}>
        <div className={nifty.figure}>
          <span className={nifty.caption}>Value</span>
          <span className={nifty.level}>{data.value === null ? <Missing reason={NO_PRICE} /> : inr(data.value)}</span>
          {data.holdings_priced < data.holdings_total && (
            <span className={styles.coverage}>{`${num(data.holdings_priced)} of ${plural(data.holdings_total, 'holding', 'holdings')} priced`}</span>
          )}
        </div>
        <div className={nifty.figure}>
          <span className={nifty.caption}>Invested</span>
          <span className={nifty.level}>
            {pnl.cost === null ? <Missing reason="No holding has both a recent price and a known cost" /> : inr(pnl.cost)}
          </span>
        </div>
        <div className={nifty.figure}>
          <span className={nifty.caption}>
            <Explain term="day_change" value={day.pct}>
              Day change
            </Explain>
          </span>
          <span className={nifty.move}>
            <Change value={day.change} rupees missingReason={NO_PRICE} />
            {day.change !== null && <Change value={day.pct} pct glyph />}
          </span>
        </div>
        <div className={nifty.figure}>
          <span className={nifty.caption}>Profit or loss</span>
          <span className={nifty.move}>
            <Change value={pnl.amount} rupees missingReason="No priced holding has a known cost" />
            {pnl.amount !== null && <Change value={pnl.pct} pct glyph missingReason="The cost is zero" />}
          </span>
        </div>
      </div>
      {costNote && <p className={styles.coverage}>{costNote}</p>}
    </div>
  );
}

/** What the holdings are worth, how that moved, and the same holdings at past prices against the Nifty 50. */
export function ValuePanel({ data, title, onRetry }: { data: PortfolioOverview; title: string; onRetry: () => void }) {
  const [range, setRange] = useState<RangeId>('3M');
  const { points, limited_by: limitedBy, counted } = data.chart;
  const drawn = useMemo(() => barsInRange(points, range), [points, range]);
  const reference = useMemo(() => ({ label: 'Nifty 50, same start', values: rebasedNifty(drawn) }), [drawn]);
  return (
    <PanelFrame
      name="Value"
      title={title}
      tileId="portfolio.value"
      tileLabel="Portfolio value"
      onRetry={onRetry}
      action={
        points.length > 0 ? (
          <Segmented
            label="Range"
            value={effectiveRange(points, range) ?? range}
            onValueChange={setRange}
            options={RANGES.map((r) => ({ value: r.value, label: r.label, disabled: !isAvailable(points, r.months) }))}
          />
        ) : undefined
      }
    >
      <div className={nifty.body}>
        <Figures data={data} />
        {points.length > 0 ? (
          <div className={styles.chart}>
            <MiniAreaChart
              points={drawn}
              reference={reference}
              label="Your holdings"
              formatValue={(v) => inr(v, 0)}
              formatDate={sessionDate}
              formatTick={inrBig}
              height={CHART_HEIGHT}
            />
            <ul className={styles.key} aria-hidden="true">
              <li data-line="own">Your holdings</li>
              <li data-line="market">Nifty 50 from the same start</li>
            </ul>
            <p className={styles.note}>
              {`Today's ${plural(counted, 'priced holding', 'priced holdings')} at past prices. It doesn't know when you bought, so it isn't your account's history.`}
              {limitedBy && ` It starts where the prices of ${limitedBy} do.`}
            </p>
          </div>
        ) : (
          <EmptyState title="No price history yet">The chart appears once your holdings have at least two days of prices.</EmptyState>
        )}
      </div>
    </PanelFrame>
  );
}
