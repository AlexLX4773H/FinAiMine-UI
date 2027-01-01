// Date arithmetic on `yyyy-mm-dd` text. Every step is whole UTC days, so a date can never slide to its neighbour.

export const DAY_MS = 86_400_000;

/** Midnight UTC of a date. */
export function toMs(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function toIso(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Whole days since 1 January 1970. */
export function dayNumber(iso: string): number {
  return toMs(iso) / DAY_MS;
}

/** Calendar months from a date, clamping the day to the target month's length (31 Mar minus 1 month is 28 Feb). */
export function shiftMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const total = y * 12 + (m - 1) + months;
  const year = Math.floor(total / 12);
  const month = total % 12;
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return toIso(Date.UTC(year, month, Math.min(d, daysInMonth)));
}
