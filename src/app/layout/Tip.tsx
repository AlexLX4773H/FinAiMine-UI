import * as Tooltip from '@radix-ui/react-tooltip';
import type { ReactNode } from 'react';
import styles from './Tip.module.css';

interface TipProps {
  label: string;
  side?: 'top' | 'right' | 'bottom' | 'left';
  /** The trigger stays in place and the tooltip is simply not shown, so toggling it never remounts the control. */
  muted?: boolean;
  /** Where the tooltip is drawn. Defaults to the page; a fullscreen element must be given, or the tooltip stays behind it. */
  container?: HTMLElement | null;
  children: ReactNode;
}

/** A tooltip on hover and keyboard focus. `children` must be a single focusable element. */
export function Tip({ label, side = 'right', muted = false, container, children }: TipProps) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      {!muted && (
        <Tooltip.Portal container={container}>
          <Tooltip.Content className={styles.tip} side={side} sideOffset={8}>
            {label}
          </Tooltip.Content>
        </Tooltip.Portal>
      )}
    </Tooltip.Root>
  );
}
