import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AuthError, UnavailableError } from '../../data/errors';
import { withoutCountry } from '../../data/session';
import { env } from '../../env';

export type ServiceHealth = 'checking' | 'reachable' | 'unreachable';

export interface ServiceStatusValue {
  data: ServiceHealth;
  ai: ServiceHealth;
  /** True when Data cannot be reached or `/api/me` failed with a non-401 error. */
  dataUnavailable: boolean;
  /** True when AI cannot be reached. */
  aiUnavailable: boolean;
  /** True while either health check is currently running. */
  checking: boolean;
  /** Immediate independent re-probe of both Data and AI health. */
  retry: () => void;
  recheckData: () => void;
  recheckAi: () => void;
}

const HEALTH_TIMEOUT_MS = 5_000;
const OFFLINE_POLL_MS = 10_000;
const ONLINE_POLL_MS = 60_000;
const RECHECK_COOLDOWN_MS = 2_000;
const CONFIRM_DELAY_MS = 2_000;

const DATA_QUERY_KEYS = new Set([
  'me',
  'profile',
  'overview',
  'stocks',
  'stock',
  'index',
  'funds',
  'fund',
  'news',
  'search',
  'tracking',
  'predictions',
]);

interface ProbeOptions {
  ignoreCooldown: boolean;
  invalidateIfHealthy: boolean;
}

function noop(): void {
  // Default context outside ServiceStatusProvider.
}

const DEFAULT_STATUS: ServiceStatusValue = {
  data: 'reachable',
  ai: 'reachable',
  dataUnavailable: false,
  aiUnavailable: false,
  checking: false,
  retry: noop,
  recheckData: noop,
  recheckAi: noop,
};

export const ServiceStatusContext = createContext<ServiceStatusValue>(DEFAULT_STATUS);

function isHealthyBody(body: unknown): boolean {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return false;
  const record = body as { ok?: unknown; status?: unknown };
  return record.ok === true || record.status === 'healthy' || record.status === 'ok';
}

function isOutageError(error: unknown): boolean {
  if (!(error instanceof UnavailableError)) return false;
  return error.status === null || error.status === 502 || error.status === 503 || error.status === 504;
}

