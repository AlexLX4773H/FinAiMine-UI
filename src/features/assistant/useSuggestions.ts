import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import type { CountryId } from '../../app/country/country';
import { useChatSource } from '../../data/chat/ChatSourceContext';
import type { ChatSessionDetail } from '../../data/contract';
import { AccountChangedError, AuthError, UsAccessDeniedError } from '../../data/errors';
import {
  captureSession,
  onUsAccessLost,
  reportAccountChanged,
  reportSessionExpired,
  reportUsAccessDenied,
} from '../../data/session';
import { SUGGESTIONS_HEADING } from './copy';

interface SuggestionEntry {
  market: CountryId;
  items: string[];
}

/** Ensures we ask once per assistant answer across StrictMode remounts, refetches and reopened views. */
const requestedSuggestions = new Map<string, SuggestionEntry>();

const EMPTY_SUGGESTIONS: readonly string[] = [];

function normaliseSuggestions(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item !== '')
    .slice(0, 3);
}

/** Clears remembered suggestion requests (used on account switch / sign out and in tests). */
export function resetRequestedSuggestions(): void {
  requestedSuggestions.clear();
}

onUsAccessLost(() => {
  for (const [key, entry] of requestedSuggestions) {
    if (entry.market === 'us') requestedSuggestions.delete(key);
  }
});

interface UseSuggestionsOptions {
  sessionId: string | undefined;
  market: CountryId;
  messageId: string | null;
  savedSuggestions: readonly string[] | undefined;
  enabled: boolean;
}

/**
 * Fetches optional next-question suggestions once for the newest complete assistant answer when none are saved.
 * Never shows an error, never steals focus, and returns a polite announcement only when freshly fetched items arrive.
 */
export function useSuggestions({
  sessionId,
  market,
  messageId,
  savedSuggestions,
  enabled,
}: UseSuggestionsOptions): { suggestions: readonly string[]; announcement: string } {
  const source = useChatSource();
  const queryClient = useQueryClient();
  const saved = normaliseSuggestions(savedSuggestions);
  const key = enabled && sessionId && messageId ? `${sessionId}:${messageId}` : null;
  const cachedItems = key ? requestedSuggestions.get(key)?.items : undefined;
  const [loaded, setLoaded] = useState<{ key: string; items: string[]; fresh: boolean } | null>(null);
  const activeKeyRef = useRef<string | null>(key);
  activeKeyRef.current = key;
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!key || !sessionId || !messageId) return;
    if (saved.length > 0) return;
    if (requestedSuggestions.has(key)) return;

    requestedSuggestions.set(key, { market, items: [] });
    const isCurrent = captureSession(queryClient, market);

    void source.suggestions(sessionId, messageId).then(
      (raw) => {
        if (!isCurrent()) {
          requestedSuggestions.delete(key);
          return;
        }
        const items = normaliseSuggestions(raw);
        requestedSuggestions.set(key, { market, items });
        queryClient.setQueryData<ChatSessionDetail>(['chat', 'session', sessionId], (prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            messages: prev.messages.map((m) =>
              m.id === messageId ? { ...m, suggestions: items } : m,
            ),
          };
        });
        if (mountedRef.current && activeKeyRef.current === key && items.length > 0) {
          setLoaded({ key, items, fresh: true });
        }
      },
      (error: unknown) => {
        if (!isCurrent()) {
          requestedSuggestions.delete(key);
          return;
        }
        if (error instanceof AuthError) {
          requestedSuggestions.delete(key);
          reportSessionExpired(queryClient);
          return;
        }
        if (error instanceof AccountChangedError) {
          requestedSuggestions.delete(key);
          reportAccountChanged(queryClient);
          return;
        }
        if (error instanceof UsAccessDeniedError) {
          requestedSuggestions.delete(key);
          reportUsAccessDenied(queryClient);
          return;
        }
        // Suggestions are optional: stay silent with no error message or console noise.
      },
    );
  }, [key, sessionId, messageId, market, saved.length, source, queryClient]);

  if (!key) return { suggestions: EMPTY_SUGGESTIONS, announcement: '' };
  if (saved.length > 0) return { suggestions: saved, announcement: '' };
  if (loaded && loaded.key === key && loaded.items.length > 0) {
    return { suggestions: loaded.items, announcement: loaded.fresh ? SUGGESTIONS_HEADING : '' };
  }
  if (cachedItems && cachedItems.length > 0) {
    return { suggestions: cachedItems, announcement: '' };
  }
  return { suggestions: EMPTY_SUGGESTIONS, announcement: '' };
}
