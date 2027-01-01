import { COUNTRIES } from '../../app/country/country';
import type { IntradayBar, IntradaySessions, StockIntraday } from '../../data/contract';
import { weekdayDate } from '../../lib/format';
import type { RangeKey } from '../../lib/prefs/schema';
import type { Bar } from './bars';

export const MIN_POLL_MS = 30_000;
export const ERROR_RETRY_MS = 60_000;
export const INTRADAY_NO_DATA_REASON = 'No intraday prices yet';
export const INTRADAY_OLD_SERVER_REASON = "Intraday prices aren't available on this server";
export const NO_INTRADAY_INDICATOR_REASON = 'No intraday data — shown on daily views';
export const INTRADAY_DRAWINGS_REASON = 'Drawings are saved on daily dates';
export const INTRADAY_COMPARE_REASON = "Compare isn't available on intraday views";
export const INTRADAY_INTERVAL_REASON = "Bar size doesn't apply to intraday views";

/** Indicators that have no intraday data source and are hidden on intraday ranges. */
export const NO_INTRADAY_KINDS: ReadonlySet<string> = new Set([
  'delivery_pct',
  'delivery_spikes',
  'news_sentiment',
  'piotroski',
  'magic_formula',
]);

export function sessionsForRange(range: RangeKey): IntradaySessions | null {
  if (range === '1D') return 1;
  if (range === '2D') return 2;
  if (range === '1W') return 5;
  return null;
}

const DEFAULT_TIME_ZONE = 'Asia/Kolkata';

interface ZoneFormatters {
  date: Intl.DateTimeFormat;
  time: Intl.DateTimeFormat;
  shortDate: Intl.DateTimeFormat;
  weekday: Intl.DateTimeFormat;
}

const formattersByZone = new Map<string, ZoneFormatters>();

function zoneFormatters(timeZone: string): ZoneFormatters {
  let f = formattersByZone.get(timeZone);
  if (!f) {
    f = {
      date: new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }),
      time: new Intl.DateTimeFormat('en-IN', {
        timeZone,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }),
      shortDate: new Intl.DateTimeFormat('en-IN', {
        timeZone,
        day: 'numeric',
        month: 'short',
      }),
      weekday: new Intl.DateTimeFormat('en-IN', {
        timeZone,
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      }),
    };
    formattersByZone.set(timeZone, f);
  }
  return f;
}

export function istDateFromEpochMs(ms: number, timeZone = DEFAULT_TIME_ZONE): string {
  return zoneFormatters(timeZone).date.format(new Date(ms));
}

export function formatIstTimeFromMs(ms: number, timeZone = DEFAULT_TIME_ZONE): string {
  return zoneFormatters(timeZone).time.format(new Date(ms));
}

/** Zones whose clock is named after the time. India's is not: it is the reader's own. */
const CLOCK_NAMES: Readonly<Record<string, string>> = { [COUNTRIES.us.timeZone]: COUNTRIES.us.timeLabel };

/** A time to read in a sentence or a label: `10:30`, or `10:30 ET` in New York. The axis uses the bare time. */
export function formatClock(ms: number, timeZone = DEFAULT_TIME_ZONE): string {
  const name = CLOCK_NAMES[timeZone];
  const time = formatIstTimeFromMs(ms, timeZone);
  return name === undefined ? time : `${time} ${name}`;
}

export function formatIstShortDateFromMs(ms: number, timeZone = DEFAULT_TIME_ZONE): string {
  return zoneFormatters(timeZone).shortDate.format(new Date(ms));
}

export function formatIstDateTimeFromMs(ms: number, timeZone = DEFAULT_TIME_ZONE): string {
  const f = zoneFormatters(timeZone);
  return `${f.weekday.format(new Date(ms))}, ${formatClock(ms, timeZone)}`;
}

export function formatIstClockIso(iso: string | null | undefined, timeZone = DEFAULT_TIME_ZONE): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return formatClock(ms, timeZone);
}

function present(values: Array<number | null>): number[] {
  return values.filter((v): v is number => v !== null && Number.isFinite(v));
}

