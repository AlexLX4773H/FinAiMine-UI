import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useServiceStatus } from '../../app/services/serviceStatus';
import { Change } from '../../components/Change';
import { Missing } from '../../components/Missing';
import { SpikeMark } from '../../components/SpikeMark';
import type { SentimentDay, StockBar, StockDetail, StockForecast, StockFundamentals, StockModel, StockQuote, StockTechnicals } from '../../data/contract';
import { useMe } from '../../data/queries';
import { canSeePredictions } from '../../data/session';
import { dateSeenFrom, fullDate, inr, inrBig, num, shares, signed } from '../../lib/format';
import type { VisibleRange } from '../chart/engine';
import { Explain } from '../glossary/Explain';
import type { TermId } from '../glossary/terms';
import { counts, Strip } from '../markets/SentimentPanel';
import styles from './DetailsTab.module.css';
import { Section } from './Section';
import { useSections } from './useSections';
import { VsNiftyCard, type NiftyHistory } from './VsNiftyCard';

const NOT_ADVICE = 'Not financial advice.';
const NOT_YET = 'Not in the warehouse yet';
const NO_SESSION = 'Not in the warehouse for this session';

type SectionId = 'vs_nifty' | 'session' | 'technicals' | 'model' | 'fundamentals' | 'sentiment';

interface RowProps {
  label: ReactNode;
  children: ReactNode;
}

function Row({ label, children }: RowProps) {
  return (
    <div className={styles.row}>
      <dt className={styles.label}>{label}</dt>
      <dd className={styles.value}>{children}</dd>
    </div>
  );
}

/** A figure, or a dash with the reason it is not there. Never a zero. */
function Figure({ value, text, reason = NO_SESSION }: { value: number | null; text: (v: number) => string; reason?: string }) {
  return value === null ? <Missing reason={reason} focusable={false} /> : <>{text(value)}</>;
}

const rupees = (v: number) => inr(v);
const percent = (v: number) => `${num(v, 2)}%`;

function explained(term: TermId, label: string, value?: number | null) {
  return (
    <Explain term={term} value={value}>
      {label}
    </Explain>
  );
}

function SessionRows({ q }: { q: StockQuote }) {
  return (
    <dl className={styles.list}>
      <Row label="Open">
        <Figure value={q.open} text={rupees} />
      </Row>
      <Row label="High">
        <Figure value={q.high} text={rupees} />
      </Row>
      <Row label="Low">
        <Figure value={q.low} text={rupees} />
      </Row>
      <Row label="Previous close">
        <Figure value={q.prev_close} text={rupees} />
      </Row>
      <Row label={explained('volume', 'Volume')}>
        <Figure value={q.volume} text={shares} />
      </Row>
      <Row label="Delivery qty">
        <Figure value={q.delivery_qty} text={shares} />
      </Row>
      <Row label={explained('delivery_pct', 'Delivery %', q.delivery_pct)}>
        <Figure value={q.delivery_pct} text={(v) => `${num(v, 1)}%`} />
        {q.delivery_pct !== null && q.delivery_spike && (
          <span className={styles.spike} title="Delivery spike">
            <SpikeMark label="delivery spike" />
          </span>
        )}
      </Row>
      <Row label="20D avg delivery">
        <Figure value={q.delivery_avg_20_pct} text={(v) => `${num(v, 1)}%`} />
      </Row>
    </dl>
  );
}

/** Whether the close is above or below an average, in words (a colour alone would not say). */
function Against({ close, average }: { close: number | null; average: number | null }) {
  if (average === null) return <Missing reason={NOT_YET} focusable={false} />;
  const way = close === null ? null : close > average ? 'above' : close < average ? 'below' : 'level';
  return (
    <>
      {inr(average)}
      {way && <span className={styles.way}>{way === 'level' ? 'level with close' : `close ${way}`}</span>}
    </>
  );
}

function TechnicalRows({ t, q }: { t: StockTechnicals; q: StockQuote }) {
  const fromHigh = q.close !== null && q.week_52_high !== null && q.week_52_high > 0 ? (q.close / q.week_52_high - 1) * 100 : null;
  return (
    <dl className={styles.list}>
      <Row label={explained('rsi_14', 'RSI 14', t.rsi_14)}>
        <Figure value={t.rsi_14} text={(v) => num(v, 1)} reason={NOT_YET} />
      </Row>
      <Row label={explained('macd', 'MACD')}>
        {t.macd === null && t.macd_signal === null && t.macd_hist === null ? (
          <Missing reason={NOT_YET} focusable={false} />
        ) : (
          <span className={styles.macd}>
            <span>line {num(t.macd, 2)}</span>
            <span>signal {num(t.macd_signal, 2)}</span>
            <span>hist {signed(t.macd_hist, 2)}</span>
          </span>
        )}
      </Row>
      <Row label={explained('sma', '20-day average')}>
        <Against close={q.close} average={t.sma_20} />
      </Row>
      <Row label={explained('sma', '50-day average')}>
        <Against close={q.close} average={t.sma_50} />
      </Row>
      <Row label={explained('sma', '200-day average')}>
        <Against close={q.close} average={t.sma_200} />
      </Row>
      <Row label={explained('atr_14', 'ATR 14')}>
        <Figure value={t.atr_14} text={rupees} reason={NOT_YET} />
      </Row>
      <Row label={explained('volatility_20d', 'Volatility 20D')}>
        <Figure value={t.volatility_20d_pct} text={percent} reason={NOT_YET} />
      </Row>
      <Row label="From 52-week high">
        <Figure value={fromHigh} text={(v) => `${signed(v, 2)}%`} reason="The 52-week high or the close is not in the warehouse yet" />
      </Row>
    </dl>
  );
}

