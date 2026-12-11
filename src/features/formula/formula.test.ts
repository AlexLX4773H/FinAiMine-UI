import { describe, expect, it } from 'vitest';
import { compile } from './compile';
import { evaluate } from './evaluate';
import { FormulaError } from './errors';
import { FUNCTIONS, type SeriesData } from './functions';
import { parse } from './parse';
import { tokenize } from './tokenize';

type Series = (number | null)[];

/** Series data of the same length as `close`; anything not given is all missing. */
function mk(close: Series, rest: Partial<SeriesData> = {}): SeriesData {
  const blank = close.map(() => null);
  return {
    open: blank,
    high: blank,
    low: blank,
    volume: blank,
    delivery_pct: blank,
    nifty: blank,
    ...rest,
    close,
  };
}

function run(src: string, data: SeriesData): Series {
  const c = compile(src);
  if (!c.ok) throw c.error;
  return c.run(data);
}

function runClose(src: string, close: Series): Series {
  return run(src, mk(close));
}

function errorOf(src: string): FormulaError {
  const c = compile(src);
  if (c.ok) throw new Error(`expected "${src}" not to compile`);
  return c.error;
}

function expectClose(actual: Series, expected: Series, tolerance = 1e-9) {
  expect(actual).toHaveLength(expected.length);
  expected.forEach((want, i) => {
    const got = actual[i];
    if (want === null) {
      expect(got, `index ${i}`).toBeNull();
    } else {
      expect(got, `index ${i}`).not.toBeNull();
      expect(Math.abs((got as number) - want), `index ${i}: ${got} vs ${want}`).toBeLessThanOrEqual(
        tolerance,
      );
    }
  });
}

/*
 * RSI reference values. Computed once with the Data repo's pandas code
 * (etl/transform_gold.py): delta = close.diff(); gain/loss from clip;
 * ewm(alpha=1/n, min_periods=n, adjust=False).mean(); rs = gain / loss.replace(0, nan);
 * rsi = 100 - 100 / (1 + rs). A NaN there is null here.
 */
const RSI_CLOSE: number[] = [
  44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.1, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28,
  46.28, 46.0, 46.03, 46.41, 46.22, 45.64, 46.21, 46.25, 45.71, 46.45, 45.78, 45.35, 44.03, 44.18,
  44.22, 44.57, 43.42, 42.66, 43.13, 43.5, 44.0, 43.2, 42.9, 43.6, 44.1, 44.4,
];

const RSI_14: Series = [
  null, null, null, null, null, null, null, null, null, null, null, null, null, null,
  50.65741494172488, 47.27257546425987, 47.67598302933869, 52.62071759400931, 50.07272690551099,
  43.19652040095396, 50.40461501951188, 50.875713403310876, 44.70238357387216, 53.10079412919516,
  46.25152113440949, 42.46570005909393, 33.42182778656333, 35.1129544752815, 35.582847732026224,
  39.697820434748216, 32.378968990581754, 28.623230444223623, 33.7417158538681, 37.53907391726347,
  42.34759737942026, 37.38806252514313, 35.69959982764094, 42.2527657975518, 46.4508103418766,
  48.85334163055419,
];

const RSI_5: Series = [
  null, null, null, null, null,
  56.341125682169846, 62.74252547983771, 69.39132421069164, 76.32333991095028, 79.62011088218586,
  69.97780262373753, 72.99052319443693, 53.03342746685736, 69.60511889695995, 69.60511889695995,
  56.571160933694216, 57.633661820657885, 69.46279106086884, 59.142103465784515,
  37.743577112258805, 56.90020852890049, 58.03296973323179, 40.20257806753673, 60.82199492606592,
  43.74884635686937, 35.707691909352405, 20.939375028478736, 25.326338431144535,
  26.68243478333804, 38.83210994606317, 23.10600209224252, 17.313752864789492,
  30.735975358016972, 40.276083756482734, 51.54879668009377, 37.42215431819502,
  33.162199204107694, 49.822189470494806, 58.95655480443377, 63.887053598194576,
];

