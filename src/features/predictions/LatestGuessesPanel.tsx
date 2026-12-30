import { useEffect, useState } from 'react';
import button from '../../components/button.module.css';
import { Change } from '../../components/Change';
import { CompanyLogo } from '../../components/CompanyLogo';
import { EmptyState } from '../../components/EmptyState';
import type { PredictionLatest, PredictionLatestGuess } from '../../data/contract';
import { dateSeenFrom, shortDate } from '../../lib/format';
import { useMoney, type MoneyFormatters } from '../../lib/money';
import { PanelFrame } from '../markets/Panel';
import { concentrationNote, directionConcentration, formatPreviousGuess } from './helpers';
import styles from './Predictions.module.css';

const COLLAPSE_AFTER = 100;
const INITIAL_SHOWN = 50;

function GuessColumn({
  title,
  direction,
  rows,
  selectedStock,
  onSelectStock,
}: {
  title: string;
  direction: 'UP' | 'DOWN';
  rows: readonly PredictionLatestGuess[];
  selectedStock: string | null;
  onSelectStock: (symbol: string) => void;
}) {
  const money: MoneyFormatters = useMoney();
  const up = direction === 'UP';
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
        <span className={up ? styles.glyphUp : styles.glyphDown} aria-hidden="true">
          {up ? '\u25B2' : '\u25BC'}
        </span>
        {title}
      </h3>
      {rows.length === 0 ? (
        <p className={styles.note}>{up ? 'No stocks guessed up.' : 'No stocks guessed down.'}</p>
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
                      <span>{up ? 'Up' : 'Down'}</span>
                      <Change value={g.predicted_return_pct} pct glyph />
                    </span>
                    <span className={styles.guessMeta}>
                      {`${money.price(g.implied_close)} · for about ${dateSeenFrom(g.target_date, g.as_of_date)}`}
                    </span>
                    <span className={styles.guessMeta}>{formatPreviousGuess(g.previous)}</span>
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
  const goingUp = latest.guesses.filter((g) => g.direction === 'UP').sort(bySize);
  const goingDown = latest.guesses.filter((g) => g.direction === 'DOWN').sort(bySize);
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
              title="Going up"
              direction="UP"
              rows={goingUp}
              selectedStock={selectedStock}
              onSelectStock={onSelectStock}
            />
            <GuessColumn
              title="Going down"
              direction="DOWN"
              rows={goingDown}
              selectedStock={selectedStock}
              onSelectStock={onSelectStock}
            />
          </div>
        </>
      )}
    </PanelFrame>
  );
}
