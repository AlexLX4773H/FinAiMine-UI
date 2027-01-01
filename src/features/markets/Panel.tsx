import { ChevronDown, ChevronRight } from 'lucide-react';
import { Component, createContext, useContext, useId, useMemo, type ReactNode, type Ref } from 'react';
import { Tip } from '../../app/layout/Tip';
import { PanelError } from '../../components/PanelError';
import type { MarketOverview } from '../../data/contract';
import { useOverview } from '../../data/queries';
import styles from './Panel.module.css';
import { useTiles, type TileId } from './useTiles';

/**
 * Set by the page when it shows the one notice for a failed read itself. A panel then draws the last good data
 * without a notice of its own, instead of repeating the same one six times.
 */
export const PageShowsReadErrors = createContext(false);

interface PanelProps<T> {
  /** The panel's name as plain text, for the developer console when it fails to draw. */
  name: string;
  /** The panel's heading, set as a small tracked label. */
  title: ReactNode;
  /** Stable id when the panel can be minimised and remembered in preferences. */
  tileId?: TileId;
  /** Stable plain-text name for the minimise/open button's accessible label. */
  tileLabel?: string;
  /** What the panel needs from the overview. Pass a function that is the same every render, so the slice is kept. */
  select: (overview: MarketOverview) => T;
  /** Nothing to draw for this slice: `empty` is shown instead. */
  isEmpty?: (slice: T) => boolean;
  empty: ReactNode;
  /** The panel's final layout in grey, shown while the overview loads. */
  skeleton: ReactNode;
  /** A control for the panel's top right (a range switch). Shown only when there is something to draw unless `keepActionWhenEmpty` is true. */
  action?: (slice: T, empty: boolean) => ReactNode;
  /** Keep rendering `action` when `isEmpty` is true (so an index switcher can navigate away from an empty index). */
  keepActionWhenEmpty?: boolean;
  className?: string;
  /** The id of a note the panel is described by. */
  describedBy?: string;
  children: (slice: T) => ReactNode;
}

type Selected<T> = { ok: true; value: T } | { ok: false };

/** In development the console says which panel failed and why. Nothing is reported from a production build: there is no telemetry yet. */
function reportFailure(name: string, error: unknown) {
  if (import.meta.env.DEV) console.error(`Panel "${name}" could not draw its data`, error);
}

/** Catches a panel that cannot draw its data, so the rest of the page stays up. */
class PanelBoundary extends Component<
  { name: string; children: ReactNode; onRetry: () => void },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    reportFailure(this.props.name, error);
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

interface BodyProps<T> extends Pick<PanelProps<T>, 'isEmpty' | 'empty' | 'skeleton' | 'children'> {
  selected: Selected<T> | undefined;
  failedRead: boolean;
  error: unknown;
  dataUpdatedAt: number;
  onRetry: () => void;
}

/** Skeleton while loading, the panel's own error with a retry when the read fails, and the empty state when there is nothing. */
function Body<T>({ selected, failedRead, error, dataUpdatedAt, onRetry, isEmpty, empty, skeleton, children }: BodyProps<T>) {
  const pageShowsErrors = useContext(PageShowsReadErrors);
  const ready = () => {
    if (!selected) return skeleton;
    if (!selected.ok) return <PanelError error={null} onRetry={onRetry} />;
    return isEmpty?.(selected.value) ? empty : children(selected.value);
  };
  if (failedRead && !pageShowsErrors) {
    // This session may still hold the last good read; PanelError dates it and shows it under the notice.
    return (
      <PanelError error={error} onRetry={onRetry} dataUpdatedAt={dataUpdatedAt}>
        {selected?.ok ? ready() : null}
      </PanelError>
    );
  }
  return <>{ready()}</>;
}

interface FrameProps {
  /** The panel's name as plain text, for the developer console when it fails to draw. */
  name: string;
  title: ReactNode;
  tileId?: TileId;
  tileLabel?: string;
  action?: ReactNode;
  className?: string;
  describedBy?: string;
  headingRef?: Ref<HTMLHeadingElement>;
  headingTabIndex?: number;
  /** What Try again does when the panel could not be drawn. */
  onRetry: () => void;
  children: ReactNode;
}

