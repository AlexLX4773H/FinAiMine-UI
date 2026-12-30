import { isCountryId, type CountryId } from '../../app/country/country';
import type { ChatContext } from '../../data/contract';

/**
 * Typed question and context saved across a 401 session-expiry sign-in redirect.
 * Written by `ChatRunProvider` before `reportSessionExpired`, and consumed once when
 * `Assistant` mounts signed in for the matching chat (or a new chat when `sessionId` is null)
 * and matching country (a draft saved without a country belongs to India).
 */
export const PENDING_DRAFT_KEY = 'finaimine:pending-chat-draft';
export const PENDING_DRAFT_OWNER_KEY = 'finaimine:pending-chat-draft-owner';
/** The owner's permanent id: a new account may carry an old name. */
export const PENDING_DRAFT_ACCOUNT_KEY = 'finaimine:pending-chat-draft-account';

export interface PendingChatDraft {
  sessionId: string | null;
  text: string;
  context: ChatContext | null;
  market?: CountryId;
}

function isValidContext(value: unknown): value is ChatContext {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  if (record.kind === 'watchlist' || record.kind === 'funds') return true;
  return record.kind === 'stock' && typeof record.symbol === 'string' && record.symbol.length > 0;
}

export function clearPendingDraft(): void {
  try {
    window.sessionStorage.removeItem(PENDING_DRAFT_KEY);
    window.sessionStorage.removeItem(PENDING_DRAFT_OWNER_KEY);
    window.sessionStorage.removeItem(PENDING_DRAFT_ACCOUNT_KEY);
  } catch {
    // Ignore storage errors.
  }
}

export function savePendingDraft(draft: PendingChatDraft, owner?: string | null, accountId?: string | null): void {
  try {
    // Never let a late/ownerless write overwrite or strip ownership from an already owned draft.
    if (!owner && window.sessionStorage.getItem(PENDING_DRAFT_OWNER_KEY)) return;
    window.sessionStorage.setItem(PENDING_DRAFT_KEY, JSON.stringify(draft));
    if (owner) window.sessionStorage.setItem(PENDING_DRAFT_OWNER_KEY, owner);
    else window.sessionStorage.removeItem(PENDING_DRAFT_OWNER_KEY);
    if (owner && accountId) window.sessionStorage.setItem(PENDING_DRAFT_ACCOUNT_KEY, accountId);
    else window.sessionStorage.removeItem(PENDING_DRAFT_ACCOUNT_KEY);
  } catch {
    // Ignore storage errors so session-expiry handling still proceeds.
  }
}

export function takePendingDraft(
  sessionId: string | undefined,
  currentUsername?: string | null,
  currentMarket: CountryId = 'in',
  currentAccountId?: string | null,
): PendingChatDraft | null {
  try {
    const raw = window.sessionStorage.getItem(PENDING_DRAFT_KEY);
    if (!raw) return null;
    const owner = window.sessionStorage.getItem(PENDING_DRAFT_OWNER_KEY);
    if (owner) {
      // Wait until the signed-in user is known before consuming or clearing an owned draft.
      if (!currentUsername) return null;
      const ownerAccount = window.sessionStorage.getItem(PENDING_DRAFT_ACCOUNT_KEY);
      if (owner !== currentUsername || (ownerAccount && currentAccountId && ownerAccount !== currentAccountId)) {
        clearPendingDraft();
        return null;
      }
    }
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) {
      clearPendingDraft();
      return null;
    }
    const record = parsed as Record<string, unknown>;
    const storedSession = record.sessionId;
    const text = record.text;
    const context = record.context;
    const rawMarket = record.market;
    if (
      (storedSession !== null && typeof storedSession !== 'string') ||
      typeof text !== 'string' ||
      text.length === 0 ||
      (context !== null && !isValidContext(context)) ||
      (rawMarket !== undefined && !isCountryId(rawMarket))
    ) {
      clearPendingDraft();
      return null;
    }
    const draftMarket: CountryId = rawMarket ?? 'in';
    if ((storedSession ?? undefined) !== sessionId) return null;
    if (draftMarket !== currentMarket) return null;
    clearPendingDraft();
    return {
      sessionId: storedSession,
      text,
      context,
      ...(rawMarket !== undefined ? { market: rawMarket } : {}),
    };
  } catch {
    clearPendingDraft();
    return null;
  }
}
