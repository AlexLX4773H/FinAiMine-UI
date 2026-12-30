/** Lets the browser tests sign in to the sample build as another role. */
export const SAMPLE_ROLE_KEY = 'finaimine:sample-role';

export type SampleRole = 'admin' | 'reader' | 'viewer';

export function sampleRole(): SampleRole {
  try {
    const role = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(SAMPLE_ROLE_KEY) : null;
    if (role === 'reader' || role === 'viewer') return role;
  } catch {
    // Ignore storage errors (private mode).
  }
  return 'admin';
}
