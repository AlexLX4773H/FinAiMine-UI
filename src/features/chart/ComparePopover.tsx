import * as Popover from '@radix-ui/react-popover';
import { GitCompareArrows, Search, X } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { Country } from '../../app/country/country';
import { useCountry } from '../../app/country/CountryContext';
import { Tip } from '../../app/layout/Tip';
import menu from '../../components/menu.module.css';
import { VisuallyHidden } from '../../components/VisuallyHidden';
import { useFunds, useSearch } from '../../data/queries';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { noMatchCopy } from '../search/CommandPalette';
import { instrumentFromResult, type Instrument } from '../search/paletteEntries';
import { FULL_REASON, MAX_COMPARE, NIFTY_ID, compareTarget, fundCompareId } from './compare';
import styles from './ComparePopover.module.css';
import search from './IndicatorMenu.module.css';
import toolbar from './Toolbar.module.css';

const SEARCH_DEBOUNCE_MS = 120;
const SEARCH_FAILED = "Search isn't available right now. Try again in a moment.";

/** A series on the chart: what its chip shows. */
export interface CompareChip {
  id: string;
  label: string;
  color: string;
  dashed: boolean;
}

interface ComparePopoverProps {
  /** The id of the security whose chart this is (a stock's symbol, or `fund:<code>`): it is never offered, because it is already the chart. */
  symbol: string;
  /** What the popover calls that security. Defaults to `symbol`. */
  name?: string;
  /** What is on the chart now, in the order it was added. */
  chips: CompareChip[];
  /** The whole list of ids after the change. */
  onChange: (ids: string[]) => void;
  /** Where the popover and its tooltips are drawn: the workspace root, so they show in fullscreen. */
  container: HTMLElement | null;
  /** Off, but still focusable so the reason can be read (e.g. on intraday views). */
  unavailable?: string;
}

interface Option {
  /** What the layout stores. */
  id: string;
  kind: Instrument['type'];
  primary: string;
  secondary: string;
}

const KIND_HEADING: Record<Instrument['type'], string> = { index: 'Index', stock: 'Stocks', fund: 'Funds' };
const ORDER: readonly Instrument['type'][] = ['index', 'stock', 'fund'];

/** A search result as something that can be compared. The benchmark index is one id, wherever it comes from. */
function optionOf(item: Instrument, country: Country): Option {
  switch (item.type) {
    case 'index':
      return { id: NIFTY_ID, kind: 'index', primary: country.indexName, secondary: 'Index' };
    case 'stock':
      return { id: item.id.toUpperCase(), kind: 'stock', primary: item.id, secondary: item.name };
    case 'fund':
      return { id: fundCompareId(item.id), kind: 'fund', primary: item.name || item.id, secondary: item.id };
    default: {
      const unreachable: never = item.type;
      throw new Error(`Unknown instrument type: ${String(unreachable)}`);
    }
  }
}

/** The sample of a line, as the chart draws it: solid, or dashed for the Nifty. */
function Swatch({ color, dashed }: { color: string; dashed: boolean }) {
  return (
    <svg className={styles.swatch} width="20" height="8" viewBox="0 0 20 8" aria-hidden="true">
      <line x1="1" y1="4" x2="19" y2="4" style={{ stroke: color }} strokeWidth="2" strokeLinecap="butt" strokeDasharray={dashed ? '5 3' : undefined} />
    </svg>
  );
}

const fundOwn = (id: string): string => (compareTarget(id).kind === 'fund' ? id : id.toUpperCase());

