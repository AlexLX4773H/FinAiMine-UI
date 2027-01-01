import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useCountry, useCountryPath } from '../../app/country/CountryContext';
import { useServiceStatus } from '../../app/services/serviceStatus';
import { Change } from '../../components/Change';
import { Missing } from '../../components/Missing';
import { SpikeMark } from '../../components/SpikeMark';
import type { SentimentDay, StockBar, StockDetail, StockForecast, StockFundamentals, StockModel, StockQuote, StockTechnicals } from '../../data/contract';
import { useMe, useStockScores } from '../../data/queries';
import { canSeePredictions } from '../../data/session';
import { dateSeenFrom, fullDate } from '../../lib/format';
import { useMoney, type MoneyFormatters } from '../../lib/money';
import type { VisibleRange } from '../chart/engine';
import { Explain } from '../glossary/Explain';
import type { TermId } from '../glossary/terms';
import { counts, Strip } from '../markets/SentimentPanel';
import { guessWord } from '../predictions/helpers';
import styles from './DetailsTab.module.css';
import { FinancialPerformanceSection } from './FinancialPerformanceSection';
import { hasNothingToScore, isEtfDetail, isScoresUnavailableError, ScoresSection } from './ScoresSection';
import { Section } from './Section';
import { ShareholdingSection } from './ShareholdingSection';
import { useSections } from './useSections';
import { VsNiftyCard, type NiftyHistory } from './VsNiftyCard';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const NOT_ADVICE = 'Not financial advice.';
const NOT_YET = 'Not in the warehouse yet';
const NO_SESSION = 'Not in the warehouse for this session';

type SectionId = 'vs_nifty' | 'session' | 'technicals' | 'model' | 'fundamentals' | 'scores' | 'financial_performance' | 'shareholding' | 'sentiment';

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

function explained(term: TermId, label: string, value?: number | null) {
  return (
    <Explain term={term} value={value}>
      {label}
    </Explain>
  );
}

function SessionRows({ q }: { q: StockQuote }) {
  const country = useCountry();
  const money = useMoney();
  const priceText = (v: number) => money.price(v);
  return (
    <dl className={styles.list}>
      <Row label="Open">
        <Figure value={q.open} text={priceText} />
      </Row>
      <Row label="High">
        <Figure value={q.high} text={priceText} />
      </Row>
      <Row label="Low">
        <Figure value={q.low} text={priceText} />
      </Row>
      <Row label="Previous close">
        <Figure value={q.prev_close} text={priceText} />
      </Row>
      <Row label={explained('volume', 'Volume')}>
        <Figure value={q.volume} text={money.shares} />
      </Row>
      {country.hasDelivery && (
        <>
          <Row label="Delivery qty">
            <Figure value={q.delivery_qty} text={money.shares} />
          </Row>
          <Row label={explained('delivery_pct', 'Delivery %', q.delivery_pct)}>
            <Figure value={q.delivery_pct} text={(v) => `${money.num(v, 1)}%`} />
            {q.delivery_pct !== null && q.delivery_spike && (
              <span className={styles.spike} title="Delivery spike">
                <SpikeMark label="delivery spike" />
              </span>
            )}
          </Row>
          <Row label="20D avg delivery">
            <Figure value={q.delivery_avg_20_pct} text={(v) => `${money.num(v, 1)}%`} />
          </Row>
        </>
      )}
    </dl>
  );
}

/** Whether the close is above or below an average, in words (a colour alone would not say). */
function Against({ close, average }: { close: number | null; average: number | null }) {
  const money = useMoney();
  if (average === null) return <Missing reason={NOT_YET} focusable={false} />;
  const way = close === null ? null : close > average ? 'above' : close < average ? 'below' : 'level';
  return (
    <>
      {money.price(average)}
      {way && <span className={styles.way}>{way === 'level' ? 'level with close' : `close ${way}`}</span>}
    </>
  );
}

