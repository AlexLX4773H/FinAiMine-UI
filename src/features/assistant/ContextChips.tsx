import { memo, useCallback } from 'react';
import { ToggleChip } from '../../components/ToggleChip';
import type { ChatContext } from '../../data/contract';
import styles from './ContextChips.module.css';
import { CONTEXT_FUNDS, CONTEXT_GROUP_LABEL, CONTEXT_WATCHLIST, contextStock } from './copy';

interface ContextChipsProps {
  value: ChatContext | null;
  onChange: (value: ChatContext | null) => void;
  /** The stock the chat was opened about (from the stock page or `?about=`), if any. */
  stockSymbol: string | null;
}

/** What the assistant may look at: one chip at a time, sent with each question. Pressing the chosen one clears it. */
export const ContextChips = memo(function ContextChips({ value, onChange, stockSymbol }: ContextChipsProps) {
  const toggle = useCallback(
    (next: ChatContext, pressed: boolean) => onChange(pressed ? next : null),
    [onChange],
  );

  return (
    <div className={styles.group} role="group" aria-label={CONTEXT_GROUP_LABEL}>
      {stockSymbol && (
        <ToggleChip
          pressed={value?.kind === 'stock' && value.symbol === stockSymbol}
          onPressedChange={(pressed) => toggle({ kind: 'stock', symbol: stockSymbol }, pressed)}
        >
          {contextStock(stockSymbol)}
        </ToggleChip>
      )}
      <ToggleChip
        pressed={value?.kind === 'watchlist'}
        onPressedChange={(pressed) => toggle({ kind: 'watchlist' }, pressed)}
      >
        {CONTEXT_WATCHLIST}
      </ToggleChip>
      <ToggleChip pressed={value?.kind === 'funds'} onPressedChange={(pressed) => toggle({ kind: 'funds' }, pressed)}>
        {CONTEXT_FUNDS}
      </ToggleChip>
    </div>
  );
});
