import { Link, useLocation } from 'react-router-dom';
import { usePalette } from '../app/palette/PaletteContext';
import styles from './NotFound.module.css';
import stub from './stub.module.css';

export default function NotFound() {
  const { pathname } = useLocation();
  const { open } = usePalette();
  return (
    <>
      <h1 className={stub.title}>Page not found</h1>
      <p className={stub.note}>There&apos;s no page at {pathname}.</p>
      <div className={styles.actions}>
        <Link to="/" className={styles.action}>
          Go to Markets
        </Link>
        <button type="button" className={styles.action} onClick={() => open('go')}>
          Search
        </button>
      </div>
    </>
  );
}
