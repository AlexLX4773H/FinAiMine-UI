import { Search } from 'lucide-react';
import { SpikeMark } from '../../components/SpikeMark';
import { ToggleChip } from '../../components/ToggleChip';
import type { ScreenerColumnId } from './columnIds';
import { ColumnChooser } from './ColumnChooser';
import { FILTER_IDS, FILTER_LABELS, type FilterId } from './filters';
import styles from './ScreenerToolbar.module.css';
import type { ScreenerControls } from './useScreenerState';

interface ScreenerToolbarProps extends Pick<ScreenerControls, 'draft' | 'setDraft' | 'toggleFilter'> {
  active: readonly FilterId[];
  shown: readonly ScreenerColumnId[];
}

/** The search box, the filter chips and the column chooser, in the order of the design's sketch. */
export function ScreenerToolbar({ draft, setDraft, toggleFilter, active, shown }: ScreenerToolbarProps) {
  return (
    <div className={styles.toolbar}>
      <div className={styles.search}>
        <Search className={styles.icon} size={16} strokeWidth={1.5} aria-hidden />
        <input
          type="search"
          className={styles.input}
          aria-label="Filter by name or symbol"
          placeholder="Filter by name or symbol…"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
      </div>
      <div className={styles.chips} role="group" aria-label="Filters">
        {FILTER_IDS.map((id) => (
          <ToggleChip key={id} pressed={active.includes(id)} onPressedChange={() => toggleFilter(id)}>
            {id === 'spike' && <SpikeMark label={false} />}
            {FILTER_LABELS[id]}
          </ToggleChip>
        ))}
      </div>
      <div className={styles.columns}>
        <ColumnChooser shown={shown} />
      </div>
    </div>
  );
}
