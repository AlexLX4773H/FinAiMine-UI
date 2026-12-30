import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Check, ChevronDown } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import menu from '../../components/menu.module.css';
import { useMe } from '../../data/queries';
import { canSeeUs } from '../../data/session';
import { usePref } from '../../lib/prefs/usePref';
import { useBand } from '../layout/bands';
import { COUNTRIES, COUNTRY_IDS, isCountryId, switchTarget, type CountryId } from './country';
import { useCountry } from './CountryContext';
import styles from './CountryMenu.module.css';

/** Country switcher placed right after search in the top bar. Hidden when the account lacks `us_access`. */
export function CountryMenu() {
  const me = useMe().data;
  const country = useCountry();
  const mobile = useBand() === 'mobile';
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [, updatePrefs] = usePref('prefs');

  if (!canSeeUs(me)) return null;

  const handleChange = (value: string) => {
    if (!isCountryId(value) || value === country.id) return;
    const next: CountryId = value;
    updatePrefs((prev) => ({ ...prev, country: next }));
    void navigate(switchTarget(pathname, next));
  };

  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger
        className={styles.trigger}
        data-compact={mobile || undefined}
        data-country-menu=""
        // The name holds the visible text, so voice control can press what it reads (WCAG 2.5.3).
        aria-label={mobile ? `Country, ${country.short}, ${country.label}` : `Country, ${country.label}`}
      >
        <span className={styles.label}>{mobile ? country.short : country.label}</span>
        {!mobile && <ChevronDown size={14} strokeWidth={1.5} aria-hidden />}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className={`${menu.menu} ${styles.menu}`} align="start" sideOffset={8}>
          <DropdownMenu.Label className={menu.label}>Country</DropdownMenu.Label>
          <DropdownMenu.RadioGroup value={country.id} onValueChange={handleChange}>
            {COUNTRY_IDS.map((id) => (
              <DropdownMenu.RadioItem key={id} value={id} className={`${menu.item} ${menu.spread}`}>
                {COUNTRIES[id].label}
                <DropdownMenu.ItemIndicator className={menu.check}>
                  <Check size={14} strokeWidth={1.5} aria-hidden />
                </DropdownMenu.ItemIndicator>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
