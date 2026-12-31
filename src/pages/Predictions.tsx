import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useCountry } from '../app/country/CountryContext';
import { EmptyState } from '../components/EmptyState';
import { PanelError } from '../components/PanelError';
import { RangePicker, type RangePickerOption } from '../components/RangePicker';
import type { PredictionHorizonId } from '../data/contract';
import { ActionError } from '../data/errors';
import { useMe, usePredictionsBoard, usePredictionsLatest, usePredictionsStock } from '../data/queries';
import { canSeePredictions } from '../data/session';
import { useTiles } from '../features/markets/useTiles';
import { NOT_ADVICE, PREDICTION_DRIFT_NOTE } from '../features/predictions/helpers';
import { LatestGuessesPanel } from '../features/predictions/LatestGuessesPanel';
import { LeaderboardPanel } from '../features/predictions/LeaderboardPanel';
import { ModelPicker } from '../features/predictions/ModelPicker';
import styles from '../features/predictions/Predictions.module.css';
import { StockPredictionsPanel } from '../features/predictions/StockPredictionsPanel';
import { sessionDate } from '../lib/format';

const FALLBACK_HORIZONS: readonly PredictionHorizonId[] = ['1D', '2D', '1W', '2W', '1M', '3M', '6M', '1Y'];

const isForbidden = (error: unknown) => error instanceof ActionError && error.status === 403;

function scrollBehavior(): ScrollBehavior {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}

