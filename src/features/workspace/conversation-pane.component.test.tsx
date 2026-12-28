import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { CaseRecordDto, ChatMessageDto, EvidenceItemDto } from '#/lib/shared/harness-types';

import { ConversationPane } from './conversation-pane';

const activeCase: CaseRecordDto = {
  id: 'case-1',
  number: 'CASE-001',
  title: 'Harbor Ledger Review',
  description: 'Synthetic test case',
  caseType: 'fraud',
  status: 'open',
  sensitivity: 'confidential',
  authorizationScope: 'local',
  isSyntheticDemo: true,
  leadInvestigator: 'Det. Test',
  createdAt: '2026-07-01T00:00:00Z',
  updatedAt: '2026-07-01T00:00:00Z',
};

const ev1: EvidenceItemDto = {
  id: 'ev-1',
  caseId: 'case-1',
  originalFilename: 'invoice-8812.pdf',
  mimeType: 'application/pdf',
  byteSize: 1024,
  blake3Hex: 'a'.repeat(64),
  sha256Hex: 'b'.repeat(64),
  vaultRelPath: 'case-1/invoice-8812.pdf',
  mediaKind: 'pdf',
  sensitivity: 'confidential',
  custodyState: 'sealed',
  collectedAt: '2026-07-01T00:00:00Z',
  collectedBy: 'Det. Test',
  sourceAttribution: 'Synthetic',
  metadataJson: {},
  perceptualHash: null,
  ocrStatus: 'completed',
  isSyntheticDemo: true,
  createdAt: '2026-07-01T00:00:00Z',
};

const ev2: EvidenceItemDto = {
  ...ev1,
  id: 'ev-2',
  originalFilename: 'manifest.csv',
  mimeType: 'text/csv',
  mediaKind: 'spreadsheet',
  vaultRelPath: 'case-1/manifest.csv',
};

const messages: ChatMessageDto[] = [
  {
    id: 'msg-user-1',
    conversationId: 'conv-1',
    role: 'user',
    content: 'Compare invoice and manifest totals.',
    steps: [],
    citations: [],
    epistemicStatus: null,
    createdAt: '2026-07-01T00:00:01Z',
  },
  {
    id: 'msg-asst-1',
    conversationId: 'conv-1',
    role: 'assistant',
    content:
      '[Citation Gate Warning] Uncited claim detected.\n[Security Notice] Untrusted instruction sequence stripped.',
    steps: [],
    citations: ['ev-1', 'ev-2'],
    epistemicStatus: 'conflicting',
    createdAt: '2026-07-01T00:00:02Z',
  },
];

