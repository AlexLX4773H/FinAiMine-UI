import * as Tabs from '@radix-ui/react-tabs';
import { useState } from 'react';
import { useCountry } from '../../app/country/CountryContext';
import { Missing } from '../../components/Missing';
import { Skeleton } from '../../components/Skeleton';
import type { ShareholdingQuarter, ShareholdingSnapshot } from '../../data/contract';
import { useStockShareholding } from '../../data/queries';
import { fullDate, num, signed } from '../../lib/format';
import styles from './CompanyFinancials.module.css';

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** Returns true when `previousIso` is the quarter immediately before `currentIso` (3 calendar months earlier). */
function isImmediatelyPrecedingQuarter(currentIso: string, previousIso: string): boolean {
  const cur = /^(\d{4})-(\d{2})-\d{2}$/.exec(currentIso);
  const prev = /^(\d{4})-(\d{2})-\d{2}$/.exec(previousIso);
  if (!cur || !prev) return false;
  const curMonths = Number(cur[1]) * 12 + Number(cur[2]);
  const prevMonths = Number(prev[1]) * 12 + Number(prev[2]);
  return curMonths - prevMonths === 3;
}

/** Formats `2026-09-30` as `Sep '26` (Groww-style compact quarter label). */
export function formatQuarterLabel(iso: string): string {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(iso);
  if (!match) return iso;
  const monthIdx = Number(match[2]) - 1;
  const month = SHORT_MONTHS[monthIdx];
  if (!month) return iso;
  return `${month} '${match[1].slice(2)}`;
}

interface CategorySpec {
  key: 'promoters_pct' | 'public_pct' | 'dii_pct' | 'fii_pct';
  label: string;
  fillClass: string;
  swatchVar: string;
}

const CATEGORIES: readonly CategorySpec[] = [
  { key: 'promoters_pct', label: 'Promoters', fillClass: styles.fillPromoters, swatchVar: 'var(--series-1)' },
  { key: 'public_pct', label: 'Public', fillClass: styles.fillPublic, swatchVar: 'var(--silver)' },
  { key: 'dii_pct', label: 'DIIs', fillClass: styles.fillDii, swatchVar: 'var(--series-4)' },
  { key: 'fii_pct', label: 'FIIs', fillClass: styles.fillFii, swatchVar: 'var(--series-3)' },
];

const clampPct = (v: number) => Math.max(0, Math.min(100, v));

