import { Search, X } from 'lucide-react';
import type { RefObject } from 'react';
import { useCountry } from '../../app/country/CountryContext';
import { SpikeMark } from '../../components/SpikeMark';
import { ToggleChip } from '../../components/ToggleChip';
import type { ScreenerColumnId } from './columnIds';
import { ColumnChooser } from './ColumnChooser';
import { filterIdsFor, filterLabel, type FilterId } from './filters';
import styles from './ScreenerToolbar.module.css';
import type { ScreenerControls } from './useScreenerState';

interface ScreenerToolbarProps extends Pick<ScreenerControls, 'draft' | 'setDraft' | 'toggleFilter'> {
  active: readonly FilterId[];
  /** The columns the user has chosen, as saved. */
  chosen: readonly ScreenerColumnId[];
  phone: boolean;
  /** Whether the model estimate column may be offered. */
  showModel: boolean;
  /** The search box, so the page can put focus back in it. */
  inputRef: RefObject<HTMLInputElement>;
}

/** The search box, the filter chips and the column chooser, in the order of the design's sketch. */
export function ScreenerToolbar({ draft, setDraft, toggleFilter, active, chosen, phone, showModel, inputRef }: ScreenerToolbarProps) {
  const country = useCountry();
  return (
    <div className={styles.toolbar}>
      <div className={styles.search}>
        <Search className={styles.icon} size={16} strokeWidth={1.5} aria-hidden />
        <input
          ref={inputRef}
          type="search"
          className={styles.input}
          aria-label="Filter by name or symbol"
          placeholder="Filter by name or symbol…"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
        {draft !== '' && (
          <button
            type="button"
            className={styles.clear}
            aria-label="Clear search"
            onClick={() => {
              setDraft('');
              inputRef.current?.focus();
            }}
          >
            <X size={14} strokeWidth={1.5} aria-hidden />
          </button>
        )}
      </div>
      <div className={styles.chips} role="group" aria-label="Filters">
        {filterIdsFor(country).map((id) => (
          <ToggleChip key={id} pressed={active.includes(id)} onPressedChange={() => toggleFilter(id)}>
            {id === 'spike' && <SpikeMark label={false} />}
            {filterLabel(id, country)}
          </ToggleChip>
        ))}
      </div>
      <div className={styles.columns}>
        <ColumnChooser chosen={chosen} phone={phone} showModel={showModel} />
      </div>
    </div>
  );
}
