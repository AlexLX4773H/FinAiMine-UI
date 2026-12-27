import { FileUp } from 'lucide-react';
import { useEffect, useId, useRef, useState, type DragEvent, type FormEvent, type RefObject } from 'react';
import { toast } from 'sonner';
import button from '../../components/button.module.css';
import { Modal } from '../../components/Modal';
import type { PortfolioItem } from '../../data/contract';
import { ActionError } from '../../data/errors';
import { useMatchHoldings, useMe, useSavePortfolio, useTrackHoldings } from '../../data/queries';
import { ACCEPTED, readHoldingsFile } from '../holdings-file/readHoldingsFile';
import styles from './HoldingsUpload.module.css';
import { normalisePortfolioName, validatePortfolioName } from './privacy';
import {
  badCost,
  badQuantity,
  buildReview,
  isPicked,
  PROBLEMS,
  quantityTooLarge,
  repeatedKeys,
  toHoldings,
  toQueries,
  untracked,
  type ReviewRow,
  type UnmatchedRow,
  type UploadMode,
} from './review';
import { ReviewList } from './ReviewList';

const UNREACHABLE = "FinAiMine can't be reached right now. Try again in a moment.";

type Step =
  | { name: 'pick'; error?: string }
  | { name: 'reading' }
  | { name: 'password'; file: File; wrong: boolean }
  | { name: 'matching' }
  | { name: 'review'; notes: string[]; unmatched: UnmatchedRow[] };

interface HoldingsUploadProps {
  mode: UploadMode;
  /** The person's portfolios, to check a new portfolio's name is free. Not used when tracking. */
  portfolios?: readonly PortfolioItem[];
  /** The portfolio this upload is to replace. When omitted in portfolio mode, the upload always creates a new portfolio. */
  target?: PortfolioItem;
  maxPortfolios?: number;
  restoreTo?: RefObject<HTMLElement | null>;
  onClose: () => void;
  /** Saved, with the portfolio to show. */
  onSaved?: (portfolio: PortfolioItem) => void;
}

const messageOf = (error: unknown) => (error instanceof ActionError ? error.message : UNREACHABLE);
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Reads a broker's file and turns it into a portfolio, or into tracking requests. The file is read here in the browser;
 * the server is sent only what identifies each row, and later what the person confirmed.
 */
