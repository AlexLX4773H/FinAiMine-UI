import { createContext, useContext, useMemo, type ReactNode } from 'react';

export interface PaletteApi {
  open(): void;
}

export const PaletteContext = createContext<PaletteApi | null>(null);

/** Holds the command palette. Until it is built, `open` does nothing. */
export function PaletteProvider({ children }: { children: ReactNode }) {
  const api = useMemo<PaletteApi>(() => ({ open: () => undefined }), []);
  return <PaletteContext.Provider value={api}>{children}</PaletteContext.Provider>;
}

export function usePalette(): PaletteApi {
  const api = useContext(PaletteContext);
  if (!api) throw new Error('usePalette needs a PaletteProvider above it');
  return api;
}