/** Keeps ordinary panels free of a preferences dependency. */
function CollapsiblePanelFrame({
  name,
  title,
  tileId,
  tileLabel,
  action,
  className,
  describedBy,
  headingRef,
  headingTabIndex,
  onRetry,
  children,
}: FrameProps & { tileId: TileId }) {
  const headingId = useId();
  const bodyId = useId();
  const tiles = useTiles();
  const open = tiles.isOpen(tileId);
  const label = tileLabel ?? name;
  const disclosureLabel = open ? `Minimise ${label}` : `Open ${label}`;
  return (
    <section
      className={`${styles.panel} ${className ?? ''}`}
      aria-labelledby={headingId}
      aria-describedby={open ? describedBy : undefined}
      data-closed={open ? undefined : 'true'}
    >
      <header className={`${styles.head} ${styles.headCollapsible}`}>
        <h2 id={headingId} ref={headingRef} tabIndex={headingTabIndex} className={styles.title}>
          {title}
        </h2>
        {open && action ? <div className={styles.action}>{action}</div> : null}
        <Tip label={disclosureLabel} side="top">
          <button
            type="button"
            className={styles.disclosure}
            aria-expanded={open}
            aria-controls={bodyId}
            aria-label={disclosureLabel}
            onClick={() => tiles.setOpen(tileId, !open)}
          >
            {open ? (
              <ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <ChevronRight size={16} strokeWidth={1.5} aria-hidden="true" />
            )}
          </button>
        </Tip>
      </header>
      <div id={bodyId} className={open ? styles.bodyOpen : undefined} hidden={!open}>
        {open ? (
          <PanelBoundary name={name} onRetry={onRetry}>
            {children}
          </PanelBoundary>
        ) : null}
      </div>
    </section>
  );
}

/** The card itself: a heading, a control at its end, and a body that can fail without taking the page down. */
export function PanelFrame({
  name,
  title,
  tileId,
  tileLabel,
  action,
  className,
  describedBy,
  headingRef,
  headingTabIndex,
  onRetry,
  children,
}: FrameProps) {
  const headingId = useId();
  if (tileId) {
    return (
      <CollapsiblePanelFrame
        name={name}
        title={title}
        tileId={tileId}
        tileLabel={tileLabel}
        action={action}
        className={className}
        describedBy={describedBy}
        headingRef={headingRef}
        headingTabIndex={headingTabIndex}
        onRetry={onRetry}
      >
        {children}
      </CollapsiblePanelFrame>
    );
  }
  return (
    <section className={`${styles.panel} ${className ?? ''}`} aria-labelledby={headingId} aria-describedby={describedBy}>
      <header className={styles.head}>
        <h2 id={headingId} ref={headingRef} tabIndex={headingTabIndex} className={styles.title}>
          {title}
        </h2>
        {action ? <div className={styles.action}>{action}</div> : null}
      </header>
      <PanelBoundary name={name} onRetry={onRetry}>
        {children}
      </PanelBoundary>
    </section>
  );
}

/**
 * One card on the Markets page. Every panel reads the same overview, but each loads, empties and fails on its own:
 * a bad slice or a render error in one never takes the page down. (A failed read is the page's to report once, when
 * it says so through `PageShowsReadErrors`.)
 */
export function OverviewPanel<T>({
  name,
  title,
  tileId,
  tileLabel,
  select,
  isEmpty,
  empty,
  skeleton,
  action,
  keepActionWhenEmpty = false,
  className,
  describedBy,
  children,
}: PanelProps<T>) {
  const query = useOverview();
  const { data } = query;
  // Chosen once per read, so a slice that is an object or array stays the same between renders.
  const selected = useMemo<Selected<T> | undefined>(() => {
    if (!data) return undefined;
    try {
      return { ok: true, value: select(data) };
    } catch (error) {
      reportFailure(name, error);
      return { ok: false };
    }
  }, [data, select, name]);
  const retry = () => void query.refetch();
  const renderedAction = useMemo(() => {
    if (!selected?.ok || !action) return undefined;
    try {
      const emptySlice = Boolean(isEmpty?.(selected.value));
      return !emptySlice || keepActionWhenEmpty ? action(selected.value, emptySlice) : undefined;
    } catch (error) {
      reportFailure(name, error);
      return undefined;
    }
  }, [selected, action, isEmpty, keepActionWhenEmpty, name]);
  return (
    <PanelFrame
      name={name}
      title={title}
      tileId={tileId}
      tileLabel={tileLabel}
      className={className}
      describedBy={describedBy}
      action={renderedAction}
      onRetry={retry}
    >
      <Body
        selected={selected}
        failedRead={query.isError}
        error={query.error}
        dataUpdatedAt={query.dataUpdatedAt}
        onRetry={retry}
        isEmpty={isEmpty}
        empty={empty}
        skeleton={skeleton}
      >
        {children}
      </Body>
    </PanelFrame>
  );
}
