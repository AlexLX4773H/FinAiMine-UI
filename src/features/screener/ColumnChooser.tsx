import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Check, ChevronDown } from 'lucide-react';
import { useCountry } from '../../app/country/CountryContext';
import menu from '../../components/menu.module.css';
import { useCountryPref } from '../../lib/prefs/usePref';
import type { ScreenerColumnId } from './columnIds';
import styles from './ColumnChooser.module.css';
import { choosableLabel, PHONE_ALWAYS, PHONE_NEVER, choosableColumnIds, visibleColumnIds } from './columns';

interface ColumnChooserProps {
  /** The columns the user has chosen, as saved (filtered for display permissions). */
  chosen: readonly ScreenerColumnId[];
  /** The phone layout overrides the choice for a few columns, so those cannot be changed here. */
  phone: boolean;
  /** Whether the model estimate column may be offered. Saved `'model'` is kept intact either way. */
  showModel: boolean;
}

const PHONE_NOTE = 'On a phone the name is hidden, and the close and 1D always show.';

/** Which columns the table shows. The choice is saved per country. */
export function ColumnChooser({ chosen, phone, showModel }: ColumnChooserProps) {
  const country = useCountry();
  const showDelivery = country.hasDelivery;
  const [, updatePrefs] = useCountryPref('prefs');

  // A function of the saved list, not of the copy on screen, so two quick changes both land.
  // Reads all valid ids so toggling another column keeps a saved `'model'` preference intact when hidden.
  const set = (id: ScreenerColumnId, on: boolean) =>
    updatePrefs((prev) => {
      const next = new Set(visibleColumnIds(prev.screenerColumns));
      if (on) next.add(id);
      else next.delete(id);
      return { ...prev, screenerColumns: visibleColumnIds([...next]) };
    });

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger className={styles.trigger}>
        Columns
        <ChevronDown size={14} strokeWidth={1.5} aria-hidden />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className={`${menu.menu} ${styles.menu}`} align="end" sideOffset={4} collisionPadding={8}>
          {phone && <DropdownMenu.Label className={`${menu.label} ${styles.note}`}>{PHONE_NOTE}</DropdownMenu.Label>}
          {choosableColumnIds(showModel, showDelivery).map((id) => {
            // What the table shows on this screen: the phone layout wins over the saved choice for these.
            const fixed = phone && (PHONE_ALWAYS.includes(id) || PHONE_NEVER.includes(id));
            const on = phone && PHONE_ALWAYS.includes(id) ? true : chosen.includes(id);
            return (
              <DropdownMenu.CheckboxItem
                key={id}
                className={`${menu.item} ${menu.spread}`}
                checked={on}
                disabled={fixed}
                onCheckedChange={(checked) => set(id, checked)}
                // A list of switches: stay open, so several can be changed in one go.
                onSelect={(event) => event.preventDefault()}
              >
                {choosableLabel(id, country)}
                <DropdownMenu.ItemIndicator className={menu.check}>
                  <Check size={14} strokeWidth={1.5} aria-hidden />
                </DropdownMenu.ItemIndicator>
              </DropdownMenu.CheckboxItem>
            );
          })}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
