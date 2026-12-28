'use client';

import { List } from '@phosphor-icons/react/dist/csr/List';
import { X } from '@phosphor-icons/react/dist/csr/X';
import type * as React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { Button } from '#/components/ui/button';
import { desktopBridge, isTauriRuntime } from '#/lib/client/tauri-bridge';
import type {
  AuditRecordDto,
  CaseRecordDto,
  ChatMessageDto,
  ConversationRecordDto,
  EvidenceItemDto,
  FindingRecordDto,
  HumanReviewInputDto,
  ProgressEventDto,
  SearchHitDto,
  SensitivityLevel,
  SubjectRecordDto,
  SystemStatusDto,
  WorkspaceArtifactDto,
} from '#/lib/shared/harness-types';
import type { TregResearchRequest } from '#/lib/shared/treg-research';

import { ArtifactRuntime } from './artifact-runtime';
import { CommandSearchDialog } from './command-search-dialog';
import { ConversationPane } from './conversation-pane';
import { SectionsPanel } from './sections-panel';
import { type WorkspaceSection, WorkspaceSidebar } from './workspace-sidebar';

function mergeMessages(curr: ChatMessageDto[], incoming: ChatMessageDto[]): ChatMessageDto[] {
  const seen = new Set(curr.map((m) => m.id));
  const extra = incoming.filter((m) => !seen.has(m.id));
  return extra.length > 0 ? [...curr, ...extra] : curr;
}

/**
 * Primary Investigate desktop workspace: Conversational AI Harness +
 * Dynamic Artifact Runtime using the shared console tokens.
 */
