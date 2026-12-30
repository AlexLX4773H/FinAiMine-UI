import { Command } from 'cmdk';
import { Star } from 'lucide-react';
import { Change } from '../../components/Change';
import { Missing } from '../../components/Missing';
import { navFmt } from '../../lib/format';
import { useMoney, type MoneyFormatters } from '../../lib/money';
import { ASSISTANT, NAV_ICON_SIZE, NAV_ICON_STROKE } from '../../app/layout/navItems';
import { askLabel, type Entry, type Instrument } from './paletteEntries';
import styles from './CommandPalette.module.css';

interface PaletteRowProps {
  entry: Entry;
  /** Whether the stock or fund is on the watchlist; ignored for the Index and pages. */
  watched: boolean;
  onSelect: (entry: Entry) => void;
}

function lastText(item: Instrument, money: MoneyFormatters): string {
  switch (item.type) {
    case 'index':
      return money.level(item.last);
    case 'stock':
      return money.price(item.last);
    case 'fund':
      return navFmt(item.last);
    default: {
      const unreachable: never = item.type;
      return unreachable;
    }
  }
}

const missingLast = (item: Instrument) => (item.type === 'fund' ? 'No NAV for this date' : 'No close for this session');

/** Symbol (or scheme name) over the company name; figures as text; a star that shows the watchlist state. */
function InstrumentRow({ item, watched }: { item: Instrument; watched: boolean }) {
  const money = useMoney();
  // A fund is named by its scheme; a stock by its symbol, with the company beneath.
  const primary = item.type === 'stock' ? item.id : item.name || item.id;
  const secondary = item.type === 'stock' ? item.name : item.type === 'fund' ? item.id : 'Index';
  const watchable = item.type !== 'index';
  return (
    <>
      <span className={styles.who}>
        <span className={styles.primary} title={primary}>
          {primary}
        </span>
        {secondary !== '' && (
          <span className={styles.secondary} title={secondary}>
            {secondary}
          </span>
        )}
      </span>
      <span className={styles.last}>
        {item.known && (item.last === null ? <Missing reason={missingLast(item)} focusable={false} /> : lastText(item, money))}
      </span>
      <span className={styles.change}>
        {item.known && (
          <Change value={item.change} pct glyph missingReason="No change for the day" />
        )}
      </span>
      <span className={styles.star} data-on={watchable && watched}>
        {watchable && (
          <>
            <Star size={14} strokeWidth={1.5} fill={watched ? 'currentColor' : 'none'} aria-hidden="true" />
            {watched && <span className={styles.sr}>On watchlist</span>}
          </>
        )}
      </span>
    </>
  );
}

export function PaletteRow({ entry, watched, onSelect }: PaletteRowProps) {
  const disabled = (entry.type === 'ask' || entry.type === 'page') && Boolean(entry.disabled);
  return (
    <Command.Item value={entry.value} disabled={disabled} className={styles.item} onSelect={() => onSelect(entry)}>
      {entry.type === 'page' && (
        <span className={styles.page}>
          <entry.Icon size={NAV_ICON_SIZE} strokeWidth={NAV_ICON_STROKE} aria-hidden />
          <span className={styles.who}>
            <span>{entry.label}</span>
            {entry.description && <span className={styles.secondary}>{entry.description}</span>}
          </span>
        </span>
      )}
      {entry.type === 'ask' && (
        <span className={styles.page}>
          <ASSISTANT.Icon size={NAV_ICON_SIZE} strokeWidth={NAV_ICON_STROKE} aria-hidden />
          <span className={styles.who}>
            <span className={styles.askText} title={entry.text}>
              {askLabel(entry.text)}
            </span>
            {entry.description && <span className={styles.secondary}>{entry.description}</span>}
          </span>
        </span>
      )}
      {entry.type !== 'page' && entry.type !== 'ask' && <InstrumentRow item={entry} watched={watched} />}
    </Command.Item>
  );
}
