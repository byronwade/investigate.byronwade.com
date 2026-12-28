import { describe, expect, it } from 'vitest';

import {
  buildTregMetaHeader,
  formatMicroUsd,
  normalizePersonNameForLookup,
  normalizeTregPayload,
  resolveTregEndpointSpec,
  sanitizeTregMetaValue,
  tregResearchRequestSchema,
} from './treg-research';

describe('treg-research shared contracts', () => {
  it('validates operation-specific required fields and rejects placeholders', () => {
    expect(
      tregResearchRequestSchema.safeParse({
        operation: 'peopleSearch',
        surface: 'console-people',
      }).success,
    ).toBe(false);

    expect(
      tregResearchRequestSchema.safeParse({
        operation: 'peopleSearch',
        query: 'N/A',
      }).success,
    ).toBe(false);

    expect(
      tregResearchRequestSchema.safeParse({
        operation: 'peopleEnrich',
        fullName: 'Jane Doe',
      }).success,
    ).toBe(false);

    expect(
      tregResearchRequestSchema.safeParse({
        operation: 'peopleEnrich',
        fullName: 'Jane Doe',
        domain: 'example.com',
      }).success,
    ).toBe(true);

    expect(
      tregResearchRequestSchema.safeParse({
        operation: 'identityResolve',
      }).success,
    ).toBe(false);

    expect(
      tregResearchRequestSchema.safeParse({
        operation: 'emailVerify',
        email: 'person@example.com',
      }).success,
    ).toBe(true);

    expect(
      tregResearchRequestSchema.safeParse({
        operation: 'companyEnrich',
      }).success,
    ).toBe(false);

    expect(
      tregResearchRequestSchema.safeParse({
        operation: 'companyAutocompleteFree',
        query: 'a'.repeat(101),
      }).success,
    ).toBe(false);

    expect(
      tregResearchRequestSchema.safeParse({
        operation: 'domainWhois',
      }).success,
    ).toBe(false);

    expect(
      tregResearchRequestSchema.safeParse({
        operation: 'webSearch',
      }).success,
    ).toBe(false);
  });

  it('normalizes roster-style person names', () => {
    expect(normalizePersonNameForLookup('Vance, Curtis A.')).toBe('Curtis A. Vance');
    expect(normalizePersonNameForLookup('Elena Morales')).toBe('Elena Morales');
    expect(normalizePersonNameForLookup(', Orphan')).toBe(', Orphan');
  });

  it('sanitizes X-Treg-Meta values and drops email syntax', () => {
    expect(sanitizeTregMetaValue('alice@example.com')).toBe('alice_example.com');
    expect(sanitizeTregMetaValue('case / 123:test')).toBe('case_123:test');
    expect(sanitizeTregMetaValue('   ')).toBe('unknown');
    expect(
      buildTregMetaHeader({
        surface: 'console-person',
        caseId: 'northridge',
        subjectId: 'person-vance',
      }),
    ).toBe('surface=console-person, case=northridge, subject=person-vance');
  });

  it('formats micro-USD amounts cleanly', () => {
    expect(formatMicroUsd(null)).toBe('—');
    expect(formatMicroUsd(0)).toBe('$0.00');
    expect(formatMicroUsd(640)).toBe('$0.00064');
    expect(formatMicroUsd(39600)).toBe('$0.0396');
  });

  it('resolves HTTP endpoint specs for all 8 operations', () => {
    const searchFlash = resolveTregEndpointSpec(
      tregResearchRequestSchema.parse({
        operation: 'peopleSearch',
        routeVariant: 'flash',
        query: 'harbor director',
        companyDomain: 'example.com',
        title: 'Director',
        location: 'Seattle, WA',
        limit: 5,
      }),
    );
    expect(searchFlash.method).toBe('POST');
    expect(searchFlash.pathSegment).toBe('treg.people.search:flash');
    expect(searchFlash.body).toEqual({
      limit: 5,
      q: 'harbor director',
      company_domain: 'example.com',
      title: 'Director',
      location: 'Seattle, WA',
    });

    const free = resolveTregEndpointSpec(
      tregResearchRequestSchema.parse({
        operation: 'companyAutocompleteFree',
        query: 'stripe',
      }),
    );
    expect(free.method).toBe('GET');
    expect(free.pathSegment).toBe('companyenrich.companies.autocomplete:free');
    expect(free.isFree).toBe(true);
    expect(free.queryParams).toEqual({ query: 'stripe' });

    const enrich = resolveTregEndpointSpec(
      tregResearchRequestSchema.parse({
        operation: 'peopleEnrich',
        linkedinUrl: 'https://www.linkedin.com/in/example',
      }),
    );
    expect(enrich.endpointId).toBe('treg.people.enrich');

    const resolve = resolveTregEndpointSpec(
      tregResearchRequestSchema.parse({
        operation: 'identityResolve',
        email: 'a@example.com',
      }),
    );
    expect(resolve.endpointId).toBe('treg.people.identity.resolve');

    const verify = resolveTregEndpointSpec(
      tregResearchRequestSchema.parse({
        operation: 'emailVerify',
        email: 'a@example.com',
      }),
    );
    expect(verify.endpointId).toBe('treg.people.email.verify');

    const company = resolveTregEndpointSpec(
      tregResearchRequestSchema.parse({
        operation: 'companyEnrich',
        domain: 'stripe.com',
      }),
    );
    expect(company.endpointId).toBe('treg.companies.enrich');

    const whois = resolveTregEndpointSpec(
      tregResearchRequestSchema.parse({
        operation: 'domainWhois',
        domain: 'stripe.com',
      }),
    );
    expect(whois.endpointId).toBe('crawl4ai.domains.whois.lookup');

    const web = resolveTregEndpointSpec(
      tregResearchRequestSchema.parse({
        operation: 'webSearch',
        query: 'maritime manifest',
      }),
    );
    expect(web.endpointId).toBe('treg.web.search');
  });

  it('normalizes routed lists, direct autocomplete items, WHOIS objects, and email verification', () => {
    const routedPeople = normalizeTregPayload('peopleSearch', {
      output: {
        people: [
          {
            full_name: 'Pat Example',
            job_title: 'Director',
            company: 'Acme',
            location: 'Portland, OR',
            email: 'pat@example.com',
            linkedin_url: 'https://linkedin.com/in/pat',
          },
        ],
      },
      _treg: {
        served_by: 'crawl4ai.people.search',
        domain_match: true,
        verification: { verdict: 'valid' },
      },
    });
    expect(routedPeople.records).toHaveLength(1);
    expect(routedPeople.records[0]?.emailVerdict).toBe('valid');
    expect(routedPeople.domainMatch).toBe(true);
    expect(routedPeople.verificationVerdict).toBe('valid');

    const autocomplete = normalizeTregPayload(
      'companyAutocompleteFree',
      {
        items: [{ id: '1', name: 'Stripe', domain: 'stripe.com' }],
      },
      'companyenrich',
    );
    expect(autocomplete.records[0]?.title).toBe('Stripe');
    expect(autocomplete.records[0]?.sourceLabel).toBe('companyenrich');

    const whois = normalizeTregPayload('domainWhois', {
      domain: 'stripe.com',
      registrar: 'MarkMonitor',
      status: 'clientTransferProhibited',
    });
    expect(whois.records[0]?.title).toBe('stripe.com');
    expect(whois.records[0]?.subtitle).toBe('MarkMonitor');

    const singleOutput = normalizeTregPayload('emailVerify', {
      output: { email: 'a@example.com', status: 'catch_all' },
      _treg: { served_by: 'filtrat.people.email.verify' },
    });
    expect(singleOutput.verificationVerdict).toBe('catch_all');
    expect(singleOutput.records).toHaveLength(1);

    expect(normalizeTregPayload('webSearch', null).records).toEqual([]);
  });
});
