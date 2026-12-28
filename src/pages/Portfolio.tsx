import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ChevronDown, FileUp } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import button from '../components/button.module.css';
import { EmptyState } from '../components/EmptyState';
import menu from '../components/menu.module.css';
import { PanelError } from '../components/PanelError';
import { Skeleton } from '../components/Skeleton';
import type { PortfolioItem, PortfolioOverview } from '../data/contract';
import { UPDATE_DATA_MESSAGE } from '../data/http';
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
import { clearLastPortfolioId, pruneOtherAccountPortfolioIds, readLastPortfolioId, writeLastPortfolioId } from '../features/portfolio/lastPortfolio';
import styles from '../features/portfolio/Portfolio.module.css';
import { DeleteDialog, RenameDialog } from '../features/portfolio/PortfolioDialogs';
import { PortfolioSwitcher } from '../features/portfolio/PortfolioSwitcher';
import { TrackingNotice } from '../features/portfolio/TrackingNotice';
import { ValuePanel } from '../features/portfolio/ValuePanel';
import { sessionDate, shortDate } from '../lib/format';
import page from './Markets.module.css';

/** A dialog keeps the portfolio it was opened for: the list can change under it while it saves. */
type Dialog =
  | { kind: 'upload'; from: 'upload' | 'picker' | 'start' }
  | { kind: 'replace' | 'rename' | 'delete'; portfolio: PortfolioItem };

function asOf(data: PortfolioOverview): string | null {
  const { stock_date: stocks, fund_date: funds } = data;
  if (stocks && funds && funds !== stocks) return `Close of ${sessionDate(stocks)}, fund NAVs of ${shortDate(funds)}`;
  if (stocks) return `Close of ${sessionDate(stocks)}`;
  return funds ? `NAVs of ${sessionDate(funds)}` : null;
}

function resolveSelected(portfolios: readonly PortfolioItem[], asked: string | null, remembered: string | null): string | null {
  if (portfolios.length === 0) return null;
  if (portfolios.length === 1) return portfolios[0].id;
  if (asked) {
    if (asked === ALL_PORTFOLIOS) return ALL_PORTFOLIOS;
    return portfolios.some((p) => p.id === asked) ? asked : ALL_PORTFOLIOS;
  }
  if (remembered === ALL_PORTFOLIOS) return ALL_PORTFOLIOS;
  if (remembered && portfolios.some((p) => p.id === remembered)) return remembered;
  return ALL_PORTFOLIOS;
}

