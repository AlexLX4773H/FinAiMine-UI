import * as Popover from '@radix-ui/react-popover';
import { Check, Plus, Search } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type MutableRefObject } from 'react';
import { useCountry } from '../../app/country/CountryContext';
import menu from '../../components/menu.module.css';
import { VisuallyHidden } from '../../components/VisuallyHidden';
import type { IndicatorConfig, SavedFormula } from '../../lib/prefs/schema';
import styles from './IndicatorMenu.module.css';
import { CATALOG, GROUPS, formulaKind, indicatorTitle, type CatalogEntry } from './indicators/catalog';
import { DELIVERY_INDICATOR_KINDS, indicatorDisplayLabel } from './indicators/readout';
import toolbar from './Toolbar.module.css';

interface IndicatorMenuProps {
  /** What is on the chart now: a kind that is already there shows how many times. */
  indicators: IndicatorConfig[];
  onAdd: (kind: string) => void;
  /** The user's saved formulas, listed last under My formulas. */
  formulas: readonly SavedFormula[];
  onAddFormula: (formula: SavedFormula) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Bumped to pull focus back to the search box while the menu is open (the `/` key). */
  focusSignal: number;
  container: HTMLElement | null | undefined;
  /** Where focus goes when the menu closes, when it was not opened from its own button (the `/` key). The ref is emptied once used. */
  returnFocus: MutableRefObject<HTMLElement | null>;
}

const FORMULAS_GROUP = 'My formulas';
const NO_FORMULAS = 'None saved yet. Write one with Formula.';

function matchesText(haystack: string[], query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const text = haystack.join(' ').toLowerCase();
  return words.every((w) => text.includes(w));
}

/** One thing the menu can add: a kind from the catalog, or one of the user's formulas. */
interface Row {
  /** Unique in the menu; an id is made of it, so a formula's is its place in the list and never its name. */
  key: string;
  label: string;
  /** The parameters it starts with, shown dimly after the name. */
  params: string;
  count: number;
  add: () => void;
  /** What a screen reader hears when it is added. */
  added: string;
}

interface Section {
  group: string;
  rows: Row[];
}

/** The id fragment of a group name. */
const slug = (group: string) => group.replace(/\s+/g, '-');

