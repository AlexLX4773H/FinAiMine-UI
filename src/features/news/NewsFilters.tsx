import { ChevronDown, Plus, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useCountry } from '../../app/country/CountryContext';
import { Segmented } from '../../components/Segmented';
import { ToggleChip } from '../../components/ToggleChip';
import type { SentimentLabel } from '../../data/contract';
import styles from './NewsFilters.module.css';
import { isSentiment } from './query';
import type { NewsViewControls } from './useNewsView';

interface NewsFiltersProps extends NewsViewControls {
  /** The sources the API lists for this selection, apart from the one chosen. */
  sources: readonly string[];
  /** The symbols FinAiMine tracks, for the suggestions and the check. Empty until they are read. */
  tracked: readonly string[];
}

const SENTIMENT_OPTIONS: ReadonlyArray<{ value: SentimentLabel | ''; label: string }> = [
  { value: '', label: 'All' },
  { value: 'bullish', label: 'Bullish' },
  { value: 'bearish', label: 'Bearish' },
  { value: 'neutral', label: 'Neutral' },
];

const RANGE_OPTIONS = [
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
] as const;

const SHOWN_SYMBOL_LIMIT = 20;

/** Stocks, sentiment, source, range and the watchlist switch. Each is a change to the address. */
export function NewsFilters({ view, change, sources, tracked }: NewsFiltersProps) {
  const country = useCountry();
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  // Focus follows the box in and out: in when it opens, back to its button when it closes.
  const wasAdding = useRef(false);
  useEffect(() => {
    if (adding) inputRef.current?.focus();
    else if (wasAdding.current) addRef.current?.focus();
    wasAdding.current = adding;
  }, [adding]);

  const close = () => {
    setAdding(false);
    setDraft('');
    setProblem(null);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const symbol = draft.trim().toUpperCase();
    if (symbol === '') return;
    // Before the list of tracked stocks arrives, a well-formed symbol is let through; the API simply finds no news for a stranger.
    const known = tracked.length === 0 ? /^[A-Z0-9&-]{1,20}$/.test(symbol) : tracked.includes(symbol);
    if (!known) {
      setProblem(`FinAiMine doesn't track ${symbol.slice(0, SHOWN_SYMBOL_LIMIT)}. It tracks the ${country.indexName}.`);
      return;
    }
    if (!view.symbols.includes(symbol)) change({ symbols: [...view.symbols, symbol] });
    close();
  };

  const sourceOptions = view.source && !sources.includes(view.source) ? [...sources, view.source].sort() : sources;

  return (
    <div className={styles.filters} role="group" aria-label="News filters">
      <div className={styles.stocks} role="group" aria-label="Stocks">
        <span className={styles.fieldLabel}>Stocks</span>
        {view.mine ? (
          <span className={styles.hint}>Your watchlist</span>
        ) : view.symbols.length === 0 && !adding ? (
          <span className={styles.hint}>All</span>
        ) : null}
        {view.symbols.map((symbol) => (
          <span key={symbol} className={styles.symbol}>
            <span className={styles.symbolText}>{symbol}</span>
            <button
              type="button"
              className={styles.remove}
              aria-label={`Remove ${symbol}`}
              onClick={() => change({ symbols: view.symbols.filter((s) => s !== symbol) })}
            >
              <X size={12} strokeWidth={1.5} aria-hidden />
            </button>
          </span>
        ))}
        {adding ? (
          <form className={styles.add} onSubmit={submit} onKeyDown={(e) => e.key === 'Escape' && close()}>
            <input
              ref={inputRef}
              className={styles.input}
              list={listId}
              aria-label="Stock symbol"
              aria-describedby={problem ? `${listId}-problem` : undefined}
              aria-invalid={problem ? true : undefined}
              placeholder="Symbol"
              autoComplete="off"
              spellCheck={false}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                setProblem(null);
              }}
            />
            <datalist id={listId}>
              {tracked.map((symbol) => (
                <option key={symbol} value={symbol} />
              ))}
            </datalist>
            <button type="submit" className={styles.addGo}>
              Add
            </button>
          </form>
        ) : (
          <button ref={addRef} type="button" className={styles.plus} onClick={() => setAdding(true)}>
            <Plus size={14} strokeWidth={1.5} aria-hidden />
            Add stock
          </button>
        )}
      </div>
      {problem && (
        <p id={`${listId}-problem`} className={styles.problem} role="alert">
          {problem}
        </p>
      )}

      <label className={styles.field}>
        <span className={styles.fieldLabel}>Sentiment</span>
        <select
          className={styles.select}
          aria-label="Sentiment"
          value={view.sentiment ?? ''}
          onChange={(e) => change({ sentiment: isSentiment(e.target.value) ? e.target.value : undefined })}
        >
          {SENTIMENT_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDown className={styles.chevron} size={14} strokeWidth={1.5} aria-hidden />
      </label>

      <label className={styles.field}>
        <span className={styles.fieldLabel}>Source</span>
        <select
          className={styles.select}
          aria-label="Source"
          value={view.source ?? ''}
          onChange={(e) => change({ source: e.target.value === '' ? undefined : e.target.value })}
        >
          <option value="">All</option>
          {sourceOptions.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <ChevronDown className={styles.chevron} size={14} strokeWidth={1.5} aria-hidden />
      </label>

      <Segmented
        label="Date range"
        value={String(view.days) as '7' | '30'}
        onValueChange={(days) => change({ days: days === '30' ? 30 : 7 })}
        options={RANGE_OPTIONS}
      />

      <ToggleChip pressed={view.mine} onPressedChange={(mine) => change({ mine })}>
        Only my watchlist
      </ToggleChip>
    </div>
  );
}
