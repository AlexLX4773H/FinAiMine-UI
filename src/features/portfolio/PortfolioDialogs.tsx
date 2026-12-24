import { useId, useState, type FormEvent, type RefObject } from 'react';
import { toast } from 'sonner';
import button from '../../components/button.module.css';
import { Modal } from '../../components/Modal';
import type { PortfolioItem } from '../../data/contract';
import { ActionError } from '../../data/errors';
import { useDeletePortfolio, useRenamePortfolio } from '../../data/queries';
import upload from '../holdings-upload/HoldingsUpload.module.css';
import { plural } from './holdings';

interface DialogProps {
  portfolio: PortfolioItem;
  restoreTo: RefObject<HTMLElement | null>;
  onClose: () => void;
}

const UNREACHABLE = "FinAiMine can't be reached right now. Try again in a moment.";
const messageOf = (error: unknown) => (error instanceof ActionError ? error.message : UNREACHABLE);

export function RenameDialog({ portfolio, restoreTo, onClose }: DialogProps) {
  const [name, setName] = useState(portfolio.name);
  const rename = useRenamePortfolio();
  const id = useId();
  const clean = name.trim().replace(/\s+/g, ' ');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (clean === '' || rename.isPending) return;
    if (clean === portfolio.name) onClose();
    else rename.mutate({ id: portfolio.id, version: portfolio.version, name: clean }, { onSuccess: onClose });
  };
  return (
    <Modal title="Rename portfolio" onClose={onClose} busy={rename.isPending} restoreTo={restoreTo}>
      <form className={upload.password} onSubmit={submit}>
        <label htmlFor={id}>Name</label>
        <input id={id} className={upload.input} value={name} maxLength={60} autoFocus onChange={(e) => setName(e.target.value)} />
        {rename.isError && (
          <p className={upload.error} role="alert">
            {messageOf(rename.error)}
          </p>
        )}
        <div className={upload.passwordActions}>
          <button type="button" className={button.tool} disabled={rename.isPending} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className={button.primary} disabled={clean === '' || rename.isPending}>
            {rename.isPending ? 'Renaming…' : 'Rename'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function DeleteDialog({ portfolio, restoreTo, onClose, onDeleted }: DialogProps & { onDeleted: () => void }) {
  const remove = useDeletePortfolio();
  const confirm = async () => {
    try {
      await remove.mutateAsync({ id: portfolio.id, version: portfolio.version });
    } catch {
      return; // shown below, from the mutation
    }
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