function TechnicalRows({ t, q }: { t: StockTechnicals; q: StockQuote }) {
  const money = useMoney();
  const priceText = (v: number) => money.price(v);
  const percentText = (v: number) => `${money.num(v, 2)}%`;
  const fromHigh = q.close !== null && q.week_52_high !== null && q.week_52_high > 0 ? (q.close / q.week_52_high - 1) * 100 : null;
  return (
    <dl className={styles.list}>
      <Row label={explained('rsi_14', 'RSI 14', t.rsi_14)}>
        <Figure value={t.rsi_14} text={(v) => money.num(v, 1)} reason={NOT_YET} />
      </Row>
      <Row label={explained('macd', 'MACD')}>
        {t.macd === null && t.macd_signal === null && t.macd_hist === null ? (
          <Missing reason={NOT_YET} focusable={false} />
        ) : (
          <span className={styles.macd}>
            <span>line {money.num(t.macd, 2)}</span>
            <span>signal {money.num(t.macd_signal, 2)}</span>
            <span>hist {money.signedNum(t.macd_hist, 2)}</span>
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
        <Figure value={t.atr_14} text={priceText} reason={NOT_YET} />
      </Row>
      <Row label={explained('volatility_20d', 'Volatility 20D')}>
        <Figure value={t.volatility_20d_pct} text={percentText} reason={NOT_YET} />
      </Row>
      <Row label="From 52-week high">
        <Figure value={fromHigh} text={(v) => `${money.signedNum(v, 2)}%`} reason="The 52-week high or the close is not in the warehouse yet" />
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
  const countryPath = useCountryPath();
  const money = useMoney();
  const { id: country } = useCountry();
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
        {money.num(model.test_direction_accuracy_pct, 1)}% right vs{' '}
        {model.baseline_direction_accuracy_pct === null ? (
          <Missing reason={NOT_YET} focusable={false} />
        ) : (
          `${money.num(model.baseline_direction_accuracy_pct, 1)}%`
        )}{' '}
        always guessing up
      </>
    );
  return (
    <div className={styles.stack}>
      {forecastList ? (
        <ul className={styles.forecasts} aria-label="Model forecasts by horizon">
          {forecastList.map((f) => {
            return (
              <li key={f.horizon} className={styles.forecastRow}>
                <span className={styles.forecastHorizon}>
                  <span>{f.horizon}</span>
                  {f.experimental && <span className={styles.expTag}>Experimental</span>}
                </span>
                <span className={styles.forecastMain}>
                  <span className={styles.forecastDir}>
                    <span>{guessWord(f, country)}</span>
                    <Change value={f.predicted_return_pct} pct glyph />
                  </span>
                  <span className={styles.forecastSub}>{`${money.price(f.implied_close)} · for about ${dateSeenFrom(f.target_date, f.as_of_date)}`}</span>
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
            <Row label="Implied close">{money.price(model.implied_close)}</Row>
          </dl>
        )
      )}
      {model && (
        <dl className={styles.list}>
          <Row label={explained('direction_accuracy', 'Next-day record', model.test_direction_accuracy_pct)}>{trackRecord}</Row>
          <Row label={explained('baseline', 'Baseline')}>always guessing up</Row>
          <Row label="Model">{`Market-wide (${model.model_version})`}</Row>
          <Row label="Trained through">
            {model.train_end_date === null ? <Missing reason={NOT_YET} focusable={false} /> : fullDate(model.train_end_date)}
          </Row>
          <Row label="As of">{fullDate(model.as_of_date)}</Row>
        </dl>
      )}
      <Link className={styles.link} to={countryPath(`/predictions?model=pooled-gb&stock=${encodeURIComponent(symbol)}&horizon=1D`)}>
        See guess history {'\u2192'}
      </Link>
      <p className={styles.advice}>{NOT_ADVICE}</p>
    </div>
  );
}

interface FundamentalSpec {
  key: keyof StockFundamentals;
  term?: TermId;
  label: string;
  title?: string;
  text: (v: number) => string;
}

function fundamentalPrimary(money: MoneyFormatters, hasFaceValue: boolean): FundamentalSpec[] {
  const priceText = (v: number) => money.price(v);
  const percentText = (v: number) => `${money.num(v, 2)}%`;
  const rows: FundamentalSpec[] = [
    { key: 'market_cap', term: 'market_cap', label: 'Market cap', text: money.big },
    { key: 'roe_pct', label: 'ROE', title: "Return on equity: past 12 months' profit as a percent of shareholders' equity", text: percentText },
    { key: 'pe', term: 'pe', label: 'P/E ratio (TTM)', text: (v) => money.num(v, 2) },
    { key: 'eps', term: 'eps', label: 'EPS (TTM)', text: priceText },
    { key: 'pb', term: 'pb', label: 'P/B ratio', text: (v) => money.num(v, 2) },
    { key: 'dividend_yield_pct', term: 'dividend_yield', label: 'Dividend yield', text: percentText },
    { key: 'book_value', label: 'Book value', title: "Net worth per share: what the company owns minus what it owes, divided by its shares", text: priceText },
    { key: 'sector_pe', label: 'Sector P/E', title: 'Middle P/E of the profitable companies tracked here in the same sector', text: (v) => money.num(v, 2) },
    { key: 'debt_to_equity', term: 'debt_equity', label: 'Debt to equity', text: (v) => money.num(v, 2) },
  ];
  if (hasFaceValue) {
    rows.push({ key: 'face_value', label: 'Face value', title: 'Original par value of one share recorded by the company', text: priceText });
  }
  return rows;
}

function fundamentalSecondary(money: MoneyFormatters): FundamentalSpec[] {
  const percentText = (v: number) => `${money.num(v, 2)}%`;
  return [
    { key: 'profit_margin_pct', term: 'profit_margin', label: 'Profit margin', text: percentText },
    { key: 'revenue', label: 'Revenue', text: money.big },
    { key: 'net_income', label: 'Net income', text: money.big },
  ];
}

/** "Private Sector Bank" in India, "Banks - Regional" in the US. */
const BANK = /\bbanks?\b/i;

function isFundamentalInapplicable(f: StockFundamentals | null, key: keyof StockFundamentals): boolean {
  if (f === null) return false;
  if (key === 'pe' && typeof f.eps === 'number' && f.eps <= 0) return true;
  if (key === 'sector_pe') return true;
  if (key === 'debt_to_equity' && Boolean(f.industry && BANK.test(f.industry))) return true;
  return false;
}

function fundamentalMissingReason(f: StockFundamentals | null, key: keyof StockFundamentals, fallback: string): string {
  if (f === null) return fallback;
  if (key === 'pe' && typeof f.eps === 'number' && f.eps <= 0) {
    return 'Not meaningful when earnings are zero or negative';
  }
  if (key === 'debt_to_equity' && f.industry && BANK.test(f.industry)) {
    return 'Not used for banks';
  }
  if (key === 'sector_pe') return 'Needs at least three profitable tracked companies in the sector';
  return fallback;
}

const FUNDAMENTAL_SOURCE_LABELS: Record<string, string> = {
  nse: 'NSE filings',
  sec: 'SEC filings',
  yahoo: 'Yahoo Finance',
};

const PREFERRED_SOURCE_ORDER = ['NSE filings', 'SEC filings', 'Yahoo Finance'];

function formatMetricSources(metricSources: Record<string, string> | undefined): string[] {
  if (!metricSources) return [];
  const seen = new Set<string>();
  for (const raw of Object.values(metricSources)) {
    const trimmed = raw.trim();
    const key = trimmed.toLowerCase();
    if (!key || key === 'calculated') continue;
    seen.add(FUNDAMENTAL_SOURCE_LABELS[key] ?? trimmed);
  }
  return [...seen].sort((a, b) => {
    const ia = PREFERRED_SOURCE_ORDER.indexOf(a);
    const ib = PREFERRED_SOURCE_ORDER.indexOf(b);
    if (ia !== -1 || ib !== -1) {
      return (ia === -1 ? Number.MAX_SAFE_INTEGER : ia) - (ib === -1 ? Number.MAX_SAFE_INTEGER : ib);
    }
    return a.localeCompare(b);
  });
}

function FundamentalsBody({ f }: { f: StockFundamentals | null }) {
  const country = useCountry();
  const money = useMoney();
  const primary = fundamentalPrimary(money, country.hasFaceValue);
  const secondary = fundamentalSecondary(money);
  const period = f?.period && ISO_DATE.test(f.period) ? fullDate(f.period) : f?.period;
  const reason = f === null ? 'No fundamentals in the warehouse for this stock' : period ? `Not reported for ${period}` : 'Not reported for this period';
  const anyMissing = f === null || primary.some((r) => typeof f[r.key] !== 'number' && !isFundamentalInapplicable(f, r.key));
  const sectorLine = [f?.sector, f?.industry].filter(Boolean).join(' \u00B7 ');
  const sources = formatMetricSources(f?.metric_sources);
  const secondaryPresent = f ? secondary.filter((r) => typeof f[r.key] === 'number') : [];

  return (
    <div className={styles.stack}>
      {(sectorLine || period) && (
        <div className={styles.fundMeta}>
          {sectorLine && <p className={styles.note}>{sectorLine}</p>}
          {f && period && (
            <p className={styles.note}>
              Figures for <span className={styles.period}>{period}</span>
              {f.scope ? ` \u00B7 ${f.scope === 'consolidated' ? 'Consolidated' : 'Standalone'}` : ''}
            </p>
          )}
        </div>
      )}
      <dl className={styles.fundGrid}>
        {primary.map((r) => {
          const raw = f === null ? null : f[r.key];
          const val = typeof raw === 'number' ? raw : null;
          const cellReason = fundamentalMissingReason(f, r.key, reason);
          return (
            <div key={r.key} className={styles.fundCell}>
              <dt className={styles.fundLabel} title={r.title}>
                {r.term ? explained(r.term, r.label) : r.label}
              </dt>
              <dd className={styles.fundValue}>
                <Figure value={val} text={r.text} reason={cellReason} />
              </dd>
            </div>
          );
        })}
      </dl>
      {secondaryPresent.length > 0 && (
        <dl className={styles.list}>
          {secondaryPresent.map((r) => {
            const val = f ? (f[r.key] as number) : null;
            return (
              <Row key={r.key} label={r.term ? explained(r.term, r.label) : r.label}>
                <Figure value={val} text={r.text} reason={reason} />
              </Row>
            );
          })}
        </dl>
      )}
      {anyMissing && (
        <p className={styles.note}>
          <span className={styles.dash}>{'\u2014'}</span> {reason}.
        </p>
      )}
      {sources.length > 0 && <p className={styles.advice}>Source: {sources.join(', ')}</p>}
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
  const countryPath = useCountryPath();
  const money = useMoney();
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
          <p className={styles.counts}>{counts(sum, money.num)}</p>
          <Strip days={days} columns={Math.max(days.length, 7)} />
          <dl className={styles.list}>
            <Row label={explained('sentiment_score', 'Average score')}>
              <Figure value={weightedAverage(days)} text={(v) => money.signedNum(v, 2)} reason="No scored articles in the last 7 days" />
            </Row>
          </dl>
        </>
      )}
      <Link className={styles.link} to={countryPath(`/news?symbols=${encodeURIComponent(symbol)}`)}>
        News for {symbol} {'\u2192'}
      </Link>
    </div>
  );
}

interface DetailsTabProps {
  detail: StockDetail;
  /** The whole daily history and the benchmark index's, for the card that compares them. */
  bars: readonly StockBar[];
  nifty: NiftyHistory;
  /** What the chart is showing now; the VS index card measures this. */
  range: VisibleRange | null;
}

/** The dock's Details: up to nine sections, each folds away, and which are folded is saved. */
export function DetailsTab({ detail, bars, nifty, range }: DetailsTabProps) {
  const country = useCountry();
  const countryPath = useCountryPath();
  const showModel = canSeePredictions(useMe().data);
  const { isOpen, toggle } = useSections<SectionId>();
  const { aiUnavailable, dataUnavailable } = useServiceStatus();
  const askDisabled = aiUnavailable || dataUnavailable;
  const etf = isEtfDetail(detail);
  const scoresOpen = isOpen('scores');
  const scoresQuery = useStockScores(detail.symbol, !etf && scoresOpen);
  const hideScores = etf || hasNothingToScore(detail, scoresQuery.data) || (scoresQuery.isError && isScoresUnavailableError(scoresQuery.error));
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
        <Link className={`${styles.link} ${styles.ask}`} to={countryPath(`/assistant?about=${encodeURIComponent(detail.symbol)}`)}>
          Ask about {detail.symbol} <span aria-hidden="true">{'\u2192'}</span>
        </Link>
      )}
      {section('vs_nifty', `VS ${country.indexName.toUpperCase()}`, <VsNiftyCard symbol={detail.symbol} bars={bars} nifty={nifty} range={range} />)}
      {section('session', 'Session', <SessionRows q={detail.quote} />)}
      {section('technicals', 'Technicals', <TechnicalRows t={detail.technicals} q={detail.quote} />)}
      {showModel &&
        section(
          'model',
          'Model',
          <ModelBody symbol={detail.symbol} model={detail.model} forecasts={detail.forecasts} />,
        )}
      {section('fundamentals', 'Fundamentals', <FundamentalsBody f={detail.fundamentals} />)}
      {!hideScores && section('scores', 'Scores', <ScoresSection detail={detail} enabled={!etf && scoresOpen} />)}
      {section('financial_performance', 'Financial performance', <FinancialPerformanceSection symbol={detail.symbol} enabled={isOpen('financial_performance')} />)}
      {section('shareholding', country.ownershipTitle, <ShareholdingSection symbol={detail.symbol} enabled={isOpen('shareholding')} />)}
      {section('sentiment', 'Sentiment · 7 days', <SentimentBody symbol={detail.symbol} days={detail.sentiment_daily} />)}
    </div>
  );
}
