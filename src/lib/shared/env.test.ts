import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  emptyToUndefined,
  getPublicEnv,
  getServerEnv,
  parsePublicEnv,
  parseServerEnv,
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
    expect(env.TREG_BASE_URL).toBe('https://treg.to');
    expect(env.TREG_MAX_COST_USD).toBe(0.05);
  });

  it('parses treg server env defaults and overrides', () => {
    const defaults = parseServerEnv({
      TREG_TOKEN: '   ',
      TREG_BASE_URL: '',
      TREG_MAX_COST_USD: '',
    });
    expect(defaults.TREG_TOKEN).toBeUndefined();
    expect(defaults.TREG_BASE_URL).toBe('https://treg.to');
    expect(defaults.TREG_MAX_COST_USD).toBe(0.05);

    const configured = parseServerEnv({
      NODE_ENV: 'production',
      TREG_TOKEN: 'org-token-123',
      TREG_BASE_URL: 'https://treg.example.com',
      TREG_MAX_COST_USD: '0.02',
    });
    expect(configured.TREG_TOKEN).toBe('org-token-123');
    expect(configured.TREG_BASE_URL).toBe('https://treg.example.com');
    expect(configured.TREG_MAX_COST_USD).toBe(0.02);

    expect(() => parseServerEnv({ TREG_MAX_COST_USD: '2.5' })).toThrow(/TREG_MAX_COST_USD/);
  });
});
