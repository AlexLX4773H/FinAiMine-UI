import { Link } from 'react-router-dom';
import { CompanyLogo } from '../../components/CompanyLogo';
import type { PortfolioHolding } from '../../data/contract';
import { holdingPage, shortName } from './holdings';
import styles from './Portfolio.module.css';

/** A holding's logo, its symbol or short name, and its full name under it, linked to its page when it has one. */
export function HoldingName({ holding, compact = false }: { holding: PortfolioHolding; compact?: boolean }) {
  const to = holdingPage(holding);
  const short = shortName(holding);
  // A fund's plan and option tell it from its neighbours, so they are what the second line is for.
  const rest = holding.symbol ? holding.name : holding.name.slice(short.length).replace(/^\s*(?:fund)?\s*-?\s*/i, '');
  return (
    <span className={styles.holding}>
      <CompanyLogo url={holding.logo_url} name={holding.name} size={compact ? 24 : 28} />
      <span className={styles.holdingText}>
        {to ? (
          <Link to={to} className={styles.holdingLink} title={holding.name}>
            {short}
          </Link>
        ) : (
          <span className={styles.holdingLink} title={holding.name}>
            {short}
          </span>
        )}
        {!compact && rest && <span className={styles.holdingRest}>{rest}</span>}
      </span>
    </span>
  );
}
