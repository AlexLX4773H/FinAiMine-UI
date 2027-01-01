import { Command } from 'cmdk';
import { useEffect, useLayoutEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { COUNTRIES, type Country } from '../../app/country/country';
import { useCountry } from '../../app/country/CountryContext';
import { useBand } from '../../app/layout/bands';
import { useServiceStatus } from '../../app/services/serviceStatus';
import type { FundRow, StockRow } from '../../data/contract';
import { useFunds, useSearch, useStocks } from '../../data/queries';
import { useChatRunApi } from '../assistant/ChatRunProvider';
import { AI_UNREACHABLE_SHORT, DATA_REQUIRED_FOR_CHAT, MODEL_OFFLINE_SHORT } from '../assistant/copy';
import { useChatStatus } from '../assistant/queries';
import { num } from '../../lib/format';
import { cleanWatchItems } from '../../lib/prefs/normalise';
import { useCountryPref } from '../../lib/prefs/usePref';
import { MOD_KEY } from '../../lib/shortcutHint';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { useWatchlist } from '../watchlist/useWatchlist';
import styles from './CommandPalette.module.css';
import {
  askEntries,
  instrumentFromRecent,
  instrumentFromResult,
  pageEntries,
  type Entry,
  type Watchable,
} from './paletteEntries';
import { PaletteRow } from './PaletteRow';
import { RECENT_MAX } from './useRecordRecent';

export type PaletteMode = 'go' | 'add';

const SEARCH_DEBOUNCE_MS = 120;
const PLACEHOLDER: Record<PaletteMode, string> = {
  go: 'Search stocks, funds and pages',
  add: 'Add to watchlist…',
};
/** Where focus goes when the control that opened the palette is gone (a page that navigated away). */
export const FALLBACK_OPENER_ATTRIBUTE = 'data-palette-fallback';
/** How long to let a page change finish before looking for where focus ended up. */
const FOCUS_SETTLE_MS = 50;
const ADD_HINT = 'Type a stock or fund name to add it.';
const SEARCH_FAILED = "Search isn't available right now. Try again in a moment.";

interface CommandPaletteProps {
  open: boolean;
  mode: PaletteMode;
  onOpenChange: (open: boolean) => void;
}

const isWatchable = (entry: Entry | undefined): entry is Watchable =>
  entry !== undefined && (entry.type === 'stock' || entry.type === 'fund');

const isDisabled = (entry: Entry): boolean => (entry.type === 'ask' || entry.type === 'page') && Boolean(entry.disabled);

/** "No stock or fund matches 'xyz'. FinAiMine tracks the Nifty 50 and N funds." The count comes from the data. */
export function noMatchCopy(query: string, fundCount: number | undefined, country: Country = COUNTRIES.in): string {
  if (!country.hasFunds) {
    return `No stock matches '${query}'. FinAiMine tracks the ${country.indexName}.`;
  }
  const first = `No stock or fund matches '${query}'.`;
  // While the count loads, or if it can't, the sentence stays true without it.
  if (fundCount === undefined) return first;
  return `${first} FinAiMine tracks the ${country.indexName} and ${num(fundCount)} ${fundCount === 1 ? 'fund' : 'funds'}.`;
}

/** The dialog and everything in it. Mounted only while open, so its data and query start fresh each time. */
function PaletteDialog({ mode, onOpenChange }: Omit<CommandPaletteProps, 'open'>) {
  const navigate = useNavigate();
  const country = useCountry();
  const { send } = useChatRunApi();
  const { aiUnavailable, dataUnavailable } = useServiceStatus();
  const chatStatus = useChatStatus();
  const modelOffline = chatStatus.data?.available === false;
  const assistantDisabled = dataUnavailable || aiUnavailable || modelOffline;
  const assistantDescription = dataUnavailable
    ? DATA_REQUIRED_FOR_CHAT
    : aiUnavailable
      ? AI_UNREACHABLE_SHORT
      : modelOffline
        ? MODEL_OFFLINE_SHORT
        : undefined;
  const mobile = useBand() === 'mobile';
  const watchlist = useWatchlist();
  const [prefs] = useCountryPref('prefs');
  const stocks = useStocks();
  const funds = useFunds(country.hasFunds);

  // Where focus was when it opened: Esc, or choosing something, gives focus back there.
  const [opener] = useState(() => document.activeElement);
  useEffect(
    () => () => {
      if (!(opener instanceof HTMLElement) || opener === document.body) return;
      if (opener.isConnected) opener.focus();
      // Choosing a result can take the opener's page away a moment after the palette closes (the router changes page
      // in a transition). If so, and focus has been left nowhere, it goes to the top bar's search, else the page.
      setTimeout(() => {
        if (opener.isConnected) return;
        const active = document.activeElement;
        if (active && active !== document.body) return;
        const fallback = document.querySelector<HTMLElement>(`[${FALLBACK_OPENER_ATTRIBUTE}]`) ?? document.querySelector('main');
        fallback?.focus();
      }, FOCUS_SETTLE_MS);
    },
    [opener],
  );

  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState('');
  const [message, setMessage] = useState('');
  const text = query.trim();
  // The server is asked only once typing pauses; until then the last words typed have no results to show.
  const asked = useDebouncedValue(text, SEARCH_DEBOUNCE_MS);
  const settled = asked === text;
  const search = useSearch(asked);

  const stockLookup = useMemo(
    () => (stocks.data ? new Map<string, StockRow>(stocks.data.stocks.map((row) => [row.symbol, row])) : undefined),
    [stocks.data],
  );
  const fundLookup = useMemo(
    () => (funds.data ? new Map<string, FundRow>(funds.data.funds.map((row) => [row.code, row])) : undefined),
    [funds.data],
  );

  // The server ranks results, so they keep its order within each group. A query waits out the debounce first.
  const searching = text !== '' && (!settled || search.isPending) && !search.isError;
  const failed = text !== '' && settled && search.isError;
  const results = useMemo(() => {
    if (text === '' || !settled || !search.data) return [];
    return search.data.results
      .filter((r) => country.hasFunds || r.kind !== 'fund')
      .map((r) => instrumentFromResult(r, country));
  }, [text, settled, search.data, country]);

  const recent = useMemo(
    () =>
      cleanWatchItems(prefs.recent)
        .filter((item) => country.hasFunds || item.kind !== 'fund')
        .slice(0, RECENT_MAX)
        .map((item) => instrumentFromRecent(item, stockLookup, fundLookup, country)),
    [prefs.recent, stockLookup, fundLookup, country],
  );
  // Pages wait for the results like everything else: a Page shown early would take the highlight, and Enter would open
  // it instead of the best match that lands a moment later.
  const ready = text === '' || (settled && !searching);
  const pages = useMemo(
    () =>
      mode === 'go' && ready
        ? pageEntries(text, mobile, {
            assistantDisabled: aiUnavailable || dataUnavailable,
            assistantDescription: dataUnavailable
              ? DATA_REQUIRED_FOR_CHAT
              : aiUnavailable
                ? AI_UNREACHABLE_SHORT
                : undefined,
            dataDisabled: dataUnavailable,
            country,
          })
        : [],
    [mode, ready, text, mobile, aiUnavailable, dataUnavailable, country],
  );

  // Last, so Enter on a typed name still opens what it names; and, like the pages, only once the results are in.
  const asks = useMemo(
    () => (mode === 'go' && ready ? askEntries(text, assistantDisabled, assistantDescription) : []),
    [mode, ready, text, assistantDisabled, assistantDescription],
  );

  const indexes = mode === 'go' ? results.filter((r) => r.type === 'index') : [];
  const stockResults = results.filter((r) => r.type === 'stock');
  const fundResults = results.filter((r) => r.type === 'fund');
  const groups: { heading: string; entries: Entry[] }[] =
    text === ''
      ? [
          { heading: 'Recent', entries: recent },
          { heading: 'Pages', entries: pages },
        ]
      : [
          { heading: 'Index', entries: indexes },
          { heading: 'Stocks', entries: stockResults },
          { heading: 'Funds', entries: fundResults },
          { heading: 'Pages', entries: pages },
          { heading: 'Ask', entries: asks },
        ];
  const shown = groups.filter((group) => group.entries.length > 0);
  const byValue = new Map(shown.flatMap((group) => group.entries).map((entry) => [entry.value, entry]));
  // The highlight goes to the first row whenever the rows change, so Enter always means the top row now showing, and
  // means nothing while there are none (typing, or waiting for results). Disabled rows never take the highlight.
  const order = shown.flatMap((group) => group.entries.filter((entry) => !isDisabled(entry)).map((entry) => entry.value));
  const orderKey = order.join('\n');
  useLayoutEffect(() => {
    setHighlight(orderKey === '' ? '' : orderKey.split('\n')[0]);
  }, [orderKey]);
  // The ask row is always there to be chosen, so it does not count as a match.
  const noMatch = text !== '' && settled && !searching && !failed && byValue.size === asks.length;

  const close = () => onOpenChange(false);

  const choose = (entry: Entry) => {
    if (mode === 'add') {
      // Pages and the Index are not offered here. Something already watched is left as it is.
      if (isWatchable(entry)) watchlist.add(entry.type, entry.id);
      close();
      return;
    }
    if (entry.type === 'ask') {
      if (entry.disabled) return;
      // The same path as the composer's Send: it makes the chat, moves to it and starts the answer, which goes on after this closes.
      void send(undefined, entry.text, null);
      close();
      return;
    }
    if (entry.type === 'page' && entry.disabled) return;
    void navigate(entry.to);
    close();
  };

  // Ctrl Enter (Cmd Enter on a Mac) says what the row shows: add what is not watched, remove what is. It never flips,
  // so a change replayed on a newer saved list does what the user asked. The palette stays open.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
    event.preventDefault();
    const entry = byValue.get(highlight);
    if (!isWatchable(entry)) return;
    const label = entry.type === 'stock' ? entry.id : entry.name || entry.id;
    if (watchlist.has(entry.type, entry.id)) {
      watchlist.remove(entry.type, entry.id);
      setMessage(`${label} removed from watchlist`);
    } else {
      watchlist.add(entry.type, entry.id);
      setMessage(`${label} added to watchlist`);
    }
  };

  const addHint = country.hasFunds ? ADD_HINT : 'Type a stock name to add it.';
  const placeholder = mode === 'go' && !country.hasFunds ? 'Search stocks and pages' : PLACEHOLDER[mode];
  return (
    <Command.Dialog
      open
      onOpenChange={onOpenChange}
      label={placeholder.replace('…', '')}
      shouldFilter={false}
      // Ctrl K is the shortcut that opens this, not "up".
      vimBindings={false}
      value={highlight}
      onValueChange={setHighlight}
      onKeyDown={onKeyDown}
      overlayClassName={styles.overlay}
      contentClassName={styles.content}
      className={styles.root}
    >
      <div className={styles.bar}>
        <Command.Input className={styles.input} placeholder={placeholder} value={query} onValueChange={setQuery} />
        {/* Phones have no Esc key. */}
        <button type="button" className={styles.cancel} onClick={close}>
          Cancel
        </button>
      </div>
      <Command.List className={styles.list} label="Results">
        {searching && <p className={styles.note}>Searching…</p>}
        {failed && <p className={styles.note}>{SEARCH_FAILED}</p>}
        {mode === 'add' && text === '' && shown.length === 0 && <p className={styles.note}>{addHint}</p>}
        {shown.map((group) => (
          <Command.Group key={group.heading} heading={group.heading}>
            {group.entries.map((entry) => (
              <PaletteRow
                key={entry.value}
                entry={entry}
                watched={isWatchable(entry) && watchlist.has(entry.type, entry.id)}
                onSelect={choose}
              />
            ))}
          </Command.Group>
        ))}
        {noMatch && <p className={styles.note}>{noMatchCopy(text, funds.data?.funds.length, country)}</p>}
      </Command.List>
      <div role="status" className={styles.sr}>
        {message}
      </div>
      <div className={styles.footer}>
        <span>
          <kbd>Enter</kbd> {mode === 'add' ? 'adds' : 'opens'}
        </span>
        <span>
          <kbd>{MOD_KEY}</kbd> <kbd>Enter</kbd> adds or removes from the watchlist
        </span>
        <span>
          <kbd>Esc</kbd> closes
        </span>
      </div>
    </Command.Dialog>
  );
}

/** The command palette: jump to any stock, fund or page, or add one to the watchlist. Mounted once, by the provider. */
export function CommandPalette({ open, mode, onOpenChange }: CommandPaletteProps) {
  if (!open) return null;
  return <PaletteDialog mode={mode} onOpenChange={onOpenChange} />;
}