describe('window functions', () => {
  it('sma gives null for any window with a missing value or too few bars', () => {
    expect(runClose('sma(close,3)', [1, 2, 3, 4, null, 6, 7, 8])).toEqual([
      null, null, 2, 3, null, null, null, 7,
    ]);
  });

  it('ema seeds with the sma of the first n values', () => {
    expect(runClose('ema(close,3)', [1, 2, 3, 4, 5])).toEqual([null, null, 2, 3, 4]);
  });

  it('ema outputs null after a gap and re-seeds from the values after it', () => {
    // Our own rule, not pandas behaviour: the gap resets the average.
    expect(runClose('ema(close,3)', [1, 2, 3, 4, null, 6, 7, 8, 9])).toEqual([
      null, null, 2, 3, null, null, null, 7, 8,
    ]);
  });

  it('ema weights new values by 2/(n+1) after the seed', () => {
    expect(runClose('ema(close,2)', [1, 3, 5])).toEqual([null, 2, 4]);
  });

  it('ema with length 1 follows the input', () => {
    expect(runClose('ema(close,1)', [5, 7, null, 9])).toEqual([5, 7, null, 9]);
  });

  it('rsi(close,14) matches the Data repo pandas reference', () => {
    expectClose(runClose('rsi(close,14)', RSI_CLOSE), RSI_14);
  });

  it('rsi(close,5) matches the Data repo pandas reference', () => {
    expectClose(runClose('rsi(close,5)', RSI_CLOSE), RSI_5);
  });

  it('rsi is null while the average loss is zero, as in the Data repo', () => {
    const rising = Array.from({ length: 20 }, (_, i) => i + 1);
    expect(runClose('rsi(close,14)', rising)).toEqual(rising.map(() => null));
    const flat = Array.from({ length: 20 }, () => 5);
    expect(runClose('rsi(close,14)', flat)).toEqual(flat.map(() => null));
  });

  it('rsi is 0 when there are only losses', () => {
    expect(runClose('rsi(close,2)', [5, 4, 3, 2])).toEqual([null, null, 0, 0]);
  });

  it('rsi outputs null after a gap and re-seeds from the values after it', () => {
    // n=2, alpha=0.5. After the null, the first change needs two valid closes (4 -> 5).
    const out = runClose('rsi(close,2)', [1, 2, 1, 3, null, 4, 5, 4, 6]);
    expectClose(out, [null, null, 50, 100 - 100 / 6, null, null, null, 50, 100 - 100 / 6]);
  });

  it('stdev is the sample deviation (n-1)', () => {
    const out = runClose('stdev(close,8)', [2, 4, 4, 4, 5, 5, 7, 9]);
    expectClose(out, [null, null, null, null, null, null, null, Math.sqrt(32 / 7)]);
  });

  it('stdev is exactly 0 on a flat series, even with a large price', () => {
    const flat = Array.from({ length: 30 }, () => 123456789.123);
    expect(runClose('stdev(close,20)', flat).slice(19)).toEqual(Array.from({ length: 11 }, () => 0));
  });

  it('stdev stays accurate for a large price with tiny variance', () => {
    const out = runClose('stdev(close,3)', [1e9 + 1, 1e9 + 2, 1e9 + 3]);
    expectClose(out, [null, null, 1], 1e-6);
  });

  it('sma over a long series with a gap matches a direct calculation', () => {
    const close: Series = Array.from({ length: 5000 }, (_, i) => 100 + ((i * 37) % 101) / 7);
    close[2500] = null;
    const out = runClose('sma(close,200)', close);
    for (const i of [199, 2499, 2500, 2699, 2700, 4999]) {
      const window = close.slice(i - 199, i + 1);
      const want = window.includes(null) ? null : (window as number[]).reduce((a, b) => a + b, 0) / 200;
      if (want === null) expect(out[i], `index ${i}`).toBeNull();
      else expect(Math.abs((out[i] as number) - want), `index ${i}`).toBeLessThan(1e-9);
    }
  });

  it('stdev with a missing value in the window, or length 1, is null', () => {
    expect(runClose('stdev(close,2)', [1, 3, null, 5, 9])).toEqual([null, Math.SQRT2, null, null, Math.sqrt(8)]);
    expect(runClose('stdev(close,1)', [1, 2, 3])).toEqual([null, null, null]);
  });

  it('highest and lowest look at the last n bars', () => {
    const close = [3, 1, 4, 1, 5, null, 2, 6, 5];
    expect(runClose('highest(close,3)', close)).toEqual([null, null, 4, 4, 5, null, null, null, 6]);
    expect(runClose('lowest(close,3)', close)).toEqual([null, null, 1, 1, 1, null, null, null, 2]);
  });

  it('sum adds the last n bars', () => {
    expect(runClose('sum(close,2)', [1, 2, 3, null, 5, 6])).toEqual([null, 3, 5, null, null, 11]);
  });

  it('change looks back n bars', () => {
    expect(runClose('change(close,2)', [1, 3, 6, 10, null, 20])).toEqual([
      null, null, 5, 7, null, 10,
    ]);
  });

  it('pct_change is a percent of the value n bars ago, and null when that is 0', () => {
    expect(runClose('pct_change(close,1)', [2, 3, 0, 5, 10])).toEqual([null, 50, -100, null, 100]);
  });

  it('ref shifts by n bars', () => {
    expect(runClose('ref(close,1)', [1, 2, null, 4])).toEqual([null, 1, 2, null]);
    expect(runClose('ref(close,2)', [1, 2, 3, 4])).toEqual([null, null, 1, 2]);
  });

  it('atr averages the true range, which uses the previous close', () => {
    const data = mk([9, 11, 10, 14], {
      high: [10, 12, 11, 15],
      low: [8, 9, 9, 13],
    });
    // True range: 2, max(3,3,0)=3, max(2,0,2)=2, max(2,5,3)=5.
    expect(run('atr(2)', data)).toEqual([null, 2.5, 2.5, 3.5]);
  });

  it('atr is null where the previous close is missing', () => {
    const data = mk([9, null, 10, 14], {
      high: [10, 12, 11, 15],
      low: [8, 9, 9, 13],
    });
    expect(run('atr(2)', data)).toEqual([null, 2.5, null, null]);
  });

  it('accepts the largest length, 500, and a window longer than the data gives all null', () => {
    expect(runClose('sma(close,500)', [1, 2, 3])).toEqual([null, null, null]);
  });
});

