import { Search, X } from 'lucide-react';
import { useRef, type RefObject } from 'react';
import styles from './SearchField.module.css';

interface SearchFieldProps {
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder?: string;
  inputRef?: RefObject<HTMLInputElement>;
  className?: string;
}

/** Search input with a magnifier icon and a clear button that returns focus to the field. */
export function SearchField({ value, onChange, label, placeholder, inputRef, className }: SearchFieldProps) {
  const localRef = useRef<HTMLInputElement>(null);
  const ref = inputRef ?? localRef;
  return (
    <div className={className ? `${styles.search} ${className}` : styles.search}>
      <Search className={styles.icon} size={16} strokeWidth={1.5} aria-hidden />
      <input
        ref={ref}
        type="search"
        className={styles.input}
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete="off"
        spellCheck={false}
      />
      {value !== '' && (
        <button
          type="button"
          className={styles.clear}
          aria-label="Clear search"
          onClick={() => {
            onChange('');
            ref.current?.focus();
          }}
        >
          <X size={14} strokeWidth={1.5} aria-hidden />
        </button>
      )}
    </div>
  );
}
