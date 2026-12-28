import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { desktopBridge } from '#/lib/client/tauri-bridge';
import type {
  ChatMessageDto,
  ConversationRecordDto,
  HarnessRunResponseDto,
} from '#/lib/shared/harness-types';

import { WorkspaceShell } from './workspace-shell';

describe('WorkspaceShell', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });
  it('renders Master Prompt §3 sidebar destinations without permanent tool nav items', async () => {
    render(<WorkspaceShell />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Northridge Harbor/i })).toBeInTheDocument();
    });

    for (const label of [
      'New chat',
      'Search',
      'Activity',
      'Cases',
      'Subjects',
      'Evidence',
      'Sources',
      'Library',
      'Workspaces',
      'Connections',
      'Settings',
    ]) {
      expect(
        screen.getAllByRole('button', { name: new RegExp(`^${label}`, 'i') }).length,
      ).toBeGreaterThan(0);
    }

    expect(screen.queryByRole('button', { name: /^OCR$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Video Analysis$/i })).not.toBeInTheDocument();
  });

  it('routes natural language chat objectives and opens dynamic artifacts', async () => {
    const user = userEvent.setup();
    render(<WorkspaceShell />);

    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: /Investigative objective/i })).toBeInTheDocument();
    });

    const input = screen.getByRole('textbox', { name: /Investigative objective/i });
    await user.type(input, 'verify vault integrity hashes');
    await user.click(screen.getByRole('button', { name: /^Run$/i }));

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Custody & Integrity/i })).toBeInTheDocument();
    });
  });

  it('supports non-destructive Photo Lab redaction with undo and redo', async () => {
    const user = userEvent.setup();
    render(<WorkspaceShell />);

    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: /Investigative objective/i })).toBeInTheDocument();
    });

    const input = screen.getByRole('textbox', { name: /Investigative objective/i });
    await user.type(input, 'open photo redact');
    await user.click(screen.getByRole('button', { name: /^Run$/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /\+ Blackout box/i })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /\+ Blackout box/i }));
    expect(screen.getByLabelText(/Redaction box 1/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Undo enhancement/i }));
    expect(screen.queryByLabelText(/Redaction box 1/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Redo enhancement/i }));
    expect(screen.getByLabelText(/Redaction box 1/i)).toBeInTheDocument();
  });

  it('navigates to Connections and displays engine availability honestly', async () => {
    const user = userEvent.setup();
    render(<WorkspaceShell />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^Connections$/i })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /^Connections$/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Engines & connections/i })).toBeInTheDocument();
    });
    expect(screen.getByText(/browser-preview/i)).toBeInTheDocument();
  });

  it('unlocks Run when switching to an existing conversation during pending New chat', async () => {
    const user = userEvent.setup();
    let resolveCreate!: (convo: ConversationRecordDto) => void;
    vi.spyOn(desktopBridge, 'createConversation').mockImplementation(
      () =>
        new Promise<ConversationRecordDto>((resolve) => {
          resolveCreate = resolve;
        }),
    );

    const existingConvos = await desktopBridge.listConversations('case-northridge-demo');
    const existing = existingConvos[0];
    expect(existing).toBeDefined();
    if (!existing) return;

    render(<WorkspaceShell />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: existing.title })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /^New chat$/i }));

    const input = screen.getByRole('textbox', { name: /Investigative objective/i });
    await user.type(input, 'check records');
    expect(screen.getByRole('button', { name: /^Run$/i })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: existing.title }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^Run$/i })).toBeEnabled();
    });

    resolveCreate({
      id: 'convo-deferred-new',
      caseId: 'case-northridge-demo',
      title: 'Deferred New Chat',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: existing.title })).toHaveClass('font-medium');
    });
    expect(screen.queryByRole('button', { name: 'Deferred New Chat' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Run$/i })).toBeEnabled();
  });

  it('shows completed turn when returning to originating conversation before response resolves', async () => {
    const user = userEvent.setup();
    const existingConvos = await desktopBridge.listConversations('case-northridge-demo');
    const existing = existingConvos[0];
    expect(existing).toBeDefined();
    if (!existing) return;

    const priorMsgs = await desktopBridge.getConversationMessages(existing.id);
    const turnUserMsg: ChatMessageDto = {
      id: 'msg-return-user',
      conversationId: existing.id,
      role: 'user',
      content: 'Unique returning turn prompt',
      steps: [],
      citations: [],
      epistemicStatus: null,
      createdAt: new Date().toISOString(),
    };
    const turnAssistantMsg: ChatMessageDto = {
      id: 'msg-return-assistant',
      conversationId: existing.id,
      role: 'assistant',
      content: 'Unique returning turn reply',
      steps: [],
      citations: [],
      epistemicStatus: 'reported',
      createdAt: new Date().toISOString(),
    };
    let turnResolved = false;
    let resolveSend!: (resp: HarnessRunResponseDto) => void;
    vi.spyOn(desktopBridge, 'getConversationMessages').mockImplementation(async (convoId) => {
      if (convoId !== existing.id) return [];
      return turnResolved ? [...priorMsgs, turnUserMsg, turnAssistantMsg] : [...priorMsgs];
    });
    vi.spyOn(desktopBridge, 'sendHarnessMessage').mockImplementation(
      () =>
        new Promise<HarnessRunResponseDto>((resolve) => {
          resolveSend = resolve;
        }),
    );

    render(<WorkspaceShell />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: existing.title })).toBeInTheDocument();
    });

    const input = screen.getByRole('textbox', { name: /Investigative objective/i });
    await user.type(input, 'Unique returning turn prompt');
    await user.click(screen.getByRole('button', { name: /^Run$/i }));

    await user.click(screen.getByRole('button', { name: /^New chat$/i }));
    await user.click(screen.getByRole('button', { name: existing.title }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: existing.title })).toHaveClass('font-medium');
    });

    turnResolved = true;
    resolveSend({
      userMessage: turnUserMsg,
      assistantMessage: turnAssistantMsg,
      openedArtifacts: [],
      providerUsed: 'preview-local',
      policyBlockedExternal: false,
    });

    await waitFor(() => {
      expect(screen.getAllByText('Unique returning turn prompt')).toHaveLength(1);
      expect(screen.getAllByText('Unique returning turn reply')).toHaveLength(1);
    });
  });
});