describe('element-wise functions', () => {
  it('abs', () => {
    expect(runClose('abs(close)', [-3, 2, null, 0])).toEqual([3, 2, null, 0]);
  });

  it('min and max', () => {
    expect(runClose('min(close,2)', [1, 2, 3, null])).toEqual([1, 2, 2, null]);
    expect(runClose('max(close,2)', [1, 2, 3, null])).toEqual([2, 2, 3, null]);
  });

  it('log is the natural log, and null for zero or negative', () => {
    expectClose(runClose('log(close)', [1, Math.E, 0, -1, null]), [0, 1, null, null, null]);
  });

  it('sqrt is null for negatives', () => {
    expect(runClose('sqrt(close)', [4, -1, 0, null])).toEqual([2, null, 0, null]);
  });

  it('if picks a where the condition is not 0', () => {
    expect(runClose('if(close > 2, close, 0)', [1, 2, 3, 4])).toEqual([0, 0, 3, 4]);
  });

  it('if gives null for a missing condition, and for the picked branch when it is missing', () => {
    expect(runClose('if(close > 2, close, 0)', [1, null, 3])).toEqual([0, null, 3]);
    expect(runClose('if(close > 2, ref(close,1), 0)', [5, 6, 1])).toEqual([null, 5, 0]);
  });
});

