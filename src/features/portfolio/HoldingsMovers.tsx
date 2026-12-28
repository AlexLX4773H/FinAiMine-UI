import * as Tabs from '@radix-ui/react-tabs';
import { useMemo, useState } from 'react';
import { useBand } from '../../app/layout/bands';
import { Change } from '../../components/Change';
import { DataTable, type Column } from '../../components/DataTable';
import { EmptyState } from '../../components/EmptyState';
import type { PortfolioHolding } from '../../data/contract';
import { inr, navFmt } from '../../lib/format';
import movers from '../markets/Movers.module.css';
import { PanelFrame } from '../markets/Panel';
import { HoldingName } from './HoldingName';

const SHOWN = 5;

const pct = (h: PortfolioHolding) => h.day_pct ?? 0;
const effect = (h: PortfolioHolding) => Math.abs(h.day_change ?? 0);

const LISTS = [
  {
    id: 'effect',
    label: 'Largest effect',
    pick: (all: PortfolioHolding[]) => all.filter((h) => effect(h) > 0).sort((a, b) => effect(b) - effect(a)),
    empty: 'No holding moved on its latest day.',
  },
  { id: 'gainers', label: 'Gainers', pick: (all: PortfolioHolding[]) => all.filter((h) => pct(h) > 0).sort((a, b) => pct(b) - pct(a)), empty: 'No holding rose on its latest day.' },
  { id: 'losers', label: 'Losers', pick: (all: PortfolioHolding[]) => all.filter((h) => pct(h) < 0).sort((a, b) => pct(a) - pct(b)), empty: 'No holding fell on its latest day.' },
] as const;

function columns(compact: boolean): Column<PortfolioHolding>[] {
  const name: Column<PortfolioHolding> = { id: 'name', header: 'Holding', cell: (h) => <HoldingName holding={h} compact />, width: compact ? '136px' : '320px' };
  const price: Column<PortfolioHolding> = { id: 'price', header: 'Latest price', align: 'right', cell: (h) => (h.scheme_code ? navFmt(h.price) : inr(h.price)) };
  const day: Column<PortfolioHolding> = { id: 'day', header: '1D', align: 'right', cell: (h) => <Change value={h.day_pct} pct glyph /> };
  const money: Column<PortfolioHolding> = { id: 'money', header: 'Change in value', align: 'right', cell: (h) => <Change value={h.day_change} rupees dp={0} /> };
  return compact ? [name, day, money] : [name, price, day, money];
}

/** What moved on the latest day: by its effect on the total, and by percentage. */
export function HoldingsMovers({ holdings, onRetry }: { holdings: PortfolioHolding[]; onRetry: () => void }) {
  const [active, setActive] = useState<string>(LISTS[0].id);
  const compact = useBand() === 'mobile';
  const cols = useMemo(() => columns(compact), [compact]);
  const lists = useMemo(() => LISTS.map((l) => ({ ...l, rows: l.pick([...holdings]).slice(0, SHOWN) })), [holdings]);
  return (
    <PanelFrame name="Holdings movers" title="Movers" tileId="portfolio.movers" tileLabel="Movers" className={movers.panel} onRetry={onRetry}>
      <Tabs.Root value={active} onValueChange={setActive} className={movers.tabs}>
        <Tabs.List className={movers.list} aria-label="Movers">
          {lists.map((l) => (
            <Tabs.Trigger key={l.id} value={l.id} className={movers.tab}>
              {l.label}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        {lists.map((l) => (
          <Tabs.Content key={l.id} value={l.id} className={movers.content}>
            {l.rows.length > 0 ? <DataTable label={l.label} columns={cols} rows={l.rows} getKey={(h) => h.key} /> : <EmptyState>{l.empty}</EmptyState>}
          </Tabs.Content>
        ))}
      </Tabs.Root>
    </PanelFrame>
  );
}