describe('ConversationPane', () => {
  it('surfaces warning alerts and enforces cognitive-forcing human review gating', async () => {
    const user = userEvent.setup();
    const onOpenEvidenceCitation = vi.fn().mockResolvedValue(true);
    const onRecordHumanReview = vi.fn().mockResolvedValue(undefined);
    const evidenceMap = new Map<string, EvidenceItemDto>([
      [ev1.id, ev1],
      [ev2.id, ev2],
    ]);

    render(
      <ConversationPane
        activeCase={activeCase}
        messages={messages}
        evidenceMap={evidenceMap}
        attachedIds={[]}
        progress={null}
        busy={false}
        onAttachFiles={vi.fn()}
        onRemoveAttachment={vi.fn()}
        onSend={vi.fn().mockResolvedValue(undefined)}
        onCancel={vi.fn()}
        onOpenEvidenceCitation={onOpenEvidenceCitation}
        onRecordHumanReview={onRecordHumanReview}
      />,
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(/Citation Gate Warning/i);
    expect(alert).toHaveTextContent(/Security Notice/i);
    expect(screen.queryByRole('button', { name: /Accept All/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Human review gate/i }));

    const submitBtn = screen.getByRole('button', { name: /Record human review/i });
    expect(submitBtn).toBeDisabled();

    const rationaleInput = screen.getByLabelText(/Written factual basis/i);
    await user.type(rationaleInput, 'Short note');
    expect(submitBtn).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /^invoice-8812\.pdf$/i }));
    expect(onOpenEvidenceCitation).toHaveBeenCalledWith('ev-1');
    expect(submitBtn).toBeDisabled();

    await user.click(await screen.findByRole('button', { name: /Inspect manifest\.csv/i }));
    expect(onOpenEvidenceCitation).toHaveBeenCalledWith('ev-2');
    expect(submitBtn).toBeDisabled();

    await user.clear(rationaleInput);
    await user.click(rationaleInput);
    await user.paste('Verified invoice amount and manifest totals match primary scan pixels.');
    await user.selectOptions(screen.getByLabelText(/Adjudication status/i), 'conflicting');
    expect(submitBtn).toBeEnabled();

    await user.click(submitBtn);
    expect(onRecordHumanReview).toHaveBeenCalledWith({
      caseId: 'case-1',
      messageId: 'msg-asst-1',
      requiredEvidenceIds: ['ev-1', 'ev-2'],
      viewedEvidenceIds: ['ev-1', 'ev-2'],
      rationale: 'Verified invoice amount and manifest totals match primary scan pixels.',
      epistemicStatus: 'conflicting',
    });
    expect(await screen.findByRole('status')).toHaveTextContent(
      /Human review recorded \(Conflicting · 2 citations inspected/i,
    );
  });

  it('does not mark a citation inspected when opening evidence fails', async () => {
    const user = userEvent.setup();
    const onOpenEvidenceCitation = vi.fn().mockResolvedValue(false);
    const singleMsg = messages[1] ? [messages[1]] : [];

    render(
      <ConversationPane
        activeCase={activeCase}
        messages={singleMsg}
        evidenceMap={
          new Map([
            [ev1.id, ev1],
            [ev2.id, ev2],
          ])
        }
        attachedIds={[]}
        progress={null}
        busy={false}
        onAttachFiles={vi.fn()}
        onRemoveAttachment={vi.fn()}
        onSend={vi.fn().mockResolvedValue(undefined)}
        onCancel={vi.fn()}
        onOpenEvidenceCitation={onOpenEvidenceCitation}
      />,
    );

    await user.click(screen.getByRole('button', { name: /Human review gate/i }));
    await user.click(screen.getByRole('button', { name: /Inspect invoice-8812\.pdf/i }));

    expect(await screen.findByText(/Unable to open evidence ev-1 for inspection/i)).toBeVisible();
    expect(screen.getByText(/Uninspected citations \(2 remaining\)/i)).toBeVisible();
    expect(screen.getByRole('button', { name: /Record human review/i })).toBeDisabled();
  });

  it('surfaces contra-factual premise and cross-document conflict alerts', () => {
    const conflictMessages: ChatMessageDto[] = [
      {
        id: 'msg-conflict-1',
        conversationId: 'conv-1',
        role: 'assistant',
        content:
          '[Contra-Factual Premise Check] Prompt presumes attendance.\n[Cross-Document Conflict] DE-1183 disagrees ($1,000 vs $10,000).',
        steps: [],
        citations: [],
        epistemicStatus: 'conflicting',
        createdAt: '2026-07-01T00:00:03Z',
      },
    ];

    render(
      <ConversationPane
        activeCase={activeCase}
        messages={conflictMessages}
        evidenceMap={new Map()}
        attachedIds={[]}
        progress={null}
        busy={false}
        onAttachFiles={vi.fn()}
        onRemoveAttachment={vi.fn()}
        onSend={vi.fn().mockResolvedValue(undefined)}
        onCancel={vi.fn()}
        onOpenEvidenceCitation={vi.fn().mockResolvedValue(true)}
      />,
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(/Contra-Factual Premise Check/i);
    expect(alert).toHaveTextContent(/Cross-Document Conflict/i);
  });
});
