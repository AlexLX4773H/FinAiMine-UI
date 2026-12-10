// Technical indicators over a close series.

import { mean, r2, sum } from './rng';

export function ema(v: number[], n: number): number[] {
  const alpha = 2 / (n + 1);
  const out = [v[0]];
  for (let i = 1; i < v.length; i++) out.push(alpha * v[i] + (1 - alpha) * out[i - 1]);
  return out;
}

export function rsi14(v: number[]): number | null {
  if (v.length < 15) return null;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= 14; i++) {
    const d = v[i] - v[i - 1];
    if (d > 0) gain += d;
    else loss -= d;
  }
  gain /= 14;
  loss /= 14;
  for (let i = 15; i < v.length; i++) {
    const d = v[i] - v[i - 1];
    gain = (gain * 13 + Math.max(d, 0)) / 14;
    loss = (loss * 13 + Math.max(-d, 0)) / 14;
  }
  return r2(loss === 0 ? 100 : 100 - 100 / (1 + gain / loss));
}

export function atr14(high: number[], low: number[], close: number[]): number | null {
  if (close.length < 15) return null;
  const tr = (i: number) =>
    Math.max(high[i] - low[i], Math.abs(high[i] - close[i - 1]), Math.abs(low[i] - close[i - 1]));
  let atr = 0;
  for (let i = 1; i <= 14; i++) atr += tr(i) / 14;
  for (let i = 15; i < close.length; i++) atr = (atr * 13 + tr(i)) / 14;
  return r2(atr);
}

/** Annualised standard deviation of the last 20 daily returns, in percent. */
export function volatility20(close: number[]): number | null {
  if (close.length < 21) return null;
  const rets: number[] = [];
  for (let i = close.length - 20; i < close.length; i++) rets.push(close[i] / close[i - 1] - 1);
  const m = mean(rets);
  const variance = sum(rets.map((x) => (x - m) ** 2)) / 19;
  return r2(Math.sqrt(variance) * Math.sqrt(252) * 100);
}

export const sma = (v: number[], n: number) => (v.length >= n ? r2(mean(v.slice(-n))) : null);
