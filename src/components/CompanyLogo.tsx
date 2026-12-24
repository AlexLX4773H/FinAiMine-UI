import { useState } from 'react';
import styles from './CompanyLogo.module.css';

interface CompanyLogoProps {
  /** An https link, or nothing when no logo is known. */
  url: string | null | undefined;
  /** The symbol or name the initials come from. */
  name: string;
  size?: number;
}

const STOP = new Set(['the', 'of', 'and']);

/** "HDFC Flexi Cap" is HF, "RELIANCE" is RE. */
export function initials(name: string): string {
  const words = (name.match(/[A-Za-z0-9]+/g) ?? []).filter((w) => !STOP.has(w.toLowerCase()));
  if (words.length === 0) return '';
  return (words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[1][0]).toUpperCase();
}

/**
 * A company's logo on a light tile (many are drawn dark on nothing), or its initials when there is none or it fails to
 * load. Always beside the name it belongs to, so it says nothing to a screen reader, and the initials are drawn by the
 * style sheet: as text they would be copied and found as part of the name ("TCTCS").
 */
export function CompanyLogo({ url, name, size = 20 }: CompanyLogoProps) {
  const [failed, setFailed] = useState<string | null>(null);
  const shown = url && url !== failed ? url : null;
  return (
    <span className={styles.tile} data-initials={shown ? undefined : initials(name)} style={{ width: size, height: size }} aria-hidden="true">
      {shown && (
        <img
          className={styles.image}
          src={shown}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          // The picture comes from another site: it is not told which page asked.
          referrerPolicy="no-referrer"
          onError={() => setFailed(shown)}
        />
      )}
    </span>
  );
}
