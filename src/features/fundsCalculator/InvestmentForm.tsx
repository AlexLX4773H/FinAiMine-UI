import { useId } from 'react';
import { Segmented } from '../../components/Segmented';
import styles from './FundsCalculator.module.css';

export type PeriodPreset = '1Y' | '3Y' | '5Y' | '10Y' | 'MAX' | 'CUSTOM';

export interface FieldErrors {
  amount?: string;
  sipDay?: string;
  stepUp?: string;
  years?: string;
  rate?: string;
  start?: string;
  end?: string;
}

export interface InvestmentFormProps {
  mode: 'historical' | 'estimate';
  investment: 'sip' | 'lump_sum';
  onInvestmentChange: (value: 'sip' | 'lump_sum') => void;
  amount: string;
  onAmountChange: (value: string) => void;
  stepUp: string;
  onStepUpChange: (value: string) => void;
  // Historical fields
  preset: PeriodPreset;
  onPresetChange: (value: PeriodPreset) => void;
  start: string;
  onStartChange: (value: string) => void;
  end: string;
  onEndChange: (value: string) => void;
  maxDate: string;
  sipDay: string;
  onSipDayChange: (value: string) => void;
  // Estimate fields
  years: string;
  onYearsChange: (value: string) => void;
  rate: string;
  onRateChange: (value: string) => void;
  // Plan switch (Direct / Regular)
  showPlanSwitch: boolean;
  plan: 'direct' | 'regular' | 'unknown';
  hasSibling: boolean;
  onPlanChange: (value: 'direct' | 'regular') => void;
  // Validation errors keyed by field
  errors?: FieldErrors;
}

const INVESTMENT_OPTIONS = [
  { value: 'sip' as const, label: 'SIP' },
  { value: 'lump_sum' as const, label: 'Lump sum' },
];

const PRESET_OPTIONS = [
  { value: '1Y' as const, label: '1Y' },
  { value: '3Y' as const, label: '3Y' },
  { value: '5Y' as const, label: '5Y' },
  { value: '10Y' as const, label: '10Y' },
  { value: 'MAX' as const, label: 'Max' },
  { value: 'CUSTOM' as const, label: 'Custom' },
];

