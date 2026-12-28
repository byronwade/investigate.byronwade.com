import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { desktopBridge } from '#/lib/client/tauri-bridge';
import type {
  CaseRecordDto,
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

  it('does not leak artifacts into a newly selected case when returning-conversation reload resolves late', async () => {
    const user = userEvent.setup();
    const cases = await desktopBridge.listCases();
    const caseA = cases[0];
    expect(caseA).toBeDefined();
    if (!caseA) return;
    const caseB: CaseRecordDto = {
      ...caseA,
      id: 'case-b-demo',
      number: 'INV-B-2026',
      title: 'Case B Synthetic',
    };
    const existingConvos = await desktopBridge.listConversations(caseA.id);
    const existing = existingConvos[0];
    expect(existing).toBeDefined();
    if (!existing) return;
    const priorMsgs = await desktopBridge.getConversationMessages(existing.id);

    const now = new Date().toISOString();
    const turnUserMsg: ChatMessageDto = {
      id: 'msg-case-a-user',
      conversationId: existing.id,
      role: 'user',
      content: 'Case A pending prompt',
      steps: [],
      citations: [],
      epistemicStatus: null,
      createdAt: now,
    };
    const turnAssistantMsg: ChatMessageDto = {
      id: 'msg-case-a-assistant',
      conversationId: existing.id,
      role: 'assistant',
      content: 'Case A pending reply',
      steps: [],
      citations: [],
      epistemicStatus: 'reported',
      createdAt: now,
    };

    let convoACalls = 0;
    let resolveSend!: (resp: HarnessRunResponseDto) => void;
    let resolveReload!: (msgs: ChatMessageDto[]) => void;

    vi.spyOn(desktopBridge, 'listCases').mockResolvedValue([caseA, caseB]);
    vi.spyOn(desktopBridge, 'getConversationMessages').mockImplementation(async (convoId) => {
      if (convoId !== existing.id) return [];
      convoACalls += 1;
      if (convoACalls === 3) {
        return new Promise<ChatMessageDto[]>((resolve) => {
          resolveReload = resolve;
        });
      }
      return [...priorMsgs];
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
      expect(convoACalls).toBe(1);
    });

    const input = screen.getByRole('textbox', { name: /Investigative objective/i });
    await user.type(input, 'Case A pending prompt');
    await user.click(screen.getByRole('button', { name: /^Run$/i }));

    await user.click(screen.getByRole('button', { name: /^New chat$/i }));
    await user.click(screen.getByRole('button', { name: existing.title }));

    await waitFor(() => {
      expect(convoACalls).toBe(2);
      expect(screen.getByRole('button', { name: existing.title })).toHaveClass('font-medium');
    });

    resolveSend({
      userMessage: turnUserMsg,
      assistantMessage: turnAssistantMsg,
      openedArtifacts: [
        {
          id: 'art-stale-case-a',
          caseId: caseA.id,
          kind: 'searchResults',
          title: 'Stale Case A Artifact',
          evidenceId: null,
          payloadJson: { query: 'test', totalHits: 0, latencyUs: 1, hits: [] },
          createdAt: now,
          updatedAt: now,
        },
      ],
      providerUsed: 'preview-local',
      policyBlockedExternal: false,
    });

    await waitFor(() => {
      expect(convoACalls).toBe(3);
    });

    await user.selectOptions(screen.getByLabelText(/Active case/i), caseB.id);
    await waitFor(() => {
      expect(screen.getByLabelText(/Active case/i)).toHaveValue(caseB.id);
    });

    resolveReload([...priorMsgs, turnUserMsg, turnAssistantMsg]);
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(screen.queryByRole('tab', { name: /Stale Case A Artifact/i })).not.toBeInTheDocument();
  });

  it('navigates back to chat immediately when returning-conversation reconciliation supersedes selection fetch', async () => {
    const user = userEvent.setup();
    const existingConvos = await desktopBridge.listConversations('case-northridge-demo');
    const existing = existingConvos[0];
    expect(existing).toBeDefined();
    if (!existing) return;
    const priorMsgs = await desktopBridge.getConversationMessages(existing.id);

    const now = new Date().toISOString();
    const turnUserMsg: ChatMessageDto = {
      id: 'msg-nav-user',
      conversationId: existing.id,
      role: 'user',
      content: 'Nav reconciliation prompt',
      steps: [],
      citations: [],
      epistemicStatus: null,
      createdAt: now,
    };
    const turnAssistantMsg: ChatMessageDto = {
      id: 'msg-nav-assistant',
      conversationId: existing.id,
      role: 'assistant',
      content: 'Nav reconciliation reply',
      steps: [],
      citations: [],
      epistemicStatus: 'reported',
      createdAt: now,
    };

    let convoACalls = 0;
    let resolveSelection!: (msgs: ChatMessageDto[]) => void;
    let resolveSend!: (resp: HarnessRunResponseDto) => void;

    vi.spyOn(desktopBridge, 'getConversationMessages').mockImplementation(async (convoId) => {
      if (convoId !== existing.id) return [];
      convoACalls += 1;
      if (convoACalls === 2) {
        return new Promise<ChatMessageDto[]>((resolve) => {
          resolveSelection = resolve;
        });
      }
      if (convoACalls >= 3) {
        return [...priorMsgs, turnUserMsg, turnAssistantMsg];
      }
      return [...priorMsgs];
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
      expect(convoACalls).toBe(1);
    });

    const input = screen.getByRole('textbox', { name: /Investigative objective/i });
    await user.type(input, 'Nav reconciliation prompt');
    await user.click(screen.getByRole('button', { name: /^Run$/i }));

    await user.click(screen.getByRole('button', { name: /^Connections$/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Engines & connections/i })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: existing.title }));

    await waitFor(() => {
      expect(
        screen.queryByRole('heading', { name: /Engines & connections/i }),
      ).not.toBeInTheDocument();
      expect(screen.getByRole('textbox', { name: /Investigative objective/i })).toBeInTheDocument();
      expect(convoACalls).toBe(2);
    });

    resolveSend({
      userMessage: turnUserMsg,
      assistantMessage: turnAssistantMsg,
      openedArtifacts: [],
      providerUsed: 'preview-local',
      policyBlockedExternal: false,
    });

    await waitFor(() => {
      expect(convoACalls).toBe(3);
      expect(screen.getAllByText('Nav reconciliation prompt')).toHaveLength(1);
      expect(screen.getAllByText('Nav reconciliation reply')).toHaveLength(1);
    });

    resolveSelection([...priorMsgs]);
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(screen.getByRole('textbox', { name: /Investigative objective/i })).toBeInTheDocument();
    expect(screen.getAllByText('Nav reconciliation prompt')).toHaveLength(1);
    expect(screen.getAllByText('Nav reconciliation reply')).toHaveLength(1);
  });

  it('preserves a turn sent while conversation selection history is still loading', async () => {
    const user = userEvent.setup();
    const existingConvos = await desktopBridge.listConversations('case-northridge-demo');
    const existing = existingConvos[0];
    expect(existing).toBeDefined();
    if (!existing) return;
    const priorMsgs = await desktopBridge.getConversationMessages(existing.id);

    const now = new Date().toISOString();
    const turnUserMsg: ChatMessageDto = {
      id: 'msg-while-loading-user',
      conversationId: existing.id,
      role: 'user',
      content: 'Sent while loading',
      steps: [],
      citations: [],
      epistemicStatus: null,
      createdAt: now,
    };
    const turnAssistantMsg: ChatMessageDto = {
      id: 'msg-while-loading-assistant',
      conversationId: existing.id,
      role: 'assistant',
      content: 'Reply while loading',
      steps: [],
      citations: [],
      epistemicStatus: 'reported',
      createdAt: now,
    };

    let convoACalls = 0;
    let resolveSelection!: (msgs: ChatMessageDto[]) => void;

    vi.spyOn(desktopBridge, 'getConversationMessages').mockImplementation(async (convoId) => {
      if (convoId !== existing.id) return [];
      convoACalls += 1;
      if (convoACalls === 2) {
        return new Promise<ChatMessageDto[]>((resolve) => {
          resolveSelection = resolve;
        });
      }
      return [...priorMsgs];
    });
    vi.spyOn(desktopBridge, 'sendHarnessMessage').mockResolvedValue({
      userMessage: turnUserMsg,
      assistantMessage: turnAssistantMsg,
      openedArtifacts: [],
      providerUsed: 'preview-local',
      policyBlockedExternal: false,
    });

    render(<WorkspaceShell />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: existing.title })).toBeInTheDocument();
      expect(convoACalls).toBe(1);
    });

    await user.click(screen.getByRole('button', { name: /^Connections$/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Engines & connections/i })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: existing.title }));
    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: /Investigative objective/i })).toBeInTheDocument();
      expect(convoACalls).toBe(2);
    });

    const input = screen.getByRole('textbox', { name: /Investigative objective/i });
    await user.type(input, 'Sent while loading');
    await user.click(screen.getByRole('button', { name: /^Run$/i }));

    await waitFor(() => {
      expect(screen.getAllByText('Sent while loading')).toHaveLength(1);
      expect(screen.getAllByText('Reply while loading')).toHaveLength(1);
    });

    resolveSelection([...priorMsgs]);
    await new Promise((resolve) => setTimeout(resolve, 25));

    if (priorMsgs[0]) {
      expect(screen.getByText(priorMsgs[0].content)).toBeInTheDocument();
    }
    expect(screen.getAllByText('Sent while loading')).toHaveLength(1);
    expect(screen.getAllByText('Reply while loading')).toHaveLength(1);
  });

  it('surfaces the policy-gated treg OSINT connector in Sources and Settings', async () => {
    const user = userEvent.setup();
    render(<WorkspaceShell />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^Sources$/i })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /^Sources$/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /treg OSINT connector/i })).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /Run OSINT/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Settings$/i }));
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /External research \(treg OSINT\)/i }),
      ).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /Save treg policy/i })).toBeInTheDocument();
  });
});
