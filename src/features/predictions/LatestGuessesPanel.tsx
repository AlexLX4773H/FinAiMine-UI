import { useEffect, useState } from 'react';
import { useCountry } from '../../app/country/CountryContext';
import button from '../../components/button.module.css';
import { Change } from '../../components/Change';
import { CompanyLogo } from '../../components/CompanyLogo';
import { EmptyState } from '../../components/EmptyState';
import type { PredictionLatest, PredictionLatestGuess } from '../../data/contract';
import { dateSeenFrom, shortDate } from '../../lib/format';
import { useMoney, type MoneyFormatters } from '../../lib/money';
import { PanelFrame } from '../markets/Panel';
import { concentrationNote, directionConcentration, flatNote, formatPreviousGuess, guessWord, isFlatGuess } from './helpers';
import styles from './Predictions.module.css';

const COLLAPSE_AFTER = 100;
const INITIAL_SHOWN = 50;

const COLUMNS = {
  up: { title: 'Going up', none: 'No stocks guessed up.', glyph: '\u25B2', style: styles.glyphUp },
  down: { title: 'Going down', none: 'No stocks guessed down.', glyph: '\u25BC', style: styles.glyphDown },
  flat: { title: 'No change', none: null, glyph: null, style: undefined },
} as const;

function GuessColumn({
  way,
  rows,
  selectedStock,
  onSelectStock,
}: {
  way: keyof typeof COLUMNS;
  rows: readonly PredictionLatestGuess[];
  selectedStock: string | null;
  onSelectStock: (symbol: string) => void;
}) {
  const money: MoneyFormatters = useMoney();
  const { id: country } = useCountry();
  const { title, none, glyph, style } = COLUMNS[way];
  const collapsible = rows.length > COLLAPSE_AFTER;
  const selectedIndex =
    collapsible && selectedStock
      ? rows.findIndex((g) => g.symbol.toUpperCase() === selectedStock.toUpperCase())
      : -1;
  const selectedInHidden = selectedIndex >= INITIAL_SHOWN;
  const [expanded, setExpanded] = useState(selectedInHidden);

  useEffect(() => {
    if (selectedInHidden) setExpanded(true);
  }, [selectedInHidden, selectedStock]);

  const visibleRows = collapsible && !expanded ? rows.slice(0, INITIAL_SHOWN) : rows;
  return (
    <div className={styles.listCol}>
      <h3 className={styles.dirHeading}>
        {glyph && (
          <span className={style} aria-hidden="true">
            {glyph}
          </span>
        )}
        {title}
      </h3>
      {rows.length === 0 ? (
        <p className={styles.note}>{none}</p>
      ) : (
        <>
          <ul className={styles.guessList} aria-label={title}>
            {visibleRows.map((g) => {
              const active = selectedStock?.toUpperCase() === g.symbol.toUpperCase();
              return (
                <li key={g.symbol} className={styles.guessRow} data-selected={active ? 'true' : undefined}>
                  <div className={styles.guessLeft}>
                    <CompanyLogo name={g.symbol} url={g.logo_url} size={20} />
                    <div className={styles.guessWho}>
                      <button
                        type="button"
                        className={styles.guessSymbol}
                        data-stock-symbol={g.symbol.toUpperCase()}
                        aria-pressed={active}
                        onClick={() => onSelectStock(g.symbol)}
                      >
                        {g.symbol}
                      </button>
                      <span className={styles.guessName} title={g.name}>
                        {g.name}
                      </span>
                    </div>
                  </div>
                  <div className={styles.guessRight}>
                    <span className={styles.guessPrimary}>
                      <span>{guessWord(g, country)}</span>
                      <Change value={g.predicted_return_pct} pct glyph />
                    </span>
                    <span className={styles.guessMeta}>
                      {`${money.price(g.implied_close)} · for about ${dateSeenFrom(g.target_date, g.as_of_date)}`}
                    </span>
                    <span className={styles.guessMeta}>{formatPreviousGuess(g.previous, country)}</span>
                  </div>
                </li>
              );
            })}
          </ul>
          {collapsible && (
            <div className={styles.expandBar}>
              <button
                type="button"
                className={button.tool}
                aria-expanded={expanded}
                onClick={() => setExpanded((prev) => !prev)}
              >
                {expanded ? 'Show fewer' : `Show all ${money.num(rows.length)}`}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Side-by-side Going up and Going down lists, each sorted by magnitude descending. */
export function LatestGuessesPanel({
  latest,
  modelLabel,
  selectedStock,
  onSelectStock,
  onRetry,
}: {
  latest: PredictionLatest;
  modelLabel?: string;
  selectedStock: string | null;
  onSelectStock: (symbol: string) => void;
  onRetry: () => void;
}) {
  const money = useMoney();
  const bySize = (a: PredictionLatestGuess, b: PredictionLatestGuess) =>
    Math.abs(b.predicted_return_pct) - Math.abs(a.predicted_return_pct) || a.symbol.localeCompare(b.symbol);
  const { id: country } = useCountry();
  const flat = latest.guesses.filter((g) => isFlatGuess(g, country)).sort(bySize);
  const moving = latest.guesses.filter((g) => !isFlatGuess(g, country));
  const goingUp = moving.filter((g) => g.direction === 'UP').sort(bySize);
  const goingDown = moving.filter((g) => g.direction === 'DOWN').sort(bySize);
  const selectedIsFlat = flat.some((g) => g.symbol.toUpperCase() === selectedStock?.toUpperCase());
  const concentration = directionConcentration(goingUp.length, goingDown.length);
  const runDate = latest.as_of ? shortDate(latest.as_of) : null;
  const headingParts = ['Latest guesses', modelLabel, latest.horizon, runDate].filter(Boolean);

  return (
    <PanelFrame
      name="Latest guesses"
      title={headingParts.join(' \u00B7 ')}
      onRetry={onRetry}
    >
      {latest.guesses.length === 0 ? (
        <EmptyState title="No guesses yet">Guesses appear once a model run finishes for this horizon.</EmptyState>
      ) : (
        <>
          {concentration && (
            <p className={styles.concentrationNote}>{concentrationNote(concentration, latest.model, money.num)}</p>
          )}
          <div className={styles.split}>
            <GuessColumn
              way="up"
              rows={goingUp}
              selectedStock={selectedStock}
              onSelectStock={onSelectStock}
            />
            <GuessColumn
              way="down"
              rows={goingDown}
              selectedStock={selectedStock}
              onSelectStock={onSelectStock}
            />
          </div>
          {flat.length > 0 && (
            <details className={styles.flat} open={selectedIsFlat || undefined}>
              <summary>{flatNote(flat.length, latest.guesses.length, money.num)}</summary>
              <GuessColumn way="flat" rows={flat} selectedStock={selectedStock} onSelectStock={onSelectStock} />
            </details>
          )}
        </>
      )}
    </PanelFrame>
  );
}
