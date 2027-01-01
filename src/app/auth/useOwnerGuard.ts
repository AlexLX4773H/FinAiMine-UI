import { useEffect, useRef } from 'react';
import { useMe } from '../../data/queries';

/**
 * Who was signed in when this dialog or notice opened, and whether it may still act for them: it is still on the page,
 * and no other account has taken over in another tab.
 */
export function useOwnerGuard() {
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

  return { ownerRef, isOwnerActive };
}
