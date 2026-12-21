import { memo } from 'react';
import { MODEL_ASLEEP, MODEL_OFFLINE } from './copy';
import styles from './ModelNotice.module.css';

export type ModelState = 'ready' | 'asleep' | 'offline';

/** Above the composer: nothing when the model is ready, a quiet note when it is asleep, a notice when it is not running. */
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
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
});