export function InvestmentForm(props: InvestmentFormProps) {
  const amountId = useId();
  const amountErrId = useId();
  const sipDayId = useId();
  const sipDayErrId = useId();
  const stepUpId = useId();
  const stepUpErrId = useId();
  const startId = useId();
  const startErrId = useId();
  const endId = useId();
  const endErrId = useId();
  const yearsId = useId();
  const yearsErrId = useId();
  const rateId = useId();
  const rateErrId = useId();
  const errors = props.errors;

  const planOptions = [
    {
      value: 'direct' as const,
      label: 'Direct',
      unavailable: props.plan !== 'direct' && !props.hasSibling ? 'No matching Direct plan found' : undefined,
    },
    {
      value: 'regular' as const,
      label: 'Regular',
      unavailable: props.plan !== 'regular' && !props.hasSibling ? 'No matching Regular plan found' : undefined,
    },
  ];

  return (
    <div className={styles.formGrid}>
      <div className={styles.fieldRow}>
        <div className={styles.field}>
          <span className={styles.label}>Type</span>
          <Segmented
            label="Investment type"
            value={props.investment}
            onValueChange={props.onInvestmentChange}
            options={INVESTMENT_OPTIONS}
          />
        </div>
        {props.mode === 'historical' && props.showPlanSwitch && (props.plan === 'direct' || props.plan === 'regular') && (
          <div className={styles.field}>
            <span className={styles.label}>Plan</span>
            <Segmented
              label="Plan"
              value={props.plan}
              onValueChange={props.onPlanChange}
              options={planOptions}
            />
          </div>
        )}
      </div>

      <div className={styles.inputsGrid}>
        <div className={styles.field}>
          <label htmlFor={amountId} className={styles.label}>
            {props.investment === 'sip' ? 'Monthly amount (₹)' : 'Amount (₹)'}
          </label>
          <input
            id={amountId}
            type="number"
            inputMode="decimal"
            min="1"
            max="100000000"
            step="any"
            className={styles.input}
            value={props.amount}
            aria-invalid={errors?.amount ? true : undefined}
            aria-describedby={errors?.amount ? amountErrId : undefined}
            onChange={(event) => props.onAmountChange(event.target.value)}
          />
          {errors?.amount && (
            <p id={amountErrId} className={styles.fieldError} role="alert">
              {errors.amount}
            </p>
          )}
        </div>

        {props.mode === 'estimate' && (
          <>
            <div className={styles.field}>
              <label htmlFor={yearsId} className={styles.label}>
                Years
              </label>
              <input
                id={yearsId}
                type="number"
                inputMode="numeric"
                min="1"
                max="50"
                step="1"
                className={styles.input}
                value={props.years}
                aria-invalid={errors?.years ? true : undefined}
                aria-describedby={errors?.years ? yearsErrId : undefined}
                onChange={(event) => props.onYearsChange(event.target.value)}
              />
              {errors?.years && (
                <p id={yearsErrId} className={styles.fieldError} role="alert">
                  {errors.years}
                </p>
              )}
            </div>
            <div className={styles.field}>
              <label htmlFor={rateId} className={styles.label}>
                Expected return (% per year)
              </label>
              <input
                id={rateId}
                type="number"
                inputMode="decimal"
                min="-99"
                max="100"
                step="0.1"
                className={styles.input}
                value={props.rate}
                aria-invalid={errors?.rate ? true : undefined}
                aria-describedby={errors?.rate ? rateErrId : undefined}
                onChange={(event) => props.onRateChange(event.target.value)}
              />
              {errors?.rate && (
                <p id={rateErrId} className={styles.fieldError} role="alert">
                  {errors.rate}
                </p>
              )}
            </div>
          </>
        )}

        {props.mode === 'historical' && props.investment === 'sip' && (
          <div className={styles.field}>
            <label htmlFor={sipDayId} className={styles.label}>
              SIP day (1–31)
            </label>
            <input
              id={sipDayId}
              type="number"
              inputMode="numeric"
              min="1"
              max="31"
              step="1"
              className={styles.input}
              value={props.sipDay}
              aria-invalid={errors?.sipDay ? true : undefined}
              aria-describedby={errors?.sipDay ? sipDayErrId : undefined}
              onChange={(event) => props.onSipDayChange(event.target.value)}
            />
            {errors?.sipDay && (
              <p id={sipDayErrId} className={styles.fieldError} role="alert">
                {errors.sipDay}
              </p>
            )}
          </div>
        )}

        {props.investment === 'sip' && (
          <div className={styles.field}>
            <label htmlFor={stepUpId} className={styles.label}>
              Yearly step-up (%)
            </label>
            <input
              id={stepUpId}
              type="number"
              inputMode="decimal"
              min="0"
              max="100"
              step="1"
              className={styles.input}
              value={props.stepUp}
              aria-invalid={errors?.stepUp ? true : undefined}
              aria-describedby={errors?.stepUp ? stepUpErrId : undefined}
              onChange={(event) => props.onStepUpChange(event.target.value)}
            />
            {errors?.stepUp && (
              <p id={stepUpErrId} className={styles.fieldError} role="alert">
                {errors.stepUp}
              </p>
            )}
          </div>
        )}
      </div>

      {props.mode === 'historical' && (
        <div className={styles.periodBlock}>
          <div className={styles.field}>
            <span className={styles.label}>Period</span>
            <div className={styles.presetWrap}>
              <Segmented
                label="Period"
                value={props.preset}
                onValueChange={props.onPresetChange}
                options={PRESET_OPTIONS}
              />
            </div>
          </div>
          {props.preset === 'CUSTOM' && (
            <div className={styles.inputsGrid}>
              <div className={styles.field}>
                <label htmlFor={startId} className={styles.label}>
                  Start date
                </label>
                <input
                  id={startId}
                  type="date"
                  className={styles.input}
                  value={props.start}
                  max={props.end || props.maxDate}
                  aria-invalid={errors?.start ? true : undefined}
                  aria-describedby={errors?.start ? startErrId : undefined}
                  onChange={(event) => props.onStartChange(event.target.value)}
                />
                {errors?.start && (
                  <p id={startErrId} className={styles.fieldError} role="alert">
                    {errors.start}
                  </p>
                )}
              </div>
              <div className={styles.field}>
                <label htmlFor={endId} className={styles.label}>
                  End date
                </label>
                <input
                  id={endId}
                  type="date"
                  className={styles.input}
                  value={props.end}
                  min={props.start}
                  max={props.maxDate}
                  aria-invalid={errors?.end ? true : undefined}
                  aria-describedby={errors?.end ? endErrId : undefined}
                  onChange={(event) => props.onEndChange(event.target.value)}
                />
                {errors?.end && (
                  <p id={endErrId} className={styles.fieldError} role="alert">
                    {errors.end}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
