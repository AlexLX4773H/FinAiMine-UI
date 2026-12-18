import type { SeriesData } from './functions';
import type { BinaryOp, Node } from './parse';

type Series = (number | null)[];

/** A number, or null when it is not finite. Negative zero becomes 0. */
const finite = (x: number): number | null => (Number.isFinite(x) ? (x === 0 ? 0 : x) : null);

function binaryValue(op: BinaryOp, a: number, b: number): number | null {
  switch (op) {
    case '+':
      return finite(a + b);
    case '-':
      return finite(a - b);
    case '*':
      return finite(a * b);
    case '/':
      return b === 0 ? null : finite(a / b);
    case '^':
      return finite(Math.pow(a, b));
    case '>':
      return a > b ? 1 : 0;
    case '<':
      return a < b ? 1 : 0;
    case '>=':
      return a >= b ? 1 : 0;
    case '<=':
      return a <= b ? 1 : 0;
    case '==':
      return a === b ? 1 : 0;
    case '!=':
      return a !== b ? 1 : 0;
    default: {
      const unreachable: never = op;
      throw new Error(`Unhandled operator ${String(unreachable)}`);
    }
  }
}

function map1(x: Series, f: (a: number) => number | null): Series {
  return x.map((a) => (a === null ? null : f(a)));
}

function map2(x: Series, y: Series, f: (a: number, b: number) => number | null): Series {
  return x.map((a, i) => {
    const b = y[i];
    return a === null || b === null ? null : f(a, b);
  });
}

/**
 * Runs `f` at every bar whose last `n` values are all present, with the
 * index of the window's last bar. Other bars are null. Windows are summed
 * afresh each time rather than slid, so a gap never leaves rounding error
 * behind; 5,000 bars at n = 500 is a few million additions.
 */
function windowed(x: Series, n: number, f: (end: number) => number | null): Series {
  const out: Series = new Array<number | null>(x.length).fill(null);
  let run = 0;
  for (let i = 0; i < x.length; i++) {
    run = x[i] === null ? 0 : run + 1;
    if (run >= n) out[i] = f(i);
  }
  return out;
}

const sumOf = (x: Series, end: number, n: number): number => {
  let s = 0;
  for (let k = end - n + 1; k <= end; k++) s += x[k] as number;
  return s;
};

const sma = (x: Series, n: number) => windowed(x, n, (end) => finite(sumOf(x, end, n) / n));

const sum = (x: Series, n: number) => windowed(x, n, (end) => finite(sumOf(x, end, n)));

function stdev(x: Series, n: number): Series {
  if (n < 2) return x.map(() => null);
  return windowed(x, n, (end) => {
    const first = x[end - n + 1] as number;
    let flat = true;
    let total = 0;
    for (let k = end - n + 1; k <= end; k++) {
      const v = x[k] as number;
      if (v !== first) flat = false;
      total += v;
    }
    if (flat) return 0;
    // Corrected two-pass: the second sum removes the rounding left in the mean.
    const mean = total / n;
    let ss = 0;
    let drift = 0;
    for (let k = end - n + 1; k <= end; k++) {
      const d = (x[k] as number) - mean;
      ss += d * d;
      drift += d;
    }
    return finite(Math.sqrt(Math.max(0, (ss - (drift * drift) / n) / (n - 1))));
  });
}

function extreme(x: Series, n: number, pick: (a: number, b: number) => number): Series {
  return windowed(x, n, (end) => {
    let best = x[end] as number;
    for (let k = end - n + 1; k < end; k++) best = pick(best, x[k] as number);
    return best;
  });
}

/** Exponential average: seeded with the SMA of the first n values of each unbroken run. */
function ema(x: Series, n: number): Series {
  const alpha = 2 / (n + 1);
  const out: Series = new Array<number | null>(x.length).fill(null);
  let run = 0;
  let prev = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i];
    if (v === null) {
      run = 0;
      continue;
    }
    run++;
    if (run < n) continue;
    prev = run === n ? sumOf(x, i, n) / n : alpha * v + (1 - alpha) * prev;
    out[i] = finite(prev);
  }
  return out;
}

/**
 * RSI as the Data repo computes it (etl/transform_gold.py): gain and loss
 * from the bar-to-bar change, each smoothed with ewm(alpha=1/n,
 * adjust=False, min_periods=n), so the first change seeds the average. A
 * zero average loss gives null there, as the NaN does. A missing close
 * starts a fresh run, which is our own rule.
 */
function rsi(x: Series, n: number): Series {
  const alpha = 1 / n;
  const out: Series = new Array<number | null>(x.length).fill(null);
  let observed = 0;
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i < x.length; i++) {
    const now = x[i];
    const before = x[i - 1];
    if (now === null || before === null) {
      observed = 0;
      continue;
    }
    const delta = now - before;
    const gain = delta > 0 ? delta : 0;
    const loss = delta < 0 ? -delta : 0;
    if (observed === 0) {
      avgGain = gain;
      avgLoss = loss;
    } else {
      avgGain = alpha * gain + (1 - alpha) * avgGain;
      avgLoss = alpha * loss + (1 - alpha) * avgLoss;
    }
    observed++;
    if (observed >= n && avgLoss !== 0) {
      out[i] = finite(100 - 100 / (1 + avgGain / avgLoss));
    }
  }
  return out;
}

