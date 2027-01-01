import { memo, useId } from 'react';
import { VisuallyHidden } from '../../components/VisuallyHidden';
import { SUGGESTIONS_HEADING } from './copy';
import styles from './SuggestedQuestions.module.css';

interface SuggestedQuestionsProps {
  suggestions: readonly string[];
  onPick: (prompt: string) => void;
}

/** Optional follow-up buttons under the newest complete answer. Clicking asks at once. */
export const SuggestedQuestions = memo(function SuggestedQuestions({
  suggestions,
  onPick,
}: SuggestedQuestionsProps) {
  const headingId = useId();
  if (suggestions.length === 0) return null;
  return (
    <section className={styles.root} aria-labelledby={headingId}>
      <h2 id={headingId} className={styles.heading}>
        <VisuallyHidden>{SUGGESTIONS_HEADING}</VisuallyHidden>
      </h2>
      <ul className={styles.list}>
        {suggestions.map((prompt) => (
          <li key={prompt}>
            <button type="button" className={styles.prompt} onClick={() => onPick(prompt)}>
              {prompt}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
});
