import { Component, useEffect, useRef, type ReactNode } from 'react';
import fullPage from '../pages/fullPage.module.css';
import styles from './RootErrorBoundary.module.css';

/** The local prefs of every user of this browser: `finaimine:<username>:prefs`. Nothing else is named like it. */
const LOCAL_PREFS_KEY = /^finaimine:[^:]+:prefs$/;

/**
 * Forgets the saved settings kept in this browser (sidebar, dock, screener columns and so on), which is the one thing
 * a saved view can be that stops the app drawing. What the server keeps is never touched, and neither are the
 * watchlist, the layouts, the formulas or the drawings.
 */
function resetSavedView(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key !== null && LOCAL_PREFS_KEY.test(key)) keys.push(key);
    }
    keys.forEach((key) => localStorage.removeItem(key));
  } catch {
    // Storage that cannot be read or written has nothing to reset; reloading is still what the user asked for.
  }
}

function Fallback() {
  const heading = useRef<HTMLHeadingElement>(null);
  // A screen reader user is told, and a keyboard user starts from here.
  useEffect(() => heading.current?.focus(), []);
  return (
    <main className={fullPage.page}>
      <div className={fullPage.card}>
        <h1 ref={heading} tabIndex={-1} className={`${fullPage.title} ${styles.title}`}>
          Something went wrong showing this page.
        </h1>
        <div className={styles.actions}>
          <button type="button" className={fullPage.button} onClick={() => window.location.reload()}>
            Reload
          </button>
          <button
            type="button"
            className={styles.secondary}
            onClick={() => {
              resetSavedView();
              window.location.reload();
            }}
          >
            Reset saved view
          </button>
        </div>
      </div>
    </main>
  );
}

/**
 * Around the whole app: a render that throws anywhere (a saved value nothing expected, a bug) shows this page instead of
 * a blank one. The copy is fixed, and the error is never shown: it can carry addresses and internals.
 */
export class RootErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    // There is no telemetry yet; in development the console says why.
    if (import.meta.env.DEV) console.error('The app could not draw', error);
  }

  render() {
    return this.state.failed ? <Fallback /> : this.props.children;
  }
}