describe('operators', () => {
  it('(close - sma(close,2)) / 2 works element-wise', () => {
    expect(runClose('(close - sma(close,2)) / 2', [2, 4, 8, null, 6])).toEqual([
      null, 0.5, 1, null, null,
    ]);
  });

  it('^ is right-associative', () => {
    expect(runClose('2^3^2', [0])).toEqual([512]);
  });

  it('unary minus binds looser than ^', () => {
    expect(runClose('-2^2', [0])).toEqual([-4]);
    expect(runClose('2^-1', [0])).toEqual([0.5]);
    expect(runClose('-close', [3, null])).toEqual([-3, null]);
    expect(runClose('3 - -close', [3])).toEqual([6]);
  });

  it('a unary minus can follow another operator', () => {
    expect(runClose('2*-3', [0])).toEqual([-6]);
    expect(runClose('2--3', [0])).toEqual([5]);
  });

  it('chained comparisons read left to right on the 1 or 0 results', () => {
    expect(runClose('1 < 2 < 3', [0])).toEqual([1]);
    expect(runClose('3 > 2 > 1', [0])).toEqual([0]);
  });

  it('never gives negative zero', () => {
    for (const src of ['-0', '-close', '0 * -1', 'abs(-close)', 'min(-close, 1)', 'if(1, -close, 1)']) {
      const [v] = runClose(src, [0]);
      expect(Object.is(v, 0), src).toBe(true);
    }
    expect(Object.is(runClose('close', [-0])[0], 0)).toBe(true);
  });

  it('input values that are not finite are missing', () => {
    expect(runClose('close', [Infinity, NaN, -Infinity, 1])).toEqual([null, null, null, 1]);
  });

  it('follows the usual precedence', () => {
    expect(runClose('1 + 2 * 3', [0])).toEqual([7]);
    expect(runClose('(1 + 2) * 3', [0])).toEqual([9]);
    expect(runClose('10 - 4 - 3', [0])).toEqual([3]);
    expect(runClose('8 / 4 / 2', [0])).toEqual([1]);
    expect(runClose('-2 * 3', [0])).toEqual([-6]);
    expect(runClose('1 + 2 > 2', [0])).toEqual([1]);
  });

  it('comparisons give 1 or 0 and null for missing input', () => {
    const close = [1, 2, 3, null];
    expect(runClose('close > 2', close)).toEqual([0, 0, 1, null]);
    expect(runClose('close < 2', close)).toEqual([1, 0, 0, null]);
    expect(runClose('close >= 2', close)).toEqual([0, 1, 1, null]);
    expect(runClose('close <= 2', close)).toEqual([1, 1, 0, null]);
    expect(runClose('close == 2', close)).toEqual([0, 1, 0, null]);
    expect(runClose('close != 2', close)).toEqual([1, 0, 1, null]);
  });

  it('division by zero is null, not 0 or Infinity', () => {
    expect(runClose('1/0', [1, 2])).toEqual([null, null]);
    expect(runClose('close / (close - 2)', [1, 2, 4])).toEqual([-1, null, 2]);
  });

  it('results that are not finite numbers are null', () => {
    expect(runClose('10 ^ 400', [1])).toEqual([null]);
    expect(runClose('(0 - 8) ^ 0.5', [1])).toEqual([null]);
  });

  it('missing inputs give a missing output', () => {
    expect(runClose('close + 1', [1, null])).toEqual([2, null]);
  });

  it('reads decimals with or without a leading digit', () => {
    expect(runClose('0.5 * 4', [0])).toEqual([2]);
    expect(runClose('.5 * 4', [0])).toEqual([2]);
  });

  it('a constant formula gives one value per bar', () => {
    expect(runClose('2', [1, 2, 3])).toEqual([2, 2, 2]);
  });

  it('reads every series', () => {
    const data = mk([1, 2], {
      open: [10, 20],
      high: [100, 200],
      low: [1000, 2000],
      volume: [10000, 20000],
      delivery_pct: [100000, 200000],
      nifty: [1000000, 2000000],
    });
    expect(run('open + high + low + close + volume + delivery_pct + nifty', data)).toEqual([
      1111111, 2222222,
    ]);
  });
});