function ShareholdingBars({
  quarter,
  previous,
}: {
  quarter: ShareholdingQuarter;
  previous: ShareholdingQuarter | undefined;
}) {
  const incomplete = quarter.coverage !== 'complete' || CATEGORIES.some((c) => quarter[c.key] === null);
  return (
    <>
      <ul className={styles.barList} aria-label={`Shareholding for ${formatQuarterLabel(quarter.quarter_end)}`}>
        {CATEGORIES.map((cat) => {
          const val = quarter[cat.key];
          const prevVal = previous ? previous[cat.key] : null;
          const delta = val !== null && prevVal !== null ? val - prevVal : null;
          return (
            <li key={cat.key} className={styles.barRow}>
              <div className={styles.barHead}>
                <span className={styles.barLabel}>
                  <span className={styles.barSwatch} style={{ background: cat.swatchVar }} aria-hidden="true" />
                  {cat.label}
                </span>
                <span className={styles.barFigures}>
                  {delta !== null && Math.abs(delta) >= 0.005 && (
                    <span className={styles.barDelta} title={`Change from ${formatQuarterLabel(previous!.quarter_end)}`}>
                      {`${signed(delta, 2)} pp`}
                    </span>
                  )}
                  <span className={styles.barValue}>
                    {val === null ? <Missing reason="Not reported in this filing" focusable={false} /> : `${num(val, 2)}%`}
                  </span>
                </span>
              </div>
              <div className={styles.track} aria-hidden="true">
                {val !== null && (
                  <div className={`${styles.fill} ${cat.fillClass}`} style={{ width: `${clampPct(val)}%` }} />
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {incomplete && (
        <p className={styles.note}>Partial filing: some categories are not available for this quarter.</p>
      )}
    </>
  );
}

function UsOwnershipBars({ snapshot }: { snapshot: ShareholdingSnapshot }) {
  const country = useCountry();
  const rows: ReadonlyArray<{ key: 'insiders_pct' | 'institutions_pct'; label: string; fillClass: string; swatchVar: string }> = [
    { key: 'insiders_pct', label: 'Insiders', fillClass: styles.fillPromoters, swatchVar: 'var(--series-1)' },
    { key: 'institutions_pct', label: 'Institutions', fillClass: styles.fillDii, swatchVar: 'var(--series-4)' },
  ];
  const over100 = (snapshot.institutions_pct !== null && snapshot.institutions_pct > 100) || (snapshot.insiders_pct !== null && snapshot.insiders_pct > 100);
  return (
    <div className={styles.root}>
      <p className={styles.note}>{`As of ${fullDate(snapshot.as_of)}`}</p>
      <ul className={styles.barList} aria-label={`Ownership as of ${fullDate(snapshot.as_of)}`}>
        {rows.map((row) => {
          const val = snapshot[row.key];
          return (
            <li key={row.key} className={styles.barRow}>
              <div className={styles.barHead}>
                <span className={styles.barLabel}>
                  <span className={styles.barSwatch} style={{ background: row.swatchVar }} aria-hidden="true" />
                  {row.label}
                </span>
                <span className={styles.barFigures}>
                  <span className={styles.barValue}>
                    {val === null ? (
                      <Missing reason="Not reported by Yahoo Finance" focusable={false} />
                    ) : (
                      `${num(val, 2, country.locale)}%`
                    )}
                  </span>
                </span>
              </div>
              <div className={styles.track} aria-hidden="true">
                {val !== null && (
                  <div className={`${styles.fill} ${row.fillClass}`} style={{ width: `${clampPct(val)}%` }} />
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {over100 && (
        <p className={styles.note}>
          Institutional ownership can exceed 100% because shares that are lent out can be counted twice.
        </p>
      )}
      <div className={styles.footer}>
        <span>Source: Yahoo Finance</span>
      </div>
    </div>
  );
}

export function ShareholdingSection({ symbol, enabled }: { symbol: string; enabled: boolean }) {
  const country = useCountry();
  const query = useStockShareholding(symbol, 20, enabled);
  const [selectedQuarter, setSelectedQuarter] = useState<string | null>(null);
  const [showOlder, setShowOlder] = useState(false);

  if (query.isLoading) {
    return (
      <div className={styles.root} role="status" aria-busy="true" aria-label={`Loading ${country.ownershipTitle.toLowerCase()}`}>
        <Skeleton height={28} />
        <Skeleton height={128} />
      </div>
    );
  }

  if (query.isError) {
    return (
      <div className={styles.errorRow}>
        <p className={styles.note}>{`${country.ownershipTitle} data couldn't be loaded right now.`}</p>
        <button type="button" className={styles.textBtn} onClick={() => void query.refetch()}>
          Try again
        </button>
      </div>
    );
  }

  if (query.data && 'snapshots' in query.data) {
    const snapshots = query.data.snapshots;
    if (snapshots.length === 0) {
      return (
        <div className={styles.root}>
          <p className={styles.note}>No ownership data available for this stock.</p>
        </div>
      );
    }
    const newest = snapshots.reduce((best, s) => (s.as_of > best.as_of ? s : best));
    return <UsOwnershipBars snapshot={newest} />;
  }

  const quarters = query.data && 'quarters' in query.data ? query.data.quarters : [];
  if (quarters.length === 0) {
    return (
      <div className={styles.root}>
        <p className={styles.note}>
          {country.hasDelivery ? 'No shareholding filings available for this instrument.' : 'No ownership data available for this stock.'}
        </p>
      </div>
    );
  }

  // API sends newest first; show latest 5 in oldest-to-newest tab order (Sep '25 … Sep '26).
  const latestFive = [...quarters.slice(0, 5)].reverse();
  const activeKey =
    selectedQuarter && latestFive.some((q) => q.quarter_end === selectedQuarter)
      ? selectedQuarter
      : latestFive[latestFive.length - 1].quarter_end;
  const older = quarters.slice(5);

  return (
    <div className={styles.root}>
      <Tabs.Root value={activeKey} onValueChange={setSelectedQuarter}>
        <Tabs.List className={styles.tabList} aria-label="Shareholding quarters">
          {latestFive.map((q) => (
            <Tabs.Trigger key={q.quarter_end} className={styles.tabTrigger} value={q.quarter_end}>
              {formatQuarterLabel(q.quarter_end)}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        {latestFive.map((q) => {
          const fullIdx = quarters.findIndex((item) => item.quarter_end === q.quarter_end);
          const candidate = fullIdx >= 0 ? quarters[fullIdx + 1] : undefined;
          const previous =
            candidate && isImmediatelyPrecedingQuarter(q.quarter_end, candidate.quarter_end)
              ? candidate
              : undefined;
          return (
            <Tabs.Content key={q.quarter_end} value={q.quarter_end} className={styles.tabPanel}>
              <ShareholdingBars quarter={q} previous={previous} />
            </Tabs.Content>
          );
        })}
      </Tabs.Root>

      {older.length > 0 && (
        <>
          <button
            type="button"
            className={styles.textBtn}
            aria-expanded={showOlder}
            onClick={() => setShowOlder((v) => !v)}
          >
            {showOlder ? 'Hide older quarters' : `Older quarters (${older.length})`}
          </button>
          {showOlder && (
            <div className={styles.historyWrap} tabIndex={0} role="region" aria-label="Older shareholding quarters">
              <table className={styles.historyTable}>
                <thead>
                  <tr>
                    <th scope="col">Quarter</th>
                    <th scope="col">Prom.</th>
                    <th scope="col">Public</th>
                    <th scope="col">DII</th>
                    <th scope="col">FII</th>
                  </tr>
                </thead>
                <tbody>
                  {older.map((q) => (
                    <tr key={q.quarter_end}>
                      <td>{formatQuarterLabel(q.quarter_end)}</td>
                      <td>{q.promoters_pct === null ? '—' : `${num(q.promoters_pct, 1)}%`}</td>
                      <td>{q.public_pct === null ? '—' : `${num(q.public_pct, 1)}%`}</td>
                      <td>{q.dii_pct === null ? '—' : `${num(q.dii_pct, 1)}%`}</td>
                      <td>{q.fii_pct === null ? '—' : `${num(q.fii_pct, 1)}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      <p className={styles.note}>
        Public includes retail holders, trusts and other non-promoter, non-DII/FII holdings.
      </p>
      <div className={styles.footer}>
        <span>Source: NSE filings</span>
      </div>
    </div>
  );
}
