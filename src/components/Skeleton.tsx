import type { CSSProperties } from 'react';
import styles from './Skeleton.module.css';

interface SkeletonProps {
  /** A number is pixels; a string is any CSS length. Defaults to the full width of its container. */
  width?: number | string;
  height?: number | string;
}

/** A placeholder block in the shape of what is loading, so the page does not shift when data lands. */
export function Skeleton({ width, height = 16 }: SkeletonProps) {
  const style: CSSProperties = { width, height };
  return <span className={styles.skeleton} style={style} aria-hidden="true" />;
}
