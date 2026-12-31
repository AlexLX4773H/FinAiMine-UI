import type { PrefsState } from '../../lib/prefs/schema';
import { usePref } from '../../lib/prefs/usePref';

export type TileId =
  | 'markets.nifty'
  | 'markets.breadth'
  | 'markets.movers'
  | 'markets.map'
  | 'markets.sentiment'
  | 'markets.model'
  | 'portfolio.value'
  | 'portfolio.breadth'
  | 'portfolio.movers'
  | 'portfolio.map'
  | 'portfolio.sentiment'
  | 'portfolio.model'
  | 'portfolio.holdings'
  | 'predictions.live'
  | 'predictions.backtest'
  | 'predictions.history'
  | 'predictions.latest';

const closedIn = (prefs: PrefsState): string[] => (Array.isArray(prefs.tilesClosed) ? prefs.tilesClosed : []);

/**
 * The prefs with one tile open or minimised. It sets the state asked for instead of flipping it: after a save conflict
 * the change is applied again on the other tab's prefs, where a flip would undo the same choice made there.
 */
export function withTile(prefs: PrefsState, id: TileId, open: boolean): PrefsState {
  const others = closedIn(prefs).filter((t) => t !== id);
  return { ...prefs, tilesClosed: open ? others : [...others, id] };
}

/**
 * Which Markets, My Portfolio and Predictions panels are minimised, from the saved prefs: the ones named in `tilesClosed`.
 * Unrelated and unknown ids are preserved for newer versions and temporarily unavailable panels.
 */
export function useTiles() {
  const [prefs, update] = usePref('prefs');
  const closed = closedIn(prefs);
  return {
    isOpen: (id: TileId) => !closed.includes(id),
    setOpen: (id: TileId, open: boolean) => update((prev) => withTile(prev, id, open)),
  };
}
