import type { UseQueryResult } from '@tanstack/react-query';
import { Component, useId, type ErrorInfo, type ReactNode } from 'react';
import { PanelError } from '../../components/PanelError';
import type { MarketOverview } from '../../data/contract';
import { useOverview } from '../../data/queries';
import styles from './Panel.module.css';

interface PanelProps<T> {
  /** The panel's name. It is the heading, set as a small tracked label. */
  title: ReactNode;
  /** What the panel needs from the overview. */
  select: (overview: MarketOverview) => T;
  /** Nothing to draw for this slice: `empty` is shown instead. */
  isEmpty?: (slice: T) => boolean;
  empty: ReactNode;
  /** The panel's final layout in grey, shown while the overview loads. */
  skeleton: ReactNode;
  /** A control for the panel's top right (a range switch). Shown only when there is data. */
  action?: (slice: T) => ReactNode;
  className?: string;
  /** Names a region of the page the panel is a landmark for, e.g. to point `aria-describedby` at a note. */
  describedBy?: string;
  children: (slice: T) => ReactNode;
}

/** Catches a panel that cannot draw its data, so the rest of the page stays up. */
class PanelBoundary extends Component<{ children: ReactNode; onRetry: () => void }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // The message can carry internals, and the panel shows fixed copy; nothing to do with it here.
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <PanelError
        error={null}
        onRetry={() => {
          this.setState({ failed: false });
          this.props.onRetry();
        }}
      />
    );
  }
}

interface BodyProps<T> extends Omit<PanelProps<T>, 'title' | 'className' | 'action' | 'describedBy'> {
  query: UseQueryResult<MarketOverview>;
}

/** Skeleton while loading, the panel's own error with a retry when the read fails, and the empty state when there is nothing. */
function Body<T>({ query, select, isEmpty, empty, skeleton, children }: BodyProps<T>) {
  const { data } = query;
  const ready = (overview: MarketOverview) => {
    const slice = select(overview);
    return isEmpty?.(slice) ? empty : children(slice);
  };
  if (query.isError) {
    // This session may still hold the last good read; PanelError dates it and shows it under the notice.
    return (
      <PanelError error={query.error} onRetry={() => void query.refetch()} dataUpdatedAt={query.dataUpdatedAt}>
        {data ? ready(data) : null}
      </PanelError>
    );
  }
  if (!data) return <>{skeleton}</>;
  return <>{ready(data)}</>;
}

/**
 * One card on the Markets page. Every panel reads the same overview, but each loads, empties and fails on its own:
 * a failure or a bad slice in one never takes the page down.
 */
export function OverviewPanel<T>({ title, select, isEmpty, empty, skeleton, action, className, describedBy, children }: PanelProps<T>) {
  const headingId = useId();
  const query = useOverview();
  const slice = query.data && !query.isError ? safeSelect(query.data, select) : undefined;
  return (
    <section className={`${styles.panel} ${className ?? ''}`} aria-labelledby={headingId} aria-describedby={describedBy}>
      <header className={styles.head}>
        <h2 id={headingId} className={styles.title}>
          {title}
        </h2>
        {slice !== undefined && action ? <div className={styles.action}>{action(slice.value)}</div> : null}
      </header>
      <PanelBoundary onRetry={() => void query.refetch()}>
        <Body query={query} select={select} isEmpty={isEmpty} empty={empty} skeleton={skeleton}>
          {children}
        </Body>
      </PanelBoundary>
    </section>
  );
}

/** The slice for the header action, or nothing if the data is not in the shape the panel expects (the body will then fail on its own). */
function safeSelect<T>(overview: MarketOverview, select: (o: MarketOverview) => T): { value: T } | undefined {
  try {
    return { value: select(overview) };
  } catch {
    return undefined;
  }
}
