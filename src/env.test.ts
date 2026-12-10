import { describe, expect, it } from 'vitest';
import { parseEnv } from './env';

describe('parseEnv', () => {
  it('defaults api mode', () => {
    const env = parseEnv({});
    expect(env.dataMode).toBe('api');
    expect(env.authMode).toBe('session');
    expect(env.prefs).toBe('server');
    expect(env.apiUrl).toBe('http://localhost:8000');
    expect(env.workspaceUrl).toBe('http://localhost:8090');
  });

  it('sample mode defaults prefs to local', () => {
    const env = parseEnv({ VITE_DATA_MODE: 'sample' });
    expect(env.dataMode).toBe('sample');
    expect(env.prefs).toBe('local');
  });

  it('lets VITE_PREFS override the data-mode default', () => {
    expect(parseEnv({ VITE_DATA_MODE: 'sample', VITE_PREFS: 'server' }).prefs).toBe('server');
    expect(parseEnv({ VITE_PREFS: 'local' }).prefs).toBe('local');
  });

  it('reads urls and strips trailing slashes', () => {
    const env = parseEnv({
      VITE_API_URL: 'https://api.example.test/',
      VITE_WORKSPACE_URL: 'https://data.example.test//',
    });
    expect(env.apiUrl).toBe('https://api.example.test');
    expect(env.workspaceUrl).toBe('https://data.example.test');
  });

  it('rejects unknown data mode', () => {
    expect(() => parseEnv({ VITE_DATA_MODE: 'live' })).toThrow('VITE_DATA_MODE must be api or sample');
  });

  it('rejects unknown auth mode', () => {
    expect(() => parseEnv({ VITE_AUTH_MODE: 'none' })).toThrow('VITE_AUTH_MODE must be session or dev');
  });

  it('rejects unknown prefs', () => {
    expect(() => parseEnv({ VITE_PREFS: 'cloud' })).toThrow('VITE_PREFS must be server or local');
  });

  it('refuses dev auth in a production bundle with api data', () => {
    expect(() => parseEnv({ PROD: true, VITE_AUTH_MODE: 'dev' })).toThrow(
      "VITE_AUTH_MODE=dev can't be used in a production build",
    );
  });

  it('allows dev auth in a production bundle with sample data', () => {
    const env = parseEnv({ PROD: true, VITE_AUTH_MODE: 'dev', VITE_DATA_MODE: 'sample' });
    expect(env.authMode).toBe('dev');
    expect(env.dataMode).toBe('sample');
  });
});