export function WorkspaceShell(): React.JSX.Element {
  const isNative = isTauriRuntime();
  const [section, setSection] = useState<WorkspaceSection>('chat');
  const [cases, setCases] = useState<CaseRecordDto[]>([]);
  const [activeCaseId, setActiveCaseId] = useState<string>('');
  const [subjects, setSubjects] = useState<SubjectRecordDto[]>([]);
  const [evidence, setEvidence] = useState<EvidenceItemDto[]>([]);
  const [conversations, setConversations] = useState<ConversationRecordDto[]>([]);
  const [activeConvoId, setActiveConvoId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageDto[]>([]);
  const [artifacts, setArtifacts] = useState<WorkspaceArtifactDto[]>([]);
  const [activeArtifactId, setActiveArtifactId] = useState<string | null>(null);
  const [audit, setAudit] = useState<AuditRecordDto[]>([]);
  const [findings, setFindings] = useState<FindingRecordDto[]>([]);
  const [systemStatus, setSystemStatus] = useState<SystemStatusDto | null>(null);

  const [attachedIds, setAttachedIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [creatingChat, setCreatingChat] = useState(false);
  const [progress, setProgress] = useState<ProgressEventDto | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [artifactFullscreen, setArtifactFullscreen] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const caseGenRef = useRef(0);
  const convoGenRef = useRef(0);
  const activeConvoIdRef = useRef<string | null>(null);

  const ne = (v: unknown) =>
    typeof v === 'string' &&
    v.replace(/[\s\p{Cc}\uFEFF\u200B-\u200D\u2060\u00AD]/gu, '').length > 0;

  function hasNonEmptyTable(raw: unknown): boolean {
    if (!Array.isArray(raw)) return false;
    return raw.some((t) => {
      if (typeof t !== 'object' || t === null) return false;
      const r = t as Record<string, unknown>;
      return (
        (Array.isArray(r.headers) && r.headers.some(ne)) ||
        (Array.isArray(r.rows) && r.rows.some((row) => Array.isArray(row) && row.some(ne)))
      );
    });
  }

  function hasInspectableArtifactContent(art: WorkspaceArtifactDto): boolean {
    if (art.kind === 'ocrInspector') {
      const ocrObj =
        typeof art.payloadJson.ocr === 'object' && art.payloadJson.ocr !== null
          ? (art.payloadJson.ocr as Record<string, unknown>)
          : art.payloadJson;
      const pagesOk =
        Array.isArray(ocrObj.pages) &&
        ocrObj.pages.some((p) => {
          if (typeof p !== 'object' || p === null) return false;
          const rec = p as Record<string, unknown>;
          return (
            ne(rec.fullText) ||
            (Array.isArray(rec.lines) &&
              rec.lines.some(
                (l) =>
                  typeof l === 'object' && l !== null && ne((l as Record<string, unknown>).text),
              ))
          );
        });
      return pagesOk || hasNonEmptyTable(art.payloadJson.tables);
    }
    if (art.kind === 'photoLab') {
      const insp = art.payloadJson.inspection;
      if (typeof insp !== 'object' || insp === null) return false;
      const rec = insp as Record<string, unknown>;
      return Number(rec.width) > 0 && Number(rec.height) > 0;
    }
    if (art.kind === 'mediaProbe') {
      return (
        (Array.isArray(art.payloadJson.streams) && art.payloadJson.streams.length > 0) ||
        (Array.isArray(art.payloadJson.timestamps) && art.payloadJson.timestamps.length > 0)
      );
    }
    return false;
  }

  const showStatus = useCallback((msg: string) => {
    setStatusMsg(msg);
  }, []);

  useEffect(() => {
    if (!statusMsg) return;
    const t = window.setTimeout(() => setStatusMsg(null), 4000);
    return () => window.clearTimeout(t);
  }, [statusMsg]);

  const refreshSystem = useCallback(async () => {
    const status = await desktopBridge.getSystemStatus();
    setSystemStatus(status);
  }, []);

  const refreshCaseData = useCallback(async (cid: string, expectedCaseGen?: number) => {
    const gen = expectedCaseGen ?? ++caseGenRef.current;
    const convoGen = ++convoGenRef.current;
    const [subj, ev, convos, arts, aud, fnds] = await Promise.all([
      desktopBridge.listSubjects(cid),
      desktopBridge.listEvidence(cid),
      desktopBridge.listConversations(cid),
      desktopBridge.listWorkspaceArtifacts(cid),
      desktopBridge.listAuditRecords(cid, 100),
      desktopBridge.listCaseFindings(cid),
    ]);
    if (gen !== caseGenRef.current) return;
    setSubjects(subj);
    setEvidence(ev);
    setConversations(convos);
    setArtifacts(arts);
    setAudit(aud);
    setFindings(fnds);
    setActiveArtifactId((prev) => prev ?? arts[0]?.id ?? null);
    if (convoGen !== convoGenRef.current) return;
    if (convos[0]) {
      const firstId = convos[0].id;
      activeConvoIdRef.current = firstId;
      setActiveConvoId(firstId);
      const msgs = await desktopBridge.getConversationMessages(firstId);
      if (gen !== caseGenRef.current || convoGen !== convoGenRef.current) return;
      setMessages((curr) =>
        mergeMessages(
          msgs,
          curr.filter((m) => m.conversationId === firstId),
        ),
      );
    } else {
      activeConvoIdRef.current = null;
      setActiveConvoId(null);
      setMessages([]);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    Promise.all([desktopBridge.listCases(), desktopBridge.getSystemStatus()])
      .then(async ([loadedCases, status]) => {
        if (!alive) return;
        setCases(loadedCases);
        setSystemStatus(status);
        const first = loadedCases[0];
        if (first) {
          setActiveCaseId(first.id);
          await refreshCaseData(first.id);
        }
      })
      .catch((err: unknown) => {
        if (alive)
          showStatus(err instanceof Error ? err.message : 'Failed to initialize workspace');
      });
    return () => {
      alive = false;
    };
  }, [refreshCaseData, showStatus]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((v) => !v);
      } else if (e.key === 'Escape' && artifactFullscreen) {
        setArtifactFullscreen(false);
      } else if ((e.metaKey || e.ctrlKey) && /^[1-9]$/.test(e.key)) {
        const idx = Number(e.key) - 1;
        const target = artifacts[idx];
        if (target) {
          e.preventDefault();
          setActiveArtifactId(target.id);
        }
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [artifacts, artifactFullscreen]);

  const evidenceMap = useMemo(() => {
    const map = new Map<string, EvidenceItemDto>();
    for (const item of evidence) map.set(item.id, item);
    return map;
  }, [evidence]);

  const activeCase = useMemo(() => cases.find((c) => c.id === activeCaseId), [cases, activeCaseId]);

  const upsertArtifacts = useCallback((incoming: WorkspaceArtifactDto[]) => {
    if (incoming.length === 0) return;
    setArtifacts((curr) => {
      const next = [...curr];
      for (const art of incoming) {
        const idx = next.findIndex((a) => a.id === art.id);
        if (idx >= 0) next[idx] = art;
        else next.unshift(art);
      }
      return next;
    });
    const newest = incoming[0];
    if (newest) setActiveArtifactId(newest.id);
  }, []);

  const handleSelectCase = async (cid: string) => {
    const gen = ++caseGenRef.current;
    convoGenRef.current += 1;
    try {
      setActiveCaseId(cid);
      setAttachedIds([]);
      setActiveArtifactId(null);
      setBusy(false);
      setCreatingChat(false);
      setProgress(null);
      setSubjects([]);
      setEvidence([]);
      setConversations([]);
      activeConvoIdRef.current = null;
      setActiveConvoId(null);
      setMessages([]);
      setArtifacts([]);
      setAudit([]);
      setFindings([]);
      await refreshCaseData(cid, gen);
      if (gen !== caseGenRef.current) return;
      setMobileDrawerOpen(false);
    } catch (err) {
      if (gen !== caseGenRef.current) return;
      showStatus(err instanceof Error ? err.message : 'Failed to load case');
    }
  };

  const handleNewChat = async () => {
    if (!activeCaseId) return;
    const gen = caseGenRef.current;
    const convoGen = ++convoGenRef.current;
    setCreatingChat(true);
    activeConvoIdRef.current = null;
    setActiveConvoId(null);
    setMessages([]);
    try {
      const convo = await desktopBridge.createConversation(
        activeCaseId,
        `Investigation ${conversations.length + 1}`,
      );
      if (gen !== caseGenRef.current || convoGen !== convoGenRef.current) return;
      setConversations((curr) => [convo, ...curr]);
      activeConvoIdRef.current = convo.id;
      setActiveConvoId(convo.id);
      setMessages([]);
      setSection('chat');
      setMobileDrawerOpen(false);
    } catch (err) {
      if (gen !== caseGenRef.current || convoGen !== convoGenRef.current) return;
      showStatus(err instanceof Error ? err.message : 'Failed to create conversation');
    } finally {
      if (gen === caseGenRef.current && convoGen === convoGenRef.current) {
        setCreatingChat(false);
      }
    }
  };

  const handleSelectConversation = async (convoId: string) => {
    const gen = caseGenRef.current;
    const convoGen = ++convoGenRef.current;
    setCreatingChat(false);
    activeConvoIdRef.current = convoId;
    setActiveConvoId(convoId);
    setMessages([]);
    setSection('chat');
    setMobileDrawerOpen(false);
    try {
      const msgs = await desktopBridge.getConversationMessages(convoId);
      if (gen !== caseGenRef.current || convoGen !== convoGenRef.current) return;
      setMessages((curr) =>
        mergeMessages(
          msgs,
          curr.filter((m) => m.conversationId === convoId),
        ),
      );
    } catch (err) {
      if (gen !== caseGenRef.current || convoGen !== convoGenRef.current) return;
      showStatus(err instanceof Error ? err.message : 'Failed to load conversation');
    }
  };

  const handleImportFiles = async () => {
    if (!activeCaseId) return;
    const gen = caseGenRef.current;
    const paths = await desktopBridge.pickEvidenceFiles();
    if (gen !== caseGenRef.current) return;
    if (paths.length === 0) {
      if (!isNative) {
        showStatus('Native vault import runs in the Tauri desktop binary (`pnpm tauri:dev`).');
      }
      return;
    }
    setBusy(true);
    try {
      const ingested = await desktopBridge.ingestEvidenceFiles(activeCaseId, paths, (ev) => {
        if (gen === caseGenRef.current) setProgress(ev);
      });
      if (gen !== caseGenRef.current) return;
      setEvidence((curr) => [...ingested, ...curr]);
      setAttachedIds((curr) => [...new Set([...curr, ...ingested.map((e) => e.id)])]);
      const arts = await desktopBridge.listWorkspaceArtifacts(activeCaseId);
      if (gen !== caseGenRef.current) return;
      setArtifacts(arts);
      const aud = await desktopBridge.listAuditRecords(activeCaseId, 100);
      if (gen !== caseGenRef.current) return;
      setAudit(aud);
      showStatus(`Sealed & processed ${ingested.length} evidence file(s)`);
    } catch (err) {
      if (gen !== caseGenRef.current) return;
      showStatus(err instanceof Error ? err.message : 'Evidence import failed');
    } finally {
      if (gen === caseGenRef.current) {
        setBusy(false);
        setProgress(null);
      }
    }
  };

  const handleSend = async (prompt: string) => {
    if (!activeCaseId || busy || creatingChat) return;
    const gen = caseGenRef.current;
    let convoGen = convoGenRef.current;
    let convoId = activeConvoIdRef.current ?? activeConvoId;
    setBusy(true);
    setSection('chat');
    try {
      if (!convoId) {
        convoGen = ++convoGenRef.current;
        const convo = await desktopBridge.createConversation(
          activeCaseId,
          `Investigation ${conversations.length + 1}`,
        );
        if (gen !== caseGenRef.current || convoGen !== convoGenRef.current) return;
        setConversations((curr) => [convo, ...curr]);
        activeConvoIdRef.current = convo.id;
        setActiveConvoId(convo.id);
        setMessages([]);
        convoId = convo.id;
      }
      const resp = await desktopBridge.sendHarnessMessage(
        activeCaseId,
        convoId,
        prompt,
        attachedIds,
        (ev) => {
          if (gen === caseGenRef.current) setProgress(ev);
        },
      );
      if (gen !== caseGenRef.current) return;
      if (activeConvoIdRef.current === convoId) {
        const turnMsgs = [resp.userMessage, resp.assistantMessage];
        setMessages((curr) => mergeMessages(curr, turnMsgs));
        if (convoGen !== convoGenRef.current) {
          const reloadGen = ++convoGenRef.current;
          try {
            const latest = await desktopBridge.getConversationMessages(convoId);
            if (
              gen === caseGenRef.current &&
              reloadGen === convoGenRef.current &&
              activeConvoIdRef.current === convoId
            ) {
              setMessages(mergeMessages(latest, turnMsgs));
            }
          } catch {
            // Turn messages were already merged into the active conversation view.
          }
        }
      }
      if (gen !== caseGenRef.current) return;
      upsertArtifacts(resp.openedArtifacts);
      setAttachedIds([]);
      const [aud, fnds] = await Promise.all([
        desktopBridge.listAuditRecords(activeCaseId, 100),
        desktopBridge.listCaseFindings(activeCaseId),
      ]);
      if (gen !== caseGenRef.current) return;
      setAudit(aud);
      setFindings(fnds);
    } catch (err) {
      if (gen !== caseGenRef.current) return;
      showStatus(err instanceof Error ? err.message : 'Harness run failed');
    } finally {
      if (gen === caseGenRef.current) {
        setBusy(false);
        setProgress(null);
      }
    }
  };

  const handleCancel = () => {
    if (progress?.jobId) {
      void desktopBridge.cancelJob(progress.jobId);
      showStatus('Cancellation requested');
    }
  };

  const handleOpenEvidenceArtifact = async (evidenceId: string): Promise<boolean> => {
    if (!activeCaseId) return false;
    const gen = caseGenRef.current;
    try {
      const item = evidenceMap.get(evidenceId);
      const kind =
        item?.mediaKind === 'video' || item?.mediaKind === 'audio'
          ? 'mediaProbe'
          : item?.mediaKind === 'image' && item.ocrStatus !== 'completed'
            ? 'photoLab'
            : 'ocrInspector';
      const art = await desktopBridge.openArtifactForEvidence(activeCaseId, evidenceId, kind);
      if (gen !== caseGenRef.current) return false;
      upsertArtifacts([art]);
      setSection('chat');
      if (
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        !window.matchMedia('(min-width: 1280px)').matches
      ) {
        setArtifactFullscreen(true);
      }
      if (!hasInspectableArtifactContent(art)) {
        showStatus('No extracted content available yet — run OCR or preview before signing off.');
        return false;
      }
      return true;
    } catch (err) {
      if (gen !== caseGenRef.current) return false;
      showStatus(err instanceof Error ? err.message : 'Failed to open artifact');
      return false;
    }
  };

  const handleVerifyIntegrity = async () => {
    if (!activeCaseId) return;
    const gen = caseGenRef.current;
    try {
      const report = await desktopBridge.verifyCaseIntegrity(activeCaseId);
      if (gen !== caseGenRef.current) return;
      const now = new Date().toISOString();
      upsertArtifacts([
        {
          id: `vault-${activeCaseId}`,
          caseId: activeCaseId,
          kind: 'custodyVault',
          title: 'Custody & Integrity',
          evidenceId: null,
          payloadJson: report as unknown as Record<string, unknown>,
          createdAt: now,
          updatedAt: now,
        },
      ]);
      showStatus(`Integrity check: ${report.verifiedFiles}/${report.totalFiles} verified`);
    } catch (err) {
      if (gen !== caseGenRef.current) return;
      showStatus(err instanceof Error ? err.message : 'Integrity verification failed');
    }
  };

  const handleRunOcrAll = async () => {
    if (!activeCaseId) return;
    const gen = caseGenRef.current;
    const targets = evidence
      .filter((e) => e.mediaKind === 'image' || e.mediaKind === 'pdf')
      .map((e) => e.id);
    if (targets.length === 0) {
      showStatus('No image or PDF evidence in this case yet.');
      return;
    }
    setBusy(true);
    try {
      const results = await desktopBridge.runBatchOcr(activeCaseId, targets, (ev) => {
        if (gen === caseGenRef.current) setProgress(ev);
      });
      if (gen !== caseGenRef.current) return;
      const updated = await desktopBridge.listEvidence(activeCaseId);
      if (gen !== caseGenRef.current) return;
      setEvidence(updated);
      showStatus(`OCR completed for ${results.length} item(s)`);
    } catch (err) {
      if (gen !== caseGenRef.current) return;
      showStatus(err instanceof Error ? err.message : 'Batch OCR failed');
    } finally {
      if (gen === caseGenRef.current) {
        setBusy(false);
        setProgress(null);
      }
    }
  };

  const handleCreateCase = async (input: {
    number: string;
    title: string;
    description: string;
    caseType: string;
    sensitivity: SensitivityLevel;
    authorizationScope: string;
  }) => {
    try {
      const created = await desktopBridge.createCase(input);
      setCases((curr) => [created, ...curr]);
      await handleSelectCase(created.id);
      showStatus(`Created case ${created.number}`);
    } catch (err) {
      showStatus(err instanceof Error ? err.message : 'Failed to create case');
    }
  };

  const handleCreateSubject = async (input: {
    displayName: string;
    roleLabel: string;
    notes: string;
  }) => {
    if (!activeCaseId) return;
    const gen = caseGenRef.current;
    try {
      const created = await desktopBridge.createSubject({
        caseId: activeCaseId,
        ...input,
      });
      if (gen !== caseGenRef.current) return;
      setSubjects((curr) => [created, ...curr]);
      showStatus(`Added case subject ${created.displayName}`);
    } catch (err) {
      if (gen !== caseGenRef.current) return;
      showStatus(err instanceof Error ? err.message : 'Failed to add subject');
    }
  };

  const handleSelectSearchHit = async (hit: SearchHitDto) => {
    await handleOpenEvidenceArtifact(hit.evidenceId);
  };

  const handleRecordHumanReview = async (input: HumanReviewInputDto) => {
    const gen = caseGenRef.current;
    const finding = await desktopBridge.recordHumanReview(input);
    try {
      const [aud, fnds] = await Promise.all([
        desktopBridge.listAuditRecords(input.caseId, 100),
        desktopBridge.listCaseFindings(input.caseId),
      ]);
      if (gen === caseGenRef.current) {
        setAudit(aud);
        setFindings(fnds);
      }
      showStatus(`Recorded human review finding (${finding.epistemicStatus})`);
    } catch (refreshErr) {
      if (gen === caseGenRef.current) {
        showStatus(
          `Review recorded (${finding.epistemicStatus}), but ledger refresh failed: ${
            refreshErr instanceof Error ? refreshErr.message : 'unknown error'
          }`,
        );
      }
    }
    return finding;
  };

  const handleRunTregResearch = async (input: TregResearchRequest) => {
    const targetCaseId = activeCaseId;
    if (!targetCaseId) return;
    const gen = caseGenRef.current;
    try {
      const { outcome, artifact } = await desktopBridge.runTregResearch(targetCaseId, input);
      if (gen !== caseGenRef.current) return;
      upsertArtifacts([artifact]);
      const aud = await desktopBridge.listAuditRecords(targetCaseId, 100);
      if (gen !== caseGenRef.current) return;
      setAudit(aud);
      setSection('chat');
      showStatus(outcome.message);
    } catch (err) {
      if (gen !== caseGenRef.current) return;
      showStatus(err instanceof Error ? err.message : 'External research request failed');
    }
  };

  const sidebarNode = (
    <WorkspaceSidebar
      activeSection={section}
      cases={cases}
      activeCaseId={activeCaseId}
      conversations={conversations}
      activeConversationId={activeConvoId}
      isNativeRuntime={isNative}
      onSelectSection={(s) => {
        setSection(s);
        setMobileDrawerOpen(false);
      }}
      onSelectCase={(cid) => {
        void handleSelectCase(cid);
      }}
      onSelectConversation={(id) => {
        void handleSelectConversation(id);
      }}
      onNewChat={() => {
        void handleNewChat();
      }}
      onOpenSearch={() => setSearchOpen(true)}
    />
  );

  return (
    <div
      data-surface="console"
      className="flex h-dvh w-full flex-col overflow-hidden bg-[var(--console-ground)] text-[var(--console-ink)]"
    >
      <a
        href={artifactFullscreen ? '#workspace-artifacts' : '#console-main'}
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-[var(--console-ground)] focus:px-3 focus:py-1.5"
      >
        Skip to workspace
      </a>

      {/* Mobile top bar */}
      <header className="flex h-[var(--console-topbar-height)] shrink-0 items-center justify-between border-b border-[var(--console-hairline)] px-3 xl:hidden">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-9 lg:hidden"
          aria-label="Open navigation"
          onClick={() => {
            setArtifactFullscreen(false);
            setMobileDrawerOpen(true);
          }}
        >
          <List aria-hidden="true" className="size-5" />
        </Button>
        <span className="min-w-0 flex-1 truncate px-2 text-[13px] font-semibold">Investigate</span>
        {artifacts.length > 0 || artifactFullscreen ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="console-action"
            aria-controls="workspace-artifacts"
            aria-expanded={artifactFullscreen}
            onClick={() => setArtifactFullscreen((open) => !open)}
          >
            {artifactFullscreen ? 'Back to workspace' : 'Artifacts'}
          </Button>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="console-action"
          onClick={() => setSearchOpen(true)}
        >
          Search
        </Button>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Desktop persistent sidebar */}
        {!artifactFullscreen ? (
          <div className="hidden w-[236px] shrink-0 lg:block">{sidebarNode}</div>
        ) : null}

        {/* Mobile slide-over drawer */}
        {mobileDrawerOpen ? (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <div className="relative flex w-[264px] max-w-[85vw] flex-col bg-[var(--console-sidebar)] shadow-lg">
              <button
                type="button"
                aria-label="Close navigation"
                onClick={() => setMobileDrawerOpen(false)}
                className="absolute right-2 top-2.5 z-10 rounded p-1.5 text-[var(--console-muted)] hover:text-[var(--console-ink)]"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
              {sidebarNode}
            </div>
            <button
              type="button"
              aria-label="Dismiss navigation overlay"
              className="flex-1 bg-black/40"
              onClick={() => setMobileDrawerOpen(false)}
            />
          </div>
        ) : null}

        {/* Keep the draft and scroll position when the artifact fills the screen. */}
        <main
          hidden={artifactFullscreen}
          id="console-main"
          tabIndex={-1}
          className="min-w-0 flex-1 overflow-hidden outline-none"
        >
          {section === 'chat' ? (
            <ConversationPane
              key={activeCaseId || 'no-case'}
              activeCase={activeCase}
              messages={messages}
              evidenceMap={evidenceMap}
              attachedIds={attachedIds}
              progress={progress}
              busy={busy || creatingChat}
              onAttachFiles={() => {
                void handleImportFiles();
              }}
              onRemoveAttachment={(id) =>
                setAttachedIds((curr) => curr.filter((entry) => entry !== id))
              }
              onSend={handleSend}
              onCancel={handleCancel}
              onOpenEvidenceCitation={(id) => handleOpenEvidenceArtifact(id)}
              onRecordHumanReview={handleRecordHumanReview}
            />
          ) : (
            <SectionsPanel
              section={section}
              activeCase={activeCase}
              cases={cases}
              subjects={subjects}
              evidence={evidence}
              artifacts={artifacts}
              audit={audit}
              findings={findings}
              systemStatus={systemStatus}
              onCreateCase={handleCreateCase}
              onCreateSubject={handleCreateSubject}
              onImportFiles={() => {
                void handleImportFiles();
              }}
              onRunOcrAll={() => {
                void handleRunOcrAll();
              }}
              onOpenArtifact={(id) => {
                setActiveArtifactId(id);
                setSection('chat');
              }}
              onOpenEvidenceArtifact={(id) => {
                void handleOpenEvidenceArtifact(id);
              }}
              onVerifyIntegrity={() => {
                void handleVerifyIntegrity();
              }}
              onRunTregResearch={handleRunTregResearch}
              onProviderUpdated={refreshSystem}
              onStatus={showStatus}
            />
          )}
        </main>

        {/* Persistent Dynamic Artifact Runtime (split pane on desktop, full when toggled) */}
        <div
          id="workspace-artifacts"
          tabIndex={-1}
          className={
            artifactFullscreen
              ? 'min-w-0 flex-1'
              : 'hidden w-[44%] min-w-[380px] max-w-[680px] shrink-0 xl:block'
          }
        >
          <ArtifactRuntime
            caseId={activeCaseId}
            artifacts={artifacts}
            activeId={activeArtifactId}
            evidenceMap={evidenceMap}
            fullscreen={artifactFullscreen}
            onSelect={setActiveArtifactId}
            onClose={(id) => {
              setArtifacts((curr) => {
                const next = curr.filter((a) => a.id !== id);
                if (activeArtifactId === id) {
                  setActiveArtifactId(next[0]?.id ?? null);
                }
                return next;
              });
            }}
            onToggleFullscreen={() => setArtifactFullscreen((v) => !v)}
            onOpenEvidence={(id) => {
              void handleOpenEvidenceArtifact(id);
            }}
            onStatus={showStatus}
          />
        </div>
      </div>

      {statusMsg ? (
        <output
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 rounded-md border border-[var(--console-hairline)] bg-[var(--console-ink)] px-3.5 py-2 text-[12px] text-[var(--console-ground)] shadow-md"
        >
          {statusMsg}
        </output>
      ) : null}

      <CommandSearchDialog
        open={searchOpen}
        caseId={activeCaseId}
        onOpenChange={setSearchOpen}
        onSelectHit={(hit) => {
          void handleSelectSearchHit(hit);
        }}
        onQuickAction={(action) => {
          if (action === 'new-chat') void handleNewChat();
          else if (action === 'import') void handleImportFiles();
          else if (action === 'verify') void handleVerifyIntegrity();
          else setSection('connections');
        }}
      />
    </div>
  );
}