function Panels({ data, showModel, onRetry }: { data: PortfolioOverview; showModel: boolean; onRetry: () => void }) {
  const { sentiment, model } = data;
  const news = sentiment && sentiment.daily_14.some((d) => d.bullish + d.bearish + d.neutral > 0) ? sentiment : null;
  const estimates = showModel && model && model.rows_total > 0 ? model : null;
  return (
    <>
      <TrackingNotice holdings={data.holdings} />
      <div className={page.grid}>
        <div className={page.nifty}>
          <ValuePanel data={data} title="Portfolio value" onRetry={onRetry} />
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
          <HoldingsMap holdings={data.holdings} asOf={data.as_of} onRetry={onRetry} />
        </div>
        <div className={estimates ? page.sentiment : page.wide}>
          <PanelFrame
            name="News sentiment"
            tileId="portfolio.sentiment"
            tileLabel="News sentiment"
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
            <PanelFrame name="Model" title="Market-wide · your stocks, next session" tileId="portfolio.model" tileLabel="Model" onRetry={onRetry}>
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
  const me = useMe().data;
  const username = me?.username;
  const accountId = me?.account_id;
  const missingAccountId = me !== undefined && !accountId;
  const showModel = canSeePredictions(me);
  const [params, setParams] = useSearchParams();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const manage = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLButtonElement>(null);
  const uploadButton = useRef<HTMLButtonElement>(null);
  const openingFromManage = useRef(false);
  const openingFromPicker = useRef(false);
  const limitId = useId();
  const list = usePortfolios();
  const portfolios = useMemo(() => list.data?.portfolios ?? [], [list.data?.portfolios]);
  const maxPortfolios = list.data?.max_portfolios ?? 10;
  const full = list.data !== undefined && portfolios.length >= maxPortfolios;

  const asked = params.get('p');
  // Read on every render: choosing a portfolio writes it just before the address changes.
  const remembered = readLastPortfolioId(username, accountId);
  const selected = list.data ? resolveSelected(portfolios, asked, remembered) : null;
  const current: PortfolioItem | undefined =
    selected && selected !== ALL_PORTFOLIOS ? portfolios.find((p) => p.id === selected) : undefined;
  const selectedLabel = current?.name ?? 'All portfolios';
  const overview = usePortfolio(selected);
  const { data } = overview;

  // Drop stored portfolio ids from older account_ids for this username.
  useEffect(() => {
    if (username && accountId) pruneOtherAccountPortfolioIds(username, accountId);
  }, [username, accountId]);

  // Drop a remembered id that no longer belongs to this account's portfolios.
  useEffect(() => {
    if (!list.data || !username || !accountId) return;
    if (portfolios.length === 0) {
      if (remembered !== null) clearLastPortfolioId(username, accountId);
      return;
    }
    if (
      asked === null &&
      remembered !== null &&
      remembered !== ALL_PORTFOLIOS &&
      !portfolios.some((p) => p.id === remembered)
    ) {
      clearLastPortfolioId(username, accountId);
    }
  }, [list.data, username, accountId, portfolios, asked, remembered]);

  const select = (id: string) => {
    writeLastPortfolioId(username, accountId, id);
    setParams(id === ALL_PORTFOLIOS ? {} : { p: id }, { replace: true });
  };

  const openFromManage = (next: { kind: 'replace' | 'rename' | 'delete'; portfolio: PortfolioItem }) => {
    openingFromManage.current = true;
    setDialog(next);
  };

  const openAddFromPicker = () => {
    if (full) return;
    openingFromPicker.current = true;
    setDialog({ kind: 'upload', from: 'picker' });
  };

  const close = () => setDialog(null);
  const retry = () => void overview.refetch();
  const dated = data ? asOf(data) : null;
  const showPortfolioHeading =
    !missingAccountId && !list.isError && !overview.isError && list.data !== undefined && selected !== null && data !== undefined;
  const heading = showPortfolioHeading ? selectedLabel : 'My Portfolio';
  const limitReason = `You have the maximum of ${maxPortfolios} portfolios. Delete one to add another.`;

  const restoreTo =
    dialog?.kind === 'upload'
      ? dialog.from === 'picker'
        ? picker
        : dialog.from === 'upload'
          ? uploadButton
          : undefined
      : manage;

  return (
    <div className={page.page}>
      <header className={page.header}>
        <div className={styles.titles}>
          <h1 className={styles.portfolioTitle}>{heading}</h1>
          {showPortfolioHeading ? (
            <p className={page.asOf}>{dated ? `My Portfolio \u00B7 ${dated}` : 'My Portfolio'}</p>
          ) : (
            selected && !data && !overview.isError && !missingAccountId && <Skeleton width={152} height={16} />
          )}
        </div>
        {portfolios.length > 0 && selected && (
          <div className={styles.controls}>
            <PortfolioSwitcher
              portfolios={portfolios}
              selected={selected}
              label={selectedLabel}
              full={full}
              maxPortfolios={maxPortfolios}
              triggerRef={picker}
              openingDialogRef={openingFromPicker}
              onSelect={select}
              onAdd={openAddFromPicker}
            />
            {current && (
              <DropdownMenu.Root>
                <DropdownMenu.Trigger ref={manage} className={button.tool}>
                  Manage
                  <ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" />
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  {/* The dialog an item opens takes focus, and gives it back to the button when it closes. */}
                  <DropdownMenu.Content
                    className={menu.menu}
                    align="end"
                    sideOffset={4}
                    onCloseAutoFocus={(e) => {
                      if (openingFromManage.current) {
                        openingFromManage.current = false;
                        e.preventDefault();
                      }
                    }}
                  >
                    <DropdownMenu.Item className={menu.item} onSelect={() => openFromManage({ kind: 'replace', portfolio: current })}>
                      Replace from a file
                    </DropdownMenu.Item>
                    <DropdownMenu.Item className={menu.item} onSelect={() => openFromManage({ kind: 'rename', portfolio: current })}>
                      Rename
                    </DropdownMenu.Item>
                    <DropdownMenu.Item className={menu.item} onSelect={() => openFromManage({ kind: 'delete', portfolio: current })}>
                      Delete
                    </DropdownMenu.Item>
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>
            )}
            <button
              ref={uploadButton}
              type="button"
              className={button.primary}
              disabled={full}
              aria-describedby={full ? limitId : undefined}
              title={full ? limitReason : undefined}
              onClick={() => setDialog({ kind: 'upload', from: 'upload' })}
            >
              <FileUp size={16} strokeWidth={1.5} aria-hidden="true" />
              Upload
            </button>
            {full && (
              <p id={limitId} className={styles.limitNote}>
                {limitReason}
              </p>
            )}
          </div>
        )}
      </header>

      {missingAccountId ? (
        <section className={styles.start} aria-labelledby="portfolio-upgrade">
          <h2 id="portfolio-upgrade">Portfolios need a newer Data server</h2>
          <p role="alert">{UPDATE_DATA_MESSAGE}</p>
        </section>
      ) : list.isError && !list.data ? (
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
          <button type="button" className={button.primary} onClick={() => setDialog({ kind: 'upload', from: 'start' })}>
            <FileUp size={16} strokeWidth={1.5} aria-hidden="true" />
            Upload holdings
          </button>
        </section>
      ) : overview.isError ? (
        <div className={data ? undefined : page.failure}>
          <PanelError error={overview.error} onRetry={retry} dataUpdatedAt={overview.dataUpdatedAt}>
            {data && <Panels data={data} showModel={showModel} onRetry={retry} />}
          </PanelError>
        </div>
      ) : data ? (
        <Panels data={data} showModel={showModel} onRetry={retry} />
      ) : (
        <PanelsSkeleton />
      )}

      {(dialog?.kind === 'upload' || dialog?.kind === 'replace') && (
        <HoldingsUpload
          mode="portfolio"
          portfolios={portfolios}
          target={dialog.kind === 'replace' ? dialog.portfolio : undefined}
          maxPortfolios={maxPortfolios}
          restoreTo={restoreTo}
          onClose={close}
          onSaved={(saved) => select(saved.id)}
        />
      )}
      {dialog?.kind === 'rename' && (
        <RenameDialog portfolio={dialog.portfolio} portfolios={portfolios} restoreTo={manage} onClose={close} />
      )}
      {dialog?.kind === 'delete' && (
        <DeleteDialog
          portfolio={dialog.portfolio}
          restoreTo={manage}
          onClose={close}
          onDeleted={() => {
            close();
            const remaining = portfolios.filter((p) => p.id !== dialog.portfolio.id);
            if (remaining.length === 0) {
              clearLastPortfolioId(username, accountId);
              setParams({}, { replace: true });
            } else if (remaining.length === 1) {
              select(remaining[0].id);
            } else {
              select(ALL_PORTFOLIOS);
            }
          }}
        />
      )}
    </div>
  );
}