export function HoldingsUpload({ mode, portfolios = [], target, maxPortfolios = Infinity, restoreTo, onClose, onSaved }: HoldingsUploadProps) {
  const tracking = mode === 'tracking';
  const asksName = !tracking && !target;
  const full = asksName && portfolios.length >= maxPortfolios;
  const me = useMe().data;
  const currentUser = me?.username;
  const currentAccountId = me?.account_id;
  const ownerRef = useRef<{ username: string; accountId: string } | null>(
    currentUser && currentAccountId ? { username: currentUser, accountId: currentAccountId } : null,
  );
  if (ownerRef.current === null && currentUser && currentAccountId) {
    ownerRef.current = { username: currentUser, accountId: currentAccountId };
  }
  const currentIdentityRef = useRef({ username: currentUser, accountId: currentAccountId });
  currentIdentityRef.current = { username: currentUser, accountId: currentAccountId };
  const mountedRef = useRef(true);

  const [step, setStep] = useState<Step>({ name: 'pick' });
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [password, setPassword] = useState('');
  const [dragging, setDragging] = useState(false);
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [request, setRequest] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const picker = useRef<HTMLInputElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const run = useRef<AbortController | null>(null);
  const ids = { password: useId(), name: useId() };
  const match = useMatchHoldings();
  const save = useSavePortfolio();
  const track = useTrackHoldings();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      run.current?.abort();
    };
  }, []);

  const isOwnerActive = () => {
    const owner = ownerRef.current;
    const active = currentIdentityRef.current;
    return (
      mountedRef.current &&
      owner !== null &&
      (active.username === undefined || active.username === owner.username) &&
      (active.accountId === undefined || active.accountId === owner.accountId)
    );
  };

  const start = async (file: File, secret?: string) => {
    const owner = ownerRef.current;
    if (!owner) {
      setStep({ name: 'pick', error: UNREACHABLE });
      return;
    }
    run.current?.abort();
    const current = new AbortController();
    run.current = current;
    setSaveError(null);
    setStep({ name: 'reading' });
    const outcome = await readHoldingsFile(file, secret, current.signal);
    if (current.signal.aborted || !isOwnerActive()) return;
    if (outcome.status === 'password') {
      setStep({ name: 'password', file, wrong: outcome.wrong });
      return;
    }
    setPassword('');
    if (outcome.status === 'problem') {
      setStep({ name: 'pick', error: PROBLEMS[outcome.problem] });
      return;
    }
    const { rows: found, notes } = outcome.holdings;
    if (found.length === 0) {
      setStep({ name: 'pick', error: 'Every holding in that file has a quantity of zero.' });
      return;
    }
    setStep({ name: 'matching' });
    try {
      const queries = toQueries(found);
      const answer =
        queries.length === 0
          ? { lists_date: null, rows: [] }
          : await match.mutateAsync({ rows: queries, expectedUser: owner.username, expectedAccountId: owner.accountId });
      if (current.signal.aborted || !isOwnerActive()) return;
      const review = buildReview(found, answer);
      setRows(
        // To track, only what isn't tracked yet starts out selected.
        tracking ? review.rows.map((r) => ({ ...r, include: r.candidates.find((c) => c.key === r.key)?.tracking === 'none' })) : review.rows,
      );
      setStep({ name: 'review', notes: tracking ? [] : notes, unmatched: review.unmatched });
    } catch (error) {
      if (!current.signal.aborted && isOwnerActive()) setStep({ name: 'pick', error: messageOf(error) });
    }
  };

  const drop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file) void start(file);
  };

  const submitPassword = (event: FormEvent) => {
    event.preventDefault();
    if (step.name === 'password' && password) void start(step.file, password);
  };

  const picked = rows.filter(isPicked);
  const wanted = untracked(rows);
  const tooLarge = tracking ? 0 : picked.filter(quantityTooLarge).length;
  const wrong = tracking ? 0 : picked.filter((r) => badQuantity(r) || badCost(r)).length;
  const rowError =
    tooLarge > 0 && wrong === tooLarge
      ? `${count(tooLarge, 'row has', 'rows have')} a quantity that looks like an account number.`
      : tooLarge > 0
        ? `${count(tooLarge, 'row has', 'rows have')} a quantity that looks like an account number, and ${count(wrong - tooLarge, 'other row has', 'other rows have')} a quantity or cost that isn't a number.`
        : wrong > 0
          ? `${count(wrong, 'row has', 'rows have')} a quantity or cost that isn't a number.`
          : null;
  const cleanName = normalisePortfolioName(name);
  const canSave = tracking ? wanted.length > 0 : picked.length > 0 && wrong === 0 && !full;

  const requestAll = async (keys: string[], owner: { username: string; accountId: string }): Promise<string> => {
    const created = (
      await track.mutateAsync({ keys, expectedUser: owner.username, expectedAccountId: owner.accountId })
    ).filter((r) => r.created).length;
    return created > 0 ? `Requested tracking for ${count(created, 'holding', 'holdings')}.` : 'Everything was already requested.';
  };

  const submit = async () => {
    if (!canSave || saving) return;
    if (asksName) {
      const problem = validatePortfolioName(
        name,
        portfolios.map((p) => p.name),
      );
      if (problem) {
        setNameError(problem);
        nameInput.current?.focus();
        return;
      }
    }
    const owner = ownerRef.current;
    if (!owner || !isOwnerActive()) return;
    setSaving(true);
    setSaveError(null);
    setNameError(null);
    try {
      if (tracking) {
        const message = await requestAll(wanted, owner);
        if (!isOwnerActive()) return;
        toast.success(message);
        onClose();
        return;
      }
      const holdings = toHoldings(rows);
      const saved = await save.mutateAsync({
        replace: target ? { id: target.id, version: target.version } : null,
        name: cleanName,
        holdings,
        expectedUser: owner.username,
        expectedAccountId: owner.accountId,
      });
      if (!isOwnerActive()) return;
      const done = `Saved ${count(holdings.length, 'holding', 'holdings')} in ${saved.name}.`;
      try {
        if (request && wanted.length > 0) {
          const requested = await requestAll(wanted, owner);
          if (!isOwnerActive()) return;
          toast.success(`${done} ${requested}`);
        } else {
          toast.success(done);
        }
      } catch (error) {
        if (!isOwnerActive()) return;
        // The portfolio is safe; the page keeps offering the request.
        toast.error(`${done} Tracking couldn't be requested: ${messageOf(error)}`);
      }
      onSaved?.(saved);
      onClose();
    } catch (error) {
      if (!isOwnerActive()) return;
      setSaveError(messageOf(error));
      setSaving(false);
    }
  };

  const nameField = asksName ? (
    <div className={styles.field}>
      <label htmlFor={ids.name}>Portfolio name</label>
      <input
        ref={nameInput}
        id={ids.name}
        className={styles.input}
        value={name}
        placeholder="Groww, long term"
        autoComplete="off"
        disabled={saving}
        required
        aria-invalid={nameError !== null || undefined}
        aria-describedby={nameError ? `${ids.name}-error` : undefined}
        onChange={(e) => {
          setName(e.target.value);
          if (nameError) setNameError(null);
        }}
      />
      {nameError && (
        <p id={`${ids.name}-error`} className={styles.fieldError} role="alert">
          {nameError}
        </p>
      )}
    </div>
  ) : null;

  const title = tracking ? 'Track from a file' : target ? `Replace ${target.name}` : 'Upload holdings';
  const review = step.name === 'review';
  const action = tracking
    ? `Request tracking for ${wanted.length}`
    : target
      ? `Replace with ${count(toHoldings(rows).length, 'holding', 'holdings')}`
      : `Save ${count(toHoldings(rows).length, 'holding', 'holdings')}`;

  return (
    <Modal
      title={title}
      onClose={onClose}
      busy={saving}
      wide={review}
      restoreTo={restoreTo}
      footer={
        review ? (
          <>
            {(saveError ?? rowError) && (
              <p className={styles.footError} role="alert">
                {saveError ?? rowError}
              </p>
            )}
            <button type="button" className={button.tool} disabled={saving} onClick={() => setStep({ name: 'pick' })}>
              Choose another file
            </button>
            <button type="button" className={button.primary} disabled={!canSave || saving} onClick={() => void submit()}>
              {saving ? 'Saving…' : action}
            </button>
          </>
        ) : undefined
      }
    >
      {step.name === 'pick' && (
        <div className={styles.pick}>
          {nameField}
          {full && (
            <p className={styles.error} role="alert">
              {`You can keep up to ${maxPortfolios} portfolios. Delete one to add another.`}
            </p>
          )}
          {step.error && (
            <p className={styles.error} role="alert">
              {step.error}
            </p>
          )}
          <div
            className={styles.drop}
            data-dragging={dragging || undefined}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={drop}
          >
            <FileUp size={24} strokeWidth={1.5} aria-hidden="true" />
            <p className={styles.dropText}>Drop a file here, or</p>
            <button type="button" className={button.primary} onClick={() => picker.current?.click()}>
              Choose a file
            </button>
            <input
              ref={picker}
              type="file"
              className={styles.file}
              accept={ACCEPTED}
              tabIndex={-1}
              aria-label="Holdings file"
              onChange={(e) => {
                const file = e.target.files?.[0];
                // Cleared, so choosing the same file again after a fix is still a change.
                e.target.value = '';
                if (file) void start(file);
              }}
            />
          </div>
          <dl className={styles.help}>
            <dt>What works</dt>
            <dd>
              {tracking
                ? 'A list of symbols or ISINs, or a holdings report, as CSV, Excel or PDF.'
                : 'The holdings report from your broker or fund app (Zerodha, Groww, Upstox, Angel One and others) as CSV, Excel or PDF, or a CAMS, KFintech, NSDL or CDSL account statement.'}
            </dd>
            <dt>What is sent</dt>
            <dd>
              {tracking
                ? 'The file is read in this browser and stays on this device. FinAiMine gets only the identifying codes and names from the holdings rows.'
                : "The file is read in this browser and stays on this device. FinAiMine gets only the identifying codes and names from the holdings rows, then the quantities and costs you confirm. Other dashboard users can't see them."}
            </dd>
          </dl>
        </div>
      )}

      {(step.name === 'reading' || step.name === 'matching') && (
        <p className={styles.progress} role="status">
          {step.name === 'reading' ? 'Reading the file…' : 'Matching the holdings with the NSE, BSE and AMFI lists…'}
        </p>
      )}

      {step.name === 'password' && (
        <form className={styles.password} onSubmit={submitPassword}>
          <label htmlFor={ids.password}>{`${step.file.name} needs its password`}</label>
          <input
            id={ids.password}
            type="password"
            className={styles.input}
            value={password}
            autoComplete="off"
            autoFocus
            aria-describedby={`${ids.password}-hint`}
            aria-invalid={step.wrong || undefined}
            onChange={(e) => setPassword(e.target.value)}
          />
          {step.wrong && (
            <p className={styles.error} role="alert">
              That password didn't open it. Try again.
            </p>
          )}
          <p id={`${ids.password}-hint`} className={styles.meta}>
            Statements often use your PAN in capitals. The password is used in this browser only and isn't kept.
          </p>
          <div className={styles.passwordActions}>
            <button type="button" className={button.tool} onClick={() => setStep({ name: 'pick' })}>
              Choose another file
            </button>
            <button type="submit" className={button.primary} disabled={password === ''}>
              Open
            </button>
          </div>
        </form>
      )}

      {step.name === 'review' && (
        <div className={styles.review}>
          {asksName && (
            <div className={styles.target}>
              {nameField}
              {portfolios.length > 0 && (
                <p className={styles.meta}>All portfolios are added up in the total, so the same account saved twice counts twice.</p>
              )}
            </div>
          )}
          {!tracking && target && rows.length > 0 && (
            <p className={styles.meta}>{`Everything in ${target.name} is replaced by the holdings selected here.`}</p>
          )}
          <p className={styles.from} role="status">
            {`${count(rows.length + step.unmatched.length, 'holding', 'holdings')} found in the file.`}
          </p>
          {step.notes.length > 0 && (
            <ul className={styles.notes}>
              {step.notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          )}
          <ReviewList
            rows={rows}
            unmatched={step.unmatched}
            mode={mode}
            repeated={repeatedKeys(rows)}
            onChange={(index, patch) => setRows((all) => all.map((row, i) => (i === index ? { ...row, ...patch } : row)))}
            onAll={(include) => setRows((all) => all.map((row) => ({ ...row, include: include && row.key !== '' })))}
          />
          {!tracking && wanted.length > 0 && (
            <label className={styles.request}>
              <input type="checkbox" className={styles.check} checked={request} disabled={saving} onChange={(e) => setRequest(e.target.checked)} />
              <span>
                {`Request tracking for ${count(wanted.length, "holding that isn't", "holdings that aren't")} tracked yet`}
                <span className={styles.meta}>
                  The names are visible to the admin and to people with workspace access, not who asked or how much is held.
                </span>
              </span>
            </label>
          )}
          {tracking && rows.length > 0 && <p className={styles.meta}>The admin approves each request. Prices appear after the next daily refresh.</p>}
        </div>
      )}
    </Modal>
  );
}
