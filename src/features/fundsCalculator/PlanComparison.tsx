import { Change } from '../../components/Change';
import { Missing } from '../../components/Missing';
import { fullDate, inr } from '../../lib/format';
import type { InvestmentResult } from './calculate';
import styles from './FundsCalculator.module.css';

interface PlanComparisonProps {
  investment: 'sip' | 'lump_sum';
  primaryPlan: 'direct' | 'regular' | 'unknown';
  primaryResult: InvestmentResult;
  siblingPlan: 'direct' | 'regular' | 'unknown';
  siblingResult: InvestmentResult;
  windowStart: string;
  windowEnd: string;
}

function labelOf(plan: 'direct' | 'regular' | 'unknown'): string {
  if (plan === 'direct') return 'Direct plan';
  if (plan === 'regular') return 'Regular plan';
  return 'Other plan';
}

function yearlyReturnOf(investment: 'sip' | 'lump_sum', result: InvestmentResult): number | null {
  return investment === 'sip' ? result.xirr_pct : result.cagr_pct;
}

export function PlanComparison({
  investment,
  primaryPlan,
  primaryResult,
  siblingPlan,
  siblingResult,
  windowStart,
  windowEnd,
}: PlanComparisonProps) {
  const direct = primaryPlan === 'direct' ? primaryResult : siblingResult;
  const regular = primaryPlan === 'regular' ? primaryResult : siblingResult;
  const hasBothLabels = (primaryPlan === 'direct' && siblingPlan === 'regular') || (primaryPlan === 'regular' && siblingPlan === 'direct');
  const diffRupees = direct.value - regular.value;
  const yearlyLabel = investment === 'sip' ? 'XIRR' : 'CAGR';

  const rows = [
    { label: labelOf(primaryPlan), result: primaryResult, yearly: yearlyReturnOf(investment, primaryResult) },
    { label: labelOf(siblingPlan), result: siblingResult, yearly: yearlyReturnOf(investment, siblingResult) },
  ];

  return (
    <section className={styles.panel} aria-label="Direct vs Regular comparison">
      <div className={styles.panelHead}>
        <h2 className={styles.panelTitle}>Direct vs Regular</h2>
        <span className={styles.mutedSmall}>
          Same schedule · {fullDate(windowStart)} to {fullDate(windowEnd)}
        </span>
      </div>
      <div className={styles.tableWrap}>
        <table className={styles.compTable}>
          <thead>
            <tr>
              <th scope="col">Plan</th>
              <th scope="col" data-align="right">Value</th>
              <th scope="col" data-align="right">Gain</th>
              <th scope="col" data-align="right">{yearlyLabel}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label}>
                <th scope="row">{row.label}</th>
                <td data-align="right">{inr(row.result.value, 0)}</td>
                <td data-align="right">
                  <Change value={row.result.gain} rupees dp={0} />
                </td>
                <td data-align="right">
                  {row.yearly === null ? (
                    <Missing reason="Yearly return unavailable for this period" />
                  ) : (
                    <Change value={row.yearly} pct glyph />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {hasBothLabels && (
        <p className={styles.compDiff}>
          Difference (Direct − Regular):{' '}
          <strong>
            <Change value={diffRupees} rupees dp={0} />
          </strong>
        </p>
      )}
    </section>
  );
}
