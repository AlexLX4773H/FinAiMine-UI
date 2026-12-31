import { useEffect, useMemo, useState } from 'react';
import { useCountry } from '../../app/country/CountryContext';
import button from '../../components/button.module.css';
import { Change } from '../../components/Change';
import { CompanyLogo } from '../../components/CompanyLogo';
import { EmptyState } from '../../components/EmptyState';
import { SearchField } from '../../components/SearchField';
import { Skeleton } from '../../components/Skeleton';
import type { PredictionHorizonId, PredictionLatest, PredictionLatestGuess } from '../../data/contract';
import { dateSeenFrom, shortDate } from '../../lib/format';
import { useMoney, type MoneyFormatters } from '../../lib/money';
import { PanelFrame } from '../markets/Panel';
import {
  concentrationNote,
  directionConcentration,
  flatNote,
  formatPreviousGuess,
  guessWord,
  isFlatGuess,
  matchCountNote,
  matchesGuess,
} from './helpers';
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
  emptyText,
  selectedStock,
  onSelectStock,
}: {
  way: keyof typeof COLUMNS;
  rows: readonly PredictionLatestGuess[];
  emptyText?: string;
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
        <p className={styles.note}>{emptyText ?? none}</p>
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

const bySize = (a: PredictionLatestGuess, b: PredictionLatestGuess) =>
  Math.abs(b.predicted_return_pct) - Math.abs(a.predicted_return_pct) || a.symbol.localeCompare(b.symbol);

/** Side-by-side Going up and Going down lists, each sorted by magnitude descending. */
export function LatestGuessesPanel({
  latest,
  horizon,
  modelLabel,
  loading = false,
  search,
  onSearchChange,
  selectedStock,
  onSelectStock,
  onRetry,
}: {
  latest?: PredictionLatest;
  horizon: PredictionHorizonId;
  modelLabel?: string;
  loading?: boolean;
  search: string;
  onSearchChange: (value: string) => void;
  selectedStock: string | null;
  onSelectStock: (symbol: string) => void;
  onRetry: () => void;
}) {
  const money = useMoney();
  const { id: country } = useCountry();
  const trimmed = search.trim();
  const searching = trimmed !== '';

  const { flat, goingUp, goingDown, concentration, selectedIsFlat } = useMemo(() => {
    const guesses = latest?.guesses ?? [];
    const nextFlat = guesses.filter((g) => isFlatGuess(g, country)).sort(bySize);
    const moving = guesses.filter((g) => !isFlatGuess(g, country));
    const nextUp = moving.filter((g) => g.direction === 'UP').sort(bySize);
    const nextDown = moving.filter((g) => g.direction === 'DOWN').sort(bySize);
    const upperSelected = selectedStock?.toUpperCase();
    return {
      flat: nextFlat,
      goingUp: nextUp,
      goingDown: nextDown,
      concentration: directionConcentration(nextUp.length, nextDown.length),
      selectedIsFlat: Boolean(upperSelected && nextFlat.some((g) => g.symbol.toUpperCase() === upperSelected)),
    };
  }, [latest, country, selectedStock]);

  const { shownUp, shownDown, shownFlat, matchCount } = useMemo(() => {
    if (!searching) {
      return {
        shownUp: goingUp,
        shownDown: goingDown,
        shownFlat: flat,
        matchCount: goingUp.length + goingDown.length + flat.length,
      };
    }
    const nextUp = goingUp.filter((g) => matchesGuess(g, trimmed, country));
    const nextDown = goingDown.filter((g) => matchesGuess(g, trimmed, country));
    const nextFlat = flat.filter((g) => matchesGuess(g, trimmed, country));
    return {
      shownUp: nextUp,
      shownDown: nextDown,
      shownFlat: nextFlat,
      matchCount: nextUp.length + nextDown.length + nextFlat.length,
    };
  }, [goingUp, goingDown, flat, searching, trimmed, country]);

  const runDate = latest?.as_of ? shortDate(latest.as_of) : null;
  const headingParts = ['Latest guesses', modelLabel, latest?.horizon ?? horizon, runDate].filter(Boolean);
  const totalCount = latest?.guesses.length ?? 0;
  const showFlatGroup = searching ? shownFlat.length > 0 : flat.length > 0;

  return (
    <PanelFrame
      name="Latest guesses"
      tileId="predictions.latest"
      tileLabel="Latest guesses"
      title={headingParts.join(' \u00B7 ')}
      action={
        <SearchField
          className={styles.latestSearch}
          value={search}
          onChange={onSearchChange}
          label="Search guesses"
          placeholder="Symbol or company name"
        />
      }
      onRetry={onRetry}
    >
      {loading || !latest ? (
        <Skeleton height={240} />
      ) : latest.guesses.length === 0 ? (
        <EmptyState title="No guesses yet">Guesses appear once a model run finishes for this horizon.</EmptyState>
      ) : (
        <>
          {concentration && (
            <p className={styles.concentrationNote}>{concentrationNote(concentration, latest.model, money.num)}</p>
          )}
          {searching && (
            <p className={styles.searchStatus} role="status">
              {matchCountNote(matchCount, totalCount, money.num)}
            </p>
          )}
          {searching && matchCount === 0 ? (
            <p className={styles.note}>{`No guesses match "${trimmed}".`}</p>
          ) : (
            <>
              <div className={styles.split}>
                <GuessColumn
                  way="up"
                  rows={shownUp}
                  emptyText={searching ? 'No match here.' : undefined}
                  selectedStock={selectedStock}
                  onSelectStock={onSelectStock}
                />
                <GuessColumn
                  way="down"
                  rows={shownDown}
                  emptyText={searching ? 'No match here.' : undefined}
                  selectedStock={selectedStock}
                  onSelectStock={onSelectStock}
                />
              </div>
              {showFlatGroup && (
                <details
                  key={searching ? 'search' : 'browse'}
                  className={styles.flat}
                  open={searching || selectedIsFlat || undefined}
                >
                  <summary>{flatNote(flat.length, totalCount, money.num)}</summary>
                  <GuessColumn
                    way="flat"
                    rows={shownFlat}
                    selectedStock={selectedStock}
                    onSelectStock={onSelectStock}
                  />
                </details>
              )}
            </>
          )}
        </>
      )}
    </PanelFrame>
  );
}
