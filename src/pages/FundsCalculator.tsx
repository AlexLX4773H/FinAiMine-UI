import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import button from '../components/button.module.css';
import { Change } from '../components/Change';
import { EmptyState } from '../components/EmptyState';
import { Missing } from '../components/Missing';
import { PanelError } from '../components/PanelError';
import { Segmented } from '../components/Segmented';
import { Skeleton } from '../components/Skeleton';
import {
  calculateEstimate,
  calculateHistorical,
  type HistoricalProblem,
  type InvestmentResult,
} from '../features/fundsCalculator/calculate';
import { FundSearch } from '../features/fundsCalculator/FundSearch';
import { GrowthChart } from '../features/fundsCalculator/GrowthChart';
import { InvestmentForm, type FieldErrors, type PeriodPreset } from '../features/fundsCalculator/InvestmentForm';
import { PlanComparison } from '../features/fundsCalculator/PlanComparison';
import { useCalculatorNav, useCalculatorSearch } from '../features/fundsCalculator/queries';
import { addYearsIso, dayDiff, parseIsoDay } from '../features/fundsCalculator/schedule';
import type { CalculatorNavItem, CalculatorNavPoint, CalculatorScheme } from '../features/fundsCalculator/types';
import calcStyles from '../features/fundsCalculator/FundsCalculator.module.css';
import { fullDate, inr, istToday, num } from '../lib/format';
import styles from './FundsCalculator.module.css';

type CalcMode = 'historical' | 'estimate';

const MODE_OPTIONS = [
  { value: 'historical' as const, label: 'Past performance' },
  { value: 'estimate' as const, label: 'Expected return' },
];

const MAX_HISTORY_START = '1990-01-01';
const MIN_AMOUNT = 1;
const MAX_AMOUNT = 100_000_000;
const MAX_STEP_UP = 100;
const MIN_YEARS = 1;
const MAX_YEARS = 50;
const MIN_RATE = -99;
const MAX_RATE = 100;
const COVERAGE_GAP_DAYS = 7;

function startForPreset(preset: PeriodPreset, endIso: string): string {
  switch (preset) {
    case '1Y':
      return addYearsIso(endIso, -1);
    case '3Y':
      return addYearsIso(endIso, -3);
    case '5Y':
      return addYearsIso(endIso, -5);
    case '10Y':
      return addYearsIso(endIso, -10);
    case 'MAX':
      return MAX_HISTORY_START;
    case 'CUSTOM':
      return addYearsIso(endIso, -5);
  }
}

