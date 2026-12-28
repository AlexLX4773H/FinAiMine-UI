import type { PredictionBoardModel } from '../../data/contract';
import styles from './Predictions.module.css';

interface ModelPickerProps {
  models: readonly PredictionBoardModel[];
  value: string;
  onValueChange: (modelId: string) => void;
}

/**
 * Picks which prediction model drives Latest guesses and stock history.
 * Active models appear first; historical/retired models sit in a separate group so deep links stay reachable.
 */
export function ModelPicker({ models, value, onValueChange }: ModelPickerProps) {
  const active = models.filter((m) => m.active);
  const historical = models.filter((m) => !m.active);
  const selected = models.find((m) => m.id === value);

  const renderOption = (m: PredictionBoardModel) => {
    const pressed = m.id === value;
    return (
      <button
        key={m.id}
        type="button"
        className={styles.pickerBtn}
        aria-pressed={pressed}
        title={`${m.label} (${m.version}) — ${m.description}`}
        onClick={() => onValueChange(m.id)}
      >
        <span>{m.label}</span>
        {!m.active && <span className={styles.pickerHistTag}>Historical</span>}
      </button>
    );
  };

  return (
    <div className={styles.pickerWrap} role="group" aria-label="Prediction model">
      <div className={styles.pickerRow}>
        {active.length > 0 && (
          <div className={styles.pickerGroup} role="group" aria-label="Active models">
            {active.map(renderOption)}
          </div>
        )}
        {historical.length > 0 && (
          <div className={styles.pickerGroup} role="group" aria-label="Historical models">
            <span className={styles.pickerGroupLabel}>Historical</span>
            {historical.map(renderOption)}
          </div>
        )}
      </div>
      {selected && (
        <p className={styles.pickerDesc}>
          <span className={styles.pickerSelectedName}>{`${selected.label} (${selected.version})`}</span>
          {` \u00B7 ${selected.description}`}
        </p>
      )}
    </div>
  );
}
