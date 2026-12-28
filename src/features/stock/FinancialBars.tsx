import { VisuallyHidden } from '../../components/VisuallyHidden';
import type { FinancialPeriod } from '../../data/contract';
import { num } from '../../lib/format';
import styles from './CompanyFinancials.module.css';

const CRORE = 1e7;
const PLOT_HEIGHT = 112;
const LABEL_RESERVE = 18;

export function formatCroreNumber(rupees: number | null): string {
  if (rupees === null || !Number.isFinite(rupees)) return '—';
  const cr = rupees / CRORE;
  const dp = Math.abs(cr) >= 100 || cr === 0 ? 0 : 1;
  return num(cr, dp);
}

export function formatCroreInr(rupees: number | null): string {
  if (rupees === null || !Number.isFinite(rupees)) return '—';
  const cr = rupees / CRORE;
  const dp = Math.abs(cr) >= 100 || cr === 0 ? 0 : 2;
  const text = num(Math.abs(cr), dp);
  const nonZero = /[1-9]/.test(text);
  const prefix = cr < 0 && nonZero ? '\u2212' : '';
  return `${prefix}₹${text} Cr`;
}

export function formatPeriodShort(iso: string, mode: 'quarterly' | 'yearly'): string {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(iso);
  if (!match) return iso;
  if (mode === 'yearly') return `FY '${match[1].slice(2)}`;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
  const month = months[Number(match[2]) - 1];
  return month ? `${month} '${match[1].slice(2)}` : iso;
}

interface FinancialBarsProps {
  periods: readonly FinancialPeriod[];
  metric: 'revenue' | 'profit';
  cadence: 'quarterly' | 'yearly';
  selectedEnd: string;
  onSelect: (periodEnd: string) => void;
}

export function FinancialBars({ periods, metric, cadence, selectedEnd, onSelect }: FinancialBarsProps) {
  const values = periods.map((p) => p[metric]);
  const finite = values.filter((v): v is number => v !== null && Number.isFinite(v));
  const maxPos = Math.max(0, ...finite);
  const maxNeg = Math.max(0, ...finite.map((v) => (v < 0 ? -v : 0)));
  const totalSpan = maxPos + maxNeg;

  // Honest zero line: split PLOT_HEIGHT proportionally between positive and negative regions.
  const hasPos = maxPos > 0;
  const hasNeg = maxNeg > 0;
  const posSpace = !hasPos && !hasNeg ? PLOT_HEIGHT : !hasNeg ? PLOT_HEIGHT : !hasPos ? 0 : Math.max(28, Math.round((maxPos / totalSpan) * PLOT_HEIGHT));
  const negSpace = !hasNeg ? 0 : !hasPos ? PLOT_HEIGHT : Math.max(28, PLOT_HEIGHT - posSpace);
  const posMaxBar = Math.max(0, posSpace - LABEL_RESERVE);
  const negMaxBar = Math.max(0, negSpace - LABEL_RESERVE);

  const cols = `repeat(${periods.length}, minmax(44px, 1fr))`;

  return (
    <div className={styles.chart}>
      <div className={styles.chartScroll}>
        <div className={styles.chartPlot} style={{ gridTemplateColumns: cols }} role="group" aria-label={`${metric === 'revenue' ? 'Revenue' : 'Profit'} by period in crore rupees`}>
          {periods.map((p) => {
            const val = p[metric];
            const label = formatPeriodShort(p.period_end, cadence);
            const selected = p.period_end === selectedEnd;
            const amountText = val === null ? 'Not reported' : formatCroreInr(val);
            const barHeight =
              val === null || val === 0
                ? 0
                : val > 0
                  ? Math.max(3, Math.round((val / (maxPos || 1)) * posMaxBar))
                  : Math.max(3, Math.round((Math.abs(val) / (maxNeg || 1)) * negMaxBar));

            return (
              <button
                key={p.period_end}
                type="button"
                className={styles.barCol}
                aria-pressed={selected}
                onClick={() => onSelect(p.period_end)}
              >
                <VisuallyHidden>{`${label}: ${amountText}`}</VisuallyHidden>
                <div className={styles.barSlotArea}>
                  <div className={styles.posHalf} style={{ height: `${posSpace}px` }}>
                    {val === null ? (
                      <span className={styles.barGap} aria-hidden="true">
                        —
                      </span>
                    ) : val === 0 ? (
                      <>
                        <span className={styles.barAmount} aria-hidden="true">
                          0
                        </span>
                        <span className={styles.barRectZero} aria-hidden="true" />
                      </>
                    ) : val > 0 ? (
                      <>
                        <span className={styles.barAmount} aria-hidden="true">
                          {formatCroreNumber(val)}
                        </span>
                        <span
                          className={`${styles.barRect} ${metric === 'revenue' ? styles.barRectRevenue : styles.barRectProfit}`}
                          style={{ height: `${barHeight}px` }}
                          aria-hidden="true"
                        />
                      </>
                    ) : null}
                  </div>
                  <div className={styles.zeroLine} aria-hidden="true" />
                  {negSpace > 0 && (
                    <div className={styles.negHalf} style={{ height: `${negSpace}px` }}>
                      {val !== null && val < 0 && (
                        <>
                          <span
                            className={`${styles.barRect} ${styles.barRectLoss}`}
                            style={{ height: `${barHeight}px` }}
                            aria-hidden="true"
                          />
                          <span className={styles.barAmount} aria-hidden="true">
                            {formatCroreNumber(val)}
                          </span>
                        </>
                      )}
                    </div>
                  )}
                </div>
                <span className={styles.barPeriod} aria-hidden="true">
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <VisuallyHidden as="div">
        <table>
          <caption>Financial performance ({cadence})</caption>
          <thead>
            <tr>
              <th>Period</th>
              <th>Revenue (₹ Cr)</th>
              <th>Profit (₹ Cr)</th>
            </tr>
          </thead>
          <tbody>
            {periods.map((p) => (
              <tr key={p.period_end}>
                <td>{formatPeriodShort(p.period_end, cadence)}</td>
                <td>{formatCroreNumber(p.revenue)}</td>
                <td>{formatCroreNumber(p.profit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </VisuallyHidden>
    </div>
  );
}
