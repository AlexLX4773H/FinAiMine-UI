import { describe, expect, it } from 'vitest';
import { assertBuildAllowed } from './buildGuard';

const MESSAGE = "VITE_AUTH_MODE=dev can't be used in a production build";

describe('assertBuildAllowed', () => {
  it('rejects a build with dev auth and api data', () => {
    expect(() => assertBuildAllowed('build', { VITE_AUTH_MODE: 'dev', VITE_DATA_MODE: 'api' })).toThrow(MESSAGE);
  });

  it('rejects a build with dev auth and no data mode', () => {
    expect(() => assertBuildAllowed('build', { VITE_AUTH_MODE: 'dev' })).toThrow(MESSAGE);
  });

  it('allows a build with dev auth and sample data', () => {
    expect(() => assertBuildAllowed('build', { VITE_AUTH_MODE: 'dev', VITE_DATA_MODE: 'sample' })).not.toThrow();
  });

  it('allows serve with dev auth and api data', () => {
    expect(() => assertBuildAllowed('serve', { VITE_AUTH_MODE: 'dev', VITE_DATA_MODE: 'api' })).not.toThrow();
  });

  it('allows a build with session auth', () => {
    expect(() => assertBuildAllowed('build', { VITE_AUTH_MODE: 'session' })).not.toThrow();
  });
});