/** Independently probes a service health endpoint with no cookies and a short timeout. Never throws. */
export async function probeServiceHealth(url: string, fetchFn: typeof fetch = fetch): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
  try {
    const res = await fetchFn(url, {
      credentials: 'omit',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) return false;
    const body: unknown = await res.json();
    return isHealthyBody(body);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * One lost request is not an outage, so a service not already known to be down gets a second check
 * before it is called unreachable. One that is down needs only a single good check to come back.
 */
async function confirmServiceHealth(
  url: string,
  fetchFn: typeof fetch,
  alreadyDown: boolean,
  confirmDelayMs: number,
): Promise<boolean> {
  if (await probeServiceHealth(url, fetchFn)) return true;
  if (alreadyDown) return false;
  await new Promise((resolve) => setTimeout(resolve, confirmDelayMs));
  return probeServiceHealth(url, fetchFn);
}

export interface ServiceStatusProviderProps {
  children: ReactNode;
  enabled?: boolean;
  dataHealthUrl?: string;
  aiHealthUrl?: string;
  fetchFn?: typeof fetch;
  pollOfflineMs?: number;
  pollOnlineMs?: number;
  /** Wait between a first failed check and the one that confirms it. */
  confirmDelayMs?: number;
}

export function ServiceStatusProvider({
  children,
  enabled = env.dataMode === 'api',
  dataHealthUrl = env.dataHealthUrl,
  aiHealthUrl = env.aiHealthUrl,
  fetchFn = fetch,
  pollOfflineMs = OFFLINE_POLL_MS,
  pollOnlineMs = ONLINE_POLL_MS,
  confirmDelayMs = CONFIRM_DELAY_MS,
}: ServiceStatusProviderProps) {
  const queryClient = useQueryClient();
  const [dataHealth, setDataHealth] = useState<ServiceHealth>(() => (enabled ? 'checking' : 'reachable'));
  const [aiHealth, setAiHealth] = useState<ServiceHealth>(() => (enabled ? 'checking' : 'reachable'));
  const [meUnavailable, setMeUnavailable] = useState(false);
  const [checkingData, setCheckingData] = useState(false);
  const [checkingAi, setCheckingAi] = useState(false);

  const mountedRef = useRef(true);
  const dataHealthRef = useRef<ServiceHealth>(dataHealth);
  const aiHealthRef = useRef<ServiceHealth>(aiHealth);
  const meUnavailableRef = useRef(false);
  const dataInFlightRef = useRef(false);
  const aiInFlightRef = useRef(false);
  const lastDataCheckRef = useRef(0);
  const lastAiCheckRef = useRef(0);

  dataHealthRef.current = dataHealth;
  aiHealthRef.current = aiHealth;
  meUnavailableRef.current = meUnavailable;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const invalidateDataQueries = useCallback(() => {
    void queryClient.invalidateQueries({
      predicate: (query) => {
        const key = withoutCountry(query.queryKey)[0];
        return typeof key === 'string' && DATA_QUERY_KEYS.has(key);
      },
    });
  }, [queryClient]);

  const invalidateAiQueries = useCallback(() => {
    void queryClient.invalidateQueries({ predicate: (query) => withoutCountry(query.queryKey)[0] === 'chat' });
  }, [queryClient]);

  const runDataProbe = useCallback(
    async ({ ignoreCooldown, invalidateIfHealthy }: ProbeOptions) => {
      if (!enabled) return;
      if (dataInFlightRef.current) return;
      const now = Date.now();
      if (!ignoreCooldown && now - lastDataCheckRef.current < RECHECK_COOLDOWN_MS) return;
      lastDataCheckRef.current = now;
      dataInFlightRef.current = true;
      if (mountedRef.current) setCheckingData(true);
      try {
        const alreadyDown = dataHealthRef.current === 'unreachable';
        const ok = await confirmServiceHealth(dataHealthUrl, fetchFn, alreadyDown, confirmDelayMs);
        if (!mountedRef.current) return;
        const wasUnavailable = dataHealthRef.current === 'unreachable' || meUnavailableRef.current;
        const next: ServiceHealth = ok ? 'reachable' : 'unreachable';
        dataHealthRef.current = next;
        setDataHealth(next);
        if (ok && (wasUnavailable || invalidateIfHealthy)) {
          invalidateDataQueries();
        }
      } finally {
        dataInFlightRef.current = false;
        if (mountedRef.current) setCheckingData(false);
      }
    },
    [enabled, dataHealthUrl, fetchFn, confirmDelayMs, invalidateDataQueries],
  );

  const runAiProbe = useCallback(
    async ({ ignoreCooldown, invalidateIfHealthy }: ProbeOptions) => {
      if (!enabled) return;
      if (aiInFlightRef.current) return;
      const now = Date.now();
      if (!ignoreCooldown && now - lastAiCheckRef.current < RECHECK_COOLDOWN_MS) return;
      lastAiCheckRef.current = now;
      aiInFlightRef.current = true;
      if (mountedRef.current) setCheckingAi(true);
      try {
        const alreadyDown = aiHealthRef.current === 'unreachable';
        const ok = await confirmServiceHealth(aiHealthUrl, fetchFn, alreadyDown, confirmDelayMs);
        if (!mountedRef.current) return;
        const wasUnavailable = aiHealthRef.current === 'unreachable';
        const next: ServiceHealth = ok ? 'reachable' : 'unreachable';
        aiHealthRef.current = next;
        setAiHealth(next);
        if (ok && (wasUnavailable || invalidateIfHealthy)) {
          invalidateAiQueries();
        }
      } finally {
        aiInFlightRef.current = false;
        if (mountedRef.current) setCheckingAi(false);
      }
    },
    [enabled, aiHealthUrl, fetchFn, confirmDelayMs, invalidateAiQueries],
  );

  const recheckData = useCallback(() => {
    void runDataProbe({ ignoreCooldown: false, invalidateIfHealthy: false });
  }, [runDataProbe]);

  const recheckAi = useCallback(() => {
    void runAiProbe({ ignoreCooldown: false, invalidateIfHealthy: false });
  }, [runAiProbe]);

  const retry = useCallback(() => {
    void runDataProbe({ ignoreCooldown: true, invalidateIfHealthy: true });
    void runAiProbe({ ignoreCooldown: true, invalidateIfHealthy: true });
  }, [runDataProbe, runAiProbe]);

  // Initial independent probes on mount (or when re-enabled).
  useEffect(() => {
    if (!enabled) {
      setDataHealth('reachable');
      setAiHealth('reachable');
      setMeUnavailable(false);
      return;
    }
    void runDataProbe({ ignoreCooldown: true, invalidateIfHealthy: false });
    void runAiProbe({ ignoreCooldown: true, invalidateIfHealthy: false });
  }, [enabled, runDataProbe, runAiProbe]);

  const effectiveData: ServiceHealth = dataHealth === 'unreachable' || meUnavailable ? 'unreachable' : dataHealth;

  // Independent automatic polling for Data.
  useEffect(() => {
    if (!enabled || effectiveData === 'checking') return;
    const delay = effectiveData === 'unreachable' ? pollOfflineMs : pollOnlineMs;
    const id = setInterval(() => void runDataProbe({ ignoreCooldown: true, invalidateIfHealthy: false }), delay);
    return () => clearInterval(id);
  }, [enabled, effectiveData, pollOfflineMs, pollOnlineMs, runDataProbe]);

  // Independent automatic polling for AI.
  useEffect(() => {
    if (!enabled || aiHealth === 'checking') return;
    const delay = aiHealth === 'unreachable' ? pollOfflineMs : pollOnlineMs;
    const id = setInterval(() => void runAiProbe({ ignoreCooldown: true, invalidateIfHealthy: false }), delay);
    return () => clearInterval(id);
  }, [enabled, aiHealth, pollOfflineMs, pollOnlineMs, runAiProbe]);

  // Re-probe promptly when the user returns to the tab or network reconnects.
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => {
      void runDataProbe({ ignoreCooldown: false, invalidateIfHealthy: false });
      void runAiProbe({ ignoreCooldown: false, invalidateIfHealthy: false });
    };
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [enabled, runDataProbe, runAiProbe]);

  // Passively mirror `/api/me` non-401 failures and outage errors from queries without issuing extra requests.
  useEffect(() => {
    const syncMe = () => {
      const meState = queryClient.getQueryState(['me']);
      const error = meState?.error;
      const unavailable = error != null && !(error instanceof AuthError);
      setMeUnavailable((prev) => (prev === unavailable ? prev : unavailable));
    };
    syncMe();
    const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
      if (event.type !== 'updated') return;
      const key = event.query.queryKey as readonly unknown[];
      const rootKey = withoutCountry(key)[0];
      if (rootKey === 'me') syncMe();
      if (!enabled) return;
      if (event.action.type === 'error' && isOutageError(event.action.error)) {
        if (rootKey === 'chat') void runAiProbe({ ignoreCooldown: false, invalidateIfHealthy: false });
        else if (typeof rootKey === 'string' && DATA_QUERY_KEYS.has(rootKey)) {
          void runDataProbe({ ignoreCooldown: false, invalidateIfHealthy: false });
        }
      }
    });
    return unsubscribe;
  }, [enabled, queryClient, runAiProbe, runDataProbe]);

  const value = useMemo<ServiceStatusValue>(
    () => ({
      data: effectiveData,
      ai: aiHealth,
      dataUnavailable: effectiveData === 'unreachable',
      aiUnavailable: aiHealth === 'unreachable',
      checking: checkingData || checkingAi,
      retry,
      recheckData,
      recheckAi,
    }),
    [effectiveData, aiHealth, checkingData, checkingAi, retry, recheckData, recheckAi],
  );

  return <ServiceStatusContext.Provider value={value}>{children}</ServiceStatusContext.Provider>;
}

export function useServiceStatus(): ServiceStatusValue {
  return useContext(ServiceStatusContext);
}
