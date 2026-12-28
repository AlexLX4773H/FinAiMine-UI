// The chart runs in UTC, so a `yyyy-mm-dd` date and a bar's timestamp convert without ever sliding to a neighbouring day.

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `yyyy-mm-dd` to a UTC midnight: the chart runs in UTC, so a date can never slide to its neighbour. */
export function toTimestamp(date: string): number {
  const m = ISO_DATE.exec(date);
  if (!m) throw new Error(`Not a yyyy-mm-dd date: ${date}`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** Timestamp in ms for a bar: UTC epoch ms for intraday bars (`t` in seconds), UTC midnight for daily+ bars. */
export function barTimestamp(bar: { date: string; t?: number }): number {
  return bar.t !== undefined ? bar.t * 1000 : toTimestamp(bar.date);
}

/** Key lookup timestamp: accepts either a `yyyy-mm-dd` date or a stringified epoch seconds key. */
export function keyToTimestamp(key: string): number {
  return /^\d+$/.test(key) ? Number(key) * 1000 : toTimestamp(key);
}

export function toIso(timestamp: number): string {
  return new Date(timestamp).toISOString().slice(0, 10);
}
