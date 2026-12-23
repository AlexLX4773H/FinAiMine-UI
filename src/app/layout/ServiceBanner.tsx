import { AlertTriangle, CheckCircle2, LoaderCircle, RefreshCw } from 'lucide-react';
import { env } from '../../env';
import { useServiceStatus, type ServiceHealth } from '../services/serviceStatus';
import styles from './ServiceBanner.module.css';

interface ServicePillProps {
  name: 'UI' | 'Data' | 'AI';
  state: ServiceHealth;
}

function stateLabel(state: ServiceHealth): string {
  switch (state) {
    case 'reachable':
      return 'Reachable';
    case 'unreachable':
      return 'Unreachable';
    case 'checking':
      return 'Checking\u2026';
    default: {
      const unreachable: never = state;
      return unreachable;
    }
  }
}

function ServicePill({ name, state }: ServicePillProps) {
  const Icon = state === 'reachable' ? CheckCircle2 : state === 'unreachable' ? AlertTriangle : LoaderCircle;
  return (
    <span className={styles.service} data-state={state}>
      <Icon size={14} strokeWidth={1.75} aria-hidden className={styles.icon} />
      <span className={styles.name}>{name}</span>
      <span className={styles.value}>{stateLabel(state)}</span>
    </span>
  );
}

/**
 * Slim status banner under the top bar showing Data and AI reachability independently,
 * with manual Retry and automatic recovery when either service is unreachable.
 * Hidden in sample mode, where no backend services are called.
 */
export function ServiceBanner({ onlyWhenDegraded = false }: { onlyWhenDegraded?: boolean }) {
  const { data, ai, checking, retry } = useServiceStatus();

  if (env.dataMode === 'sample') return null;

  const degraded = data === 'unreachable' || ai === 'unreachable';
  if (onlyWhenDegraded && !degraded) return null;

  const anyChecking = data === 'checking' || ai === 'checking' || checking;

  return (
    <section
      className={styles.banner}
      data-degraded={degraded}
      aria-label="Service status"
      role={degraded ? 'alert' : 'status'}
    >
      <div className={styles.statuses}>
        <ServicePill name="UI" state="reachable" />
        <ServicePill name="Data" state={data} />
        <ServicePill name="AI" state={ai} />
        {degraded && <span className={styles.note}>Retrying automatically.</span>}
      </div>
      <button
        type="button"
        className={styles.retry}
        disabled={anyChecking}
        onClick={retry}
      >
        <RefreshCw size={12} strokeWidth={1.75} aria-hidden />
        {anyChecking ? 'Checking\u2026' : 'Retry'}
      </button>
    </section>
  );
}
