import { CompanyLogo } from '../../components/CompanyLogo';
import { badCost, badQuantity, chosen, REASONS, TRACKING_LABELS, type ReviewRow, type UnmatchedRow, type UploadMode } from './review';
import styles from './HoldingsUpload.module.css';

const TYPES = { EQUITY: 'Stock', ETF: 'ETF', MUTUALFUND: 'Fund' } as const;
const NO_NAME = 'Unnamed row';

/** What the file itself called a row. */
export function fileLabel(row: ReviewRow['file']): string {
  return row.name || row.symbol || row.isin || row.schemeCode || NO_NAME;
}

function doubtText(row: ReviewRow): string {
  if (row.doubt === 'name_only' || row.doubt === null) {
    return row.key ? `Matched by name from “${fileLabel(row.file)}”. Check it.` : `Which one is “${fileLabel(row.file)}”?`;
  }
  return `The ISIN in the file (${row.file.isin}) isn't listed. Matched by symbol. Check it.`;
}

interface RowProps {
  row: ReviewRow;
  mode: UploadMode;
  repeated: boolean;
  onChange: (patch: Partial<ReviewRow>) => void;
}

function Row({ row, mode, repeated, onChange }: RowProps) {
  const item = chosen(row);
  const label = item?.name ?? fileLabel(row.file);
  const code = item?.symbol ?? item?.scheme_code;
  const active = row.include && row.key !== '';
  return (
    <li className={styles.row} data-off={!row.include || undefined} data-doubt={row.doubt !== null || undefined}>
      <input
        type="checkbox"
        className={styles.check}
        checked={row.include}
        disabled={row.key === ''}
        aria-label={`Include ${label}`}
        onChange={(e) => onChange({ include: e.target.checked })}
      />
      <div className={styles.what}>
        {item && <CompanyLogo url={null} name={item.symbol ?? item.name} size={28} />}
        <div className={styles.whatText}>
          {row.doubt === null ? (
            <span className={styles.name}>{label}</span>
          ) : (
            <>
              <span className={styles.doubt}>{doubtText(row)}</span>
              <select
                className={styles.select}
                value={row.key}
                aria-label={`Match for ${fileLabel(row.file)}`}
                onChange={(e) => onChange({ key: e.target.value, include: e.target.value !== '' })}
              >
                <option value="">Leave it out</option>
                {row.candidates.map((c) => (
                  <option key={c.key} value={c.key}>
                    {`${c.name} (${c.symbol ?? c.scheme_code ?? c.exchange})`}
                  </option>
                ))}
              </select>
            </>
          )}
          <span className={styles.meta}>
            {item ? `${TYPES[item.type]} · ${code} · ${item.exchange} · ` : ''}
            {row.file.where}
            {repeated && mode === 'portfolio' ? ' · listed more than once, added together' : ''}
          </span>
        </div>
      </div>
      {mode === 'portfolio' && (
        <>
          <label className={styles.figure}>
            <span className={styles.figureLabel}>Quantity</span>
            <input
              className={styles.number}
              inputMode="decimal"
              value={row.quantity}
              disabled={!active}
              aria-label={`Quantity of ${label}`}
              aria-invalid={(active && badQuantity(row)) || undefined}
              onChange={(e) => onChange({ quantity: e.target.value })}
            />
          </label>
          <label className={styles.figure}>
            <span className={styles.figureLabel}>Total paid, ₹</span>
            <input
              className={styles.number}
              inputMode="decimal"
              value={row.cost}
              placeholder="Not known"
              disabled={!active}
              aria-label={`Total paid for ${label}, in rupees`}
              aria-invalid={(active && badCost(row)) || undefined}
              onChange={(e) => onChange({ cost: e.target.value })}
            />
          </label>
        </>
      )}
      <span className={styles.state} data-state={item?.tracking}>
        {item ? TRACKING_LABELS[item.tracking] : ''}
      </span>
    </li>
  );
}

interface ReviewListProps {
  rows: readonly ReviewRow[];
  unmatched: readonly UnmatchedRow[];
  mode: UploadMode;
  repeated: ReadonlySet<string>;
  onChange: (index: number, patch: Partial<ReviewRow>) => void;
  onAll: (include: boolean) => void;
}

/** Every row of the file: the matched ones to check and correct, then the ones that can't be used and why. */
export function ReviewList({ rows, unmatched, mode, repeated, onChange, onAll }: ReviewListProps) {
  const on = rows.filter((r) => r.include).length;
  return (
    <>
      {rows.length > 0 && (
        <>
          <div className={styles.listHead} data-mode={mode}>
            <label className={styles.all}>
              <input
                type="checkbox"
                className={styles.check}
                checked={on === rows.length}
                ref={(el) => {
                  if (el) el.indeterminate = on > 0 && on < rows.length;
                }}
                onChange={(e) => onAll(e.target.checked)}
              />
              {`${on} of ${rows.length} selected`}
            </label>
            {mode === 'portfolio' && (
              <>
                <span className={styles.colFigure}>Quantity</span>
                <span className={styles.colFigure}>Total paid, ₹</span>
              </>
            )}
            <span className={styles.colState}>Tracking</span>
          </div>
          <ul className={styles.rows} data-mode={mode}>
            {rows.map((row, index) => (
              <Row key={row.file.row} row={row} mode={mode} repeated={repeated.has(row.key)} onChange={(patch) => onChange(index, patch)} />
            ))}
          </ul>
        </>
      )}
      {unmatched.length > 0 && (
        <details className={styles.unmatched} open={rows.length === 0 || unmatched.length <= 5}>
          <summary>{`${unmatched.length} ${unmatched.length === 1 ? 'row' : 'rows'} can't be used`}</summary>
          <ul>
            {unmatched.map(({ file, reason }) => (
              <li key={file.row}>
                <span className={styles.name}>{fileLabel(file)}</span>
                <span className={styles.meta}>{`${REASONS[reason]} (${file.where})`}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
