import { useEffect, type MouseEvent } from 'react';
import { uiLoginUrl } from '../app/auth/uiAuth';
import { SIGN_IN_TITLE } from '../app/layout/pageTitle';
import { ServiceBanner } from '../app/layout/ServiceBanner';
import { Wordmark } from '../app/layout/Wordmark';
import { env } from '../env';
import styles from './fullPage.module.css';

/** Shown in place of the whole app when `/api/me` says nobody is signed in. The password is only ever typed at `/ui/login`. */
export default function SignIn() {
  const login = uiLoginUrl(env.workspaceUrl);
  useEffect(() => {
    document.title = SIGN_IN_TITLE;
  }, []);

  // `next` is read when the link is used, not when the page drew: the address may have changed since.
  const signIn = (event: MouseEvent<HTMLAnchorElement>) => {
    // Open-in-new-tab and similar clicks keep the plain link.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    window.location.assign(`${login}?next=${encodeURIComponent(window.location.href)}`);
  };

  return (
    <>
      <ServiceBanner onlyWhenDegraded />
      <main className={styles.page}>
        <div className={styles.card}>
          <Wordmark />
          <h1 className={styles.title}>Sign in with your FinAiMine account</h1>
          <a className={styles.button} href={login} onClick={signIn}>
            Sign in
          </a>
          <p className={styles.note}>Accounts are created by your FinAiMine admin.</p>
        </div>
      </main>
    </>
  );
}
