import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  emptyToUndefined,
  getPublicEnv,
  getServerEnv,
  parsePublicEnv,
  resetEnvCacheForTests,
} from './env';

describe('env', () => {
  afterEach(() => {
    resetEnvCacheForTests();
    vi.unstubAllEnvs();
  });

  it('parses public environment defaults', () => {
    const env = getPublicEnv();
    expect(env.VITE_APP_NAME.length).toBeGreaterThan(0);
    expect(env.VITE_APP_URL).toMatch(/^https?:\/\//);
    expect(typeof env.VITE_ENABLE_ANALYTICS).toBe('boolean');
  });

  it('treats blank public env values as unset defaults', () => {
    const env = parsePublicEnv({
      VITE_APP_NAME: '',
      VITE_APP_URL: '   ',
      VITE_ENABLE_ANALYTICS: '',
    });
    expect(env.VITE_APP_NAME).toBe('Investigate');
    expect(env.VITE_APP_URL).toBe('http://localhost:3000');
    expect(env.VITE_ENABLE_ANALYTICS).toBe(false);
  });

  it('emptyToUndefined collapses blank strings', () => {
    expect(emptyToUndefined('')).toBeUndefined();
    expect(emptyToUndefined('  ')).toBeUndefined();
    expect(emptyToUndefined('Investigate')).toBe('Investigate');
  });

  it('parses exact booleans and reports incorrect public settings by key', () => {
    expect(parsePublicEnv({ VITE_ENABLE_ANALYTICS: 'true' }).VITE_ENABLE_ANALYTICS).toBe(true);
    expect(() => parsePublicEnv({ VITE_ENABLE_ANALYTICS: 'on' })).toThrow(/VITE_ENABLE_ANALYTICS/);
    expect(() => parsePublicEnv({ VITE_APP_URL: 'missing-scheme' })).toThrow(/VITE_APP_URL/);
    expect(getPublicEnv()).toBe(getPublicEnv());
  });

  it('checks the minimum server secret length without caching failures', () => {
    vi.stubEnv('SERVER_SESSION_SECRET', 'x'.repeat(31));
    expect(() => getServerEnv()).toThrow(/SERVER_SESSION_SECRET/);
    vi.stubEnv('SERVER_SESSION_SECRET', 'x'.repeat(32));
    expect(getServerEnv().SERVER_SESSION_SECRET).toHaveLength(32);
    expect(getServerEnv()).toBe(getServerEnv());
  });

  it('reads server environment in node', () => {
    const env = getServerEnv();
    expect(['development', 'test', 'production']).toContain(env.NODE_ENV);
  });
});