function ModelBody({
  symbol,
  model,
  forecasts,
}: {
  symbol: string;
  model: StockModel | null;
  forecasts?: readonly StockForecast[] | null;
}) {
  const forecastList = forecasts && forecasts.length > 0 ? forecasts : null;
  if (model === null && forecastList === null) {
    return (
      <div className={styles.stack}>
        <p className={styles.note}>
          <Missing reason={NOT_YET} focusable={false} /> No estimate for this stock yet.
        </p>
        <p className={styles.advice}>{NOT_ADVICE}</p>
      </div>
    );
  }
  const trackRecord =
    model === null ? null : model.test_direction_accuracy_pct === null ? (
      <Missing reason={NOT_YET} focusable={false} />
    ) : (
      <>
        {num(model.test_direction_accuracy_pct, 1)}% right vs{' '}
        {model.baseline_direction_accuracy_pct === null ? (
          <Missing reason={NOT_YET} focusable={false} />
        ) : (
          `${num(model.baseline_direction_accuracy_pct, 1)}%`
        )}{' '}
        always guessing up
      </>
    );
  return (
    <div className={styles.stack}>
      {forecastList ? (
        <ul className={styles.forecasts} aria-label="Model forecasts by horizon">
          {forecastList.map((f) => {
            const up = f.direction === 'UP';
            return (
              <li key={f.horizon} className={styles.forecastRow}>
                <span className={styles.forecastHorizon}>
                  <span>{f.horizon}</span>
                  {f.experimental && <span className={styles.expTag}>Experimental</span>}
                </span>
                <span className={styles.forecastMain}>
                  <span className={styles.forecastDir}>
                    <span>{up ? 'Up' : 'Down'}</span>
                    <Change value={f.predicted_return_pct} pct glyph />
                  </span>
                  <span className={styles.forecastSub}>{`${inr(f.implied_close)} · for about ${dateSeenFrom(f.target_date, f.as_of_date)}`}</span>
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        model && (
          <dl className={styles.list}>
            <Row label={explained('model_estimate', 'Estimated return', model.predicted_return_pct)}>
              <Change value={model.predicted_return_pct} pct glyph />
            </Row>
            <Row label="Implied close">{inr(model.implied_close)}</Row>
          </dl>
        )
      )}
      {model && (
        <dl className={styles.list}>
          <Row label={explained('direction_accuracy', 'Next-day record', model.test_direction_accuracy_pct)}>{trackRecord}</Row>
          <Row label={explained('baseline', 'Baseline')}>always guessing up</Row>
          <Row label="Model">{model.model_version}</Row>
          <Row label="Trained through">
            {model.train_end_date === null ? <Missing reason={NOT_YET} focusable={false} /> : fullDate(model.train_end_date)}
          </Row>
          <Row label="As of">{fullDate(model.as_of_date)}</Row>
        </dl>
      )}
      <Link className={styles.link} to={`/predictions?stock=${encodeURIComponent(symbol)}`}>
        See guess history {'\u2192'}
      </Link>
      <p className={styles.advice}>{NOT_ADVICE}</p>
    </div>
  );
}

const FUNDAMENTAL_ROWS: ReadonlyArray<{ key: keyof StockFundamentals; term: TermId; label: string; text: (v: number) => string }> = [
  { key: 'pe', term: 'pe', label: 'P/E', text: (v) => num(v, 1) },
  { key: 'pb', term: 'pb', label: 'P/B', text: (v) => num(v, 2) },
  { key: 'eps', term: 'eps', label: 'EPS', text: rupees },
  { key: 'market_cap', term: 'market_cap', label: 'Market cap', text: inrBig },
  { key: 'dividend_yield_pct', term: 'dividend_yield', label: 'Dividend yield', text: percent },
  { key: 'profit_margin_pct', term: 'profit_margin', label: 'Profit margin', text: percent },
  { key: 'debt_to_equity', term: 'debt_equity', label: 'Debt/equity', text: (v) => num(v, 2) },
];

function FundamentalsBody({ f }: { f: StockFundamentals | null }) {
  const reason = f === null ? 'No fundamentals in the warehouse for this stock' : f.period ? `Not reported for ${f.period}` : 'Not reported for this period';
  const anyMissing = f === null || FUNDAMENTAL_ROWS.some((r) => typeof f[r.key] !== 'number');
  return (
    <div className={styles.stack}>
      {f?.period && (
        <p className={styles.note}>
          Figures for <span className={styles.period}>{f.period}</span>
        </p>
      )}
      <dl className={styles.list}>
        {FUNDAMENTAL_ROWS.map((r) => {
          const raw = f === null ? null : f[r.key];
          return (
            <Row key={r.key} label={explained(r.term, r.label)}>
              <Figure value={typeof raw === 'number' ? raw : null} text={r.text} reason={reason} />
            </Row>
          );
        })}
      </dl>
      {anyMissing && (
        <p className={styles.note}>
          <span className={styles.dash}>{'\u2014'}</span> {reason}.
        </p>
      )}
    </div>
  );
}

/** The average news score of the days shown, each day counted by how many articles it had. `null` when nothing was scored. */
function weightedAverage(days: readonly SentimentDay[]): number | null {
  let sum = 0;
  let weight = 0;
  for (const d of days) {
    const n = d.bullish + d.bearish + d.neutral;
    if (d.avg === null || n === 0) continue;
    sum += d.avg * n;
    weight += n;
  }
  return weight === 0 ? null : sum / weight;
}

function SentimentBody({ symbol, days }: { symbol: string; days: readonly SentimentDay[] }) {
  const total = days.reduce((s, d) => s + d.bullish + d.bearish + d.neutral, 0);
  const sum = days.reduce((c, d) => ({ bullish: c.bullish + d.bullish, bearish: c.bearish + d.bearish, neutral: c.neutral + d.neutral }), {
    bullish: 0,
    bearish: 0,
    neutral: 0,
  });
  return (
    <div className={styles.stack}>
      {total === 0 ? (
        <p className={styles.note}>No news scored for {symbol} in the last 7 days.</p>
      ) : (
        <>
          <p className={styles.counts}>{counts(sum)}</p>
          <Strip days={days} columns={Math.max(days.length, 7)} />
          <dl className={styles.list}>
            <Row label={explained('sentiment_score', 'Average score')}>
              <Figure value={weightedAverage(days)} text={(v) => signed(v, 2)} reason="No scored articles in the last 7 days" />
            </Row>
          </dl>
        </>
      )}
      <Link className={styles.link} to={`/news?symbols=${encodeURIComponent(symbol)}`}>
        News for {symbol} {'\u2192'}
      </Link>
    </div>
  );
}

interface DetailsTabProps {
  detail: StockDetail;
  /** The whole daily history and the Nifty 50's, for the card that compares them. */
  bars: readonly StockBar[];
  nifty: NiftyHistory;
  /** What the chart is showing now; the VS NIFTY 50 card measures this. */
  range: VisibleRange | null;
}

/** The dock's Details: up to six sections, each folds away, and which are folded is saved. */
export function DetailsTab({ detail, bars, nifty, range }: DetailsTabProps) {
  const showModel = canSeePredictions(useMe().data);
  const { isOpen, toggle } = useSections<SectionId>();
  const { aiUnavailable, dataUnavailable } = useServiceStatus();
  const askDisabled = aiUnavailable || dataUnavailable;
  const section = (id: SectionId, title: string, body: ReactNode) => (
    <Section key={id} title={title} open={isOpen(id)} onToggle={() => toggle(id)}>
      {body}
    </Section>
  );
  return (
    <div className={styles.tab}>
      {askDisabled ? (
        <span
          className={`${styles.link} ${styles.ask} ${styles.disabled}`}
          aria-disabled="true"
          title={
            dataUnavailable
              ? 'Assistant is unavailable while Data is unreachable'
              : 'Assistant is unavailable while AI is unreachable'
          }
        >
          Ask about {detail.symbol} <span aria-hidden="true">{'\u2192'}</span>
        </span>
      ) : (
        <Link className={`${styles.link} ${styles.ask}`} to={`/assistant?about=${encodeURIComponent(detail.symbol)}`}>
          Ask about {detail.symbol} <span aria-hidden="true">{'\u2192'}</span>
        </Link>
      )}
      {section('vs_nifty', 'VS NIFTY 50', <VsNiftyCard symbol={detail.symbol} bars={bars} nifty={nifty} range={range} />)}
      {section('session', 'Session', <SessionRows q={detail.quote} />)}
      {section('technicals', 'Technicals', <TechnicalRows t={detail.technicals} q={detail.quote} />)}
      {showModel &&
        section(
          'model',
          'Model',
          <ModelBody symbol={detail.symbol} model={detail.model} forecasts={detail.forecasts} />,
        )}
      {section('fundamentals', 'Fundamentals', <FundamentalsBody f={detail.fundamentals} />)}
      {section('sentiment', 'Sentiment · 7 days', <SentimentBody symbol={detail.symbol} days={detail.sentiment_daily} />)}
    </div>
  );
}
