import { AlertTriangle, CheckCircle2, LoaderCircle, RefreshCw } from 'lucide-react';
import { env } from '../../env';
import { isRetryingModel, useChatStatus } from '../../features/assistant/queries';
import { useServiceStatus, type ServiceHealth } from '../services/serviceStatus';
import styles from './ServiceBanner.module.css';

interface ServicePillProps {
  name: 'UI' | 'Data' | 'AI' | 'Model';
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
export function ServiceBanner({
  onlyWhenDegraded = false,
  modelUnreachable = false,
  modelRetrying = false,
}: {
  onlyWhenDegraded?: boolean;
  /** AI answers, but Ollama or its model doesn't. */
  modelUnreachable?: boolean;
  /** The model is still being asked for automatically. Data and AI always are. */
  modelRetrying?: boolean;
}) {
  const { data, ai, checking, retry } = useServiceStatus();

  if (env.dataMode === 'sample') return null;

  const serviceDown = data === 'unreachable' || ai === 'unreachable';
  const degraded = serviceDown || modelUnreachable;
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
        {modelUnreachable && <ServicePill name="Model" state="unreachable" />}
        {(serviceDown || modelRetrying) && <span className={styles.note}>Retrying automatically.</span>}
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

/** The banner inside the signed-in app. Only there can it ask about the model: that check needs a session. */
export function AppServiceBanner() {
  const { aiUnavailable, dataUnavailable } = useServiceStatus();
  const model = useChatStatus({ watch: true });
  // While AI or Data is down the last known answer is old, and their own state says enough.
  const modelUnreachable = !aiUnavailable && !dataUnavailable && model.data?.available === false;
  return <ServiceBanner modelUnreachable={modelUnreachable} modelRetrying={modelUnreachable && isRetryingModel(model.data)} />;
}
