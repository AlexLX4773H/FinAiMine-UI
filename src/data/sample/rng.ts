// Seeded randomness and rounding helpers. Nothing here reads the clock.

import type { Rand } from './types';

/** Rounds to dp places and never returns -0. */
export function round(x: number, dp: number): number {
  const f = 10 ** dp;
  return Math.round(x * f) / f + 0;
}
export const r2 = (x: number) => round(x, 2);

export function mulberry32(seed: number): Rand {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One independent stream per label, so adding an entity never shifts another's numbers. */
export function rngFor(seed: number, label: string): Rand {
  let h = 0x811c9dc5;
  for (let i = 0; i < label.length; i++) h = Math.imul(h ^ label.charCodeAt(i), 0x01000193);
  return mulberry32((seed ^ h) >>> 0);
}

export function gaussian(rand: Rand): number {
  return Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
}

export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
export const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
export const sum = (v: number[]) => v.reduce((s, x) => s + x, 0);
export const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
export const pick = <T>(rand: Rand, list: readonly T[]): T => list[Math.floor(rand() * list.length)];

export function median(v: number[]): number | null {
  if (v.length === 0) return null;
  const s = [...v].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return r2(s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2);
}

/** A random walk of log returns, rescaled so the last value is `end`, rounded to dp. */
export function walk(logReturns: number[], end: number, dp: number): number[] {
  const path: number[] = [];
  let level = 0;
  for (const r of logReturns) {
    level += r;
    path.push(Math.exp(level));
  }
  const scale = end / path[path.length - 1];
  return path.map((p) => round(p * scale, dp));
}
