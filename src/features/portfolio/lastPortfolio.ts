// Remembers the last chosen portfolio id for one account on this device.
// Keyed under `finaimine:<username>:portfolio:<account_id>` so existing per-user cleanup still finds it,
// while a deleted and recreated account with the same name never inherits an older account's choice.
// Stores only the opaque portfolio id.

const legacyKeyFor = (username: string) => `finaimine:${username}:portfolio`;
const prefixFor = (username: string) => `finaimine:${username}:portfolio:`;
const keyFor = (username: string, accountId: string) => `${prefixFor(username)}${accountId}`;
const ANY_PORTFOLIO_KEY = /^finaimine:[^:]+:portfolio(?::.+)?$/;

function removeMatching(storage: Storage, predicate: (key: string) => boolean): void {
  try {
    const doomed: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key !== null && predicate(key)) doomed.push(key);
    }
    for (const key of doomed) storage.removeItem(key);
  } catch {
    // Ignore storage errors (private mode, quota).
  }
}

/** Remove any stored portfolio choice for this username from older account_ids or the legacy key. */
export function pruneOtherAccountPortfolioIds(
  username: string | undefined,
  accountId: string | undefined,
  storage: Storage = window.localStorage,
): void {
  if (!username) return;
  const keep = accountId ? keyFor(username, accountId) : null;
  const legacy = legacyKeyFor(username);
  const prefix = prefixFor(username);
  removeMatching(storage, (key) => (key === legacy || key.startsWith(prefix)) && key !== keep);
}

export function readLastPortfolioId(
  username: string | undefined,
  accountId: string | undefined,
  storage: Storage = window.localStorage,
): string | null {
  if (!username || !accountId) return null;
  try {
    const value = storage.getItem(keyFor(username, accountId));
    return value && value.trim() !== '' ? value : null;
  } catch {
    return null;
  }
}

export function writeLastPortfolioId(
  username: string | undefined,
  accountId: string | undefined,
  id: string,
  storage: Storage = window.localStorage,
): void {
  if (!username || !accountId || !id) return;
  pruneOtherAccountPortfolioIds(username, accountId, storage);
  try {
    storage.setItem(keyFor(username, accountId), id);
  } catch {
    // Ignore storage errors (private mode, quota).
  }
}

export function clearLastPortfolioId(
  username: string | undefined,
  accountId?: string,
  storage: Storage = window.localStorage,
): void {
  if (!username) return;
  if (accountId) {
    try {
      storage.removeItem(keyFor(username, accountId));
    } catch {
      // Ignore storage errors.
    }
    return;
  }
  const legacy = legacyKeyFor(username);
  const prefix = prefixFor(username);
  removeMatching(storage, (key) => key === legacy || key.startsWith(prefix));
}

/** Removes every remembered portfolio id on this device (called on sign-out). */
export function clearAllLastPortfolioIds(storage: Storage = window.localStorage): void {
  removeMatching(storage, (key) => ANY_PORTFOLIO_KEY.test(key));
}
