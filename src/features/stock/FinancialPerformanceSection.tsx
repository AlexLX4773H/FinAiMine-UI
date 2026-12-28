import { useState } from 'react';
import { Missing } from '../../components/Missing';
import { Segmented, type SegmentedOption } from '../../components/Segmented';
import { Skeleton } from '../../components/Skeleton';
import type { FinancialPeriod } from '../../data/contract';
import { useStockFinancialPerformance } from '../../data/queries';
import { num } from '../../lib/format';
import styles from './CompanyFinancials.module.css';
import { FinancialBars, formatCroreInr, formatPeriodShort } from './FinancialBars';

type Metric = 'revenue' | 'profit';
type Cadence = 'quarterly' | 'yearly';

const METRIC_OPTIONS: ReadonlyArray<SegmentedOption<Metric>> = [
  { value: 'revenue', label: 'Revenue' },
  { value: 'profit', label: 'Profit' },
];

const CADENCE_OPTIONS: ReadonlyArray<SegmentedOption<Cadence>> = [
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'yearly', label: 'Yearly' },
];

function describeChange(
  metric: Metric,
  current: number | null,
  change: number | null,
  changePct: number | null,
  comparisonEnd: string | null,
  cadence: Cadence,
): { word: string; tone: 'up' | 'down' | 'flat'; text: string } | null {
  if (current === null || change === null || comparisonEnd === null) return null;
  const prior = current - change;
  const ref = formatPeriodShort(comparisonEnd, cadence);
  const absCr = formatCroreInr(Math.abs(change));
  const pctPart =
    changePct === null ? '' : ` (${changePct > 0 ? '+' : changePct < 0 ? '\u2212' : ''}${num(Math.abs(changePct), 1)}%)`;

  if (metric === 'profit') {
    if (prior < 0 && current < 0) {
      if (change > 0) return { word: 'Loss narrowed', tone: 'up', text: `${absCr}${pctPart} vs ${ref}` };
      if (change < 0) return { word: 'Loss widened', tone: 'down', text: `${absCr}${pctPart} vs ${ref}` };
      return { word: 'Unchanged loss', tone: 'flat', text: `vs ${ref}` };
    }
    if (prior < 0 && current === 0) {
      return { word: 'Broke even', tone: 'up', text: `+${absCr}${pctPart} vs ${ref}` };
    }
    if (prior > 0 && current === 0) {
      return { word: 'Broke even', tone: 'down', text: `\u2212${absCr}${pctPart} vs ${ref}` };
    }
    if (prior >= 0 && current < 0) {
      return { word: 'Swung to loss', tone: 'down', text: `\u2212${absCr}${pctPart} vs ${ref}` };
    }
    if (prior <= 0 && current > 0) {
      return { word: 'Turned profitable', tone: 'up', text: `+${absCr}${pctPart} vs ${ref}` };
    }
  }
  if (change > 0) return { word: '\u25B2', tone: 'up', text: `+${absCr}${pctPart} vs ${ref}` };
  if (change < 0) return { word: '\u25BC', tone: 'down', text: `\u2212${absCr}${pctPart} vs ${ref}` };
  return { word: 'Unchanged', tone: 'flat', text: `vs ${ref}` };
}

function PeriodSummary({
  period,
  metric,
  cadence,
}: {
  period: FinancialPeriod;
  metric: Metric;
  cadence: Cadence;
}) {
  const value = period[metric];
  const change = metric === 'revenue' ? period.revenue_change : period.profit_change;
  const changePct = metric === 'revenue' ? period.revenue_change_pct : period.profit_change_pct;
  const desc = describeChange(metric, value, change, changePct, period.comparison_end, cadence);
  const label = `${metric === 'revenue' ? 'Revenue' : 'Profit'} · ${formatPeriodShort(period.period_end, cadence)}`;

  return (
    <div className={styles.summary}>
      <span className={styles.summaryLabel}>{label}</span>
      <div className={styles.summaryMain}>
        <span className={styles.summaryValue}>
          {value === null ? <Missing reason="Not reported for this period" focusable={false} /> : formatCroreInr(value)}
        </span>
        {desc && (
          <span className={styles.summaryChange}>
            <span
              className={
                desc.tone === 'up' ? styles.changeUp : desc.tone === 'down' ? styles.changeDown : styles.changeWord
              }
            >
              {desc.word}
            </span>
            <span>{desc.text}</span>
          </span>
        )}
      </div>
    </div>
  );
}

export function FinancialPerformanceSection({ symbol, enabled }: { symbol: string; enabled: boolean }) {
  const query = useStockFinancialPerformance(symbol, enabled);
  const [metric, setMetric] = useState<Metric>('revenue');
  const [cadence, setCadence] = useState<Cadence>('quarterly');
  const [selectedEnd, setSelectedEnd] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  if (query.isLoading) {
    return (
      <div className={styles.root} role="status" aria-busy="true" aria-label="Loading financial performance">
        <Skeleton height={28} />
        <Skeleton height={52} />
        <Skeleton height={132} />
      </div>
    );
  }

  if (query.isError) {
    return (
      <div className={styles.errorRow}>
        <p className={styles.note}>Financial results couldn&apos;t be loaded right now.</p>
        <button type="button" className={styles.textBtn} onClick={() => void query.refetch()}>
          Try again
        </button>
      </div>
    );
  }

  const data = query.data;
  const allPeriods = cadence === 'quarterly' ? (data?.quarters ?? []) : (data?.years ?? []);

  if ((data?.quarters.length ?? 0) === 0 && (data?.years.length ?? 0) === 0) {
    return (
      <div className={styles.root}>
        <p className={styles.note}>No financial results available for this instrument.</p>
      </div>
    );
  }

  const visible = showAll || allPeriods.length <= 5 ? allPeriods : allPeriods.slice(-5);
  const selectedPeriod =
    visible.find((p) => p.period_end === selectedEnd) ?? visible[visible.length - 1] ?? null;

  return (
    <div className={styles.root}>
      <div className={styles.controls}>
        <Segmented label="Metric" value={metric} onValueChange={setMetric} options={METRIC_OPTIONS} />
        <Segmented
          label="Period"
          value={cadence}
          onValueChange={(next) => {
            setCadence(next);
            setSelectedEnd(null);
          }}
          options={CADENCE_OPTIONS}
        />
      </div>

      {allPeriods.length === 0 ? (
        <p className={styles.note}>
          {cadence === 'quarterly' ? 'No quarterly results available.' : 'No yearly results available.'}
        </p>
      ) : (
        <>
          {selectedPeriod && <PeriodSummary period={selectedPeriod} metric={metric} cadence={cadence} />}
          <FinancialBars
            periods={visible}
            metric={metric}
            cadence={cadence}
            selectedEnd={selectedPeriod?.period_end ?? ''}
            onSelect={setSelectedEnd}
          />
          {allPeriods.length > 5 && (
            <button
              type="button"
              className={styles.textBtn}
              aria-expanded={showAll}
              onClick={() => setShowAll((v) => !v)}
            >
              {showAll ? 'Show latest 5' : `Show all ${allPeriods.length} periods`}
            </button>
          )}
        </>
      )}

      <div className={styles.footer}>
        <span>Values in ₹ Cr · Source: NSE filings</span>
        {data?.scope && (
          <span className={styles.scopeTag}>
            {data.scope === 'consolidated' ? 'Consolidated' : 'Standalone'}
          </span>
        )}
      </div>
    </div>
  );
}