/** Adds an indicator to the chart: a search box over the catalog, in groups, with a full keyboard path. */
export function IndicatorMenu({
  indicators,
  onAdd,
  formulas,
  onAddFormula,
  open,
  onOpenChange,
  focusSignal,
  container,
  returnFocus,
}: IndicatorMenuProps) {
  const country = useCountry();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [added, setAdded] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  // Read when the library hands focus back after a close, which can be after the menu has been opened again.
  const openRef = useRef(open);
  openRef.current = open;
  const listId = useId();
  const optionId = useCallback((row: Row) => `${listId}-${row.key}`, [listId]);

  const sections = useMemo((): Section[] => {
    const countOf = (kind: string) => indicators.filter((i) => i.kind === kind).length;
    const fromCatalog = (entry: CatalogEntry): Row => {
      const label = indicatorDisplayLabel(entry, country);
      return {
        key: entry.kind,
        label,
        params: entry.defaults.join(', '),
        count: countOf(entry.kind),
        add: () => onAdd(entry.kind),
        added: `Added ${indicatorTitle(label, entry.defaults)}`,
      };
    };
    const found = GROUPS.map((group) => ({
      group,
      rows: CATALOG.filter((e) => {
        if (e.group !== group) return false;
        if (!country.hasDelivery && DELIVERY_INDICATOR_KINDS.has(e.kind)) return false;
        const label = indicatorDisplayLabel(e, country);
        const keywords = e.kind === 'vs_nifty' && country.id === 'us'
          ? ['relative strength', 'index', country.indexName.toLowerCase()]
          : e.keywords;
        return matchesText([label, e.kind === 'vs_nifty' ? `vs ${country.indexField}` : e.kind, e.group, ...keywords], query);
      }).map(fromCatalog),
    }));
    const mine = formulas
      .filter((f) => matchesText([f.name, 'formula', FORMULAS_GROUP], query))
      .map((f, i): Row => ({
        key: `formula-${i}`,
        label: f.name,
        params: '',
        count: countOf(formulaKind(f.name)),
        add: () => onAddFormula(f),
        added: `Added ${f.name}`,
      }));
    return [...found, { group: FORMULAS_GROUP, rows: mine }].filter(
      // With nothing saved, the group says how to make one, until a search has no use for it.
      (s) => s.rows.length > 0 || (s.group === FORMULAS_GROUP && formulas.length === 0 && query.trim() === ''),
    );
  }, [query, indicators, formulas, onAdd, onAddFormula, country]);
  const flat = useMemo(() => sections.flatMap((s) => s.rows), [sections]);
  const current = flat[Math.min(active, flat.length - 1)];

  useEffect(() => {
    if (open) searchRef.current?.focus();
  }, [open, focusSignal]);

  // A fresh menu starts from the top of the full list.
  useEffect(() => {
    if (!open) {
      setQuery('');
      setActive(0);
      setAdded('');
    }
  }, [open]);

  useEffect(() => {
    if (open && current) document.getElementById(optionId(current))?.scrollIntoView?.({ block: 'nearest' });
  }, [open, current, optionId]);

  const add = (row: Row) => {
    row.add();
    setAdded(row.added);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        setActive((i) => Math.min(i + 1, flat.length - 1));
        break;
      case 'ArrowUp':
        event.preventDefault();
        setActive((i) => Math.max(i - 1, 0));
        break;
      case 'Home':
        // In a text field Home moves the caret; only a list-wide jump with Ctrl is ours.
        if (event.ctrlKey) {
          event.preventDefault();
          setActive(0);
        }
        break;
      case 'End':
        if (event.ctrlKey) {
          event.preventDefault();
          setActive(flat.length - 1);
        }
        break;
      case 'Enter':
        event.preventDefault();
        if (current) add(current);
        break;
      default:
    }
  };

  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger className={`${toolbar.trigger} ${toolbar.primary}`} aria-keyshortcuts="/">
        <Plus size={14} strokeWidth={2} aria-hidden />
        Indicators
      </Popover.Trigger>
      <Popover.Portal container={container}>
        <Popover.Content
          className={styles.content}
          align="start"
          sideOffset={4}
          collisionPadding={8}
          aria-label="Add an indicator"
          // The search box takes focus (below); Radix would otherwise focus the first control it finds.
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            searchRef.current?.focus();
          }}
          onCloseAutoFocus={(event) => {
            const back = returnFocus.current;
            returnFocus.current = null;
            if (openRef.current) {
              // Opened again before focus could go back: it belongs in the search box.
              event.preventDefault();
            } else if (back?.isConnected) {
              event.preventDefault();
              back.focus();
            }
          }}
        >
          <div className={styles.search}>
            <Search size={14} strokeWidth={1.5} className={styles.icon} aria-hidden />
            <input
              ref={searchRef}
              className={styles.input}
              type="search"
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-activedescendant={current ? optionId(current) : undefined}
              aria-label="Search indicators"
              placeholder="Search indicators"
              autoComplete="off"
              spellCheck={false}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              onKeyDown={onKeyDown}
            />
          </div>
          <div id={listId} role="listbox" aria-label="Indicators" className={styles.list}>
            {sections.map(({ group, rows }) => (
              <div key={group} role="group" aria-labelledby={`${listId}-g-${slug(group)}`}>
                <div id={`${listId}-g-${slug(group)}`} className={`${menu.label} ${styles.group}`}>
                  {group}
                </div>
                {rows.map((row) => (
                  <div
                    key={row.key}
                    id={optionId(row)}
                    role="option"
                    aria-selected={row === current}
                    data-active={row === current ? 'true' : undefined}
                    className={`${menu.item} ${menu.spread} ${styles.option}`}
                    // The search box keeps focus: a click adds, and focus stays where the keyboard is.
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseMove={() => setActive(flat.indexOf(row))}
                    onClick={() => add(row)}
                  >
                    <span className={styles.name}>
                      {row.label}
                      {row.params !== '' && <span className={styles.params}> {row.params}</span>}
                    </span>
                    {row.count > 0 && (
                      <span className={styles.count}>
                        <Check size={14} strokeWidth={1.5} aria-hidden />
                        {row.count > 1 ? `${row.count} on chart` : 'On chart'}
                      </span>
                    )}
                  </div>
                ))}
                {rows.length === 0 && <p className={styles.empty}>{NO_FORMULAS}</p>}
              </div>
            ))}
            {flat.length === 0 && <p className={styles.empty}>No indicator matches &ldquo;{query.trim()}&rdquo;</p>}
          </div>
          <VisuallyHidden>
            <span role="status">{added}</span>
          </VisuallyHidden>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
