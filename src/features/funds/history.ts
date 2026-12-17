// How long a fund's NAV history is, in the words a person uses. Dates are IST calendar dates written `yyyy-mm-dd`: every
// step is integer arithmetic on that text, never a local `Date`.

const DAY_MS = 86_400_000;

function dayNumber(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / DAY_MS;
}

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;

/** `3 years 4 months`, `1 year`, `11 months`, or `12 days` under a month: whole calendar months from `start` to `end`. */
export function historyLength(start: string, end: string): string {
  const [y1, m1, d1] = start.split('-').map(Number);
  const [y2, m2, d2] = end.split('-').map(Number);
  const months = Math.max(0, (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0));
  if (months < 1) return plural(Math.max(0, dayNumber(end) - dayNumber(start)), 'day');
  const years = Math.floor(months / 12);
  const rest = months % 12;
  return [years > 0 ? plural(years, 'year') : null, rest > 0 ? plural(rest, 'month') : null].filter(Boolean).join(' ');
}
