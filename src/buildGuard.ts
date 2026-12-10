export const DEV_AUTH_IN_PRODUCTION_MESSAGE = "VITE_AUTH_MODE=dev can't be used in a production build";

/**
 * Dev auth is safe only with fixture data. Every `vite build` is a production
 * bundle whatever its mode is called, so the rule keys on the command and the
 * data mode, never on the mode name.
 */
export function assertBuildAllowed(
  command: 'build' | 'serve',
  env: Record<string, string | undefined>,
): void {
  if (command === 'build' && env.VITE_AUTH_MODE === 'dev' && env.VITE_DATA_MODE !== 'sample') {
    throw new Error(DEV_AUTH_IN_PRODUCTION_MESSAGE);
  }
}
