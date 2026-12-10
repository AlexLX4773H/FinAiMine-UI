// UTC date arithmetic on YYYY-MM-DD strings. The sample world is anchored here; it never reads the clock.

export const SAMPLE_AS_OF = '2026-12-09';
const DAY_MS = 86_400_000;

export const toMs = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
export const toIso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (iso: string, n: number) => toIso(toMs(iso) + n * DAY_MS);

/** Calendar months, clamping the day to the target month's length (31 Mar minus 1 month is 28 Feb). */
export function addMonths(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  const year = Math.floor(total / 12);
  const month = total % 12;
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return toIso(Date.UTC(year, month, Math.min(d, daysInMonth)));
}

/** The last `count` Mon-Fri sessions ending at the anchor, oldest first. */
export function sessionDates(count: number): string[] {
  const out: string[] = [];
  for (let ms = toMs(SAMPLE_AS_OF); out.length < count; ms -= DAY_MS) {
    const dow = new Date(ms).getUTCDay();
    if (dow !== 0 && dow !== 6) out.push(toIso(ms));
  }
  return out.reverse();
}
