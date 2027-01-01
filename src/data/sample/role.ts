/** Lets the browser tests sign in to the sample build as another role. */
export const SAMPLE_ROLE_KEY = 'finaimine:sample-role';

export type SampleRole = 'admin' | 'reader_plus' | 'reader' | 'viewer';

export function sampleRole(): SampleRole {
  try {
    const role = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(SAMPLE_ROLE_KEY) : null;
    if (role === 'reader_plus' || role === 'reader' || role === 'viewer') return role;
  } catch {
    // Ignore storage errors (private mode).
  }
  return 'admin';
}

/** Simulated `us_access` flag returned by Data and AI for the active sample account. */
export function sampleUsAccess(): boolean {
  const role = sampleRole();
  return role === 'admin' || role === 'reader_plus';
}
