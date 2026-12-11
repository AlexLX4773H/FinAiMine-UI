import { Wordmark } from '../app/layout/Wordmark';
import { env } from '../env';
import styles from './fullPage.module.css';

/** Shown in place of the whole app when `/api/me` says nobody is signed in. The password is only ever typed at the workspace. */
export default function SignIn() {
  const next = encodeURIComponent(window.location.href);
  return (
    <main className={styles.page}>
      <div className={styles.card}>
        <Wordmark />
        <h1 className={styles.title}>Sign in with your FinAiMine account</h1>
        <a className={styles.button} href={`${env.workspaceUrl}/login?next=${next}`}>
          Sign in
        </a>
        <p className={styles.note}>Accounts are created by your FinAiMine admin.</p>
      </div>
    </main>
  );
}
