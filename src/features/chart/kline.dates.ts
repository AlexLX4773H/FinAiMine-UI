// The chart runs in UTC, so a `yyyy-mm-dd` date and a bar's timestamp convert without ever sliding to a neighbouring day.

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `yyyy-mm-dd` to a UTC midnight: the chart runs in UTC, so a date can never slide to its neighbour. */
export function toTimestamp(date: string): number {
  const m = ISO_DATE.exec(date);
  if (!m) throw new Error(`Not a yyyy-mm-dd date: ${date}`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export function toIso(timestamp: number): string {
  return new Date(timestamp).toISOString().slice(0, 10);
}
