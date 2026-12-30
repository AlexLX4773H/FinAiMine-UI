import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { COUNTRIES, countryOf, pathFor, type Country } from './country';

const CountryContext = createContext<Country>(COUNTRIES.in);

/** Derives the active country profile from the current router location. */
export function CountryProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const id = countryOf(pathname);
  const country = COUNTRIES[id];
  return <CountryContext.Provider value={country}>{children}</CountryContext.Provider>;
}

/** Returns the active country profile (India by default outside a CountryProvider). */
export function useCountry(): Country {
  return useContext(CountryContext);
}

/** Returns a function that builds a route path for the active country. */
export function useCountryPath(): (path: string) => string {
  const { id } = useCountry();
  return useMemo(() => (path: string) => pathFor(id, path), [id]);
}
