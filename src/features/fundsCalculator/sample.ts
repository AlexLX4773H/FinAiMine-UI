import { ActionError } from '../../data/errors';
import { SAMPLE_AS_OF } from '../../data/sample/dates';
import { rngFor } from '../../data/sample/rng';
import { SAMPLE_EDGE, SAMPLE_FUNDS } from '../../data/sample/universe';
import type {
  CalculatorNavItem,
  CalculatorNavPoint,
  CalculatorNavRequest,
  CalculatorNavResponse,
  CalculatorScheme,
  CalculatorSearchResponse,
  CalculatorSource,
} from './types';

interface SampleSchemeDef {
  scheme: CalculatorScheme;
  start: string;
  baseNav: number;
  annualDrift: number;
  vol: number;
}

const DEFAULT_START = '2016-01-01';
const SHORT_START = '2025-04-01';

function parseDayNumber(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

function formatDayNumber(dayNum: number): string {
  const dt = new Date(dayNum * 86_400_000);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function buildSampleDefs(): SampleSchemeDef[] {
  const defs: SampleSchemeDef[] = [];
  const regularBase = 900201;

  SAMPLE_FUNDS.forEach((f, idx) => {
    const regCode = String(regularBase + idx);
    const isShort = f.code === SAMPLE_EDGE.shortFund;
    const isNoSibling = f.code === SAMPLE_EDGE.longNameFund;
    const regName = f.name.replace('Direct Plan', 'Regular Plan');
    const start = isShort ? SHORT_START : DEFAULT_START;
    const baseNav = 18 + idx * 7.5;
    const directDrift = 0.115 + (idx % 4) * 0.012;

    defs.push({
      scheme: {
        code: f.code,
        name: f.name,
        isin: `INF100K0${String(idx + 1).padStart(2, '0')}D1`,
        plan: 'direct',
        option: 'growth',
        sibling_code: isNoSibling ? null : regCode,
        sibling_name: isNoSibling ? null : regName,
      },
      start,
      baseNav,
      annualDrift: directDrift,
      vol: 0.0085 + (idx % 3) * 0.0015,
    });

    if (!isNoSibling) {
      defs.push({
        scheme: {
          code: regCode,
          name: regName,
          isin: `INF100K0${String(idx + 1).padStart(2, '0')}R1`,
          plan: 'regular',
          option: 'growth',
          sibling_code: f.code,
          sibling_name: f.name,
        },
        start,
        baseNav: baseNav * 0.96,
        annualDrift: directDrift - 0.0085,
        vol: 0.0085 + (idx % 3) * 0.0015,
      });
    }
  });

  defs.push({
    scheme: {
      code: '900301',
      name: 'Parag Parikh Flexi Cap Fund - Direct Plan - Growth',
      isin: 'INF879O01027',
      plan: 'direct',
      option: 'growth',
      sibling_code: '900302',
      sibling_name: 'Parag Parikh Flexi Cap Fund - Regular Plan - Growth',
    },
    start: '2016-01-01',
    baseNav: 18.2,
    annualDrift: 0.165,
    vol: 0.008,
  });

  defs.push({
    scheme: {
      code: '900302',
      name: 'Parag Parikh Flexi Cap Fund - Regular Plan - Growth',
      isin: 'INF879O01019',
      plan: 'regular',
      option: 'growth',
      sibling_code: '900301',
      sibling_name: 'Parag Parikh Flexi Cap Fund - Direct Plan - Growth',
    },
    start: '2016-01-01',
    baseNav: 17.6,
    annualDrift: 0.155,
    vol: 0.008,
  });

  defs.push({
    scheme: {
      code: '900303',
      name: 'SBI Nifty 50 Index Fund - Direct Plan - IDCW Payout',
      isin: 'INF200K01DI1',
      plan: 'direct',
      option: 'idcw',
      sibling_code: null,
      sibling_name: null,
    },
    start: '2018-01-01',
    baseNav: 42.5,
    annualDrift: 0.1,
    vol: 0.009,
  });

  return defs;
}

function generateSeries(seed: number, def: SampleSchemeDef): CalculatorNavPoint[] {
  const rand = rngFor(seed, `calc:${def.scheme.code}`);
  const startDay = parseDayNumber(def.start);
  const endDay = parseDayNumber(SAMPLE_AS_OF);
  const dailyDrift = def.annualDrift / 252;
  let nav = def.baseNav;
  const points: CalculatorNavPoint[] = [];

  for (let day = startDay; day <= endDay; day += 1) {
    const weekday = new Date(day * 86_400_000).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    const shock = (rand() + rand() + rand() - 1.5) * 1.6;
    nav = nav * Math.exp(dailyDrift + def.vol * shock);
    points.push({
      date: formatDayNumber(day),
      nav: Math.max(1, Math.round(nav * 10000) / 10000),
    });
  }
  return points;
}

export function createCalculatorSampleSource(seed = 20261209): CalculatorSource {
  const defs = buildSampleDefs();
  const defByCode = new Map(defs.map((d) => [d.scheme.code, d]));
  const seriesCache = new Map<string, CalculatorNavPoint[]>();
  const trackedSet = new Set(SAMPLE_FUNDS.map((f) => f.code));

  const getSeries = (def: SampleSchemeDef): CalculatorNavPoint[] => {
    let series = seriesCache.get(def.scheme.code);
    if (!series) {
      series = generateSeries(seed, def);
      seriesCache.set(def.scheme.code, series);
    }
    return series;
  };

  return {
    calculatorSearch: async (q: string, limit = 20): Promise<CalculatorSearchResponse> => {
      const cleaned = q.trim();
      if (cleaned.length < 2) {
        throw new ActionError('Search query must be between 2 and 80 characters.', 422);
      }
      const qFold = cleaned.toLowerCase();
      const tokens = qFold.match(/[a-z0-9]+/g) ?? [];
      const ranked = defs
        .map((d) => d.scheme)
        .flatMap((scheme) => {
          const nameFold = scheme.name.toLowerCase();
          let tier = -1;
          if (scheme.code === cleaned) tier = 0;
          else if (nameFold === qFold) tier = 1;
          else if (scheme.code.startsWith(cleaned) || nameFold.startsWith(qFold)) tier = 2;
          else if (tokens.length > 0 && tokens.every((t) => nameFold.includes(t) || scheme.code.includes(t))) tier = 3;
          if (tier < 0) return [];
          const tracked = trackedSet.has(scheme.code) ? 0 : 1;
          return [{ scheme, key: [tier, tracked, scheme.name.length, nameFold, scheme.code] as const }];
        })
        .sort((a, b) => {
          for (let i = 0; i < 3; i += 1) {
            if (a.key[i] !== b.key[i]) return (a.key[i] as number) - (b.key[i] as number);
          }
          if (a.key[3] !== b.key[3]) return a.key[3].localeCompare(b.key[3]);
          return a.key[4].localeCompare(b.key[4]);
        })
        .slice(0, Math.min(Math.max(limit, 1), 30))
        .map((x) => x.scheme);

      return { schemes: ranked };
    },

    calculatorNav: async (input: CalculatorNavRequest): Promise<CalculatorNavResponse> => {
      const codes = input.codes.map((c) => c.trim());
      if (codes.length < 1 || codes.length > 2) {
        throw new ActionError('Provide one or two scheme codes.', 422);
      }
      if (input.start > input.end) {
        throw new ActionError('Start date must be on or before end date.', 422);
      }
      const schemes: CalculatorNavItem[] = codes.map((code) => {
        const def = defByCode.get(code);
        if (!def) {
          throw new ActionError(`Scheme code ${code} is not in the AMFI list.`, 404);
        }
        const full = getSeries(def);
        const nav = full.filter((p) => p.date >= input.start && p.date <= input.end);
        return {
          scheme: def.scheme,
          first_nav_date: full[0]?.date ?? null,
          last_nav_date: full[full.length - 1]?.date ?? null,
          fetched_at: `${SAMPLE_AS_OF}T18:00:00+00:00`,
          status: 'ok',
          source: trackedSet.has(code) ? 'warehouse' : 'cache',
          nav,
          message: null,
        };
      });
      return { schemes };
    },
  };
}
