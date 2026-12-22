import { memo } from 'react';
import { EMPTY_LEAD, STARTING_PROMPTS } from './copy';
import styles from './StartingPrompts.module.css';

interface StartingPromptsProps {
  /** The model is not running: the prompts stay on the page but send nothing. */
  disabled: boolean;
  onPick: (prompt: string) => void;
}

/** The empty state: four groups of questions to start from. Each is a button that asks it. */
export const StartingPrompts = memo(function StartingPrompts({ disabled, onPick }: StartingPromptsProps) {
  return (
    <div className={styles.root}>
      <p className={styles.lead}>{EMPTY_LEAD}</p>
      {STARTING_PROMPTS.map(({ label, prompt }) => (
        <section key={label}>
          <h2 className={styles.label}>{label}</h2>
          <button
            type="button"
            className={styles.prompt}
            disabled={disabled}
            onClick={() => {
              if (!disabled) onPick(prompt);
            }}
          >
            {prompt}
          </button>
        </section>
      ))}
    </div>
  );
});
