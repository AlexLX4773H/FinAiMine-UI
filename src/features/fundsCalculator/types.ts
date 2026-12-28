export type CalculatorPlan = 'direct' | 'regular' | 'unknown';
export type CalculatorOption = 'growth' | 'idcw' | 'unknown';
export type CalculatorNavStatus = 'ok' | 'stale' | 'unavailable';
export type CalculatorNavSource = 'warehouse' | 'cache' | 'mfapi';

export interface CalculatorScheme {
  code: string;
  name: string;
  isin: string | null;
  plan: CalculatorPlan;
  option: CalculatorOption;
  sibling_code: string | null;
  sibling_name: string | null;
}

export interface CalculatorSearchResponse {
  schemes: CalculatorScheme[];
}

export interface CalculatorNavRequest {
  codes: string[];
  start: string;
  end: string;
}

export interface CalculatorNavPoint {
  date: string;
  nav: number;
}

export interface CalculatorNavItem {
  scheme: CalculatorScheme;
  first_nav_date: string | null;
  last_nav_date: string | null;
  fetched_at: string | null;
  status: CalculatorNavStatus;
  source: CalculatorNavSource | null;
  nav: CalculatorNavPoint[];
  message: string | null;
}

export interface CalculatorNavResponse {
  schemes: CalculatorNavItem[];
}

export interface CalculatorSource {
  calculatorSearch(q: string, limit?: number): Promise<CalculatorSearchResponse>;
  calculatorNav(input: CalculatorNavRequest): Promise<CalculatorNavResponse>;
}
