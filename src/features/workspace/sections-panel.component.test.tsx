import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { FindingRecordDto } from '#/lib/shared/harness-types';

import { SectionsPanel } from './sections-panel';

describe('SectionsPanel', () => {
  it('renders conflicting and verified findings in activity view and opens cited evidence', async () => {
    const user = userEvent.setup();
    const onOpenEvidenceArtifact = vi.fn();
    const findings: FindingRecordDto[] = [
      {
        id: 'find-conflict',
        caseId: 'case-1',
        summary: 'Disagreeing amount(s) on DE-1183: ev-1 reports 1000, while ev-2 reports 10000',
        epistemicStatus: 'conflicting',
        evidenceIds: ['ev-1', 'ev-2'],
        methodology: 'deterministic-contradiction-sweep',
        createdBy: 'det-1',
        requiresHumanReview: true,
        createdAt: '2026-07-01T00:00:00Z',
      },
      {
        id: 'find-verified',
        caseId: 'case-1',
        summary: 'Verified primary scan pixels match invoice record DE-1183.',
        epistemicStatus: 'verified',
        evidenceIds: ['ev-1'],
        methodology: 'cognitive-forcing-human-review',
        createdBy: 'det-1',
        requiresHumanReview: false,
        createdAt: '2026-07-01T00:05:00Z',
      },
    ];

    render(
      <SectionsPanel
        section="activity"
        activeCase={undefined}
        cases={[]}
        subjects={[]}
        evidence={[]}
        artifacts={[]}
        audit={[]}
        findings={findings}
        systemStatus={null}
        onCreateCase={vi.fn().mockResolvedValue(undefined)}
        onCreateSubject={vi.fn().mockResolvedValue(undefined)}
        onImportFiles={vi.fn()}
        onRunOcrAll={vi.fn()}
        onOpenArtifact={vi.fn()}
        onOpenEvidenceArtifact={onOpenEvidenceArtifact}
        onVerifyIntegrity={vi.fn()}
        onRunTregResearch={vi.fn().mockResolvedValue(undefined)}
        onProviderUpdated={vi.fn().mockResolvedValue(undefined)}
        onStatus={vi.fn()}
      />,
    );

    expect(
      screen.getByRole('heading', { name: /Adjudicated & conflicting findings/i }),
    ).toBeInTheDocument();
    expect(screen.getByText('Conflicting')).toBeInTheDocument();
    expect(screen.getByText('Needs review')).toBeInTheDocument();
    expect(screen.getByText('Verified')).toBeInTheDocument();
    expect(screen.getByText(/Disagreeing amount\(s\) on DE-1183/i)).toBeInTheDocument();
    expect(screen.getByText(/Verified primary scan pixels/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^ev-2$/i }));
    expect(onOpenEvidenceArtifact).toHaveBeenCalledWith('ev-2');
  });

  it('flags homonymous subjects with distinct DOB values as must-not-link across 2 clusters', async () => {
    const user = userEvent.setup();
    render(
      <SectionsPanel
        section="subjects"
        activeCase={{
          id: 'case-1',
          number: 'CASE-001',
          title: 'Harbor Review',
          description: '',
          caseType: 'fraud',
          status: 'open',
          sensitivity: 'confidential',
          authorizationScope: 'local',
          isSyntheticDemo: true,
          leadInvestigator: 'Det. Test',
          createdAt: '2026-07-01T00:00:00Z',
          updatedAt: '2026-07-01T00:00:00Z',
        }}
        cases={[]}
        subjects={[
          {
            id: 'subj-1',
            caseId: 'case-1',
            displayName: 'Alex Morgan',
            roleLabel: 'Witness',
            notes: 'DOB: 1980-01-15',
            verificationStatus: 'reported',
            createdAt: '2026-07-01T00:00:00Z',
          },
          {
            id: 'subj-2',
            caseId: 'case-1',
            displayName: 'Alex Morgan',
            roleLabel: 'Vendor Contact',
            notes: 'DOB: 1992-05-05',
            verificationStatus: 'reported',
            createdAt: '2026-07-01T00:00:00Z',
          },
        ]}
        evidence={[]}
        artifacts={[]}
        audit={[]}
        systemStatus={null}
        onCreateCase={vi.fn().mockResolvedValue(undefined)}
        onCreateSubject={vi.fn().mockResolvedValue(undefined)}
        onImportFiles={vi.fn()}
        onRunOcrAll={vi.fn()}
        onOpenArtifact={vi.fn()}
        onOpenEvidenceArtifact={vi.fn()}
        onVerifyIntegrity={vi.fn()}
        onRunTregResearch={vi.fn().mockResolvedValue(undefined)}
        onProviderUpdated={vi.fn().mockResolvedValue(undefined)}
        onStatus={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('button', { name: /Check candidate links/i }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      /2 cluster\(s\) · 0 must-not-link violations/i,
    );
    expect(screen.getByText('Must not link')).toBeInTheDocument();
    expect(screen.getByText(/distinct_dob/i)).toBeInTheDocument();
  });

  it('does not treat free-text ID notes as verified exact identity and clears report on case switch', async () => {
    const user = userEvent.setup();
    const baseProps = {
      section: 'subjects' as const,
      cases: [],
      evidence: [],
      artifacts: [],
      audit: [],
      systemStatus: null,
      onCreateCase: vi.fn().mockResolvedValue(undefined),
      onCreateSubject: vi.fn().mockResolvedValue(undefined),
      onImportFiles: vi.fn(),
      onRunOcrAll: vi.fn(),
      onOpenArtifact: vi.fn(),
      onOpenEvidenceArtifact: vi.fn(),
      onVerifyIntegrity: vi.fn(),
      onRunTregResearch: vi.fn().mockResolvedValue(undefined),
      onProviderUpdated: vi.fn().mockResolvedValue(undefined),
      onStatus: vi.fn(),
    };
    const caseA = {
      id: 'case-a',
      number: 'CASE-A',
      title: 'Case A',
      description: '',
      caseType: 'fraud',
      status: 'open' as const,
      sensitivity: 'confidential' as const,
      authorizationScope: 'local',
      isSyntheticDemo: true,
      leadInvestigator: 'Det. Test',
      createdAt: '2026-07-01T00:00:00Z',
      updatedAt: '2026-07-01T00:00:00Z',
    };
    const subjects = [
      {
        id: 'subj-1',
        caseId: 'case-a',
        displayName: 'Alice Brown',
        roleLabel: 'Witness',
        notes: 'ID: 1234',
        verificationStatus: 'reported' as const,
        createdAt: '2026-07-01T00:00:00Z',
      },
      {
        id: 'subj-2',
        caseId: 'case-a',
        displayName: 'Robert Green',
        roleLabel: 'Vendor',
        notes: 'ID: 1234',
        verificationStatus: 'reported' as const,
        createdAt: '2026-07-01T00:00:00Z',
      },
    ];

    const { rerender } = render(
      <SectionsPanel {...baseProps} activeCase={caseA} subjects={subjects} />,
    );
    await user.click(screen.getByRole('button', { name: /Check candidate links/i }));
    expect(await screen.findByText('Non-match')).toBeInTheDocument();
    expect(screen.queryByText('Exact identity')).not.toBeInTheDocument();

    rerender(
      <SectionsPanel
        {...baseProps}
        activeCase={{ ...caseA, id: 'case-b', number: 'CASE-B', title: 'Case B' }}
        subjects={subjects.map((s) => ({ ...s, caseId: 'case-b' }))}
      />,
    );
    expect(screen.queryByText('Non-match')).not.toBeInTheDocument();
  });
});
