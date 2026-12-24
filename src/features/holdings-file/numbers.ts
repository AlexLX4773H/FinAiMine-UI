import type { Cell } from './types';

/** Digits with no separators, or grouped the Indian (1,23,456) or the western (123,456) way. */
const FIGURE = /^(?:\d+|\d{1,3}(?:,\d{2})*,\d{3}|\d{1,3}(?:,\d{3})+)?(?:\.\d+)?$/;
const CURRENCY = /^(?:₹|rs\.?|inr)\s*|\s*(?:\/-|₹|inr)$/gi;

/** The figure in a cell, or null when it holds none. Nothing is guessed: "1.234,56" and "12 May" are not figures. */
export function readNumber(cell: Cell | undefined): number | null {
  if (cell == null) return null;
  if (typeof cell === 'number') return Number.isFinite(cell) ? cell : null;
  let text = cell.replace(/\u00a0/g, ' ').trim();
  const bracketed = /^\((.*)\)$/.exec(text);
  if (bracketed) text = bracketed[1].trim();
  const signed = /^([+\-\u2212])\s*(.*)$/.exec(text.replace(CURRENCY, ''));
  const body = (signed ? signed[2] : text).replace(CURRENCY, '').trim();
  if (!/\d/.test(body) || !FIGURE.test(body)) return null;
  const value = Number(body.replace(/,/g, ''));
  if (!Number.isFinite(value)) return null;
  return bracketed || (signed && signed[1] !== '+') ? -value : value;
}

/** Money to the paisa, so 0.1 + 0.2 style tails never reach the screen. */
export function paise(value: number): number {
  return Math.round(value * 100) / 100;
}