/** Predictions leaderboard, latest guesses, and per-stock guess history. Gated by `canSeePredictions`. */
export default function Predictions() {
  const me = useMe().data;
  const allowed = canSeePredictions(me);
  const { id: country } = useCountry();
  const tiles = useTiles();
  const historyOpen = tiles.isOpen('predictions.history');
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const prevCountryRef = useRef(country);

  useEffect(() => {
    if (prevCountryRef.current !== country) {
      prevCountryRef.current = country;
      setSearch('');
    }
  }, [country]);

  const board = usePredictionsBoard(allowed);
  const horizons = useMemo(
    () =>
      board.data?.horizons ??
      FALLBACK_HORIZONS.map((id) => ({ id, sessions: 1, experimental: id === '6M' || id === '1Y' })),
    [board.data?.horizons],
  );
  const askedHorizon = params.get('horizon');
  const horizon: PredictionHorizonId =
    horizons.find((h) => h.id === askedHorizon)?.id ?? horizons[0]?.id ?? '1D';
  const currentHorizon = horizons.find((h) => h.id === horizon);
  const askedModel = params.get('model');
  const selectedModel =
    board.data?.models.find((m) => m.id === askedModel) ??
    board.data?.models.find((m) => m.id === board.data?.default_model) ??
    board.data?.models[0];
  const model = selectedModel?.id;
  const stock = params.get('stock')?.trim().toUpperCase() || null;

  const latest = usePredictionsLatest(model, horizon, allowed && Boolean(model));
  const stockHistory = usePredictionsStock(stock ?? undefined, model, horizon, allowed && Boolean(stock) && Boolean(model));
  const latestData = latest.data && latest.data.model === model && latest.data.horizon === horizon ? latest.data : undefined;
  const stockData =
    stockHistory.data && stockHistory.data.model === model && stockHistory.data.horizon === horizon
      ? stockHistory.data
      : undefined;

  const historySlotRef = useRef<HTMLDivElement>(null);
  const historyHeadingRef = useRef<HTMLHeadingElement>(null);
  const latestRef = useRef<HTMLDivElement>(null);
  const pendingPickRef = useRef(false);
  const initialDeepLinkRef = useRef(Boolean(params.get('stock')?.trim()));
  const restoreStockRef = useRef<string | null>(null);
  const [pickSeq, setPickSeq] = useState(0);

  const updateParams = (patch: Partial<{ horizon: PredictionHorizonId; model: string; stock: string | null }>) => {
    const next = new URLSearchParams(params);
    if (patch.horizon !== undefined) next.set('horizon', patch.horizon);
    if (patch.model !== undefined) next.set('model', patch.model);
    if (patch.stock === null) next.delete('stock');
    else if (patch.stock !== undefined) next.set('stock', patch.stock);
    setParams(next, { replace: true });
  };

  const handleSelectStock = (symbol: string) => {
    pendingPickRef.current = true;
    initialDeepLinkRef.current = false;
    restoreStockRef.current = null;
    if (!historyOpen) tiles.setOpen('predictions.history', true);
    updateParams({ stock: symbol });
    setPickSeq((n) => n + 1);
  };

  const handleCloseStock = () => {
    restoreStockRef.current = stock;
    pendingPickRef.current = false;
    updateParams({ stock: null });
  };

  const showHistorySlot = Boolean(stock && model);

  useEffect(() => {
    if (!showHistorySlot) return;
    if (pendingPickRef.current) {
      if (!historyOpen) return;
      pendingPickRef.current = false;
      historySlotRef.current?.scrollIntoView?.({ behavior: scrollBehavior(), block: 'start' });
      historyHeadingRef.current?.focus({ preventScroll: true });
    } else if (initialDeepLinkRef.current) {
      initialDeepLinkRef.current = false;
      historySlotRef.current?.scrollIntoView?.({ behavior: scrollBehavior(), block: 'start' });
    }
  }, [showHistorySlot, stock, pickSeq, historyOpen]);

  useEffect(() => {
    if (stock !== null || restoreStockRef.current === null) return;
    const symbol = restoreStockRef.current;
    restoreStockRef.current = null;
    const buttons = latestRef.current?.querySelectorAll<HTMLButtonElement>('button[data-stock-symbol]') ?? [];
    for (const btn of buttons) {
      if (btn.dataset.stockSymbol === symbol) {
        btn.scrollIntoView?.({ behavior: scrollBehavior(), block: 'center' });
        btn.focus({ preventScroll: true });
        return;
      }
    }
  }, [stock]);

  if (me !== undefined && !allowed) {
    return (
      <div className={styles.page}>
        <header className={styles.header}>
          <div className={styles.titles}>
            <h1 className={styles.title}>Predictions</h1>
          </div>
        </header>
        <EmptyState title="Predictions aren't available for this account">
          Your account doesn&apos;t have access to model predictions right now.
        </EmptyState>
      </div>
    );
  }

  if (board.isError && isForbidden(board.error)) {
    return (
      <div className={styles.page}>
        <header className={styles.header}>
          <div className={styles.titles}>
            <h1 className={styles.title}>Predictions</h1>
          </div>
        </header>
        <EmptyState title="Predictions aren't available for this account">
          You don&apos;t have permission to view model predictions.
        </EmptyState>
      </div>
    );
  }

  const horizonOptions: ReadonlyArray<RangePickerOption<PredictionHorizonId>> = horizons.map((h) => ({
    value: h.id,
    label: h.id,
    name: h.experimental ? `${h.id} (Experimental)` : h.id,
  }));

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.titles}>
          <h1 className={styles.title}>Predictions</h1>
          {board.data?.as_of && <p className={styles.sub}>{`Close of ${sessionDate(board.data.as_of)}`}</p>}
        </div>
        <div className={styles.controls}>
          <RangePicker
            label="Horizon"
            value={horizon}
            onValueChange={(next) => updateParams({ horizon: next })}
            options={horizonOptions}
            align="end"
          />
          {currentHorizon?.experimental && <span className={styles.badge}>Experimental</span>}
        </div>
      </header>

      <p className={styles.note}>{PREDICTION_DRIFT_NOTE}</p>

      {board.data && board.data.models.length > 0 && model && (
        <ModelPicker
          models={board.data.models}
          value={model}
          onValueChange={(id) => updateParams({ model: id })}
        />
      )}

      {board.isError && !board.data ? (
        <PanelError error={board.error} onRetry={() => void board.refetch()} />
      ) : board.data && board.data.models.length === 0 ? (
        <EmptyState title="No prediction models yet">Models appear here once a run finishes.</EmptyState>
      ) : (
        <LeaderboardPanel
          models={board.data?.models ?? []}
          horizon={horizon}
          experimental={Boolean(currentHorizon?.experimental)}
          selectedModel={model ?? ''}
          loading={!board.data}
          onSelectModel={(id) => updateParams({ model: id })}
          onRetry={() => void board.refetch()}
        />
      )}

      {showHistorySlot && stock && (
        <div ref={historySlotRef} className={styles.historySlot} data-closed={historyOpen ? undefined : 'true'}>
          <StockPredictionsPanel
            symbol={stock}
            horizon={horizon}
            modelLabel={selectedModel?.label}
            history={stockData}
            loading={!stockData && !stockHistory.isError}
            error={stockHistory.isError && !stockData ? stockHistory.error : undefined}
            headingRef={historyHeadingRef}
            onClear={handleCloseStock}
            onRetry={() => void stockHistory.refetch()}
          />
        </div>
      )}

      {model && (
        <div ref={latestRef}>
          {latest.isError && !latestData ? (
            isForbidden(latest.error) ? (
              <EmptyState title="Predictions aren't available for this account">
                You don&apos;t have permission to view model predictions.
              </EmptyState>
            ) : (
              <PanelError error={latest.error} onRetry={() => void latest.refetch()} />
            )
          ) : (
            <LatestGuessesPanel
              latest={latestData}
              horizon={horizon}
              modelLabel={selectedModel?.label}
              loading={!latestData}
              search={search}
              onSearchChange={setSearch}
              selectedStock={stock}
              onSelectStock={handleSelectStock}
              onRetry={() => void latest.refetch()}
            />
          )}
        </div>
      )}

      <p className={styles.advice}>{NOT_ADVICE}</p>
    </div>
  );
}
