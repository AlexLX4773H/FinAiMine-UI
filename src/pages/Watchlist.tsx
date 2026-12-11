import { WatchlistPanel } from '../features/watchlist/WatchlistPanel';
import styles from './stub.module.css';

/** The mobile Watchlist tab: the dock's panel as a full page. */
export default function Watchlist() {
  return (
    <>
      <h1 className={styles.title}>Watchlist</h1>
      <WatchlistPanel variant="page" />
    </>
  );
}
