import { getServerEnv, type ServerEnv } from '#/lib/shared/env';
import {
  buildTregMetaHeader,
  formatMicroUsd,
  normalizeTregPayload,
  resolveTregEndpointSpec,
  type TregConnectorStatus,
  type TregResearchResponse,
  tregResearchRequestSchema,
} from '#/lib/shared/treg-research';

const REQUEST_TIMEOUT_MS = 25_000;

/**
 * Enforce HTTPS for treg API token transport; allow HTTP only on local loopback hosts for tests.
 */
export function validateTregBaseUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid TREG_BASE_URL: must be a valid URL.');
  }

  if (parsed.protocol === 'https:') {
    return parsed.toString().replace(/\/+$/, '');
  }

  const host = parsed.hostname.toLowerCase();
  const isLoopback =
    host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
  if (parsed.protocol === 'http:' && isLoopback) {
    return parsed.toString().replace(/\/+$/, '');
  }

  throw new Error(
    'Refusing to send TREG_TOKEN over cleartext HTTP to a non-loopback host; use https://.',
  );
}

function parseIntHeader(headers: Headers, name: string): number | null {
  const raw = headers.get(name);
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

function buildBaseResponse(
  operation: TregResearchResponse['operation'],
  endpointId: string,
): TregResearchResponse {
  return {
    ok: false,
    status: 'upstreamError',
    operation,
    endpointId,
    servedBy: null,
    callId: null,
    costMicro: null,
    resultState: null,
    optedOutRows: 0,
    verificationVerdict: null,
    domainMatch: null,
    epistemicStatus: 'reported',
    requiresHumanReview: true,
    message: '',
    records: [],
    rawPreview: null,
    fetchedAt: new Date().toISOString(),
  };
}

/** Return non-secret connector readiness for server loaders and UI status hints. */
export function getTregConnectorStatus(envOverride?: ServerEnv): TregConnectorStatus {
  const env = envOverride ?? getServerEnv();
  const baseUrl = validateTregBaseUrl(env.TREG_BASE_URL);
  const configured = Boolean(env.TREG_TOKEN);
  return {
    configured,
    baseUrl,
    maxCostUsd: env.TREG_MAX_COST_USD,
    note: configured
      ? `Server-side treg connector ready (hard cap $${env.TREG_MAX_COST_USD.toFixed(2)} per call).`
      : 'Not configured. Set server-only TREG_TOKEN (org-scoped token) to enable live OSINT lookups.',
  };
}

function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const left = enc.encode(a);
  const right = enc.encode(b);
  const maxLen = Math.max(left.length, right.length);
  let diff = left.length ^ right.length;
  for (let i = 0; i < maxLen; i += 1) {
    diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  }
  return diff === 0;
}

/** Fail-closed operator authorization for web-hosted paid treg lookups. */
export function authorizeTregWebOperator(
  authorizationHeader: string | undefined,
  envOverride?: ServerEnv,
): boolean {
  const env = envOverride ?? getServerEnv();
  const secret = env.SERVER_SESSION_SECRET;
  if (!secret || secret.length < 32) {
    return false;
  }
  if (!authorizationHeader) {
    return false;
  }
  const match = /^Bearer\s+(\S+)$/i.exec(authorizationHeader.trim());
  const token = match?.[1];
  if (!token) {
    return false;
  }
  return constantTimeEqual(token, secret);
}

/** Neutral status returned to unauthenticated web callers without disclosing TREG_TOKEN presence. */
export function getUnauthorizedTregStatus(envOverride?: ServerEnv): TregConnectorStatus {
  const env = envOverride ?? getServerEnv();
  const baseUrl = validateTregBaseUrl(env.TREG_BASE_URL);
  return {
    configured: false,
    baseUrl,
    maxCostUsd: env.TREG_MAX_COST_USD,
    note: 'Live web OSINT lookups require an authenticated operator session. Use the local desktop workspace or configure server operator authentication.',
  };
}

/** Policy-blocked outcome returned when a web caller lacks operator authorization. */
export function buildPolicyBlockedWebResponse(
  operation: TregResearchResponse['operation'],
): TregResearchResponse {
  return {
    ...buildBaseResponse(operation, 'policy-gate'),
    status: 'policyBlocked',
    message:
      'Live web OSINT lookups require an authenticated operator session. Configure server operator authentication or use the local desktop workspace.',
  };
}

function redactTeamErrorMessage(status: number, errorCode: string | null): string {
  if (errorCode === 'route_max_cost') {
    return 'Lookup stopped before execution because the estimated cost exceeded the configured per-call cap.';
  }
  if (status === 402 || errorCode === 'insufficient_balance' || errorCode === 'funds_required') {
    return 'External research connector credit limit reached. Contact your workspace administrator.';
  }
  if (status === 429) {
    return 'External research connector rate or spend limit reached. Retry after the limit window resets.';
  }
  return 'External research connector refused this request due to team policy or permissions.';
}

/**
 * Execute a single policy-bounded, server-only treg OSINT lookup.
 * Never leaks TREG_TOKEN or raw team-level billing/balance bodies to callers.
 */
