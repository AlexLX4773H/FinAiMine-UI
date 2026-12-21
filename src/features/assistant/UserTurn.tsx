import { memo } from 'react';
import type { ChatContext } from '../../data/contract';
import { CONTEXT_YOU_ASKED, contextText } from './copy';
import styles from './UserTurn.module.css';

interface UserTurnProps {
  text: string;
  context: ChatContext | null;
}

/** The question, right-aligned, with the context it was asked about when there was one. */
export const UserTurn = memo(function UserTurn({ text, context }: UserTurnProps) {
  return (
    <div className={styles.row}>
      <article className={styles.turn} aria-label={CONTEXT_YOU_ASKED}>
        {context && <p className={styles.context}>{contextText(context)}</p>}
        <p className={styles.text}>{text}</p>
      </article>
    </div>
  );
});
