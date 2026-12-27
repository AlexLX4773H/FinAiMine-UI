import { useEffect, useId, useRef, useState, type FormEvent, type RefObject } from 'react';
import { toast } from 'sonner';
import button from '../../components/button.module.css';
import { Modal } from '../../components/Modal';
import type { PortfolioItem } from '../../data/contract';
import { ActionError } from '../../data/errors';
import { useDeletePortfolio, useMe, useRenamePortfolio } from '../../data/queries';
import upload from '../holdings-upload/HoldingsUpload.module.css';
import { normalisePortfolioName, validatePortfolioName } from '../holdings-upload/privacy';
import { plural } from './holdings';

interface DialogProps {
  portfolio: PortfolioItem;
  restoreTo: RefObject<HTMLElement | null>;
  onClose: () => void;
}

const UNREACHABLE = "FinAiMine can't be reached right now. Try again in a moment.";
const messageOf = (error: unknown) => (error instanceof ActionError ? error.message : UNREACHABLE);

export function RenameDialog({
  portfolio,
  portfolios,
  restoreTo,
  onClose,
}: DialogProps & { portfolios: readonly PortfolioItem[] }) {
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
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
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

  const [name, setName] = useState(portfolio.name);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const rename = useRenamePortfolio();
  const id = useId();
  const errorId = `${id}-error`;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (rename.isPending) return;
    const taken = portfolios.filter((p) => p.id !== portfolio.id).map((p) => p.name);
    const problem = validatePortfolioName(name, taken);
    if (problem) {
      setFieldError(problem);
      inputRef.current?.focus();
      return;
    }
    const clean = normalisePortfolioName(name);
    if (clean === portfolio.name) {
      onClose();
      return;
    }
    const owner = ownerRef.current;
    if (!owner || !isOwnerActive()) return;
    setFieldError(null);
    rename.mutate(
      { id: portfolio.id, version: portfolio.version, name: clean, expectedUser: owner.username, expectedAccountId: owner.accountId },
      {
        onSuccess: () => {
          if (isOwnerActive()) onClose();
        },
      },
    );
  };

  const shownError = fieldError ?? (rename.isError ? messageOf(rename.error) : null);

  return (
    <Modal title="Rename portfolio" onClose={onClose} busy={rename.isPending} restoreTo={restoreTo}>
      <form className={upload.password} onSubmit={submit} noValidate>
        <label htmlFor={id}>Name</label>
        <input
          ref={inputRef}
          id={id}
          className={upload.input}
          value={name}
          autoComplete="off"
          autoFocus
          aria-invalid={shownError !== null || undefined}
          aria-describedby={shownError ? errorId : undefined}
          onChange={(e) => {
            setName(e.target.value);
            if (fieldError) setFieldError(null);
          }}
        />
        {shownError && (
          <p id={errorId} className={upload.error} role="alert">
            {shownError}
          </p>
        )}
        <div className={upload.passwordActions}>
          <button type="button" className={button.tool} disabled={rename.isPending} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className={button.primary} disabled={rename.isPending}>
            {rename.isPending ? 'Renaming…' : 'Rename'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function DeleteDialog({ portfolio, restoreTo, onClose, onDeleted }: DialogProps & { onDeleted: () => void }) {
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
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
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

  const remove = useDeletePortfolio();
  const confirm = async () => {
    const owner = ownerRef.current;
    if (!owner || !isOwnerActive()) return;
    try {
      await remove.mutateAsync({
        id: portfolio.id,
        version: portfolio.version,
        expectedUser: owner.username,
        expectedAccountId: owner.accountId,
      });
    } catch {
      return; // shown below, from the mutation
    }
    if (!isOwnerActive()) return;
    toast.success(`Deleted ${portfolio.name}.`);
    onDeleted();
  };
  return (
    <Modal
      title={`Delete ${portfolio.name}?`}
      onClose={onClose}
      busy={remove.isPending}
      restoreTo={restoreTo}
      footer={
        <>
          <button type="button" className={button.tool} disabled={remove.isPending} onClick={onClose}>
            Keep it
          </button>
          <button type="button" className={button.danger} disabled={remove.isPending} onClick={() => void confirm()}>
            {remove.isPending ? 'Deleting…' : 'Delete portfolio'}
          </button>
        </>
      }
    >
      <p className={upload.from}>
        {`This removes ${plural(portfolio.holdings, 'holding', 'holdings')} with their quantities and costs, and can't be undone. What is tracked stays tracked.`}
      </p>
      {remove.isError && (
        <p className={upload.error} role="alert">
          {messageOf(remove.error)}
        </p>
      )}
    </Modal>
  );
}
