import { useCountry } from '../../app/country/CountryContext';
import { VisuallyHidden } from '../../components/VisuallyHidden';
import type { FinancialPeriod } from '../../data/contract';
import { num } from '../../lib/format';
import { useMoney } from '../../lib/money';
import styles from './CompanyFinancials.module.css';

const CRORE = 1e7;
const MILLION = 1e6;
const PLOT_HEIGHT = 112;
const LABEL_RESERVE = 18;
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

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

function formatMillionNumber(amount: number | null, locale: string): string {
  if (amount === null || !Number.isFinite(amount)) return '—';
  const m = amount / MILLION;
  const dp = Math.abs(m) >= 100 || m === 0 ? 0 : 1;
  return num(m, dp, locale);
}

export function formatPeriodShort(iso: string, mode: 'quarterly' | 'yearly', byEndDate = false): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return iso;
  if (byEndDate) {
    // Subtract 7 days in UTC so a fiscal period ending 3 Jan 2026 labels as Dec '25.
    const d = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) - 7));
    const month = SHORT_MONTHS[d.getUTCMonth()];
    return month ? `${month} '${String(d.getUTCFullYear()).slice(2)}` : iso;
  }
  if (mode === 'yearly') return `FY '${match[1].slice(2)}`;
  const month = SHORT_MONTHS[Number(match[2]) - 1];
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
  const country = useCountry();
  const money = useMoney();
  const isUsd = country.currency === 'USD';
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
  const amountLabel = (v: number | null) => (isUsd ? money.big(v) : formatCroreInr(v));
  const barLabel = (v: number | null) => (isUsd ? money.big(v) : formatCroreNumber(v));
  const tableCell = (v: number | null) => (isUsd ? formatMillionNumber(v, country.locale) : formatCroreNumber(v));

  return (
    <div className={styles.chart}>
      <div className={styles.chartScroll}>
        <div
          className={styles.chartPlot}
          style={{ gridTemplateColumns: cols }}
          role="group"
          aria-label={`${metric === 'revenue' ? 'Revenue' : 'Profit'} by period in ${country.financialUnitWord}`}
        >
          {periods.map((p) => {
            const val = p[metric];
            const label = formatPeriodShort(p.period_end, cadence, country.fiscalYearByEndDate);
            const selected = p.period_end === selectedEnd;
            const amountText = val === null ? 'Not reported' : amountLabel(val);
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
                <VisuallyHidden>{`${label}: ${amountText}${p.derived ? ' (Calculated)' : ''}`}</VisuallyHidden>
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
                          {barLabel(val)}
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
                            {barLabel(val)}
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
              <th>{`Revenue (${country.financialUnit})`}</th>
              <th>{`Profit (${country.financialUnit})`}</th>
            </tr>
          </thead>
          <tbody>
            {periods.map((p) => (
              <tr key={p.period_end}>
                <td>{formatPeriodShort(p.period_end, cadence, country.fiscalYearByEndDate)}</td>
                <td>{tableCell(p.revenue)}</td>
                <td>{tableCell(p.profit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </VisuallyHidden>
    </div>
  );
}
