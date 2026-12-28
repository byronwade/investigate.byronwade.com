import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { TregResearchResponse } from '#/lib/shared/treg-research';

import { TregResearchPanel } from './treg-research-panel';

const configuredStatus = {
  configured: true,
  baseUrl: 'https://treg.to',
  maxCostUsd: 0.05,
  note: 'Server-side treg connector ready.',
};

describe('TregResearchPanel', () => {
  it('shows unconfigured notice when TREG_TOKEN is absent', () => {
    render(
      <TregResearchPanel
        surface="console-intelligence"
        defaultOperation="companyAutocompleteFree"
        status={{
          configured: false,
          baseUrl: 'https://treg.to',
          maxCostUsd: 0.05,
          note: 'Not configured. Set server-only TREG_TOKEN to enable live OSINT lookups.',
        }}
      />,
    );

    expect(screen.getByText(/Server token required/i)).toBeInTheDocument();
    expect(screen.getByText(/Set server-only TREG_TOKEN/i)).toBeInTheDocument();
  });

  it('validates empty input inline before calling the server function', async () => {
    const user = userEvent.setup();
    const runMock = vi.fn();

    render(
      <TregResearchPanel
        surface="console-people"
        caseId="northridge"
        allowedOperations={['peopleSearch', 'emailVerify']}
        status={configuredStatus}
        onRunResearch={runMock}
      />,
    );

    await user.click(screen.getByRole('button', { name: /run lookup/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/enter a query/i);
    expect(runMock).not.toHaveBeenCalled();
  });

  it('renders reported epistemic badge, cost, call ID, and email verification status', async () => {
    const user = userEvent.setup();
    const sampleResponse: TregResearchResponse = {
      ok: true,
      status: 'ok',
      operation: 'peopleSearch',
      endpointId: 'treg.people.search',
      servedBy: 'crawl4ai.people.search',
      callId: 'call-abc-123',
      costMicro: 950,
      resultState: null,
      optedOutRows: 1,
      verificationVerdict: 'valid',
      domainMatch: false,
      epistemicStatus: 'reported',
      requiresHumanReview: true,
      message: 'Returned 1 reported record(s) from crawl4ai.people.search (cost $0.00095).',
      records: [
        {
          id: 'rec-1',
          title: 'Pat Example',
          subtitle: 'Director · Example Corp',
          summary: 'Public profile match',
          url: 'https://example.com/pat',
          email: 'pat@example.com',
          emailVerdict: 'valid',
          domain: 'example.com',
          sourceLabel: 'crawl4ai.people.search',
        },
      ],
      rawPreview: JSON.stringify({ ok: true }, null, 2),
      fetchedAt: '2026-12-28T12:00:00.000Z',
    };
    const runMock = vi.fn().mockResolvedValue(sampleResponse);

    render(
      <TregResearchPanel
        surface="console-people"
        caseId="northridge"
        allowedOperations={['peopleSearch', 'emailVerify']}
        status={configuredStatus}
        onRunResearch={runMock}
      />,
    );

    await user.type(screen.getByLabelText(/search query/i), 'harbor director');
    await user.click(screen.getByRole('button', { name: /run lookup/i }));

    await waitFor(() => {
      expect(screen.getByText('Pat Example')).toBeInTheDocument();
    });
    expect(screen.getByText('call-abc-123')).toBeInTheDocument();
    expect(screen.getByText('$0.00095')).toBeInTheDocument();
    expect(screen.getByText('valid')).toBeInTheDocument();
    expect(screen.getByText(/1 row\(s\) omitted due to subject opt-out/i)).toBeInTheDocument();
    expect(screen.getByText(/domain mismatch detected/i)).toBeInTheDocument();
  });

  it('surfaces HTTP 451 opt-out refusal and runtime errors cleanly', async () => {
    const user = userEvent.setup();
    const runMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 'optedOut',
        operation: 'emailVerify',
        endpointId: 'treg.people.email.verify',
        servedBy: null,
        callId: 'call-451',
        costMicro: 0,
        resultState: null,
        optedOutRows: 0,
        verificationVerdict: null,
        domainMatch: null,
        epistemicStatus: 'reported',
        requiresHumanReview: true,
        message: 'Subject is on the opt-out suppression list (HTTP 451).',
        records: [],
        rawPreview: null,
        fetchedAt: '2026-12-28T12:00:00.000Z',
      } satisfies TregResearchResponse)
      .mockRejectedValueOnce(new Error('Network unavailable'));

    render(
      <TregResearchPanel
        surface="console-people"
        caseId="northridge"
        allowedOperations={['emailVerify']}
        status={configuredStatus}
        onRunResearch={runMock}
      />,
    );

    await user.type(screen.getByLabelText(/email address/i), 'person@example.com');
    await user.click(screen.getByRole('button', { name: /run lookup/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/451/);
    });

    await user.click(screen.getByRole('button', { name: /run lookup/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Network unavailable/i);
    });
  });
});
