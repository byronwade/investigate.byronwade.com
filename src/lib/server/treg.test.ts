import { describe, expect, it, vi } from 'vitest';

import type { ServerEnv } from '#/lib/shared/env';

import {
  authorizeTregWebOperator,
  buildPolicyBlockedWebResponse,
  executeTregResearch,
  getTregConnectorStatus,
  getUnauthorizedTregStatus,
  validateTregBaseUrl,
} from './treg';

const configuredEnv: ServerEnv = {
  NODE_ENV: 'test',
  TREG_TOKEN: 'treg-test-token',
  TREG_BASE_URL: 'https://treg.to',
  TREG_MAX_COST_USD: 0.05,
};

const unconfiguredEnv: ServerEnv = {
  NODE_ENV: 'test',
  TREG_BASE_URL: 'https://treg.to',
  TREG_MAX_COST_USD: 0.05,
};

describe('server treg connector', () => {
  it('enforces HTTPS for remote hosts and permits loopback HTTP for local tests', () => {
    expect(validateTregBaseUrl('https://treg.to/')).toBe('https://treg.to');
    expect(validateTregBaseUrl('http://127.0.0.1:8787/')).toBe('http://127.0.0.1:8787');
    expect(validateTregBaseUrl('http://localhost:8787')).toBe('http://localhost:8787');
    expect(() => validateTregBaseUrl('http://api.example.com')).toThrow(/https/i);
    expect(() => validateTregBaseUrl('not-a-url')).toThrow(/valid URL/i);
  });

  it('reports unconfigured status without leaking secrets', () => {
    const statusOff = getTregConnectorStatus(unconfiguredEnv);
    expect(statusOff.configured).toBe(false);
    expect(statusOff.note).toMatch(/TREG_TOKEN/);

    const statusOn = getTregConnectorStatus(configuredEnv);
    expect(statusOn.configured).toBe(true);
    expect(JSON.stringify(statusOn)).not.toContain('treg-test-token');
  });

  it('returns invalidRequest and unconfigured cleanly without network calls', async () => {
    const spy = vi.fn<typeof fetch>();
    const invalid = await executeTregResearch(
      { operation: 'emailVerify', email: 'bad' },
      { env: configuredEnv, fetchImpl: spy },
    );
    expect(invalid.ok).toBe(false);
    expect(invalid.status).toBe('invalidRequest');
    expect(spy).not.toHaveBeenCalled();

    const unconf = await executeTregResearch(
      { operation: 'companyAutocompleteFree', query: 'stripe' },
      { env: unconfiguredEnv, fetchImpl: spy },
    );
    expect(unconf.ok).toBe(false);
    expect(unconf.status).toBe('unconfigured');
    expect(spy).not.toHaveBeenCalled();
  });

  it('executes free GET autocomplete and sends attribution + idempotency headers', async () => {
    const spy = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          items: [{ id: '1', name: 'Stripe', domain: 'stripe.com' }],
        }),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'X-Treg-Call-Id': 'call-free-1',
            'X-Treg-Cost-Micro': '0',
            'X-Treg-Served-By': 'companyenrich',
          },
        },
      ),
    );

    const res = await executeTregResearch(
      {
        operation: 'companyAutocompleteFree',
        surface: 'console-intelligence',
        caseId: 'northridge',
        query: 'stripe',
      },
      { env: configuredEnv, fetchImpl: spy, idempotencyKey: 'idem-1' },
    );

    expect(res.ok).toBe(true);
    expect(res.status).toBe('ok');
    expect(res.callId).toBe('call-free-1');
    expect(res.costMicro).toBe(0);
    expect(res.epistemicStatus).toBe('reported');
    expect(res.requiresHumanReview).toBe(true);
    expect(res.records[0]?.title).toBe('Stripe');

    const [url, init] = spy.mock.calls[0] ?? [];
    expect(String(url)).toBe(
      'https://treg.to/call/companyenrich.companies.autocomplete:free?query=stripe',
    );
    const hdrs = init?.headers as Record<string, string>;
    expect(hdrs['X-Treg-Token']).toBe('treg-test-token');
    expect(hdrs['X-Treg-Meta']).toBe('surface=console-intelligence, case=northridge');
    expect(hdrs['Idempotency-Key']).toBe('idem-1');
    expect(hdrs['X-Treg-Route-Max-Cost']).toBeUndefined();
    expect(init?.redirect).toBe('manual');
  });

  it('clamps per-call cost ceiling to server TREG_MAX_COST_USD and tracks opted-out rows', async () => {
    const spy = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          output: { people: [{ full_name: 'Pat Example', email: 'pat@example.com' }] },
          _treg: { served_by: 'crawl4ai.people.search', verification: { verdict: 'catch_all' } },
        }),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'X-Treg-Call-Id': 'call-paid-1',
            'X-Treg-Cost-Micro': '950',
            'X-Treg-Served-By': 'crawl4ai.people.search',
            'X-Treg-Opted-Out-Rows': '2',
          },
        },
      ),
    );

    const res = await executeTregResearch(
      {
        operation: 'peopleSearch',
        surface: 'console-people',
        caseId: 'northridge',
        query: 'harbor director',
        maxCostUsd: 0.99,
      },
      { env: configuredEnv, fetchImpl: spy },
    );

    expect(res.ok).toBe(true);
    expect(res.optedOutRows).toBe(2);
    expect(res.verificationVerdict).toBe('catch_all');
    const hdrs = spy.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(hdrs['X-Treg-Route-Max-Cost']).toBe('0.0500');
  });

  it('handles 451 opted_out, redacts team 402/429 bodies, reports empty hits, and handles upstream/network failures', async () => {
    const optOutFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ error: 'opted_out' }), {
        status: 451,
        headers: {
          'X-Treg-Error': '1',
          'X-Treg-Error-Code': 'opted_out',
          'X-Treg-Call-Id': 'call-451',
        },
      }),
    );
    const opted = await executeTregResearch(
      { operation: 'emailVerify', email: 'suppressed@example.com' },
      { env: configuredEnv, fetchImpl: optOutFetch },
    );
    expect(opted.ok).toBe(false);
    expect(opted.status).toBe('optedOut');
    expect(opted.message).toMatch(/451/);

    const balanceFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: 'insufficient_balance',
          balance_micro: 123,
          topup_url: 'https://treg.to/secret-topup-link',
        }),
        {
          status: 402,
          headers: { 'X-Treg-Error': '1', 'X-Treg-Error-Code': 'insufficient_balance' },
        },
      ),
    );
    const budget = await executeTregResearch(
      { operation: 'webSearch', query: 'harbor' },
      { env: configuredEnv, fetchImpl: balanceFetch },
    );
    expect(budget.status).toBe('budgetExceeded');
    expect(budget.message).not.toContain('secret-topup-link');
    expect(budget.message).not.toContain('123');

    const capFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ error: 'route_max_cost' }), {
        status: 402,
        headers: { 'X-Treg-Error': '1', 'X-Treg-Error-Code': 'route_max_cost' },
      }),
    );
    const capped = await executeTregResearch(
      { operation: 'webSearch', query: 'harbor' },
      { env: configuredEnv, fetchImpl: capFetch },
    );
    expect(capped.status).toBe('budgetExceeded');
    expect(capped.message).toMatch(/cap/i);

    const rateFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ error: 'rate_limit' }), {
        status: 429,
        headers: { 'X-Treg-Error': '1' },
      }),
    );
    expect(
      (
        await executeTregResearch(
          { operation: 'webSearch', query: 'harbor' },
          { env: configuredEnv, fetchImpl: rateFetch },
        )
      ).status,
    ).toBe('budgetExceeded');

    const emptyFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ output: { people: [] } }), {
        status: 200,
        headers: {
          'X-Treg-Result-State': 'empty',
          'X-Treg-Cost-Micro': '500',
          'X-Treg-Call-Id': 'call-empty',
        },
      }),
    );
    const empty = await executeTregResearch(
      { operation: 'peopleSearch', query: 'nobody-here' },
      { env: configuredEnv, fetchImpl: emptyFetch },
    );
    expect(empty.ok).toBe(true);
    expect(empty.status).toBe('empty');
    expect(empty.costMicro).toBe(500);

    const err500Fetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response('boom', {
        status: 500,
        headers: { 'X-Treg-Call-Id': 'call-500' },
      }),
    );
    const err500 = await executeTregResearch(
      { operation: 'domainWhois', domain: 'example.com' },
      { env: configuredEnv, fetchImpl: err500Fetch },
    );
    expect(err500.status).toBe('upstreamError');
    expect(err500.callId).toBe('call-500');

    const netErrFetch = vi.fn<typeof fetch>().mockRejectedValue(new Error('offline'));
    const netErr = await executeTregResearch(
      { operation: 'domainWhois', domain: 'example.com' },
      { env: configuredEnv, fetchImpl: netErrFetch },
    );
    expect(netErr.status).toBe('upstreamError');

    const badJsonFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('not-json', { status: 200 }));
    expect(
      (
        await executeTregResearch(
          { operation: 'domainWhois', domain: 'example.com' },
          { env: configuredEnv, fetchImpl: badJsonFetch },
        )
      ).status,
    ).toBe('upstreamError');

    const redirectFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response('', {
        status: 302,
        headers: { Location: 'http://attacker.example/steal' },
      }),
    );
    const redirected = await executeTregResearch(
      { operation: 'domainWhois', domain: 'example.com' },
      { env: configuredEnv, fetchImpl: redirectFetch },
    );
    expect(redirected.ok).toBe(false);
    expect(redirected.status).toBe('upstreamError');
    expect(redirected.message).toMatch(/redirect/i);
    expect(redirectFetch.mock.calls[0]?.[1]?.redirect).toBe('manual');
  });

  it('fails closed on web operator authorization and avoids disclosing TREG_TOKEN presence', () => {
    const operatorSecret = 's'.repeat(32);
    const authedEnv: ServerEnv = {
      ...configuredEnv,
      SERVER_SESSION_SECRET: operatorSecret,
    };

    expect(authorizeTregWebOperator(`Bearer ${operatorSecret}`, configuredEnv)).toBe(false);
    expect(authorizeTregWebOperator(undefined, authedEnv)).toBe(false);
    expect(authorizeTregWebOperator(`Basic ${operatorSecret}`, authedEnv)).toBe(false);
    expect(authorizeTregWebOperator(`Bearer ${'x'.repeat(32)}`, authedEnv)).toBe(false);
    expect(authorizeTregWebOperator(`Bearer ${operatorSecret}x`, authedEnv)).toBe(false);
    expect(authorizeTregWebOperator(`Bearer ${operatorSecret}`, authedEnv)).toBe(true);

    const unauthorizedStatus = getUnauthorizedTregStatus(authedEnv);
    expect(unauthorizedStatus.configured).toBe(false);
    expect(unauthorizedStatus.baseUrl).toBe('https://treg.to');
    expect(unauthorizedStatus.note).not.toMatch(/TREG_TOKEN/);
    expect(unauthorizedStatus.note).toMatch(/authenticated operator/i);

    const blocked = buildPolicyBlockedWebResponse('peopleSearch');
    expect(blocked.ok).toBe(false);
    expect(blocked.status).toBe('policyBlocked');
    expect(blocked.operation).toBe('peopleSearch');
    expect(blocked.epistemicStatus).toBe('reported');
    expect(blocked.requiresHumanReview).toBe(true);
  });
});
