import * as Popover from '@radix-ui/react-popover';
import { Activity, Check, Search } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type MutableRefObject } from 'react';
import menu from '../../components/menu.module.css';
import { VisuallyHidden } from '../../components/VisuallyHidden';
import type { IndicatorConfig } from '../../lib/prefs/schema';
import styles from './IndicatorMenu.module.css';
import { CATALOG, GROUPS, indicatorTitle, type CatalogEntry, type IndicatorGroup } from './indicators/catalog';
import toolbar from './Toolbar.module.css';

interface IndicatorMenuProps {
  /** What is on the chart now: a kind that is already there shows how many times. */
  indicators: IndicatorConfig[];
  onAdd: (kind: string) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Bumped to pull focus back to the search box while the menu is open (the `/` key). */
  focusSignal: number;
  container: HTMLElement | null | undefined;
  /** Where focus goes when the menu closes, when it was not opened from its own button (the `/` key). The ref is emptied once used. */
  returnFocus: MutableRefObject<HTMLElement | null>;
}

function matches(entry: CatalogEntry, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = [entry.label, entry.kind, entry.group, ...entry.keywords].join(' ').toLowerCase();
  return words.every((w) => haystack.includes(w));
}

/** The menu's results, in group order. */
function grouped(query: string): Array<{ group: IndicatorGroup; entries: CatalogEntry[] }> {
  return GROUPS.map((group) => ({ group, entries: CATALOG.filter((e) => e.group === group && matches(e, query)) })).filter(
    (g) => g.entries.length > 0,
  );
}

/** Adds an indicator to the chart: a search box over the catalog, in groups, with a full keyboard path. */
export function IndicatorMenu({ indicators, onAdd, open, onOpenChange, focusSignal, container, returnFocus }: IndicatorMenuProps) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [added, setAdded] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  // Read when the library hands focus back after a close, which can be after the menu has been opened again.
  const openRef = useRef(open);
  openRef.current = open;
  const listId = useId();
  const optionId = (kind: string) => `${listId}-${kind}`;

  const groups = useMemo(() => grouped(query), [query]);
  const flat = useMemo(() => groups.flatMap((g) => g.entries), [groups]);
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
    if (open && current) document.getElementById(optionId(current.kind))?.scrollIntoView?.({ block: 'nearest' });
  }, [open, current]);

  const add = (entry: CatalogEntry) => {
    onAdd(entry.kind);
    setAdded(`Added ${indicatorTitle(entry.label, entry.defaults)}`);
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
      <Popover.Trigger className={toolbar.trigger} aria-keyshortcuts="/">
        <Activity size={14} strokeWidth={1.5} aria-hidden />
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
              aria-activedescendant={current ? optionId(current.kind) : undefined}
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
            {groups.map(({ group, entries }) => (
              <div key={group} role="group" aria-labelledby={`${listId}-g-${group}`}>
                <div id={`${listId}-g-${group}`} className={`${menu.label} ${styles.group}`}>
                  {group}
                </div>
                {entries.map((entry) => {
                  const count = indicators.filter((i) => i.kind === entry.kind).length;
                  return (
                    <div
                      key={entry.kind}
                      id={optionId(entry.kind)}
                      role="option"
                      aria-selected={entry === current}
                      data-active={entry === current ? 'true' : undefined}
                      className={`${menu.item} ${menu.spread} ${styles.option}`}
                      // The search box keeps focus: a click adds, and focus stays where the keyboard is.
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseMove={() => setActive(flat.indexOf(entry))}
                      onClick={() => add(entry)}
                    >
                      <span>
                        {entry.label}
                        {entry.defaults.length > 0 && <span className={styles.params}> {entry.defaults.join(', ')}</span>}
                      </span>
                      {count > 0 && (
                        <span className={styles.count}>
                          <Check size={14} strokeWidth={1.5} aria-hidden />
                          {count > 1 ? `${count} on chart` : 'On chart'}
                        </span>
                      )}
                    </div>
                  );
                })}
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
