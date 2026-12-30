import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IntradayBar, StockIntraday } from '../../data/contract';
import { UnavailableError } from '../../data/errors';
import {
  formatIntradayStatus,
  formatIstDateTimeFromMs,
  formatIstTimeFromMs,
  intradayToBars,
  nextPollDelayMs,
  sessionsForRange,
} from './intraday';
import { useIntraday } from './useIntraday';

const source = vi.hoisted(() => ({ stockIntraday: vi.fn() }));
vi.mock('../../data/source', () => ({ dataSource: source, dataSourceFor: () => source, useDataSource: () => source }));

function makeWrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { wrapper, client };
}

function sampleResponse(over: Partial<StockIntraday> = {}): StockIntraday {
  return {
    symbol: 'RELIANCE',
    source: 'test',
    interval_min: 5,
    sessions: ['2026-12-09'],
    prev_close: 1000,
    bars: [
      { t: Date.parse('2026-12-09T03:45:00Z') / 1000, open: 1001, high: 1005, low: 1000, close: 1004, volume: 100 },
      { t: Date.parse('2026-12-09T03:50:00Z') / 1000, open: 1004, high: 1006, low: 1003, close: 1005, volume: 120 },
    ],
    market: 'open',
    status: 'live',
    updated_at: '2026-12-09T11:05:00+05:30',
    next_refresh_at: '2026-12-09T11:06:00+05:30',
    ...over,
  };
}

describe('intraday helpers', () => {
  it('maps only 1D, 2D and 1W to intraday session counts', () => {
    expect(sessionsForRange('1D')).toBe(1);
    expect(sessionsForRange('2D')).toBe(2);
    expect(sessionsForRange('1W')).toBe(5);
    expect(sessionsForRange('2W')).toBeNull();
    expect(sessionsForRange('1M')).toBeNull();
    expect(sessionsForRange('6M')).toBeNull();
    expect(sessionsForRange('All')).toBeNull();
  });

  it('formats IST times regardless of host timezone', () => {
    const ms = Date.parse('2026-12-09T05:35:00Z'); // 11:05 IST
    expect(formatIstTimeFromMs(ms)).toBe('11:05');
    expect(formatIstDateTimeFromMs(ms)).toContain('11:05');
    expect(formatIstDateTimeFromMs(ms)).toContain('9 Dec');
  });

  it('merges 5-minute bars into 15-minute bars without crossing IST session boundaries', () => {
    const t0 = Date.parse('2026-12-08T09:55:00Z') / 1000; // 15:25 IST
    const t1 = Date.parse('2026-12-09T03:45:00Z') / 1000; // 09:15 IST
    const t2 = Date.parse('2026-12-09T03:50:00Z') / 1000; // 09:20 IST
    const t3 = Date.parse('2026-12-09T03:55:00Z') / 1000; // 09:25 IST
    const raw: IntradayBar[] = [
      { t: t0, open: 99, high: 101, low: 98, close: 100, volume: 10 },
      { t: t1, open: 100, high: 103, low: 99, close: 102, volume: 20 },
      { t: t2, open: 102, high: 105, low: 101, close: 104, volume: null },
      { t: t3, open: 104, high: 104, low: 100, close: 101, volume: 30 },
    ];
    const merged = intradayToBars(raw, true);
    expect(merged).toHaveLength(2);
    expect(merged[0]).toMatchObject({ date: '2026-12-08', t: t0, open: 99, high: 101, low: 98, close: 100, volume: 10 });
    expect(merged[1]).toMatchObject({ date: '2026-12-09', t: t1, open: 100, high: 105, low: 99, close: 101, volume: 50 });
  });

  it('keeps missing volume null instead of zero when merging', () => {
    const t1 = Date.parse('2026-12-09T03:45:00Z') / 1000;
    const [bar] = intradayToBars([{ t: t1, open: 10, high: 11, low: 9, close: 10.5, volume: null }], true);
    expect(bar.volume).toBeNull();
  });

  it('clamps poll delays to >= 30s, 60s on error, and null when closed', () => {
    const now = Date.parse('2026-12-09T05:35:00Z');
    expect(nextPollDelayMs(sampleResponse({ next_refresh_at: '2026-12-09T05:35:10Z' }), false, now)).toBe(30_000);
    expect(nextPollDelayMs(sampleResponse({ next_refresh_at: '2026-12-09T05:36:30Z' }), false, now)).toBe(90_000);
    expect(nextPollDelayMs(sampleResponse({ next_refresh_at: null }), false, now)).toBeNull();
    expect(nextPollDelayMs(sampleResponse(), true, now)).toBe(60_000);
  });

  it('formats plain status lines for live, delayed, closed and none', () => {
    expect(formatIntradayStatus(sampleResponse())).toBe('Updated 11:05, refreshes every minute');
    expect(
      formatIntradayStatus(sampleResponse({ status: 'delayed', next_refresh_at: '2026-12-09T11:20:00+05:30' })),
    ).toBe('Prices are delayed, trying again at 11:20');
    expect(formatIntradayStatus(sampleResponse({ market: 'closed', status: 'final' }))).toBe('Market closed · Wed 9 Dec');
    expect(formatIntradayStatus(sampleResponse({ status: 'none', bars: [] }))).toBe('No intraday prices yet');
  });
});