function CompareContent({ symbol, chips, onChange, container }: ComparePopoverProps) {
  const country = useCountry();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [said, setSaid] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const fullId = `${listId}-full`;
  const optionId = useCallback((id: string) => `${listId}-${id}`, [listId]);
  const ids = chips.map((c) => c.id);
  const idsKey = ids.join('|');
  const full = chips.length >= MAX_COMPARE;
  const niftyOn = ids.includes(NIFTY_ID);
  const indexLabel = country.indexName;
  const hint = country.hasFunds ? 'Type a stock or fund name.' : 'Type a stock name.';
  const searchLabel = country.hasFunds ? 'Search stocks and funds to compare' : 'Search stocks to compare';
  const searchPlaceholder = country.hasFunds ? 'Search stocks and funds' : 'Search stocks';

  const text = query.trim();
  const asked = useDebouncedValue(text, SEARCH_DEBOUNCE_MS);
  const settled = asked === text;
  const found = useSearch(asked);
  const funds = useFunds(country.hasFunds);
  const searching = text !== '' && (!settled || found.isPending) && !found.isError;
  const failed = text !== '' && settled && found.isError;

  const options = useMemo(() => {
    // Nothing is offered while four are on the chart, so there is nothing to highlight or to point a screen reader at.
    if (full || text === '' || !settled || !found.data) return [];
    // A stock's symbol is upper case; a fund's id (`fund:<code>`) is kept as it is, like the options' ids.
    const own = fundOwn(symbol);
    return found.data.results
      .filter((result) => country.hasFunds || result.kind !== 'fund')
      .map((result) => optionOf(instrumentFromResult(result, country), country))
      .filter((option) => option.id !== own && !ids.includes(option.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `ids` is rebuilt every render from `chips`: its content (idsKey) is what matters
  }, [full, text, settled, found.data, symbol, idsKey, country]);
  const order = country.hasFunds ? ORDER : ORDER.filter((kind) => kind !== 'fund');
  const groups = order.map((kind) => ({ kind, options: options.filter((o) => o.kind === kind) })).filter((g) => g.options.length > 0);
  const flat = groups.flatMap((g) => g.options);
  const current = flat[Math.min(active, flat.length - 1)];
  const resultsKey = flat.map((o) => o.id).join('|');
  const noMatch = text !== '' && settled && !searching && !failed && found.data !== undefined && flat.length === 0;

  useEffect(() => {
    inputRef.current?.focus();
  }, []);
  // Results that arrive (or change) after a key was pressed start from the top.
  useEffect(() => {
    setActive(0);
  }, [resultsKey]);
  const currentId = current?.id;
  useEffect(() => {
    if (currentId) document.getElementById(optionId(currentId))?.scrollIntoView?.({ block: 'nearest' });
  }, [currentId, optionId]);

  const add = (id: string, label: string) => {
    if (full) {
      setSaid(FULL_REASON);
      return;
    }
    onChange([...ids, id]);
    setSaid(ids.length + 1 >= MAX_COMPARE ? `Added ${label}. ${MAX_COMPARE} of ${MAX_COMPARE}. Remove one to add another.` : `Added ${label}`);
    setQuery('');
    setActive(0);
    inputRef.current?.focus();
  };
  const remove = (chip: CompareChip) => {
    onChange(ids.filter((id) => id !== chip.id));
    setSaid(`Removed ${chip.label}`);
    // The button that had focus is gone with its chip.
    inputRef.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        setActive((i) => Math.max(Math.min(i + 1, flat.length - 1), 0));
        break;
      case 'ArrowUp':
        event.preventDefault();
        setActive((i) => Math.max(i - 1, 0));
        break;
      case 'Home':
        if (event.ctrlKey) {
          event.preventDefault();
          setActive(0);
        }
        break;
      case 'End':
        if (event.ctrlKey) {
          event.preventDefault();
          setActive(Math.max(flat.length - 1, 0));
        }
        break;
      case 'Enter':
        event.preventDefault();
        if (current) add(current.id, current.primary);
        else if (full) setSaid(FULL_REASON);
        break;
      default:
    }
  };

  return (
    <>
      <div className={styles.section}>
        <ul className={styles.chips} aria-label="Quick add">
          <li className={styles.item}>
            <Tip label={FULL_REASON} side="bottom" container={container} muted={!(full && !niftyOn)}>
              <button
                type="button"
                className={`${styles.chip} ${styles.nifty}`}
                aria-pressed={niftyOn}
                aria-disabled={full && !niftyOn ? true : undefined}
                onClick={() => {
                  if (niftyOn) remove(chips.find((c) => c.id === NIFTY_ID) as CompareChip);
                  else add(NIFTY_ID, indexLabel);
                }}
              >
                <Swatch color="var(--silver)" dashed />
                {indexLabel}
              </button>
            </Tip>
          </li>
        </ul>
      </div>
      {chips.length > 0 && (
        <div className={styles.section}>
          <div className={styles.heading}>
            <span id={`${listId}-on`}>On the chart</span>
            <span className={styles.of}>
              {chips.length} of {MAX_COMPARE}
            </span>
          </div>
          <ul className={styles.chips} aria-labelledby={`${listId}-on`}>
            {chips.map((chip) => (
              <li key={chip.id} className={styles.chip}>
                <Swatch color={chip.color} dashed={chip.dashed} />
                <span className={styles.label} title={chip.label}>
                  {chip.label}
                </span>
                <button type="button" className={styles.remove} aria-label={`Remove ${chip.label}`} onClick={() => remove(chip)}>
                  <X size={14} strokeWidth={1.5} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className={search.search}>
        <Search size={14} strokeWidth={1.5} className={search.icon} aria-hidden />
        <Tip label={FULL_REASON} side="bottom" container={container} muted={!full}>
          <input
            ref={inputRef}
            className={`${search.input} ${styles.input}`}
            type="search"
            role="combobox"
            aria-expanded={flat.length > 0}
            aria-controls={listId}
            aria-activedescendant={current ? optionId(current.id) : undefined}
            aria-disabled={full ? true : undefined}
            aria-describedby={full ? fullId : undefined}
            // Nothing can be added, so nothing is typed; it stays focusable so the reason is reachable.
            readOnly={full}
            aria-label={searchLabel}
            placeholder={searchPlaceholder}
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
          />
        </Tip>
      </div>
      {full && (
        <p id={fullId} className={styles.full}>
          {FULL_REASON}
        </p>
      )}
      <div id={listId} role="listbox" aria-label="Results" className={search.list}>
        {!full &&
          groups.map(({ kind, options: group }) => (
            <div key={kind} role="group" aria-labelledby={`${listId}-g-${kind}`}>
              <div id={`${listId}-g-${kind}`} className={`${menu.label} ${search.group}`}>
                {KIND_HEADING[kind]}
              </div>
              {group.map((option) => (
                <div
                  key={option.id}
                  id={optionId(option.id)}
                  role="option"
                  aria-selected={option === current}
                  data-active={option === current ? 'true' : undefined}
                  className={`${menu.item} ${search.option}`}
                  // The search box keeps focus: a click adds, and focus stays where the keyboard is.
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseMove={() => setActive(flat.indexOf(option))}
                  onClick={() => add(option.id, option.primary)}
                >
                  <span className={styles.who}>
                    <span className={styles.primary} title={option.primary}>
                      {option.primary}
                    </span>
                    {option.secondary !== '' && (
                      <span className={styles.secondary} title={option.secondary}>
                        {option.secondary}
                      </span>
                    )}
                  </span>
                </div>
              ))}
            </div>
          ))}
        {!full && text === '' && <p className={search.empty}>{hint}</p>}
        {searching && <p className={search.empty}>Searching…</p>}
        {failed && <p className={search.empty}>{SEARCH_FAILED}</p>}
        {noMatch && !full && <p className={search.empty}>{noMatchCopy(text, funds.data?.funds.length, country)}</p>}
      </div>
      <VisuallyHidden>
        <span role="status">{said}</span>
      </VisuallyHidden>
    </>
  );
}

/** Adds a stock, a fund or the Nifty 50 to the chart as a line on a percentage scale: up to four, from a search or one click. */
export function ComparePopover(props: ComparePopoverProps) {
  const country = useCountry();
  const { chips, container, symbol, name = symbol, unavailable } = props;
  const triggerTip = country.hasFunds
    ? `Compare with another stock, a fund or the ${country.indexName}`
    : `Compare with another stock or the ${country.indexName}`;
  if (unavailable !== undefined) {
    return (
      <Tip label={unavailable} side="bottom" container={container}>
        <button
          type="button"
          className={toolbar.trigger}
          data-core=""
          data-count={chips.length > 0 ? '' : undefined}
          aria-disabled="true"
          style={{ color: 'var(--silver-dim)', cursor: 'not-allowed' }}
        >
          <GitCompareArrows size={14} strokeWidth={1.5} aria-hidden />
          <span className={toolbar.label}>Compare</span>
          {chips.length > 0 && <span className={styles.count}>{chips.length}</span>}
        </button>
      </Tip>
    );
  }
  return (
    <Popover.Root>
      <Tip label={triggerTip} side="bottom" container={container}>
        <Popover.Trigger className={toolbar.trigger} data-core="" data-count={chips.length > 0 ? '' : undefined}>
          <GitCompareArrows size={14} strokeWidth={1.5} aria-hidden />
          <span className={toolbar.label}>Compare</span>
          {chips.length > 0 && <span className={styles.count}>{chips.length}</span>}
        </Popover.Trigger>
      </Tip>
      <Popover.Portal container={container}>
        <Popover.Content
          className={search.content}
          align="start"
          sideOffset={4}
          collisionPadding={8}
          aria-label={`Compare ${name} with`}
          // The search box takes focus; Radix would otherwise focus the first control it finds.
          onOpenAutoFocus={(event) => event.preventDefault()}
        >
          <CompareContent {...props} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