export async function executeTregResearch(
  input: unknown,
  options?: {
    fetchImpl?: typeof fetch;
    env?: ServerEnv;
    idempotencyKey?: string;
  },
): Promise<TregResearchResponse> {
  const parsed = tregResearchRequestSchema.safeParse(input);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message ?? 'Invalid research request.';
    return {
      ...buildBaseResponse('peopleSearch', 'validation'),
      status: 'invalidRequest',
      message: firstIssue,
    };
  }

  const req = parsed.data;
  const spec = resolveTregEndpointSpec(req);
  const env = options?.env ?? getServerEnv();

  if (!env.TREG_TOKEN) {
    return {
      ...buildBaseResponse(req.operation, spec.endpointId),
      status: 'unconfigured',
      message:
        'treg connector is not configured on this server. Set server-only TREG_TOKEN to enable live lookups.',
    };
  }

  let baseUrl: string;
  try {
    baseUrl = validateTregBaseUrl(env.TREG_BASE_URL);
  } catch (err) {
    return {
      ...buildBaseResponse(req.operation, spec.endpointId),
      status: 'invalidRequest',
      message: err instanceof Error ? err.message : 'Invalid treg base URL.',
    };
  }

  const url = new URL(`${baseUrl}/call/${spec.pathSegment}`);
  if (spec.queryParams) {
    for (const [k, v] of Object.entries(spec.queryParams)) {
      url.searchParams.set(k, v);
    }
  }

  const effectiveMaxCost = spec.isFree
    ? 0
    : Math.min(req.maxCostUsd ?? env.TREG_MAX_COST_USD, env.TREG_MAX_COST_USD);

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Treg-Token': env.TREG_TOKEN,
    'X-Treg-Meta': buildTregMetaHeader({
      surface: req.surface,
      caseId: req.caseId,
      subjectId: req.subjectId,
    }),
    'Idempotency-Key': options?.idempotencyKey ?? crypto.randomUUID(),
  };

  if (!spec.isFree) {
    headers['X-Treg-Route-Max-Cost'] = effectiveMaxCost.toFixed(4);
  }

  const init: RequestInit = {
    method: spec.method,
    headers,
    redirect: 'manual',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  };

  if (spec.method === 'POST' && spec.body) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(spec.body);
  }

  const fetchFn = options?.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchFn(url.toString(), init);
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'TimeoutError';
    return {
      ...buildBaseResponse(req.operation, spec.endpointId),
      status: 'upstreamError',
      message: isTimeout
        ? 'External research request timed out. Check treg call history before retrying.'
        : 'Could not reach the treg gateway. Verify network connectivity and try again.',
    };
  }

  const callId = response.headers.get('X-Treg-Call-Id');
  const costMicro = parseIntHeader(response.headers, 'X-Treg-Cost-Micro');
  const servedBy = response.headers.get('X-Treg-Served-By');
  const resultState = response.headers.get('X-Treg-Result-State');
  const optedOutRows = Math.max(0, parseIntHeader(response.headers, 'X-Treg-Opted-Out-Rows') ?? 0);
  const isTregError = response.headers.get('X-Treg-Error') === '1';
  const errorCode = response.headers.get('X-Treg-Error-Code');

  if (response.status >= 300 && response.status < 400) {
    return {
      ...buildBaseResponse(req.operation, spec.endpointId),
      status: 'upstreamError',
      callId,
      costMicro,
      servedBy,
      resultState,
      optedOutRows,
      message: 'Refused HTTP redirect from treg gateway to prevent credential forwarding.',
    };
  }

  if (response.status === 451 || errorCode === 'opted_out' || errorCode === 'opted_out_answer') {
    return {
      ...buildBaseResponse(req.operation, spec.endpointId),
      status: 'optedOut',
      callId,
      costMicro,
      servedBy,
      resultState,
      optedOutRows,
      message:
        'Subject is on the opt-out suppression list (HTTP 451). Do not retry this lookup with another provider.',
    };
  }

  if (
    isTregError &&
    (response.status === 402 || response.status === 403 || response.status === 429)
  ) {
    return {
      ...buildBaseResponse(req.operation, spec.endpointId),
      status: 'budgetExceeded',
      callId,
      costMicro,
      servedBy,
      resultState,
      optedOutRows,
      message: redactTeamErrorMessage(response.status, errorCode),
    };
  }

  if (!response.ok) {
    return {
      ...buildBaseResponse(req.operation, spec.endpointId),
      status: 'upstreamError',
      callId,
      costMicro,
      servedBy,
      resultState,
      optedOutRows,
      message: isTregError
        ? `External research gateway refused the request (HTTP ${response.status}${errorCode ? `, ${errorCode}` : ''}).`
        : `Upstream provider returned HTTP ${response.status}.`,
    };
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return {
      ...buildBaseResponse(req.operation, spec.endpointId),
      status: 'upstreamError',
      callId,
      costMicro,
      servedBy,
      resultState,
      optedOutRows,
      message: 'Received a non-JSON response from treg.',
    };
  }

  const normalized = normalizeTregPayload(req.operation, payload, servedBy);
  const isEmpty = resultState === 'empty' || normalized.records.length === 0;
  const costLabel = formatMicroUsd(costMicro);

  return {
    ok: true,
    status: isEmpty ? 'empty' : 'ok',
    operation: req.operation,
    endpointId: spec.endpointId,
    servedBy: servedBy ?? spec.endpointId,
    callId,
    costMicro,
    resultState,
    optedOutRows,
    verificationVerdict: normalized.verificationVerdict,
    domainMatch: normalized.domainMatch,
    epistemicStatus: 'reported',
    requiresHumanReview: true,
    message: isEmpty
      ? `No matching external records returned (cost ${costLabel}). Results remain tagged as reported.`
      : `Returned ${normalized.records.length} reported record(s) from ${servedBy ?? spec.endpointId} (cost ${costLabel}). Human verification required.`,
    records: normalized.records,
    rawPreview: normalized.rawPreview,
    fetchedAt: new Date().toISOString(),
  };
}