function parseFinite(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

function planName(plan: CalculatorScheme['plan']): string {
  if (plan === 'direct') return 'Direct plan';
  if (plan === 'regular') return 'Regular plan';
  return 'Other plan';
}

function actualNavBoundsInPeriod(
  nav: readonly CalculatorNavPoint[],
  start: string,
  end: string,
): { first: string; last: string } | null {
  let first: string | null = null;
  let last: string | null = null;
  for (const pt of nav) {
    if (!Number.isFinite(pt.nav) || pt.nav <= 0) continue;
    if (pt.date < start || pt.date > end) continue;
    if (first === null || pt.date < first) first = pt.date;
    if (last === null || pt.date > last) last = pt.date;
  }
  return first && last ? { first, last } : null;
}

interface ComparisonState {
  primary: InvestmentResult;
  sibling: InvestmentResult;
  siblingItem: CalculatorNavItem;
  windowStart: string;
  windowEnd: string;
}

interface HistoricalComputed {
  primaryItem: CalculatorNavItem | null;
  siblingItem: CalculatorNavItem | null;
  primary: InvestmentResult | null;
  primaryProblem: HistoricalProblem | null;
  comparison: ComparisonState | null;
  comparisonNote: string | null;
  comparisonGap: (HistoricalProblem & { kind: 'nav_gap' }) | null;
  extraWarnings: string[];
}

function Metric({ label, children, hero = false }: { label: string; children: React.ReactNode; hero?: boolean }) {
  return (
    <div className={styles.metric}>
      <span className={styles.metricLabel}>{label}</span>
      <span className={`${styles.metricValue} ${hero ? styles.metricHero : ''}`}>{children}</span>
    </div>
  );
}

export default function FundsCalculator() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialCode = searchParams.get('code')?.trim() ?? '';
  const today = useMemo(() => istToday(), []);

  const [mode, setMode] = useState<CalcMode>('historical');
  const [investment, setInvestment] = useState<'sip' | 'lump_sum'>('sip');
  const [selected, setSelected] = useState<CalculatorScheme | null>(null);
  const [amount, setAmount] = useState('5000');
  const [stepUp, setStepUp] = useState('0');
  const [sipDay, setSipDay] = useState('1');
  const [preset, setPreset] = useState<PeriodPreset>('5Y');
  const [start, setStart] = useState(() => addYearsIso(today, -5));
  const [end, setEnd] = useState(today);
  const [years, setYears] = useState('10');
  const [rate, setRate] = useState('12');

  // Resolve ?code= preselection via AMFI search endpoint once.
  const preselectSearch = useCalculatorSearch(selected ? '' : initialCode, 5);
  useEffect(() => {
    if (selected || !initialCode || !preselectSearch.data) return;
    const hit = preselectSearch.data.schemes.find((s) => s.code === initialCode);
    if (hit) setSelected(hit);
  }, [selected, initialCode, preselectSearch.data]);

  const handleSelectScheme = (scheme: CalculatorScheme | null) => {
    setSelected(scheme);
    const next = new URLSearchParams(searchParams);
    if (scheme) next.set('code', scheme.code);
    else next.delete('code');
    setSearchParams(next, { replace: true });
  };

  const handlePresetChange = (nextPreset: PeriodPreset) => {
    setPreset(nextPreset);
    if (nextPreset !== 'CUSTOM') {
      setEnd(today);
      setStart(startForPreset(nextPreset, today));
    }
  };

  const handleModeChange = (nextMode: CalcMode) => {
    setMode(nextMode);
    if (nextMode === 'estimate' && amount === '5000' && investment === 'lump_sum') {
      setAmount('100000');
    }
  };

  const handleInvestmentChange = (nextInv: 'sip' | 'lump_sum') => {
    setInvestment(nextInv);
    if (nextInv === 'lump_sum' && amount === '5000') setAmount('100000');
    else if (nextInv === 'sip' && amount === '100000') setAmount('5000');
  };

  const handleStartAfterGap = (nextDate: string) => {
    setPreset('CUSTOM');
    setStart(nextDate);
  };

  const amountVal = parseFinite(amount);
  const stepUpVal = parseFinite(stepUp);
  const sipDayVal = parseFinite(sipDay);
  const yearsVal = parseFinite(years);
  const rateVal = parseFinite(rate);
  const startDay = parseIsoDay(start);
  const endDay = parseIsoDay(end);
  const todayDay = parseIsoDay(today);

  const fieldErrors = useMemo<FieldErrors>(() => {
    const errs: FieldErrors = {};
    if (amountVal === null || amountVal <= 0) {
      errs.amount = 'Enter an amount above zero.';
    } else if (amountVal < MIN_AMOUNT) {
      errs.amount = `Enter an amount of at least ${inr(MIN_AMOUNT, 0)}.`;
    } else if (amountVal > MAX_AMOUNT) {
      errs.amount = `Enter an amount of ${inr(MAX_AMOUNT, 0)} or less.`;
    }

    if (investment === 'sip') {
      if (stepUpVal === null) {
        errs.stepUp = `Enter a yearly step-up between 0% and ${MAX_STEP_UP}%.`;
      } else if (stepUpVal < 0) {
        errs.stepUp = 'Step-up cannot be negative.';
      } else if (stepUpVal > MAX_STEP_UP) {
        errs.stepUp = `Enter a yearly step-up of ${MAX_STEP_UP}% or less.`;
      }
    }

    if (mode === 'historical') {
      if (investment === 'sip') {
        if (sipDayVal === null || !Number.isInteger(sipDayVal) || sipDayVal < 1 || sipDayVal > 31) {
          errs.sipDay = 'Enter a whole number between 1 and 31.';
        }
      }
      if (startDay === null) {
        errs.start = 'Choose a valid start date.';
      }
      if (endDay === null) {
        errs.end = 'Choose a valid end date.';
      } else if (todayDay !== null && endDay > todayDay) {
        errs.end = 'End date must be on or before today.';
      }
      if (startDay !== null && endDay !== null && startDay > endDay) {
        errs.start = 'Start date must be on or before end date.';
      }
    } else {
      if (yearsVal === null || yearsVal < MIN_YEARS || yearsVal > MAX_YEARS) {
        errs.years = `Enter between ${MIN_YEARS} and ${MAX_YEARS} years.`;
      } else if (!Number.isInteger(yearsVal)) {
        errs.years = `Enter a whole number of years between ${MIN_YEARS} and ${MAX_YEARS}.`;
      }
      if (rateVal === null) {
        errs.rate = 'Enter an expected annual return.';
      } else if (rateVal < MIN_RATE || rateVal > MAX_RATE) {
        errs.rate = 'Enter an annual return between −99% and 100%.';
      }
    }

    return errs;
  }, [mode, investment, amountVal, stepUpVal, sipDayVal, yearsVal, rateVal, startDay, endDay, todayDay]);

  const hasInputError = Object.values(fieldErrors).some(Boolean);
  const validDateOrder = !fieldErrors.start && !fieldErrors.end && startDay !== null && endDay !== null;

  const navRequest = useMemo(() => {
    if (mode !== 'historical' || !selected || hasInputError || !validDateOrder) return null;
    const codes = selected.sibling_code ? [selected.code, selected.sibling_code] : [selected.code];
    return { codes, start, end };
  }, [mode, selected, start, end, hasInputError, validDateOrder]);

  const navQuery = useCalculatorNav(navRequest);

  const handlePlanSwitch = (targetPlan: 'direct' | 'regular') => {
    if (!selected || selected.plan === targetPlan || !selected.sibling_code) return;
    const fromNav = navQuery.data?.schemes.find((item) => item.scheme.code === selected.sibling_code)?.scheme;
    if (fromNav) {
      handleSelectScheme(fromNav);
      return;
    }
    handleSelectScheme({
      code: selected.sibling_code,
      name: selected.sibling_name ?? selected.sibling_code,
      isin: null,
      plan: targetPlan,
      option: selected.option,
      sibling_code: selected.code,
      sibling_name: selected.name,
    });
  };

  const historicalComputed = useMemo<HistoricalComputed | null>(() => {
    if (
      mode !== 'historical' ||
      !selected ||
      !navQuery.data ||
      hasInputError ||
      amountVal === null ||
      !validDateOrder
    ) {
      return null;
    }
    const primaryItem = navQuery.data.schemes.find((s) => s.scheme.code === selected.code) ?? null;
    const siblingItem = selected.sibling_code
      ? navQuery.data.schemes.find((s) => s.scheme.code === selected.sibling_code) ?? null
      : null;

    if (!primaryItem || primaryItem.status === 'unavailable' || primaryItem.nav.length === 0) {
      return {
        primaryItem,
        siblingItem,
        primary: null,
        primaryProblem: null,
        comparison: null,
        comparisonNote: null,
        comparisonGap: null,
        extraWarnings: [],
      };
    }

    const baseInput = {
      mode: 'historical' as const,
      investment,
      amount: amountVal,
      // "Max" means "since the fund began", so its first NAV is the start, not a late one.
      start: preset === 'MAX' ? primaryItem.first_nav_date ?? start : start,
      end,
      sip_day: investment === 'sip' && sipDayVal !== null ? sipDayVal : 1,
      annual_step_up_pct: investment === 'sip' && stepUpVal !== null ? stepUpVal : 0,
      assumed_return_pct: null,
      include_stamp_duty: true,
    };

    const primaryOutcome = calculateHistorical(baseInput, primaryItem.nav, {
      firstNavDate: primaryItem.first_nav_date,
    });

    if (!primaryOutcome.ok) {
      return {
        primaryItem,
        siblingItem,
        primary: null,
        primaryProblem: primaryOutcome.problem,
        comparison: null,
        comparisonNote: null,
        comparisonGap: null,
        extraWarnings: [],
      };
    }

    const extraWarnings: string[] = [];
    let comparison: ComparisonState | null = null;
    let comparisonNote: string | null = null;
    let comparisonGap: (HistoricalProblem & { kind: 'nav_gap' }) | null = null;

    if (siblingItem) {
      const otherLabel = planName(siblingItem.scheme.plan);
      if (siblingItem.message) {
        extraWarnings.push(`${otherLabel}: ${siblingItem.message}`);
      }

      if (siblingItem.status !== 'unavailable' && siblingItem.nav.length > 0) {
        const primaryBounds = actualNavBoundsInPeriod(primaryItem.nav, start, end);
        const siblingBounds = actualNavBoundsInPeriod(siblingItem.nav, start, end);

        if (preset !== 'MAX' && siblingItem.first_nav_date && siblingItem.first_nav_date > start) {
          extraWarnings.push(
            `${otherLabel} started on ${fullDate(siblingItem.first_nav_date)}, after your start date (${fullDate(start)}).`,
          );
        }
        if (siblingBounds) {
          const siblingEndGap = dayDiff(siblingBounds.last, end);
          if (siblingEndGap !== null && siblingEndGap > COVERAGE_GAP_DAYS) {
            extraWarnings.push(
              `${otherLabel}: last available NAV in this period is dated ${fullDate(siblingBounds.last)}, before your end date (${fullDate(end)}).`,
            );
          }
        }

        if (primaryBounds && siblingBounds) {
          const commonStart = primaryBounds.first >= siblingBounds.first ? primaryBounds.first : siblingBounds.first;
          const commonEnd = primaryBounds.last <= siblingBounds.last ? primaryBounds.last : siblingBounds.last;

          if (commonStart > commonEnd) {
            comparisonNote = 'Direct and Regular plans could not be compared because their NAV dates do not overlap in this period.';
          } else {
            const primaryComp = calculateHistorical(baseInput, primaryItem.nav, {
              firstNavDate: primaryItem.first_nav_date,
              effectiveStart: commonStart,
              commonEnd,
            });
            const siblingComp = calculateHistorical(baseInput, siblingItem.nav, {
              firstNavDate: siblingItem.first_nav_date,
              effectiveStart: commonStart,
              commonEnd,
            });

            if (!primaryComp.ok) {
              if (primaryComp.problem.kind === 'nav_gap') {
                comparisonGap = primaryComp.problem;
              } else {
                comparisonNote = `Direct and Regular plans could not be compared: ${primaryComp.problem.message}`;
              }
            } else if (!siblingComp.ok) {
              if (siblingComp.problem.kind === 'nav_gap') {
                comparisonGap = {
                  ...siblingComp.problem,
                  message: `${otherLabel}: ${siblingComp.problem.message}`,
                };
              } else {
                comparisonNote = `Direct and Regular plans could not be compared: ${otherLabel}: ${siblingComp.problem.message}`;
              }
            } else if (primaryComp.result.instalments !== siblingComp.result.instalments) {
              comparisonNote = `Direct and Regular plans could not be compared because their instalment counts differ (${primaryComp.result.instalments} vs ${siblingComp.result.instalments}) over this period.`;
            } else {
              const windowStart =
                primaryComp.result.first_purchase <= siblingComp.result.first_purchase
                  ? primaryComp.result.first_purchase
                  : siblingComp.result.first_purchase;
              const windowEnd =
                primaryComp.result.valuation_date >= siblingComp.result.valuation_date
                  ? primaryComp.result.valuation_date
                  : siblingComp.result.valuation_date;
              comparison = {
                primary: primaryComp.result,
                sibling: siblingComp.result,
                siblingItem,
                windowStart,
                windowEnd,
              };
            }
          }
        }
      }
    }

    return {
      primaryItem,
      siblingItem,
      primary: primaryOutcome.result,
      primaryProblem: null,
      comparison,
      comparisonNote,
      comparisonGap,
      extraWarnings,
    };
  }, [mode, selected, navQuery.data, hasInputError, amountVal, validDateOrder, investment, preset, start, end, sipDayVal, stepUpVal]);

  const estimateResult = useMemo(() => {
    if (
      mode !== 'estimate' ||
      hasInputError ||
      amountVal === null ||
      yearsVal === null ||
      rateVal === null
    ) {
      return null;
    }
    return calculateEstimate({
      investment,
      amount: amountVal,
      years: yearsVal,
      annual_return_pct: rateVal,
      annual_step_up_pct: investment === 'sip' && stepUpVal !== null ? stepUpVal : 0,
      start_date: today,
    });
  }, [mode, hasInputError, investment, amountVal, yearsVal, rateVal, stepUpVal, today]);

  const activeResult = mode === 'historical' ? historicalComputed?.primary ?? null : estimateResult;
  const activeYearly =
    mode === 'historical'
      ? investment === 'sip'
        ? activeResult?.xirr_pct ?? null
        : activeResult?.cagr_pct ?? null
      : null;

  const statusMessages = useMemo(() => {
    if (!activeResult) return [];
    const seen = new Set<string>();
    const list: string[] = [];
    const add = (msg: string | null | undefined) => {
      if (!msg || seen.has(msg)) return;
      seen.add(msg);
      list.push(msg);
    };
    if (mode === 'historical') {
      add(historicalComputed?.primaryItem?.message);
    }
    for (const w of activeResult.warnings) add(w);
    if (mode === 'historical') {
      for (const w of historicalComputed?.extraWarnings ?? []) add(w);
    }
    return list;
  }, [activeResult, mode, historicalComputed]);

  const showLoading = mode === 'historical' && selected !== null && !hasInputError && navQuery.isLoading;
  const showError = mode === 'historical' && selected !== null && !hasInputError && navQuery.isError;
  const primaryItem = historicalComputed?.primaryItem ?? null;
  const primaryProblem = historicalComputed?.primaryProblem ?? null;
  const comparison = historicalComputed?.comparison ?? null;
  const customDateError = preset !== 'CUSTOM' ? (fieldErrors.start ?? fieldErrors.end ?? null) : null;

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.headingBlock}>
          <h1 className={styles.title}>Funds Calculator</h1>
          <p className={styles.subtitle}>
            Check past SIP or lump-sum returns on real AMFI NAVs, or estimate future value at a chosen return.
          </p>
        </div>
        <Link to="/funds" className={styles.backLink}>
          Back to Funds
        </Link>
      </header>

      <div>
        <Segmented
          label="Calculator mode"
          value={mode}
          onValueChange={handleModeChange}
          options={MODE_OPTIONS}
        />
      </div>

      <div className={styles.layout}>
        <section className={calcStyles.panel} aria-label="Calculator inputs">
          <div className={calcStyles.panelHead}>
            <h2 className={calcStyles.panelTitle}>Inputs</h2>
          </div>

          {mode === 'historical' && (
            <FundSearch selected={selected} onSelect={handleSelectScheme} />
          )}

          <InvestmentForm
            mode={mode}
            investment={investment}
            onInvestmentChange={handleInvestmentChange}
            amount={amount}
            onAmountChange={setAmount}
            stepUp={stepUp}
            onStepUpChange={setStepUp}
            preset={preset}
            onPresetChange={handlePresetChange}
            start={start}
            onStartChange={setStart}
            end={end}
            onEndChange={setEnd}
            maxDate={today}
            sipDay={sipDay}
            onSipDayChange={setSipDay}
            years={years}
            onYearsChange={setYears}
            rate={rate}
            onRateChange={setRate}
            showPlanSwitch={Boolean(selected)}
            plan={selected?.plan ?? 'unknown'}
            hasSibling={Boolean(selected?.sibling_code)}
            onPlanChange={handlePlanSwitch}
            errors={fieldErrors}
          />

          {customDateError && (
            <p className={styles.errorMsg} role="alert">
              {customDateError}
            </p>
          )}

          <div className={styles.notes}>
            <p>Amounts you enter stay in your browser and are never sent to the server.</p>
            {mode === 'historical' ? (
              <>
                <p>0.005% stamp duty from 1 Jul 2020 is deducted before buying units.</p>
                <p>Uses the published NAV on the purchase date or the next available day. Actual allotment can differ.</p>
                <p>Exit loads and taxes are excluded. IDCW payouts are not included.</p>
              </>
            ) : (
              <p>These estimates use the return you entered. Future returns can vary.</p>
            )}
          </div>
        </section>

        <div className={styles.resultsCol}>
          {hasInputError && (
            <section className={calcStyles.panel} aria-label="Results">
              <EmptyState title="Fix the highlighted inputs">
                Update the marked fields on the left to see results.
              </EmptyState>
            </section>
          )}

          {!hasInputError && mode === 'historical' && !selected && (
            <section className={calcStyles.panel} aria-label="Results">
              <EmptyState title="Pick a fund to begin">
                Search any AMFI mutual fund scheme on the left, or switch to Expected return to calculate without a fund.
              </EmptyState>
            </section>
          )}

          {showLoading && (
            <section className={calcStyles.panel} aria-label="Loading NAV history">
              <Skeleton height={88} />
              <Skeleton height={220} />
            </section>
          )}

          {showError && (
            <section className={calcStyles.panel}>
              <PanelError error={navQuery.error} onRetry={() => void navQuery.refetch()} />
            </section>
          )}

          {!hasInputError &&
            mode === 'historical' &&
            selected &&
            !showLoading &&
            !showError &&
            primaryItem?.status === 'unavailable' && (
              <section className={calcStyles.panel}>
                <EmptyState title="NAV history unavailable">
                  {primaryItem.message ?? 'Could not load NAV history for this scheme right now.'}
                </EmptyState>
              </section>
            )}

          {!hasInputError &&
            mode === 'historical' &&
            selected &&
            !showLoading &&
            !showError &&
            primaryItem &&
            primaryItem.status !== 'unavailable' &&
            primaryItem.nav.length === 0 && (
              <section className={calcStyles.panel}>
                <EmptyState title="No NAV data for this period">
                  {primaryItem.message ?? 'No NAV values are available for this fund between the selected dates.'}
                </EmptyState>
              </section>
            )}

          {!hasInputError &&
            mode === 'historical' &&
            selected &&
            !showLoading &&
            !showError &&
            primaryProblem?.kind === 'nav_gap' && (
              <section className={calcStyles.panel} aria-label="NAV gap">
                <div className={styles.gapBox} role="status">
                  <p className={styles.gapMsg}>{primaryProblem.message}</p>
                  <button
                    type="button"
                    className={button.tool}
                    onClick={() => handleStartAfterGap(primaryProblem.nextNavDate)}
                  >
                    Start after gap ({fullDate(primaryProblem.nextNavDate)})
                  </button>
                </div>
              </section>
            )}

          {!hasInputError &&
            mode === 'historical' &&
            selected &&
            !showLoading &&
            !showError &&
            primaryProblem &&
            primaryProblem.kind !== 'nav_gap' && (
              <section className={calcStyles.panel}>
                <EmptyState title="No eligible instalments">
                  {primaryItem?.message ?? primaryProblem.message}
                </EmptyState>
              </section>
            )}

          {activeResult && !hasInputError && (
            <>
              <section className={calcStyles.panel} aria-label="Summary results">
                <div className={calcStyles.panelHead}>
                  <h2 className={calcStyles.panelTitle}>
                    {mode === 'historical' ? 'Summary' : 'Projected summary'}
                  </h2>
                  {mode === 'historical' && primaryItem?.source && (
                    <span className={calcStyles.mutedSmall}>
                      Source: {primaryItem.source === 'warehouse' ? 'Warehouse' : 'AMFI via mfapi.in'}
                    </span>
                  )}
                </div>

                <div className={styles.metricsGrid}>
                  <Metric label="Invested">{inr(activeResult.invested, 0)}</Metric>
                  <Metric label={mode === 'historical' ? 'Value now' : 'Estimated value'} hero>
                    {inr(activeResult.value, 0)}
                  </Metric>
                  <Metric label={mode === 'historical' ? 'Gain' : 'Estimated gain'}>
                    <Change value={activeResult.gain} rupees dp={0} />
                  </Metric>
                  <Metric label="Total return">
                    <Change value={activeResult.absolute_return_pct} pct glyph />
                  </Metric>
                  {mode === 'historical' && (
                    <>
                      <Metric label={investment === 'sip' ? 'Yearly return (XIRR)' : 'Yearly return (CAGR)'}>
                        {activeYearly === null ? (
                          <Missing reason="Yearly return unavailable for this period" />
                        ) : (
                          <Change value={activeYearly} pct glyph />
                        )}
                      </Metric>
                      <Metric label="Units">
                        {activeResult.units === null ? (
                          <Missing reason="Units unavailable" />
                        ) : (
                          num(activeResult.units, 4)
                        )}
                      </Metric>
                    </>
                  )}
                </div>

                {mode === 'historical' && (
                  <div className={styles.metaRow}>
                    <span>First purchase: {fullDate(activeResult.first_purchase)}</span>
                    <span>Valued on: {fullDate(activeResult.valuation_date)}</span>
                    <span>Instalments: {num(activeResult.instalments)}</span>
                    {activeResult.stamp_duty > 0 && <span>Stamp duty: {inr(activeResult.stamp_duty, 2)}</span>}
                  </div>
                )}

                {statusMessages.length > 0 && (
                  <div role="status">
                    <ul className={styles.warningList}>
                      {statusMessages.map((msg) => (
                        <li key={msg}>{msg}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>

              <section className={calcStyles.panel} aria-label="Growth chart">
                <div className={calcStyles.panelHead}>
                  <h2 className={calcStyles.panelTitle}>Invested vs value</h2>
                </div>
                <GrowthChart
                  primaryLabel={
                    mode === 'estimate'
                      ? 'Estimated value'
                      : selected?.plan === 'direct'
                        ? 'Direct value'
                        : selected?.plan === 'regular'
                          ? 'Regular value'
                          : 'Value'
                  }
                  points={mode === 'historical' && comparison ? comparison.primary.points : activeResult.points}
                  compareLabel={
                    mode === 'historical' && comparison
                      ? comparison.siblingItem.scheme.plan === 'direct'
                        ? 'Direct value'
                        : comparison.siblingItem.scheme.plan === 'regular'
                          ? 'Regular value'
                          : 'Other plan'
                      : undefined
                  }
                  comparePoints={mode === 'historical' && comparison ? comparison.sibling.points : undefined}
                />
              </section>

              {mode === 'historical' && selected && comparison && (
                <PlanComparison
                  investment={investment}
                  primaryPlan={selected.plan}
                  primaryResult={comparison.primary}
                  siblingPlan={comparison.siblingItem.scheme.plan}
                  siblingResult={comparison.sibling}
                  windowStart={comparison.windowStart}
                  windowEnd={comparison.windowEnd}
                />
              )}

              {mode === 'historical' && selected && !comparison && historicalComputed?.comparisonGap && (
                <section className={calcStyles.panel} aria-label="Direct vs Regular comparison">
                  <div className={calcStyles.panelHead}>
                    <h2 className={calcStyles.panelTitle}>Direct vs Regular</h2>
                  </div>
                  <div className={styles.gapBox} role="status">
                    <p className={styles.gapMsg}>{historicalComputed.comparisonGap.message}</p>
                    <button
                      type="button"
                      className={button.tool}
                      onClick={() => handleStartAfterGap(historicalComputed.comparisonGap!.nextNavDate)}
                    >
                      Start after gap ({fullDate(historicalComputed.comparisonGap.nextNavDate)})
                    </button>
                  </div>
                </section>
              )}

              {mode === 'historical' && selected && !comparison && !historicalComputed?.comparisonGap && historicalComputed?.comparisonNote && (
                <section className={calcStyles.panel} aria-label="Direct vs Regular comparison">
                  <div className={calcStyles.panelHead}>
                    <h2 className={calcStyles.panelTitle}>Direct vs Regular</h2>
                  </div>
                  <p className={styles.gapMsg}>{historicalComputed.comparisonNote}</p>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