function mergeIntradayGroup(group: readonly IntradayBar[], date: string): Bar {
  const opens = present(group.map((b) => b.open));
  const highs = present(group.map((b) => b.high));
  const lows = present(group.map((b) => b.low));
  const closes = present(group.map((b) => b.close));
  const vols = present(group.map((b) => b.volume));
  return {
    date,
    t: group[0].t,
    open: opens.length === 0 ? null : opens[0],
    high: highs.length === 0 ? null : Math.max(...highs),
    low: lows.length === 0 ? null : Math.min(...lows),
    close: closes.length === 0 ? null : closes[closes.length - 1],
    volume: vols.length === 0 ? null : vols.reduce((sum, v) => sum + v, 0),
    delivery_pct: null,
    delivery_spike: false,
    avg_sentiment: null,
    news_count: null,
  };
}

/**
 * Converts intraday API bars into chart `Bar` objects with session `date` in `timeZone` (defaults to IST) and UTC epoch-seconds `t`.
 * When `mergeTo15Min` is true (used for 1W = 5 sessions), merges 5-minute bars into 15-minute buckets
 * without ever crossing a session boundary in `timeZone`.
 */
export function intradayToBars(bars: readonly IntradayBar[], mergeTo15Min: boolean, timeZone = DEFAULT_TIME_ZONE): Bar[] {
  if (bars.length === 0) return [];
  const sorted = [...bars].sort((a, b) => a.t - b.t);
  if (!mergeTo15Min) {
    return sorted.map((b) => ({
      date: istDateFromEpochMs(b.t * 1000, timeZone),
      t: b.t,
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      volume: b.volume,
      delivery_pct: null,
      delivery_spike: false,
      avg_sentiment: null,
      news_count: null,
    }));
  }
  const out: Bar[] = [];
  let group: IntradayBar[] = [];
  let groupKey = '';
  let groupDate = '';
  for (const b of sorted) {
    const date = istDateFromEpochMs(b.t * 1000, timeZone);
    const bucket = Math.floor(b.t / 900) * 900;
    const key = `${date}:${bucket}`;
    if (group.length > 0 && key !== groupKey) {
      out.push(mergeIntradayGroup(group, groupDate));
      group = [];
    }
    groupKey = key;
    groupDate = date;
    group.push(b);
  }
  if (group.length > 0) out.push(mergeIntradayGroup(group, groupDate));
  return out;
}

/** Server-scheduled poll delay in ms, clamped to >= 30s (60s on error). `null` means do not poll. */
export function nextPollDelayMs(
  data: StockIntraday | undefined,
  isError: boolean,
  nowMs: number,
): number | null {
  if (isError) return ERROR_RETRY_MS;
  if (!data || !data.next_refresh_at) return null;
  const target = Date.parse(data.next_refresh_at);
  if (!Number.isFinite(target)) return null;
  return Math.max(MIN_POLL_MS, target - nowMs);
}

/** Plain-wording status line shown near the chart legend on intraday views. */
export function formatIntradayStatus(
  data: StockIntraday | undefined,
  options: { isError?: boolean; retryAtMs?: number | null; timeZone?: string } = {},
): string | null {
  const timeZone = options.timeZone ?? DEFAULT_TIME_ZONE;
  if (options.isError) {
    const retry = options.retryAtMs ? formatClock(options.retryAtMs, timeZone) : null;
    return retry ? `Couldn't refresh prices, trying again at ${retry}` : "Couldn't refresh prices";
  }
  if (!data) return null;
  if (data.status === 'none') return INTRADAY_NO_DATA_REASON;
  if (data.status === 'delayed') {
    const next = formatIstClockIso(data.next_refresh_at, timeZone);
    return next ? `Prices are delayed, trying again at ${next}` : 'Prices are delayed';
  }
  if (data.status === 'final' || data.market === 'closed') {
    const lastSession = data.sessions[data.sessions.length - 1];
    return lastSession ? `Market closed · ${weekdayDate(lastSession)}` : 'Market closed';
  }
  const updated = formatIstClockIso(data.updated_at, timeZone);
  const updatedMs = data.updated_at ? Date.parse(data.updated_at) : Number.NaN;
  const nextMs = data.next_refresh_at ? Date.parse(data.next_refresh_at) : Number.NaN;
  const diffMin = Number.isFinite(updatedMs) && Number.isFinite(nextMs) ? Math.round((nextMs - updatedMs) / 60_000) : null;
  if (updated && diffMin === 1) return `Updated ${updated}, refreshes every minute`;
  if (updated && diffMin !== null && diffMin > 1) return `Updated ${updated}, refreshes every ${diffMin} min`;
  if (updated) return `Updated ${updated}`;
  return 'Live intraday prices';
}
