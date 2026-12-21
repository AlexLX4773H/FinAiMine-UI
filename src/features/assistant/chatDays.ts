import type { ChatSession } from '../../data/contract';
import { DAY_EARLIER, DAY_TODAY, DAY_YESTERDAY } from './copy';

const IST_OFFSET_MS = 330 * 60_000;
const DAY_MS = 86_400_000;

export type DayGroup = typeof DAY_TODAY | typeof DAY_YESTERDAY | typeof DAY_EARLIER;

/** The calendar day an instant falls on in Asia/Kolkata (`YYYY-MM-DD`), whatever the machine's own zone. */
export function istDayKey(ms: number): string {
  return new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function istDayNumber(ms: number): number {
  return Math.floor((ms + IST_OFFSET_MS) / DAY_MS);
}

/** Today, Yesterday or Earlier for a session's `updated_at`, judged by Mumbai days on both sides. */
export function dayGroup(updatedAt: string, nowMs: number): DayGroup {
  const updated = Date.parse(updatedAt);
  if (Number.isNaN(updated)) return DAY_EARLIER;
  const age = istDayNumber(nowMs) - istDayNumber(updated);
  if (age <= 0) return DAY_TODAY;
  if (age === 1) return DAY_YESTERDAY;
  return DAY_EARLIER;
}

export interface ChatDaySection {
  group: DayGroup;
  sessions: ChatSession[];
}

/** Sections in reading order. The sessions keep the order they came in (the server sends newest first); empty groups are left out. */
export function groupByDay(sessions: ChatSession[], nowMs: number): ChatDaySection[] {
  const buckets = new Map<DayGroup, ChatSession[]>([
    [DAY_TODAY, []],
    [DAY_YESTERDAY, []],
    [DAY_EARLIER, []],
  ]);
  for (const session of sessions) buckets.get(dayGroup(session.updated_at, nowMs))?.push(session);
  return [...buckets].filter(([, rows]) => rows.length > 0).map(([group, rows]) => ({ group, sessions: rows }));
}
