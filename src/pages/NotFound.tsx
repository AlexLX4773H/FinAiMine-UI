import { Link, useLocation } from 'react-router-dom';
import styles from './stub.module.css';

export default function NotFound() {
  const { pathname } = useLocation();
  return (
    <>
      <h1 className={styles.title}>Page not found</h1>
      <p className={styles.note}>There&rsquo;s no page at {pathname}.</p>
      <p className={styles.note}>
        <Link to="/">Go to Markets</Link>
      </p>
    </>
  );
}