describe('compile, tokenize, parse, evaluate', () => {
  it('compile returns a runner that does not change its input', () => {
    const data = mk([1, 2, 3, 4]);
    const before = JSON.stringify(data);
    const c = compile('sma(close,2)');
    expect(c.ok).toBe(true);
    if (!c.ok) return;
    const first = c.run(data);
    expect(c.run(data)).toEqual(first);
    expect(JSON.stringify(data)).toBe(before);
  });

  it('tokenize reads decimals, any whitespace, and the minus sign', () => {
    expect(tokenize('1.5-2').map((t) => t.text)).toEqual(['1.5', '-', '2', '']);
    expect(tokenize('a\u00a0b\n\tc').map((t) => [t.text, t.pos])).toEqual([
      ['a', 1], ['b', 3], ['c', 6], ['', 7],
    ]);
    const minus = tokenize('1 \u2212 2');
    expect(minus[1]).toEqual({ type: 'op', text: '-', pos: 3 });
  });

  it('treats NBSP, newlines and U+2212 in a formula like their plain forms', () => {
    expect(runClose('close\u00a0\u2212\n1', [5])).toEqual([4]);
    expect(runClose('\u22122^2', [0])).toEqual([-4]);
  });

  it('does not read 5. or 1..2 or 1.5.5 as numbers', () => {
    expect(errorOf('5.').message).toBe("Unexpected '.' at character 2.");
    expect(errorOf('1..2').message).toBe("Unexpected '.' at character 2.");
    expect(errorOf('1.5.5').message).toBe("Unexpected '.5' at character 4.");
  });

  it('names the code point of an unexpected character that is not plain ASCII', () => {
    expect(errorOf('close \u2026 1').message).toBe("Unexpected '\u2026' (U+2026) at character 7.");
    expect(errorOf('close\u200b').message).toBe("Unexpected '\u200b' (U+200B) at character 6.");
  });

  it('rejects a number too large to hold', () => {
    const e = errorOf('close + ' + '9'.repeat(309));
    expect(e.message).toBe('Number at character 9 is too large.');
    expect(e.pos).toBe(9);
    expect(errorOf('9'.repeat(400)).message).toBe('Number at character 1 is too large.');
    expect(compile('9'.repeat(300)).ok).toBe(true);
  });

  it('tokenize gives 1-based positions and an end token one past the text', () => {
    expect(tokenize('a1 >= .5')).toEqual([
      { type: 'ident', text: 'a1', pos: 1 },
      { type: 'op', text: '>=', pos: 4 },
      { type: 'number', text: '.5', value: 0.5, pos: 7 },
      { type: 'eof', text: '', pos: 9 },
    ]);
  });

  it('parse builds a right-associative tree for ^', () => {
    const tree = parse('2^3^2');
    expect(tree).toMatchObject({
      kind: 'binary',
      op: '^',
      left: { kind: 'num', value: 2 },
      right: { kind: 'binary', op: '^', left: { kind: 'num', value: 3 }, right: { kind: 'num', value: 2 } },
    });
  });

  it('evaluate runs a parsed tree', () => {
    expect(evaluate(parse('close * 2'), mk([1, 2]))).toEqual([2, 4]);
  });

  it('FUNCTIONS lists every function in the spec with its signature', () => {
    expect(FUNCTIONS.map((f) => f.name)).toEqual([
      'sma', 'ema', 'rsi', 'stdev', 'highest', 'lowest', 'sum', 'change', 'pct_change', 'ref',
      'atr', 'abs', 'min', 'max', 'log', 'sqrt', 'if',
    ]);
    const sma = FUNCTIONS.find((f) => f.name === 'sma');
    expect(sma).toMatchObject({ arity: 2, signature: 'sma(series, length)' });
    for (const f of FUNCTIONS) {
      expect(f.signature.startsWith(`${f.name}(`)).toBe(true);
      expect(f.description.length).toBeGreaterThan(0);
    }
  });

  it('stays fast on 5,000 bars with several nested windows', () => {
    const close = Array.from({ length: 5000 }, (_, i) => 100 + Math.sin(i / 20) * 10 + (i % 7));
    const started = performance.now();
    const out = runClose(
      'sma(ema(close,50) - sma(close,200), 100) + stdev(close,500) + rsi(close,14) + highest(close,300)',
      close,
    );
    expect(performance.now() - started).toBeLessThan(5000);
    expect(out[4999]).not.toBeNull();
    expect(out[10]).toBeNull();
  });
});

