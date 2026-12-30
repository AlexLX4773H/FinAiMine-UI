import { Link, useLocation } from 'react-router-dom';
import { useCountryPath } from '../app/country/CountryContext';
import { usePalette } from '../app/palette/PaletteContext';
import styles from './NotFound.module.css';
import stub from './stub.module.css';

export default function NotFound() {
  const { pathname } = useLocation();
  const countryPath = useCountryPath();
  const { open } = usePalette();
  return (
    <>
      <h1 className={stub.title}>Page not found</h1>
      <p className={stub.note}>There&apos;s no page at {pathname}.</p>
      <div className={styles.actions}>
        <Link to={countryPath('/')} className={styles.action}>
          Go to Markets
        </Link>
        <button type="button" className={styles.action} onClick={() => open('go')}>
          Search
        </button>
      </div>
    </>
  );
}
