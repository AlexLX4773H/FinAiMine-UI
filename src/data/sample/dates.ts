// The sample world is anchored here; it never reads the clock.
import { DAY_MS, toIso, toMs } from '../../lib/isoDate';

export const SAMPLE_AS_OF = '2026-12-09';

export const addDays = (iso: string, n: number) => toIso(toMs(iso) + n * DAY_MS);

/** The last `count` Mon-Fri sessions ending at the anchor, oldest first. */
export function sessionDates(count: number): string[] {
  const out: string[] = [];
  for (let ms = toMs(SAMPLE_AS_OF); out.length < count; ms -= DAY_MS) {
    const dow = new Date(ms).getUTCDay();
    if (dow !== 0 && dow !== 6) out.push(toIso(ms));
  }
  return out.reverse();
}