describe('errors', () => {
  it('names an unknown name and suggests the closest one', () => {
    const e = errorOf('clse');
    expect(e).toBeInstanceOf(FormulaError);
    expect(e.message).toBe("Unknown name 'clse' at character 1. Did you mean close?");
    expect(e.pos).toBe(1);
  });

  it('reports the character position of an unknown name later in the text', () => {
    const e = errorOf('close + smaa(close, 3)');
    expect(e.message).toBe("Unknown name 'smaa' at character 9. Did you mean sma?");
    expect(e.pos).toBe(9);
  });

  it('suggests within 2 edits and not at 3', () => {
    expect(errorOf('closeee').message).toBe("Unknown name 'closeee' at character 1. Did you mean close?");
    expect(errorOf('closeeee').message).toBe("Unknown name 'closeeee' at character 1.");
  });

  it('suggests nothing for very short names, and prefers a shared start on ties', () => {
    expect(errorOf('c').message).toBe("Unknown name 'c' at character 1.");
    expect(errorOf('zz').message).toBe("Unknown name 'zz' at character 1.");
    expect(errorOf('ab').message).toBe("Unknown name 'ab' at character 1. Did you mean abs?");
    // clo is 2 edits from close, low and log; only close starts the same way.
    expect(errorOf('clo').message).toBe("Unknown name 'clo' at character 1. Did you mean close?");
  });

  it('suggestions are case-sensitive but still find the lowercase name', () => {
    expect(errorOf('Close').message).toBe("Unknown name 'Close' at character 1. Did you mean close?");
  });

  it('breaks ties between equally close names by the fixed order, series before functions', () => {
    // "lo" is one edit from both low (series) and log (function).
    expect(errorOf('lo').message).toBe("Unknown name 'lo' at character 1. Did you mean low?");
  });

  it('ends the sentence after the position when nothing is within 2 edits', () => {
    expect(errorOf('zzzzzz').message).toBe("Unknown name 'zzzzzz' at character 1.");
  });

  it('does not treat object-prototype names as known', () => {
    expect(errorOf('constructor').message).toBe("Unknown name 'constructor' at character 1.");
    expect(errorOf('__proto__').message).toContain("Unknown name '__proto__'");
  });

  it('says how many arguments a function needs', () => {
    expect(errorOf('sma(close)').message).toBe('sma needs 2 arguments: sma(series, length).');
    expect(errorOf('sma(close,3,4)').message).toBe('sma needs 2 arguments: sma(series, length).');
    expect(errorOf('sma()').message).toBe('sma needs 2 arguments: sma(series, length).');
    expect(errorOf('if(close, 1)').message).toBe('if needs 3 arguments: if(cond, a, b).');
    expect(errorOf('abs(close, 1)').message).toBe('abs needs 1 argument: abs(x).');
    expect(errorOf('sma(close)').pos).toBe(1);
  });

  it('treats a function name with no brackets as a call with no arguments', () => {
    expect(errorOf('sma + 1').message).toBe('sma needs 2 arguments: sma(series, length).');
  });

  it('requires the length to be a whole-number literal from 1 to 500', () => {
    const length = 'Length must be a whole number from 1 to 500.';
    for (const src of [
      'sma(close, 2.5)',
      'sma(close, 0)',
      'sma(close, 501)',
      'sma(close, -2)',
      'sma(close, close)',
      'sma(close, 1 + 1)',
      'atr(2.5)',
      'atr(close)',
      'ref(close, 0)',
    ]) {
      expect(errorOf(src).message, src).toBe(length);
    }
    expect(errorOf('sma(close, 2.5)').pos).toBe(12);
    expect(compile('sma(close, 500)').ok).toBe(true);
    expect(compile('sma(close, 1)').ok).toBe(true);
  });

  it('limits formulas to 500 characters', () => {
    const e = errorOf('1'.repeat(501));
    expect(e.message).toBe('Formulas are limited to 500 characters.');
    expect(e.pos).toBe(501);
    expect(compile(' '.repeat(499) + '1').ok).toBe(true);
  });

  it("reports a missing ')' one past the end", () => {
    const e = errorOf('(close');
    expect(e.message).toBe("Expected ')' at character 7.");
    expect(e.pos).toBe(7);
    expect(errorOf('sma(close, 3').message).toBe("Expected ')' at character 13.");
    expect(errorOf('sma(close 3)').message).toBe("Expected ')' at character 11.");
  });

  it('reports other syntax problems with a position', () => {
    expect(errorOf('close +').message).toBe('Expected a value at character 8.');
    expect(errorOf('').message).toBe('Expected a value at character 1.');
    expect(errorOf('close )').message).toBe("Unexpected ')' at character 7.");
    expect(errorOf('close close').message).toBe("Unexpected 'close' at character 7.");
    expect(errorOf('close(1)').message).toBe("Unexpected '(' at character 6.");
    expect(errorOf('close = 1').message).toBe("Unexpected '=' at character 7.");
    expect(errorOf('close $ 1').message).toBe("Unexpected '$' at character 7.");
    expect(errorOf('sma(close,)').message).toBe("Unexpected ')' at character 11.");
  });

  it('does not accept exponent notation', () => {
    const e = errorOf('1e5');
    expect(e.message).toBe("Unexpected 'e' at character 2.");
    expect(e.pos).toBe(2);
  });

  it('limits nesting to 64 levels', () => {
    const nested = (n: number) => '('.repeat(n) + 'close' + ')'.repeat(n);
    expect(compile(nested(64)).ok).toBe(true);
    const e = errorOf(nested(65));
    expect(e.message).toBe('Formula is nested too deeply.');
    expect(compile('-'.repeat(64) + 'close').ok).toBe(true);
    expect(errorOf('-'.repeat(65) + 'close').message).toBe('Formula is nested too deeply.');
  });
});
