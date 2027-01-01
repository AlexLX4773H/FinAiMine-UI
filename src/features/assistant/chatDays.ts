import type { ChatSession } from '../../data/contract';
import { DAY_MS } from '../../lib/isoDate';
import { DAY_EARLIER, DAY_TODAY, DAY_YESTERDAY } from './copy';

const IST_TIME_ZONE = 'Asia/Kolkata';

export type DayGroup = typeof DAY_TODAY | typeof DAY_YESTERDAY | typeof DAY_EARLIER;

const dateFormatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let fmt = dateFormatters.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    dateFormatters.set(timeZone, fmt);
  }
  return fmt;
}

function datePartsInZone(ms: number, timeZone: string): { year: number; month: number; day: number } {
  const parts = formatterFor(timeZone).formatToParts(new Date(ms));
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value ?? '0');
  return { year: get('year'), month: get('month'), day: get('day') };
}

/** The calendar day an instant falls on in `timeZone` (`YYYY-MM-DD`), using `Intl` so DST is handled accurately. */
export function dayKeyInZone(ms: number, timeZone: string): string {
  const { year, month, day } = datePartsInZone(ms, timeZone);
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** The calendar day an instant falls on in Asia/Kolkata (`YYYY-MM-DD`), whatever the machine's own zone. */
export function istDayKey(ms: number): string {
  return dayKeyInZone(ms, IST_TIME_ZONE);
}

function dayNumberInZone(ms: number, timeZone: string): number {
  const { year, month, day } = datePartsInZone(ms, timeZone);
  return Math.floor(Date.UTC(year, month - 1, day) / DAY_MS);
}

/** Today, Yesterday or Earlier for a session's `updated_at`, judged by calendar days in `timeZone` (defaults to Asia/Kolkata). */
export function dayGroup(updatedAt: string, nowMs: number, timeZone = IST_TIME_ZONE): DayGroup {
  const updated = Date.parse(updatedAt);
  if (Number.isNaN(updated)) return DAY_EARLIER;
  const age = dayNumberInZone(nowMs, timeZone) - dayNumberInZone(updated, timeZone);
  if (age <= 0) return DAY_TODAY;
  if (age === 1) return DAY_YESTERDAY;
  return DAY_EARLIER;
}

export interface ChatDaySection {
  group: DayGroup;
  sessions: ChatSession[];
}

/** Sections in reading order. The sessions keep the order they came in (the server sends newest first); empty groups are left out. */
export function groupByDay(sessions: ChatSession[], nowMs: number, timeZone = IST_TIME_ZONE): ChatDaySection[] {
  const buckets = new Map<DayGroup, ChatSession[]>([
    [DAY_TODAY, []],
    [DAY_YESTERDAY, []],
    [DAY_EARLIER, []],
  ]);
  for (const session of sessions) buckets.get(dayGroup(session.updated_at, nowMs, timeZone))?.push(session);
  return [...buckets].filter(([, rows]) => rows.length > 0).map(([group, rows]) => ({ group, sessions: rows }));
}
