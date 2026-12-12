import { useParams } from 'react-router-dom';
import { EmptyState } from '../components/EmptyState';
import { PanelError } from '../components/PanelError';
import { Skeleton } from '../components/Skeleton';
import { useNiftyHistory, useStockHistory } from '../data/queries';
import { ChartWorkspace } from '../features/chart/ChartWorkspace';
import { usePref } from '../lib/prefs/usePref';
import styles from './Stock.module.css';

/** For now the title and the chart; the header, dock and the rest of the page are built on top of this. */
export default function Stock() {
  const { symbol = '' } = useParams();
  const history = useStockHistory(symbol);
  const nifty = useNiftyHistory();
  const [, , layoutStatus] = usePref('layouts');
  const name = symbol.toUpperCase();

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>{name}</h1>
      <div className={styles.body}>
        {(history.isPending || layoutStatus === 'loading') && !history.isError && <Skeleton height="100%" />}
        {history.isError && (
          <PanelError error={history.error} onRetry={() => void history.refetch()} dataUpdatedAt={history.dataUpdatedAt} />
        )}
        {history.data && history.data.bars.length === 0 && (
          <EmptyState title="No price history yet">Prices appear once the warehouse holds sessions for {name}.</EmptyState>
        )}
        {/* The saved layouts are what the chart starts from (`useLayouts` reads and saves them), so it waits until they are known. */}
        {history.data && history.data.bars.length > 0 && layoutStatus !== 'loading' && (
          <ChartWorkspace
            key={name}
            symbol={name}
            bars={history.data.bars}
            nifty={nifty.data?.bars}
          />
        )}
      </div>
    </div>
  );
}
