import { memo } from 'react';
import { AI_UNREACHABLE, DATA_REQUIRED_FOR_CHAT, MODEL_ASLEEP, MODEL_OFFLINE } from './copy';
import styles from './ModelNotice.module.css';

export type ModelState = 'ready' | 'asleep' | 'offline' | 'ai-unreachable' | 'data-unreachable';

/** Above the composer: nothing when ready, a quiet note when asleep, a notice when unavailable. */
export const ModelNotice = memo(function ModelNotice({ state }: { state: ModelState }) {
  switch (state) {
    case 'ready':
      return null;
    case 'asleep':
      return (
        <p className={styles.note} role="status">
          {MODEL_ASLEEP}
        </p>
      );
    case 'offline':
      return (
        <p className={styles.offline} role="status">
          {MODEL_OFFLINE}
        </p>
      );
    case 'ai-unreachable':
      return (
        <p className={styles.offline} role="alert">
          {AI_UNREACHABLE}
        </p>
      );
    case 'data-unreachable':
      return (
        <p className={styles.offline} role="alert">
          {DATA_REQUIRED_FOR_CHAT}
        </p>
      );
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
});
