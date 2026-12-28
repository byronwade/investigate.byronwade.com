/**
 * Centralized environment access.
 * - Public vars: safe for client bundles (VITE_*).
 * - Server vars: only read via getServerEnv() from server-only modules.
 */

/** Treat missing/blank Vite env values as undefined so defaults apply. */
export function emptyToUndefined(value: unknown): unknown {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string' && value.trim() === '') return undefined;
  return value;
}

export interface PublicEnv {
  VITE_APP_NAME: string;
  VITE_APP_URL: string;
  VITE_ENABLE_ANALYTICS: boolean;
}

export interface ServerEnv {
  NODE_ENV: 'development' | 'test' | 'production';
  SERVER_SESSION_SECRET?: string | undefined;
  TREG_TOKEN?: string | undefined;
  TREG_BASE_URL: string;
  TREG_MAX_COST_USD: number;
}

let cachedPublicEnv: PublicEnv | undefined;
let cachedServerEnv: ServerEnv | undefined;

const NODE_ENV_VALUES = new Set<string>(['development', 'test', 'production']);

function isValidUrl(value: string): boolean {
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
}

function formatEnvIssues(issues: Array<{ key: string; message: string }>): string {
  return issues.map((issue) => `${issue.key}: ${issue.message}`).join('; ');
}

/** Parse public env from an explicit input map (also used by tests). */
export function parsePublicEnv(input: {
  VITE_APP_NAME?: string | undefined;
  VITE_APP_URL?: string | undefined;
  VITE_ENABLE_ANALYTICS?: string | undefined;
}): PublicEnv {
  const issues: Array<{ key: string; message: string }> = [];

  const rawName = emptyToUndefined(input.VITE_APP_NAME);
  let appName = 'Investigate';
  if (rawName !== undefined) {
    if (typeof rawName !== 'string' || rawName.length < 1) {
      issues.push({ key: 'VITE_APP_NAME', message: 'Must be a non-empty string' });
    } else {
      appName = rawName;
    }
  }

  const rawUrl = emptyToUndefined(input.VITE_APP_URL);
  let appUrl = 'http://localhost:3000';
  if (rawUrl !== undefined) {
    if (typeof rawUrl !== 'string' || !isValidUrl(rawUrl)) {
      issues.push({ key: 'VITE_APP_URL', message: 'Invalid URL' });
    } else {
      appUrl = rawUrl;
    }
  }

  const rawAnalytics = emptyToUndefined(input.VITE_ENABLE_ANALYTICS);
  let enableAnalytics = false;
  if (rawAnalytics !== undefined) {
    if (rawAnalytics !== 'true' && rawAnalytics !== 'false') {
      issues.push({ key: 'VITE_ENABLE_ANALYTICS', message: 'Must be "true" or "false"' });
    } else {
      enableAnalytics = rawAnalytics === 'true';
    }
  }

  if (issues.length > 0) {
    throw new Error(`Invalid public environment variables: ${formatEnvIssues(issues)}`);
  }

  return {
    VITE_APP_NAME: appName,
    VITE_APP_URL: appUrl,
    VITE_ENABLE_ANALYTICS: enableAnalytics,
  };
}

export function getPublicEnv(): PublicEnv {
  if (cachedPublicEnv) return cachedPublicEnv;

  cachedPublicEnv = parsePublicEnv({
    VITE_APP_NAME: import.meta.env.VITE_APP_NAME,
    VITE_APP_URL: import.meta.env.VITE_APP_URL,
    VITE_ENABLE_ANALYTICS: import.meta.env.VITE_ENABLE_ANALYTICS,
  });

  return cachedPublicEnv;
}

/** Parse server env from an explicit input map (also used by tests). */
export function parseServerEnv(input: {
  NODE_ENV?: string | undefined;
  SERVER_SESSION_SECRET?: string | undefined;
  TREG_TOKEN?: string | undefined;
  TREG_BASE_URL?: string | undefined;
  TREG_MAX_COST_USD?: string | undefined;
}): ServerEnv {
  const issues: Array<{ key: string; message: string }> = [];

  const rawNodeEnv = emptyToUndefined(input.NODE_ENV);
  let nodeEnv: ServerEnv['NODE_ENV'] = 'development';
  if (rawNodeEnv !== undefined) {
    if (typeof rawNodeEnv !== 'string' || !NODE_ENV_VALUES.has(rawNodeEnv)) {
      issues.push({
        key: 'NODE_ENV',
        message: 'Must be "development", "test", or "production"',
      });
    } else {
      nodeEnv = rawNodeEnv as ServerEnv['NODE_ENV'];
    }
  }

  const rawSecret = input.SERVER_SESSION_SECRET;
  let sessionSecret: string | undefined;
  if (rawSecret !== undefined) {
    if (typeof rawSecret !== 'string' || rawSecret.length < 32) {
      issues.push({
        key: 'SERVER_SESSION_SECRET',
        message: 'Must be at least 32 characters',
      });
    } else {
      sessionSecret = rawSecret;
    }
  }

  const rawTregToken = emptyToUndefined(input.TREG_TOKEN);
  let tregToken: string | undefined;
  if (rawTregToken !== undefined) {
    if (typeof rawTregToken !== 'string' || rawTregToken.length < 1) {
      issues.push({ key: 'TREG_TOKEN', message: 'Must be a non-empty string' });
    } else {
      tregToken = rawTregToken;
    }
  }

  const rawTregUrl = emptyToUndefined(input.TREG_BASE_URL);
  let tregBaseUrl = 'https://treg.to';
  if (rawTregUrl !== undefined) {
    if (typeof rawTregUrl !== 'string' || !isValidUrl(rawTregUrl)) {
      issues.push({ key: 'TREG_BASE_URL', message: 'Invalid URL' });
    } else {
      tregBaseUrl = rawTregUrl;
    }
  }

  const rawTregMaxCost = emptyToUndefined(input.TREG_MAX_COST_USD);
  let tregMaxCostUsd = 0.05;
  if (rawTregMaxCost !== undefined) {
    const parsed =
      typeof rawTregMaxCost === 'string' || typeof rawTregMaxCost === 'number'
        ? Number(rawTregMaxCost)
        : Number.NaN;
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
      issues.push({
        key: 'TREG_MAX_COST_USD',
        message: 'Must be a number between 0 and 1',
      });
    } else {
      tregMaxCostUsd = parsed;
    }
  }

  if (issues.length > 0) {
    throw new Error(`Invalid server environment variables: ${formatEnvIssues(issues)}`);
  }

  return {
    NODE_ENV: nodeEnv,
    SERVER_SESSION_SECRET: sessionSecret,
    TREG_TOKEN: tregToken,
    TREG_BASE_URL: tregBaseUrl,
    TREG_MAX_COST_USD: tregMaxCostUsd,
  };
}

export function getServerEnv(): ServerEnv {
  if (typeof window !== 'undefined') {
    throw new Error('getServerEnv() must not be called from the browser');
  }

  if (cachedServerEnv) return cachedServerEnv;

  cachedServerEnv = parseServerEnv({
    NODE_ENV: process.env.NODE_ENV,
    SERVER_SESSION_SECRET: process.env.SERVER_SESSION_SECRET,
    TREG_TOKEN: process.env.TREG_TOKEN,
    TREG_BASE_URL: process.env.TREG_BASE_URL,
    TREG_MAX_COST_USD: process.env.TREG_MAX_COST_USD,
  });
  return cachedServerEnv;
}

/** Test helper — clears memoized env values. */
export function resetEnvCacheForTests(): void {
  cachedPublicEnv = undefined;
  cachedServerEnv = undefined;
}
