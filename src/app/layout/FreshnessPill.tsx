import * as Popover from '@radix-ui/react-popover';
import { useEffect, useState } from 'react';
import { useOverview } from '../../data/queries';
import { env } from '../../env';
import { isIsoDate, isStale, istDate } from '../../lib/freshness';
import { sessionDate, shortDate, weekdayDate } from '../../lib/format';
import type { Country } from '../country/country';
import { useCountry } from '../country/CountryContext';
import { useServiceStatus } from '../services/serviceStatus';
import styles from './FreshnessPill.module.css';
import { Tip } from './Tip';

export type Freshness = 'fresh' | 'stale' | 'loading' | 'unknown';

const CHECK_EVERY_MS = 60_000;

/** The widest fresh answer (two-digit day, Wednesday): what the pill reserves while it is still checking. */
const LOADED_SIZER_SHORT = '! 30 Dec';

/** The current moment, replaced only when the date in the market's time zone changes, so a tab left open past midnight there is re-judged. */
function useToday(timeZone: string): Date {
  const [today, setToday] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => {
      const now = new Date();
      setToday((prev) => (istDate(prev, timeZone) === istDate(now, timeZone) ? prev : now));
    }, CHECK_EVERY_MS);
    return () => clearInterval(id);
  }, [timeZone]);
  return today;
}

interface Shown {
  text: string;
  /** What a screen reader and a tooltip get; also the visible text on wide windows. */
  full: string;
  tip: string;
}

function describe(state: Freshness, asOf: string | null, short: boolean, country: Country): Shown {
  switch (state) {
    case 'fresh': {
      const full = `${country.closeLabel} \u00b7 ${weekdayDate(asOf)}`;
      return {
        text: short ? shortDate(asOf) : full,
        full,
        tip: `The latest trading session FinAiMine has data for is ${sessionDate(asOf)}.`,
      };
    }
    case 'stale': {
      const full = `Data from ${weekdayDate(asOf)} \u00b7 update hasn't run`;
      return {
        // The "!" keeps the warning readable without colour in the short form.
        text: short ? `! ${shortDate(asOf)}` : full,
        full,
        tip:
          `The latest session in the data is ${sessionDate(asOf)}, and a trading day has passed since. ` +
          `The daily update hasn't added it yet. FinAiMine doesn't know ${country.holidayName}, so on a holiday this can show a day early.`,
      };
    }
    case 'loading':
      return {
        text: short ? 'Date\u2026' : 'Checking data date\u2026',
        full: 'Checking data date\u2026',
        tip: 'Looking up the date of the latest session in the data.',
      };
    case 'unknown':
      return {
        text: short ? 'Date ?' : 'Data date unknown',
        full: 'Data date unknown',
        tip: "FinAiMine couldn't read the date of the latest session, so it can't say how fresh the data is.",
      };
    default: {
      const unreachable: never = state;
      return unreachable;
    }
  }
}

/** How old the data is. Always shown: it is how the app stays honest about what it is looking at. */
export function FreshnessPill({ short }: { short: boolean }) {
  const country = useCountry();
  const { dataUnavailable } = useServiceStatus();
  const overview = useOverview(env.dataMode === 'api', !dataUnavailable);
  const today = useToday(country.timeZone);
  const asOf = dataUnavailable ? null : (overview.data?.as_of ?? null);

  let state: Freshness;
  // Sample data is fixed in time and says so in its ribbon, so it is never reported as late.
  if (dataUnavailable) state = 'unknown';
  else if (asOf !== null && isIsoDate(asOf)) state = env.dataMode !== 'sample' && isStale(asOf, today, country.timeZone) ? 'stale' : 'fresh';
  else if (overview.isPending) state = 'loading';
  else state = 'unknown';

  const shown = describe(state, asOf, short, country);
  const loadedSizer = `${country.closeLabel} \u00b7 Wed 30 Dec`;
  // While it checks, the pill already has the width of the usual answer (the widest date), so the answer arriving does not move it.
  const text =
    state === 'loading' ? (
      <span className={styles.hold}>
        <span className={styles.sizer} aria-hidden>
          {short ? LOADED_SIZER_SHORT : loadedSizer}
        </span>
        <span className={styles.holding}>{shown.text}</span>
      </span>
    ) : (
      shown.text
    );
  const content = (
    <>
      <span className={styles.dot} aria-hidden />
      {text}
    </>
  );

  // Touch has no hover, so on mobile the pill is a button that opens the explanation.
  if (short) {
    return (
      <Popover.Root>
        <Popover.Trigger className={styles.pill} data-freshness={state} aria-label={shown.full}>
          {content}
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content className={styles.popover} side="bottom" align="end" sideOffset={8}>
            <p className={styles.popoverTitle}>{shown.full}</p>
            <p className={styles.popoverText}>{shown.tip}</p>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    );
  }

  return (
    <Tip label={shown.tip} side="bottom">
      <div role="status" tabIndex={0} className={styles.pill} data-freshness={state}>
        {content}
      </div>
    </Tip>
  );
}
