import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ChevronDown, FileUp } from 'lucide-react';
import { useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import button from '../components/button.module.css';
import { EmptyState } from '../components/EmptyState';
import menu from '../components/menu.module.css';
import { PanelError } from '../components/PanelError';
import { Skeleton } from '../components/Skeleton';
import type { PortfolioItem, PortfolioOverview } from '../data/contract';
import { ALL_PORTFOLIOS, useMe, usePortfolio, usePortfolios } from '../data/queries';
import { canSeePredictions } from '../data/session';
import { Explain } from '../features/glossary/Explain';
import { HoldingsUpload } from '../features/holdings-upload/HoldingsUpload';
import { ModelBody } from '../features/markets/ModelPanel';
import { PanelFrame } from '../features/markets/Panel';
import { SentimentBody } from '../features/markets/SentimentPanel';
import { HoldingsBreadth } from '../features/portfolio/HoldingsBreadth';
import { HoldingsMap } from '../features/portfolio/HoldingsMap';
import { HoldingsMovers } from '../features/portfolio/HoldingsMovers';
import { HoldingsTable } from '../features/portfolio/HoldingsTable';
import styles from '../features/portfolio/Portfolio.module.css';
import { DeleteDialog, RenameDialog } from '../features/portfolio/PortfolioDialogs';
import { TrackingNotice } from '../features/portfolio/TrackingNotice';
import { ValuePanel } from '../features/portfolio/ValuePanel';
import { sessionDate, shortDate } from '../lib/format';
import page from './Markets.module.css';

/** A dialog keeps the portfolio it was opened for: the list can change under it while it saves. */
type Dialog = { kind: 'upload' } | { kind: 'replace' | 'rename' | 'delete'; portfolio: PortfolioItem };

function asOf(data: PortfolioOverview): string | null {
  const { stock_date: stocks, fund_date: funds } = data;
  if (stocks && funds && funds !== stocks) return `Close of ${sessionDate(stocks)}, fund NAVs of ${shortDate(funds)}`;
  if (stocks) return `Close of ${sessionDate(stocks)}`;
  return funds ? `NAVs of ${sessionDate(funds)}` : null;
}

function Panels({ data, title, showModel, onRetry }: { data: PortfolioOverview; title: string; showModel: boolean; onRetry: () => void }) {
  const { sentiment, model } = data;
  const news = sentiment && sentiment.daily_14.some((d) => d.bullish + d.bearish + d.neutral > 0) ? sentiment : null;
  const estimates = showModel && model && model.rows_total > 0 ? model : null;
  return (
    <>
      <TrackingNotice holdings={data.holdings} />
      <div className={page.grid}>
        <div className={page.nifty}>
          <ValuePanel data={data} title={title} onRetry={onRetry} />
        </div>
        <div className={page.breadth}>
          <HoldingsBreadth data={data} onRetry={onRetry} />
        </div>
        <div className={page.wide}>
          <HoldingsTable data={data} onRetry={onRetry} />
        </div>
        <div className={page.wide}>
          <HoldingsMovers holdings={data.holdings} onRetry={onRetry} />
        </div>
        <div className={page.wide}>
          <HoldingsMap holdings={data.holdings} onRetry={onRetry} />
        </div>
        <div className={estimates ? page.sentiment : page.wide}>
          <PanelFrame
            name="News sentiment"
            title={
              <>
                <Explain term="sentiment_score">News sentiment</Explain>
                {' · your stocks'}
              </>
            }
            onRetry={onRetry}
          >
            {news ? (
              <SentimentBody sentiment={news} />
            ) : (
              <EmptyState title="No scored news about your stocks">Counts appear once articles about them have been scored.</EmptyState>
            )}
          </PanelFrame>
        </div>
        {estimates && (
          <div className={page.model}>
            <PanelFrame name="Model" title="Model · your stocks, next session" onRetry={onRetry}>
              <ModelBody model={estimates} />
            </PanelFrame>
          </div>
        )}
      </div>
    </>
  );
}

function PanelsSkeleton() {
  return (
    <div className={page.grid} aria-hidden="true">
      <div className={page.nifty}>
        <Skeleton height={340} />
      </div>
      <div className={page.breadth}>
        <Skeleton height={180} />
      </div>
      <div className={page.wide}>
        <Skeleton height={420} />
      </div>
    </div>
  );
}

/** The signed-in person's own holdings, laid out like Markets. Only they can see them on the dashboard. */
export default function Portfolio() {
  const showModel = canSeePredictions(useMe().data);
  const [params, setParams] = useSearchParams();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const manage = useRef<HTMLButtonElement>(null);
  const list = usePortfolios();
  const portfolios = list.data?.portfolios ?? [];

  const asked = params.get('p');
  const several = portfolios.length > 1;
  const current: PortfolioItem | undefined = several ? portfolios.find((p) => p.id === asked) : portfolios[0];
  const selected = portfolios.length === 0 ? null : current?.id ?? ALL_PORTFOLIOS;
  const overview = usePortfolio(selected);
  const { data } = overview;
  const select = (id: string) => setParams(id === ALL_PORTFOLIOS ? {} : { p: id }, { replace: true });
  const close = () => setDialog(null);
  const retry = () => void overview.refetch();
  const dated = data ? asOf(data) : null;

  return (
    <div className={page.page}>
      <header className={page.header}>
        <div className={styles.titles}>
          <h1 className={page.title}>My Portfolio</h1>
          {selected && (dated ? <p className={page.asOf}>{dated}</p> : !data && !overview.isError && <Skeleton width={152} height={16} />)}
        </div>
        {portfolios.length > 0 && (
          <div className={styles.controls}>
            {several && (
              <select className={styles.picker} aria-label="Portfolio" value={selected ?? ALL_PORTFOLIOS} onChange={(e) => select(e.target.value)}>
                <option value={ALL_PORTFOLIOS}>All portfolios</option>
                {portfolios.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
            {current && (
              <DropdownMenu.Root>
                <DropdownMenu.Trigger ref={manage} className={button.tool}>
                  Manage
                  <ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" />
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  {/* The dialog an item opens takes focus, and gives it back to the button when it closes. */}
                  <DropdownMenu.Content className={menu.menu} align="end" sideOffset={4} onCloseAutoFocus={(e) => dialog && e.preventDefault()}>
                    <DropdownMenu.Item className={menu.item} onSelect={() => setDialog({ kind: 'replace', portfolio: current })}>
                      Replace from a file
                    </DropdownMenu.Item>
                    <DropdownMenu.Item className={menu.item} onSelect={() => setDialog({ kind: 'rename', portfolio: current })}>
                      Rename
                    </DropdownMenu.Item>
                    <DropdownMenu.Item className={menu.item} onSelect={() => setDialog({ kind: 'delete', portfolio: current })}>
                      Delete
                    </DropdownMenu.Item>
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>
            )}
            <button type="button" className={button.primary} onClick={() => setDialog({ kind: 'upload' })}>
              <FileUp size={16} strokeWidth={1.5} aria-hidden="true" />
              Upload
            </button>
          </div>
        )}
      </header>

      {list.isError && !list.data ? (
        <div className={page.failure}>
          <PanelError error={list.error} onRetry={() => void list.refetch()} />
        </div>
      ) : !list.data ? (
        <PanelsSkeleton />
      ) : selected === null ? (
        <section className={styles.start} aria-labelledby="portfolio-start">
          <h2 id="portfolio-start">See your own holdings here</h2>
          <p>
            Upload the holdings report from your broker or fund app, as CSV, Excel or PDF. You check what was found, then this page shows its value, day
            change, profit or loss and news, the way Markets shows the Nifty 50.
          </p>
          <p>Stocks and funds FinAiMine doesn&apos;t track yet are requested for you. Other dashboard users can&apos;t see your portfolio.</p>
          <button type="button" className={button.primary} onClick={() => setDialog({ kind: 'upload' })}>
            <FileUp size={16} strokeWidth={1.5} aria-hidden="true" />
            Upload holdings
          </button>
        </section>
      ) : overview.isError ? (
        <div className={data ? undefined : page.failure}>
          <PanelError error={overview.error} onRetry={retry} dataUpdatedAt={overview.dataUpdatedAt}>
            {data && <Panels data={data} title={current?.name ?? 'All portfolios'} showModel={showModel} onRetry={retry} />}
          </PanelError>
        </div>
      ) : data ? (
        <Panels data={data} title={current?.name ?? 'All portfolios'} showModel={showModel} onRetry={retry} />
      ) : (
        <PanelsSkeleton />
      )}

      {(dialog?.kind === 'upload' || dialog?.kind === 'replace') && (
        <HoldingsUpload
          mode="portfolio"
          portfolios={portfolios}
          target={dialog.kind === 'replace' ? dialog.portfolio : undefined}
          maxPortfolios={list.data?.max_portfolios}
          restoreTo={dialog.kind === 'replace' ? manage : undefined}
          onClose={close}
          onSaved={(saved) => select(saved.id)}
        />
      )}
      {dialog?.kind === 'rename' && <RenameDialog portfolio={dialog.portfolio} restoreTo={manage} onClose={close} />}
      {dialog?.kind === 'delete' && (
        <DeleteDialog
          portfolio={dialog.portfolio}
          restoreTo={manage}
          onClose={close}
          onDeleted={() => {
            close();
            select(ALL_PORTFOLIOS);
          }}
        />
      )}
    </div>
  );
}
