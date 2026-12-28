import { useQuery } from '@tanstack/react-query';
import { dataSource } from '../../data/source';
import { env } from '../../env';
import { createCalculatorHttpSource } from './api';
import type { CalculatorNavRequest, CalculatorSource } from './types';

function hasCalculator(source: unknown): source is CalculatorSource {
  return (
    typeof source === 'object' &&
    source !== null &&
    typeof (source as Partial<CalculatorSource>).calculatorSearch === 'function' &&
    typeof (source as Partial<CalculatorSource>).calculatorNav === 'function'
  );
}

let fallbackHttp: CalculatorSource | undefined;

function getCalculatorSource(): CalculatorSource {
  if (hasCalculator(dataSource)) return dataSource;
  if (!fallbackHttp) fallbackHttp = createCalculatorHttpSource(env.dataUrl);
  return fallbackHttp;
}

export function useCalculatorSearch(queryText: string, limit = 20) {
  const trimmed = queryText.trim();
  return useQuery({
    queryKey: ['calculator', 'search', trimmed, limit],
    queryFn: () => getCalculatorSource().calculatorSearch(trimmed, limit),
    enabled: trimmed.length >= 2 && trimmed.length <= 80,
    staleTime: 10 * 60 * 1000,
  });
}

export function useCalculatorNav(input: CalculatorNavRequest | null) {
  const codes = input ? input.codes.slice().sort().join(',') : '';
  return useQuery({
    queryKey: ['calculator', 'nav', codes, input?.start ?? '', input?.end ?? ''],
    queryFn: () => getCalculatorSource().calculatorNav(input!),
    enabled: input !== null && input.codes.length > 0 && Boolean(input.start) && Boolean(input.end),
    staleTime: 15 * 60 * 1000,
  });
}