describe('useIntraday polling', () => {
  afterEach(() => {
    vi.useRealTimers();
    source.stockIntraday.mockReset();
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  });

  it('never calls the endpoint when sessions is null (2W+)', () => {
    const { wrapper } = makeWrapper();
    renderHook(() => useIntraday('RELIANCE', null, true), { wrapper });
    expect(source.stockIntraday).not.toHaveBeenCalled();
  });

  it('polls on next_refresh_at, pauses when hidden, refetches on return only if overdue, and stops on unmount', async () => {
    vi.useFakeTimers();
    const start = Date.parse('2026-12-09T05:35:00Z');
    vi.setSystemTime(start);
    source.stockIntraday.mockResolvedValue(
      sampleResponse({ updated_at: '2026-12-09T05:35:00Z', next_refresh_at: '2026-12-09T05:36:00Z' }),
    );

    const { wrapper } = makeWrapper();
    const { result, unmount } = renderHook(() => useIntraday('RELIANCE', 1, true), { wrapper });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(source.stockIntraday).toHaveBeenCalledTimes(1);
    expect(result.current.data?.bars).toHaveLength(2);

    // Tab goes hidden past next_refresh_at -> no call while hidden.
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(90_000);
    });
    expect(source.stockIntraday).toHaveBeenCalledTimes(1);

    // Tab becomes visible after next_refresh_at passed -> refetches once.
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(source.stockIntraday).toHaveBeenCalledTimes(2);

    // Unmount stops timers.
    unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(120_000);
    });
    expect(source.stockIntraday).toHaveBeenCalledTimes(2);
  });

  it('does not poll when market is closed (next_refresh_at null)', async () => {
    vi.useFakeTimers();
    source.stockIntraday.mockResolvedValue(sampleResponse({ market: 'closed', status: 'final', next_refresh_at: null }));
    const { wrapper } = makeWrapper();
    renderHook(() => useIntraday('RELIANCE', 1, true), { wrapper });
    await act(async () => {
      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(300_000);
    });
    expect(source.stockIntraday).toHaveBeenCalledTimes(1);
  });

  it('does not refetch on return before next_refresh_at (40s) and refetches exactly once after (61s)', async () => {
    vi.useFakeTimers();
    const start = Date.parse('2026-12-09T05:35:00Z');
    vi.setSystemTime(start);
    source.stockIntraday.mockResolvedValue(
      sampleResponse({
        updated_at: '2026-12-09T05:35:00Z',
        next_refresh_at: new Date(start + 60_000).toISOString(),
      }),
    );

    const { wrapper } = makeWrapper();
    const { rerender, unmount } = renderHook(
      ({ sessions }: { sessions: 1 | null }) => useIntraday('RELIANCE', sessions, true),
      { wrapper, initialProps: { sessions: 1 as 1 | null } },
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(source.stockIntraday).toHaveBeenCalledTimes(1);

    // Leave 1D for 1Y (sessions = null), wait 40s, come back: still fresh, no request.
    rerender({ sessions: null });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(40_000);
    });
    rerender({ sessions: 1 });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(source.stockIntraday).toHaveBeenCalledTimes(1);

    // Leave again, advance past 60s total age (to 61s), come back: exactly one refetch.
    rerender({ sessions: null });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(21_000);
    });
    rerender({ sessions: 1 });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(source.stockIntraday).toHaveBeenCalledTimes(2);
    unmount();
  });

  it('backs off to 60s on error and flags older server on 404', async () => {
    vi.useFakeTimers();
    source.stockIntraday.mockRejectedValueOnce(new UnavailableError('down', 500)).mockResolvedValue(sampleResponse({ next_refresh_at: null }));
    const { wrapper } = makeWrapper();
    const { result, unmount } = renderHook(() => useIntraday('RELIANCE', 1, true), { wrapper });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(result.current.isError).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(59_000);
    });
    expect(source.stockIntraday).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    expect(source.stockIntraday).toHaveBeenCalledTimes(2);
    unmount();

    vi.useRealTimers();
    source.stockIntraday.mockReset().mockRejectedValue(new UnavailableError(undefined, 404));
    const oldHook = renderHook(() => useIntraday('RELIANCE', 2, true), { wrapper: makeWrapper().wrapper });
    await waitFor(() => expect(oldHook.result.current.olderServer).toBe(true));
  });
});
