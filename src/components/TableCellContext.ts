import { createContext, useContext } from 'react';

const InTableCell = createContext(false);

/** DataTable wraps every body cell in this, so a part inside a cell can tell it is in a table. */
export const InTableCellProvider = InTableCell.Provider;

export function useInTableCell(): boolean {
  return useContext(InTableCell);
}
