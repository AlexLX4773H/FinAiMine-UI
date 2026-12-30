import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useUiSession } from '../../data/session';
import { useCountry } from '../country/CountryContext';
import { useMe } from '../../data/queries';
import { CommandPalette, type PaletteMode } from '../../features/search/CommandPalette';

export type { PaletteMode } from '../../features/search/CommandPalette';

export interface PaletteApi {
  /** Opens the palette: `"go"` (default) to jump to a stock, fund or page, `"add"` to add to the watchlist. */
  open: (mode?: PaletteMode) => void;
}

export interface Palette extends PaletteApi {
  /** The same function as `open`, under the name the plan uses. */
  openPalette: (mode?: PaletteMode) => void;
}

export const PaletteContext = createContext<PaletteApi | null>(null);

/** Holds the one command palette. Opening it while it is open only changes its mode: dialogs never stack. */
export function PaletteProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ open: boolean; mode: PaletteMode }>({ open: false, mode: 'go' });
  // The palette lives outside the sign-in gate: without this its last results would stay over the sign-in page.
  useMe();
  const session = useUiSession();
  const country = useCountry();
  const signedOut = session.phase === 'expired';
  const scope = JSON.stringify([session.owner, country.id, country.id === 'us' && session.us, signedOut]);
  const [previous, setPrevious] = useState(scope);
  if (previous !== scope) {
    setPrevious(scope);
    if (state.open) setState({ open: false, mode: 'go' });
  }

  // A click handler passes its event here, so anything that is not "add" means the default.
  const open = useCallback((mode?: PaletteMode) => setState({ open: true, mode: mode === 'add' ? 'add' : 'go' }), []);
  const onOpenChange = useCallback((next: boolean) => setState((prev) => ({ ...prev, open: next })), []);
  const api = useMemo<PaletteApi>(() => ({ open }), [open]);

  return (
    <PaletteContext.Provider value={api}>
      {children}
      <CommandPalette key={scope} open={state.open && !signedOut} mode={state.mode} onOpenChange={onOpenChange} />
    </PaletteContext.Provider>
  );
}

export function usePalette(): Palette {
  const api = useContext(PaletteContext);
  const open = api?.open;
  const palette = useMemo(() => (open ? { open, openPalette: open } : null), [open]);
  if (!palette) throw new Error('usePalette needs a PaletteProvider above it');
  return palette;
}
