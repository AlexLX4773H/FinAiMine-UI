import { Search, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { schemeName } from '../funds/schemeName';
import styles from './FundsCalculator.module.css';
import { useCalculatorSearch } from './queries';
import type { CalculatorScheme } from './types';

interface FundSearchProps {
  selected: CalculatorScheme | null;
  onSelect: (scheme: CalculatorScheme | null) => void;
  initialQuery?: string;
}

function planLabel(plan: CalculatorScheme['plan']): string | null {
  if (plan === 'direct') return 'Direct';
  if (plan === 'regular') return 'Regular';
  return null;
}

function optionLabel(option: CalculatorScheme['option']): string | null {
  if (option === 'growth') return 'Growth';
  if (option === 'idcw') return 'IDCW';
  return null;
}

export function FundSearch({ selected, onSelect, initialQuery = '' }: FundSearchProps) {
  const inputId = useId();
  const listId = useId();
  const [text, setText] = useState(initialQuery);
  const [debounced, setDebounced] = useState(initialQuery.trim());
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const changeBtnRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<(HTMLLIElement | null)[]>([]);
  const scrollActiveRef = useRef(false);
  const pendingFocusRef = useRef<'change' | 'input' | null>(null);

  const trimmedText = text.trim();

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(trimmedText), 200);
    return () => window.clearTimeout(timer);
  }, [trimmedText]);

  useEffect(() => {
    const onOutside = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  useEffect(() => {
    if (pendingFocusRef.current === 'change' && selected) {
      pendingFocusRef.current = null;
      changeBtnRef.current?.focus();
    } else if (pendingFocusRef.current === 'input' && !selected) {
      pendingFocusRef.current = null;
      inputRef.current?.focus();
    }
  }, [selected]);

  const search = useCalculatorSearch(debounced, 20);
  const matchesCurrent =
    trimmedText.length >= 2 &&
    debounced === trimmedText &&
    search.isSuccess &&
    !search.isFetching;
  const schemes = matchesCurrent ? (search.data?.schemes ?? []) : [];
  const showDropdown = open && trimmedText.length >= 2;
  const isWaiting = showDropdown && !matchesCurrent && !(debounced === trimmedText && search.isError);

  useEffect(() => {
    setActiveIndex(0);
  }, [trimmedText, debounced, schemes.length]);

  useEffect(() => {
    if (!scrollActiveRef.current || !showDropdown || !matchesCurrent) return;
    scrollActiveRef.current = false;
    optionRefs.current[activeIndex]?.scrollIntoView?.({ block: 'nearest' });
  }, [activeIndex, showDropdown, matchesCurrent, schemes.length]);

  const choose = (scheme: CalculatorScheme) => {
    if (!matchesCurrent) return;
    pendingFocusRef.current = 'change';
    onSelect(scheme);
    setText('');
    setDebounced('');
    setOpen(false);
  };

  const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget as Node | null;
    if (!next || !wrapRef.current?.contains(next)) {
      setOpen(false);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!showDropdown || !matchesCurrent || schemes.length === 0) {
      if (event.key === 'Escape') setOpen(false);
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      scrollActiveRef.current = true;
      setActiveIndex((idx) => (idx + 1) % schemes.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      scrollActiveRef.current = true;
      setActiveIndex((idx) => (idx - 1 + schemes.length) % schemes.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const hit = schemes[activeIndex];
      if (hit) choose(hit);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
    }
  };

  return (
    <div className={styles.field} ref={wrapRef} onBlur={handleBlur}>
      <label htmlFor={inputId} className={styles.label}>
        Fund
      </label>
      {selected ? (
        <div className={styles.selectedScheme}>
          <div className={styles.selectedMeta}>
            <span className={styles.selectedName} title={selected.name}>
              {schemeName(selected.name)}
            </span>
            <span className={styles.selectedSub}>
              {[`Code ${selected.code}`, planLabel(selected.plan), optionLabel(selected.option)]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
          <button
            ref={changeBtnRef}
            type="button"
            className={styles.clearBtn}
            onClick={() => {
              pendingFocusRef.current = 'input';
              onSelect(null);
              setOpen(true);
            }}
            aria-label="Change fund"
          >
            <X size={16} strokeWidth={1.5} aria-hidden />
            <span>Change</span>
          </button>
        </div>
      ) : (
        <div className={styles.searchWrap}>
          <Search size={16} strokeWidth={1.5} className={styles.searchIcon} aria-hidden />
          <input
            ref={inputRef}
            id={inputId}
            type="search"
            className={styles.searchInput}
            value={text}
            placeholder="Search by scheme name or AMFI code"
            autoComplete="off"
            role="combobox"
            aria-expanded={showDropdown}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={
              showDropdown && matchesCurrent && schemes[activeIndex] ? `${listId}-opt-${activeIndex}` : undefined
            }
            onFocus={() => setOpen(true)}
            onChange={(event) => {
              setText(event.target.value);
              setOpen(true);
            }}
            onKeyDown={handleKeyDown}
          />
          {showDropdown && (
            <ul id={listId} role="listbox" className={styles.dropdown} aria-label="Matching funds">
              {isWaiting && (
                <li className={styles.dropdownState}>Searching AMFI schemes…</li>
              )}
              {debounced === trimmedText && search.isError && (
                <li className={styles.dropdownState}>
                  {search.error instanceof Error ? search.error.message : 'Could not search funds right now.'}
                </li>
              )}
              {matchesCurrent && schemes.length === 0 && (
                <li className={styles.dropdownState}>No matching funds found.</li>
              )}
              {matchesCurrent &&
                schemes.map((scheme, idx) => {
                  const tags = [planLabel(scheme.plan), optionLabel(scheme.option)].filter(Boolean).join(' · ');
                  return (
                    <li
                      key={scheme.code}
                      ref={(el) => {
                        optionRefs.current[idx] = el;
                      }}
                      id={`${listId}-opt-${idx}`}
                      role="option"
                      aria-selected={idx === activeIndex}
                      className={`${styles.dropdownItem} ${idx === activeIndex ? styles.dropdownActive : ''}`}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onMouseDown={(event) => {
                        event.preventDefault();
                        choose(scheme);
                      }}
                    >
                      <span className={styles.optionName}>{schemeName(scheme.name)}</span>
                      <span className={styles.optionMeta}>
                        {scheme.code}
                        {tags ? ` · ${tags}` : ''}
                      </span>
                    </li>
                  );
                })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
