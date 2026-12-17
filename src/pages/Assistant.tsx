import styles from './Assistant.module.css';

/** The four starting-prompt groups from the design (§8.7). Plain text: nothing here is a control. */
const STARTING_PROMPTS: ReadonlyArray<{ label: string; prompt: string }> = [
  { label: 'Stocks', prompt: 'How did RELIANCE do against the Nifty this year?' },
  { label: 'Funds', prompt: "Compare my funds' 3-year returns." },
  { label: 'Learning to invest', prompt: 'What does delivery % tell me?' },
  { label: 'What to watch out for', prompt: 'What are the risks of buying after a big delivery spike?' },
];

export default function Assistant() {
  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Assistant</h1>
      <p className={styles.note}>Coming in a later release</p>
      {STARTING_PROMPTS.map(({ label, prompt }) => (
        <section key={label} className={styles.group}>
          <h2 className={styles.label}>{label}</h2>
          <p className={styles.prompt}>{prompt}</p>
        </section>
      ))}
    </div>
  );
}
