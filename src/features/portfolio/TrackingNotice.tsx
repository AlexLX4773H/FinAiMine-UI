import { useEffect, useRef } from 'react';
import { toast } from 'sonner';
import button from '../../components/button.module.css';
import type { PortfolioHolding, TrackingState } from '../../data/contract';
import { ActionError } from '../../data/errors';
import { useMe, useTrackHoldings } from '../../data/queries';
import { plural, shortName } from './holdings';
import styles from './Portfolio.module.css';

const NAMED = 4;

function names(holdings: readonly PortfolioHolding[]): string {
  const shown = holdings.slice(0, NAMED).map(shortName).join(', ');
  return holdings.length > NAMED ? `${shown} and ${holdings.length - NAMED} more` : shown;
}

/** Why some holdings have no price, and the one thing the person can do about it. Nothing when all of them do. */
export function TrackingNotice({ holdings }: { holdings: readonly PortfolioHolding[] }) {
  const me = useMe().data;
  const currentUser = me?.username;
  const currentAccountId = me?.account_id;
  const ownerRef = useRef<{ username: string; accountId: string } | null>(
    currentUser && currentAccountId ? { username: currentUser, accountId: currentAccountId } : null,
  );
  if (ownerRef.current === null && currentUser && currentAccountId) {
    ownerRef.current = { username: currentUser, accountId: currentAccountId };
  }
  const currentIdentityRef = useRef({ username: currentUser, accountId: currentAccountId });
  currentIdentityRef.current = { username: currentUser, accountId: currentAccountId };
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const isOwnerActive = () => {
    const owner = ownerRef.current;
    const active = currentIdentityRef.current;
    return (
      mountedRef.current &&
      owner !== null &&
      (active.username === undefined || active.username === owner.username) &&
      (active.accountId === undefined || active.accountId === owner.accountId)
    );
  };

  const track = useTrackHoldings();
  const unpriced = holdings.filter((h) => h.price === null);
  const by = (...states: TrackingState[]) => unpriced.filter((h) => h.reason === 'not_tracked' && states.includes(h.tracking));
  const never = by('none');
  const lines: [string, readonly PortfolioHolding[]][] = [
    ['not tracked yet', never],
    ["requested, waiting for the admin's approval", by('pending', 'unknown')],
    ['put on hold by the admin', by('on_hold')],
    ['turned down by the admin', by('rejected')],
    ['tracked, with prices due after the next daily refresh', unpriced.filter((h) => h.reason === 'waiting')],
    ['left out because the last price is over 10 days old', unpriced.filter((h) => h.reason === 'old_price')],
  ];
  if (unpriced.length === 0) return null;

  const request = () => {
    const owner = ownerRef.current;
    if (!owner || !isOwnerActive()) return;
    track.mutate(
      { keys: never.map((h) => h.key), expectedUser: owner.username, expectedAccountId: owner.accountId },
      {
        onSuccess: (results) => {
          if (isOwnerActive()) toast.success(`Requested tracking for ${plural(results.filter((r) => r.created).length, 'holding', 'holdings')}.`);
        },
        onError: (error) => {
          if (isOwnerActive()) toast.error(error instanceof ActionError ? error.message : "Tracking couldn't be requested. Try again in a moment.");
        },
      },
    );
  };

  return (
    <section className={styles.notice} aria-label="Holdings without a price">
      <div>
        <p className={styles.noticeTitle}>{`${plural(unpriced.length, 'holding has', 'holdings have')} no price, so the totals leave ${unpriced.length === 1 ? 'it' : 'them'} out.`}</p>
        <ul className={styles.noticeList}>
          {lines
            .filter(([, list]) => list.length > 0)
            .map(([why, list]) => (
              <li key={why}>{`${list.length} ${why}: ${names(list)}`}</li>
            ))}
        </ul>
      </div>
      {never.length > 0 && (
        <button type="button" className={button.tool} disabled={track.isPending} onClick={request}>
          {track.isPending ? 'Requesting…' : 'Request tracking'}
        </button>
      )}
    </section>
  );
}
