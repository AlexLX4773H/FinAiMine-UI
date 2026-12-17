import { useMemo, type ReactNode } from 'react';
import { Change } from '../../components/Change';
import { Missing } from '../../components/Missing';
import { PanelError } from '../../components/PanelError';
import { Skeleton } from '../../components/Skeleton';
import type { FundDetail, FundReturns, NavPoint } from '../../data/contract';
import { fullDate, navFmt, num } from '../../lib/format';
import type { VisibleRange } from '../chart/engine';
import { Explain } from '../glossary/Explain';
import type { TermId } from '../glossary/terms';
import { Section } from '../stock/Section';
import { useSections } from '../stock/useSections';
import { NEEDS_3Y } from './copy';
import { maxDrawdown } from './drawdown';
import styles from './FundDetails.module.css';
import { historyLength } from './history';

const SECTION_IDS = ['fund_returns', 'fund_worst_fall', 'fund_history'] as const;
type SectionId = (typeof SECTION_IDS)[number];

const NEEDS_TWO = 'Needs at least two NAVs inside the range on screen';
const NO_FALL = 'The NAV did not fall below an earlier high inside the range on screen';
const NO_HISTORY = 'No NAV history in the warehouse yet';

/** Where the NAV history is: the worst fall must not be called missing while the history is only on its way. */
export type NavHistory =
  | { status: 'pending' }
  | { status: 'error'; error: unknown; onRetry: () => void; dataUpdatedAt: number }
  | { status: 'success'; points: readonly NavPoint[] };

interface ReturnRow {
  key: keyof FundReturns;
  label: string;
  /** Why the figure is missing: how much history the warehouse would need to hold. */
  reason: string;
  term?: TermId;
}

const RETURN_ROWS: readonly ReturnRow[] = [
  { key: 'ret_1m_pct', label: '1M', reason: 'Needs 1 month of NAV history' },
  { key: 'ret_3m_pct', label: '3M', reason: 'Needs 3 months of NAV history' },
  { key: 'ret_6m_pct', label: '6M', reason: 'Needs 6 months of NAV history' },
  { key: 'ret_1y_pct', label: '1Y', reason: 'Needs 1 year of NAV history' },
  { key: 'cagr_3y_pct', label: '3Y a.y.', reason: NEEDS_3Y, term: 'annualised_yield' },
  { key: 'cagr_5y_pct', label: '5Y a.y.', reason: 'Needs 5 years of NAV history', term: 'annualised_yield' },
  { key: 'since_start_pct', label: 'Since start', reason: 'Needs at least two NAVs' },
];

