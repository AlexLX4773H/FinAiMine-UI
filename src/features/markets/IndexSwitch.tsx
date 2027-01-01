import { Segmented } from '../../components/Segmented';
import type { MarketIndexOverview } from '../../data/contract';
import styles from './IndexSwitch.module.css';

interface IndexSwitchProps {
  options: readonly MarketIndexOverview[];
  value: string;
  onValueChange: (id: string) => void;
}

/** Switches between the country's registry indexes (for example Nifty 50, Bank Nifty, SENSEX). */
export function IndexSwitch({ options, value, onValueChange }: IndexSwitchProps) {
  return (
    <div className={styles.wrap}>
      <Segmented
        label="Index"
        value={value}
        onValueChange={onValueChange}
        options={options.map((idx) => ({ value: idx.id, label: idx.name }))}
      />
    </div>
  );
}
