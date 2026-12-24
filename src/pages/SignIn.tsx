import { useEffect, useState, type MouseEvent } from 'react';
import { fetchUiSignupEnabled, uiLoginUrl, uiSignupUrl } from '../app/auth/uiAuth';
import { SIGN_IN_TITLE } from '../app/layout/pageTitle';
import { ServiceBanner } from '../app/layout/ServiceBanner';
import { Wordmark } from '../app/layout/Wordmark';
import { env } from '../env';
import styles from './fullPage.module.css';

/** Shown in place of the whole app when `/api/me` says nobody is signed in. Credentials are only ever typed at `/ui/login` or `/ui/signup`. */
export default function SignIn() {
  const login = uiLoginUrl(env.workspaceUrl);
  const signup = uiSignupUrl(env.workspaceUrl);
  const [signupEnabled, setSignupEnabled] = useState(false);

  useEffect(() => {
    document.title = SIGN_IN_TITLE;
  }, []);

  useEffect(() => {
    if (env.dataMode === 'sample') return;
    const controller = new AbortController();
    let active = true;
    void fetchUiSignupEnabled(env.workspaceUrl, fetch, controller.signal).then((enabled) => {
      if (active) setSignupEnabled(enabled);
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  // `next` is read when the link is used, not when the page drew: the address may have changed since.
  const goWithNext = (base: string) => (event: MouseEvent<HTMLAnchorElement>) => {
    // Open-in-new-tab and similar clicks keep the plain link.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    window.location.assign(`${base}?next=${encodeURIComponent(window.location.href)}`);
  };

  return (
    <>
      <ServiceBanner onlyWhenDegraded />
      <main className={styles.page}>
        <div className={styles.card}>
          <Wordmark />
          <h1 className={styles.title}>Sign in with your FinAiMine account</h1>
          <a className={styles.button} href={login} onClick={goWithNext(login)}>
            Sign in
          </a>
          {signupEnabled ? (
            <p className={styles.note}>
              New here?{' '}
              <a
                className={styles.link}
                href={`${signup}?next=${encodeURIComponent(window.location.href)}`}
                onClick={goWithNext(signup)}
              >
                Create an account
              </a>
            </p>
          ) : (
            <p className={styles.note}>Accounts are created by your FinAiMine admin.</p>
          )}
        </div>
      </main>
    </>
  );
}