/** The fund's returns to its latest NAV, in a table: a row for each period, a dash with its reason where the history is too short. */
function ReturnsTable({ detail }: { detail: FundDetail }) {
  const { returns, fund } = detail;
  return (
    <div className={styles.stack}>
      <table className={styles.table}>
        <caption className={styles.sr}>{`Returns of ${fund.name}`}</caption>
        <thead className={styles.sr}>
          <tr>
            <th scope="col">Period</th>
            <th scope="col">Return</th>
          </tr>
        </thead>
        <tbody>
          {RETURN_ROWS.map(({ key, label, reason, term }) => (
            <tr key={key}>
              <th scope="row" className={styles.label}>
                {term ? <Explain term={term}>{label}</Explain> : label}
              </th>
              <td className={styles.value}>
                <Change value={returns[key]} pct glyph missingReason={reason} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {detail.as_of && <p className={styles.note}>To the NAV of {fullDate(detail.as_of)}. a.y. is annualised yield.</p>}
    </div>
  );
}

function Row({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className={styles.row}>
      <dt className={styles.label}>{label}</dt>
      <dd className={styles.value}>{children}</dd>
    </div>
  );
}

/** The NAV on a date in `points`, which the fall's own dates always name. */
function navOn(points: readonly NavPoint[], date: string): number | null {
  return points.find((p) => p.date === date)?.nav ?? null;
}

/**
 * The biggest fall of the NAV over the range the chart shows, with the dates of its high and its low, and the dates the
 * measure covers: zooming or panning the chart moves them, so a figure never claims another period.
 */
function WorstFall({ nav, range }: { nav: NavHistory; range: VisibleRange | null }) {
  const points = nav.status === 'success' ? nav.points : null;
  const inRange = useMemo(
    () => (points && range ? points.filter((p) => p.nav !== null && p.date >= range.from && p.date <= range.to) : null),
    [points, range],
  );
  const fall = useMemo(() => (inRange ? maxDrawdown(inRange) : null), [inRange]);
  switch (nav.status) {
    case 'pending':
      return (
        <div role="status" aria-busy="true" aria-label="Loading the NAV history">
          <Skeleton height={72} />
        </div>
      );
    case 'error':
      return <PanelError error={nav.error} onRetry={nav.onRetry} dataUpdatedAt={nav.dataUpdatedAt} />;
    case 'success':
      break;
    default: {
      const unreachable: never = nav;
      return unreachable;
    }
  }
  if (inRange === null) return <Skeleton height={72} />;
  if (inRange.length === 0) return <p className={styles.line}><Missing reason={NEEDS_TWO} /></p>;
  const first = inRange[0].date;
  const last = inRange[inRange.length - 1].date;
  const covered = (
    <p className={styles.span}>
      {fullDate(first)} to {fullDate(last)}
    </p>
  );
  if (fall === null) {
    return (
      <div className={styles.stack}>
        {covered}
        <p className={styles.line}>
          <Missing reason={inRange.length < 2 ? NEEDS_TWO : NO_FALL} />
        </p>
      </div>
    );
  }
  return (
    <div className={styles.stack}>
      {covered}
      <p className={styles.big}>
        <Change value={fall.pct} pct glyph />
        <Explain term="worst_fall" value={fall.pct}>
          Worst fall
        </Explain>
      </p>
      <dl className={styles.list}>
        <Row label="From the high of">
          {fullDate(fall.peakDate)}
          <span className={styles.sub}>NAV {navFmt(navOn(inRange, fall.peakDate))}</span>
        </Row>
        <Row label="To the low of">
          {fullDate(fall.troughDate)}
          <span className={styles.sub}>NAV {navFmt(navOn(inRange, fall.troughDate))}</span>
        </Row>
      </dl>
    </div>
  );
}

function History({ detail }: { detail: FundDetail }) {
  const { history_start: start, history_points: count, as_of: end } = detail;
  return (
    <dl className={styles.list}>
      <Row label="Length">{start && end ? historyLength(start, end) : <Missing reason={NO_HISTORY} focusable={false} />}</Row>
      <Row label="From">{start ? fullDate(start) : <Missing reason={NO_HISTORY} focusable={false} />}</Row>
      <Row label="NAVs">{num(count)}</Row>
    </dl>
  );
}

interface FundDetailsProps {
  detail: FundDetail;
  nav: NavHistory;
  /** What the chart shows right now, which the worst fall measures; `null` until it has said. */
  range: VisibleRange | null;
}

/** The dock's Details for a fund: its returns, its worst fall over what the chart shows, and how long its NAV history is. */
export function FundDetails({ detail, nav, range }: FundDetailsProps) {
  const { isOpen, toggle } = useSections<SectionId>();
  const section = (id: SectionId, title: string, body: ReactNode) => (
    <Section key={id} title={title} open={isOpen(id)} onToggle={() => toggle(id)}>
      {body}
    </Section>
  );
  return (
    <div className={styles.tab}>
      {section('fund_returns', 'Returns', <ReturnsTable detail={detail} />)}
      {section('fund_worst_fall', 'Worst fall · range on screen', <WorstFall nav={nav} range={range} />)}
      {section('fund_history', 'NAV history', <History detail={detail} />)}
    </div>
  );
}
