import { useEffect, useState } from 'react';

/** `41 s`, or `1 min 12 s` from a minute on. */
export function formatSeconds(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes} min ${seconds % 60} s`;
}

/**
 * Whole seconds since `since` (epoch ms), ticking once a second. It is the page's liveness signal: only text changes.
 * `null` in, `null` out, and no timer.
 */
export function useElapsed(since: number | null): number | null {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (since === null) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [since]);

  return since === null ? null : Math.max(0, Math.floor((now - since) / 1000));
}
