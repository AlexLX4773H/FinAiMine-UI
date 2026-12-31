import type { RefObject } from 'react';
import { useCountry } from '../../app/country/CountryContext';
import { SearchField } from '../../components/SearchField';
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
      <SearchField
        className={styles.search}
        inputRef={inputRef}
        label="Filter by name or symbol"
        placeholder="Filter by name or symbol…"
        value={draft}
        onChange={setDraft}
      />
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
