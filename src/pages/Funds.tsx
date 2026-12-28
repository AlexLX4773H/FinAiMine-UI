import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useBand } from '../app/layout/bands';
import button from '../components/button.module.css';
import { DataTable, type SortState } from '../components/DataTable';
import { EmptyState } from '../components/EmptyState';
import { PanelError } from '../components/PanelError';
import { Skeleton } from '../components/Skeleton';
import { useFunds } from '../data/queries';
import { fundColumns } from '../features/funds/columns';
import { sessionDate } from '../lib/format';
import styles from './Funds.module.css';

const BY_NAME: SortState = { id: 'name', dir: 'asc' };

/** The funds the warehouse tracks, as a table that sorts by any column. A fund's page opens from its row. */
export default function Funds() {
  const query = useFunds();
  const navigate = useNavigate();
  const { data, isError } = query;
  const phone = useBand() === 'mobile';
  const [sort, setSort] = useState<SortState>(BY_NAME);
  const retry = () => void query.refetch();

  const table = (
    <>
      <p className={styles.count} role="status">
        {data ? `${data.funds.length} ${data.funds.length === 1 ? 'fund' : 'funds'}` : <Skeleton width={72} height={16} />}
      </p>
      <div className={styles.panel}>
        {data && data.funds.length === 0 ? (
          <EmptyState>No funds are in the warehouse yet.</EmptyState>
        ) : (
          <DataTable
            label="Funds"
            columns={fundColumns(phone)}
            rows={data?.funds ?? []}
            getKey={(r) => r.code}
            sort={sort}
            onSortChange={setSort}
            onRowActivate={(r) => void navigate(`/funds/${encodeURIComponent(r.code)}`)}
            loading={!data}
          />
        )}
      </div>
    </>
  );

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>Funds</h1>
        {/* The date of the latest NAV. Each row has its own, and can be older. */}
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--space-3)' }}>
          {data ? (
            data.as_of && <p className={styles.asOf}>{`NAV of ${sessionDate(data.as_of)}`}</p>
          ) : (
            !isError && <Skeleton width={152} height={16} />
          )}
          <Link to="/funds/calculator" className={button.tool} style={{ textDecoration: 'none' }}>
            Funds Calculator
          </Link>
        </div>
      </header>
      {isError && !data ? (
        <div className={styles.failure}>
          <PanelError error={query.error} onRetry={retry} />
        </div>
      ) : isError ? (
        <PanelError error={query.error} onRetry={retry} dataUpdatedAt={query.dataUpdatedAt}>
          {table}
        </PanelError>
      ) : (
        table
      )}
    </div>
  );
}