function shifted(x: Series, n: number, f: (now: number, then: number) => number | null): Series {
  return x.map((now, i) => {
    const then = i >= n ? x[i - n] : null;
    return now === null || then === null ? null : f(now, then);
  });
}

/** The value n bars ago. It depends only on that bar, so it still shows where today is missing. */
function lagged(x: Series, n: number): Series {
  return x.map((_, i) => (i >= n ? x[i - n] : null));
}

/** True range: the widest of high-low and the gaps from the previous close. */
function trueRange(data: SeriesData, length: number): Series {
  const at = (s: Series, i: number): number | null => s[i] ?? null;
  const out: Series = new Array<number | null>(length).fill(null);
  for (let i = 0; i < length; i++) {
    const high = at(data.high, i);
    const low = at(data.low, i);
    if (high === null || low === null) continue;
    if (i === 0) {
      out[i] = finite(high - low);
      continue;
    }
    const prevClose = at(data.close, i - 1);
    if (prevClose === null) continue;
    out[i] = finite(Math.max(high - low, Math.abs(high - prevClose), Math.abs(low - prevClose)));
  }
  return out;
}

/** The n of a window function, which the parser has already checked is a literal from 1 to 500. */
function lengthOf(node: Node): number {
  if (node.kind !== 'num') throw new Error('Length must be a literal.');
  return node.value;
}

function call(name: string, args: Node[], data: SeriesData, length: number): Series {
  const arg = (i: number) => evaluateNode(args[i], data, length);
  const n = (i: number) => lengthOf(args[i]);

  switch (name) {
    case 'sma':
      return sma(arg(0), n(1));
    case 'ema':
      return ema(arg(0), n(1));
    case 'rsi':
      return rsi(arg(0), n(1));
    case 'stdev':
      return stdev(arg(0), n(1));
    case 'highest':
      return extreme(arg(0), n(1), Math.max);
    case 'lowest':
      return extreme(arg(0), n(1), Math.min);
    case 'sum':
      return sum(arg(0), n(1));
    case 'change':
      return shifted(arg(0), n(1), (now, then) => finite(now - then));
    case 'pct_change':
      return shifted(arg(0), n(1), (now, then) => (then === 0 ? null : finite(((now - then) / then) * 100)));
    case 'ref':
      return lagged(arg(0), n(1));
    case 'atr':
      return sma(trueRange(data, length), n(0));
    case 'abs':
      return map1(arg(0), (a) => Math.abs(a));
    case 'min':
      return map2(arg(0), arg(1), (a, b) => Math.min(a, b));
    case 'max':
      return map2(arg(0), arg(1), (a, b) => Math.max(a, b));
    case 'log':
      return map1(arg(0), (a) => (a > 0 ? finite(Math.log(a)) : null));
    case 'sqrt':
      return map1(arg(0), (a) => (a >= 0 ? finite(Math.sqrt(a)) : null));
    case 'if': {
      const cond = arg(0);
      const a = arg(1);
      const b = arg(2);
      return cond.map((c, i) => (c === null ? null : c !== 0 ? a[i] : b[i]));
    }
    default:
      // The parser only builds calls to functions in the table.
      throw new Error(`Unknown function ${name}`);
  }
}

function evaluateNode(node: Node, data: SeriesData, length: number): Series {
  switch (node.kind) {
    case 'num':
      return new Array<number | null>(length).fill(node.value);
    case 'series': {
      const source = data[node.name];
      return Array.from({ length }, (_, i) => {
        const v = source[i];
        return typeof v === 'number' ? finite(v) : null;
      });
    }
    case 'neg':
      return map1(evaluateNode(node.arg, data, length), (a) => finite(-a));
    case 'binary': {
      const left = evaluateNode(node.left, data, length);
      const right = evaluateNode(node.right, data, length);
      return map2(left, right, (a, b) => binaryValue(node.op, a, b));
    }
    case 'call':
      return call(node.name, node.args, data, length);
    default: {
      const unreachable: never = node;
      throw new Error(`Unhandled node ${JSON.stringify(unreachable)}`);
    }
  }
}

/**
 * Evaluates a parsed formula over the data, one value per bar of `close`.
 * Pure: it reads `data` and returns a new array. Missing values, divisions
 * by zero and results that are not finite numbers come out as null.
 */
export function evaluate(node: Node, data: SeriesData): Series {
  // Every value leaves through finite(), whichever function produced it.
  return evaluateNode(node, data, data.close.length).map((v) => (v === null ? null : finite(v)));
}
