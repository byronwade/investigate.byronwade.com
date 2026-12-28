'use client';

import { Cpu } from '@phosphor-icons/react/dist/csr/Cpu';
import { Gauge } from '@phosphor-icons/react/dist/csr/Gauge';
import { Plus } from '@phosphor-icons/react/dist/csr/Plus';
import { ShieldCheck } from '@phosphor-icons/react/dist/csr/ShieldCheck';
import { UploadSimple } from '@phosphor-icons/react/dist/csr/UploadSimple';
import type * as React from 'react';
import { useEffect, useRef, useState } from 'react';

import { Badge } from '#/components/ui/badge';
import { Button } from '#/components/ui/button';
import { Input } from '#/components/ui/input';
import { ScrollArea } from '#/components/ui/scroll-area';
import { desktopBridge } from '#/lib/client/tauri-bridge';
import { epistemicLabel, formatBytes, shortHash } from '#/lib/shared/harness-display';
import type {
  AiProviderKind,
  AuditRecordDto,
  CaseRecordDto,
  EntityMentionDto,
  EntityResolutionReportDto,
  EvidenceItemDto,
  FindingRecordDto,
  LinkClassificationDto,
  OcrBenchmarkResultDto,
  SensitivityLevel,
  SubjectRecordDto,
  SystemStatusDto,
  WorkspaceArtifactDto,
} from '#/lib/shared/harness-types';
import {
  TREG_OPERATION_META,
  type TregOperation,
  type TregResearchRequest,
  tregResearchRequestSchema,
} from '#/lib/shared/treg-research';

function subjectsToMentions(subjects: ReadonlyArray<SubjectRecordDto>): EntityMentionDto[] {
  return subjects.map((subject) => {
    const dobMatch = subject.notes.match(/dob\s*:\s*(\d{4}-\d{2}-\d{2})/i);
    const mention: EntityMentionDto = {
      mentionId: subject.id,
      name: subject.displayName,
    };
    if (dobMatch?.[1]) mention.dob = dobMatch[1];
    return mention;
  });
}

function formatLinkClassification(classification: LinkClassificationDto): string {
  switch (classification) {
    case 'must_not_link':
      return 'Must not link';
    case 'candidate_link':
      return 'Candidate link';
    case 'exact_identity':
      return 'Exact identity';
    case 'non_match':
      return 'Non-match';
  }
}

import type { WorkspaceSection } from './workspace-sidebar';

export function SectionsPanel({
  section,
  activeCase,
  cases,
  subjects,
  evidence,
  artifacts,
  audit,
  findings = [],
  systemStatus,
  onCreateCase,
  onCreateSubject,
  onImportFiles,
  onRunOcrAll,
  onOpenArtifact,
  onOpenEvidenceArtifact,
  onVerifyIntegrity,
  onRunTregResearch,
  onProviderUpdated,
  onStatus,
}: {
  section: Exclude<WorkspaceSection, 'chat'>;
  activeCase: CaseRecordDto | undefined;
  cases: CaseRecordDto[];
  subjects: SubjectRecordDto[];
  evidence: EvidenceItemDto[];
  artifacts: WorkspaceArtifactDto[];
  audit: AuditRecordDto[];
  findings?: FindingRecordDto[];
  systemStatus: SystemStatusDto | null;
  onCreateCase: (input: {
    number: string;
    title: string;
    description: string;
    caseType: string;
    sensitivity: SensitivityLevel;
    authorizationScope: string;
  }) => Promise<void>;
  onCreateSubject: (input: {
    displayName: string;
    roleLabel: string;
    notes: string;
  }) => Promise<void>;
  onImportFiles: () => void;
  onRunOcrAll: () => void;
  onOpenArtifact: (id: string) => void;
  onOpenEvidenceArtifact: (evidenceId: string) => void;
  onVerifyIntegrity: () => void;
  onRunTregResearch: (input: TregResearchRequest) => Promise<void>;
  onProviderUpdated: () => Promise<void>;
  onStatus: (msg: string) => void;
}): React.JSX.Element {
  const [caseTitle, setCaseTitle] = useState('');
  const [caseNumber, setCaseNumber] = useState('');
  const [caseSens, setCaseSens] = useState<SensitivityLevel>('confidential');

  const [subjName, setSubjName] = useState('');
  const [subjRole, setSubjRole] = useState('');
  const [linkageReport, setLinkageReport] = useState<EntityResolutionReportDto | null>(null);
  const [checkingLinks, setCheckingLinks] = useState(false);
  const linkageReqIdRef = useRef(0);
  const linkageScopeKey = `${activeCase?.id ?? ''}:${subjects.map((s) => `${s.id}:${s.displayName}:${s.notes}`).join('|')}`;
  const prevLinkageScopeRef = useRef(linkageScopeKey);

  useEffect(() => {
    if (prevLinkageScopeRef.current === linkageScopeKey) return;
    prevLinkageScopeRef.current = linkageScopeKey;
    linkageReqIdRef.current += 1;
    setLinkageReport(null);
    setCheckingLinks(false);
  }, [linkageScopeKey]);

  async function handleCheckEntityLinks() {
    if (!activeCase || subjects.length < 2) return;
    const reqId = ++linkageReqIdRef.current;
    setCheckingLinks(true);
    try {
      const report = await desktopBridge.resolveEntityMentions(
        activeCase.id,
        subjectsToMentions(subjects),
      );
      if (reqId !== linkageReqIdRef.current) return;
      setLinkageReport(report);
      onStatus(
        `Checked ${report.links.length} subject pair(s): ${report.clusters.length} cluster(s)`,
      );
    } catch (err) {
      if (reqId !== linkageReqIdRef.current) return;
      onStatus(err instanceof Error ? err.message : 'Entity linkage check failed');
    } finally {
      if (reqId === linkageReqIdRef.current) {
        setCheckingLinks(false);
      }
    }
  }

  const [benchResult, setBenchResult] = useState<OcrBenchmarkResultDto | null>(null);
  const [benching, setBenching] = useState(false);

  const [providerKind, setProviderKind] = useState<AiProviderKind>(
    systemStatus?.providerConfig.providerKind ?? 'deterministicLocal',
  );
  const [baseUrl, setBaseUrl] = useState(
    systemStatus?.providerConfig.baseUrl ?? 'http://127.0.0.1:11434',
  );
  const [modelName, setModelName] = useState(
    systemStatus?.providerConfig.model ?? 'deterministic-rust-v1',
  );
  const [allowExternal, setAllowExternal] = useState(
    systemStatus?.providerConfig.allowExternalForNonRestricted ?? false,
  );
  const [apiKey, setApiKey] = useState('');

  const [tregEnabled, setTregEnabled] = useState(systemStatus?.tregConfig.enabled ?? false);
  const [tregBaseUrl, setTregBaseUrl] = useState(
    systemStatus?.tregConfig.baseUrl ?? 'https://treg.to',
  );
  const [tregMaxCost, setTregMaxCost] = useState(
    String(systemStatus?.tregConfig.maxCostUsd ?? 0.05),
  );
  const [tregAllowExternal, setTregAllowExternal] = useState(
    systemStatus?.tregConfig.allowExternalForNonRestricted ?? false,
  );
  const [tregToken, setTregToken] = useState('');

  const [tregOp, setTregOp] = useState<TregOperation>('companyAutocompleteFree');
  const [tregInputVal, setTregInputVal] = useState('');
  const [tregRunning, setTregRunning] = useState(false);

  useEffect(() => {
    if (!systemStatus) return;
    setTregEnabled(systemStatus.tregConfig.enabled);
    setTregBaseUrl(systemStatus.tregConfig.baseUrl);
    setTregMaxCost(String(systemStatus.tregConfig.maxCostUsd));
    setTregAllowExternal(systemStatus.tregConfig.allowExternalForNonRestricted);
  }, [systemStatus]);

  async function handleSaveTreg(e: React.FormEvent) {
    e.preventDefault();
    const parsedCost = Number.parseFloat(tregMaxCost);
    try {
      await desktopBridge.updateTregConfig({
        enabled: tregEnabled,
        baseUrl: tregBaseUrl,
        maxCostUsd: Number.isFinite(parsedCost) ? parsedCost : 0.05,
        allowExternalForNonRestricted: tregAllowExternal,
        ...(tregToken.trim() ? { token: tregToken.trim() } : {}),
      });
      setTregToken('');
      await onProviderUpdated();
      onStatus('treg OSINT connector policy updated');
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'Failed to update treg policy');
    }
  }

  async function handleQuickTreg(e: React.FormEvent) {
    e.preventDefault();
    const raw = tregInputVal.trim();
    const candidate = {
      operation: tregOp,
      surface: 'desktop-harness' as const,
      routeVariant: 'pro' as const,
      caseId: activeCase?.id,
      query:
        tregOp === 'companyAutocompleteFree' ||
        tregOp === 'peopleSearch' ||
        tregOp === 'webSearch' ||
        tregOp === 'companyEnrich'
          ? raw
          : undefined,
      email: tregOp === 'emailVerify' || tregOp === 'identityResolve' ? raw : undefined,
      domain: tregOp === 'domainWhois' ? raw : undefined,
      limit: 10,
    };
    const parsed = tregResearchRequestSchema.safeParse(candidate);
    if (!parsed.success) {
      onStatus(parsed.error.issues[0]?.message ?? 'Enter a valid lookup value.');
      return;
    }
    setTregRunning(true);
    try {
      await onRunTregResearch(parsed.data);
      setTregInputVal('');
    } finally {
      setTregRunning(false);
    }
  }

  async function handleRunBenchmark() {
    setBenching(true);
    try {
      const res = await desktopBridge.runOcrBenchmark(6);
      setBenchResult(res);
      onStatus(
        `OCR benchmark: ${res.avgMsPerPage.toFixed(1)} ms/page (${res.pagesPerSecond.toFixed(1)} p/s)`,
      );
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'Benchmark unavailable');
    } finally {
      setBenching(false);
    }
  }

  async function handleSaveProvider(e: React.FormEvent) {
    e.preventDefault();
    try {
      await desktopBridge.updateProviderConfig({
        providerKind,
        baseUrl,
        model: modelName,
        allowExternalForNonRestricted: allowExternal,
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      });
      setApiKey('');
      await onProviderUpdated();
      onStatus('AI provider & sensitivity policy updated');
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'Failed to update provider');
    }
  }

  return (
    <ScrollArea className="h-full bg-[var(--console-ground)]">
      <div className="mx-auto max-w-3xl space-y-6 p-6">
        {section === 'cases' ? (
          <>
            <header className="space-y-1 border-b border-[var(--console-hairline)] pb-3">
              <h1 className="text-[20px] font-semibold tracking-[-0.02em]">Cases</h1>
              <p className="text-[13px] text-[var(--console-muted)]">
                Every query, search, OCR run, and evidence record is scoped to an authorized case.
              </p>
            </header>

            <form
              className="console-panel console-panel-pad grid gap-3 sm:grid-cols-[140px_1fr_150px_auto]"
              onSubmit={(e) => {
                e.preventDefault();
                if (!caseTitle.trim()) return;
                void onCreateCase({
                  number: caseNumber.trim(),
                  title: caseTitle.trim(),
                  description: '',
                  caseType: 'General Investigation',
                  sensitivity: caseSens,
                  authorizationScope: 'Local authorized case file',
                }).then(() => {
                  setCaseTitle('');
                  setCaseNumber('');
                });
              }}
            >
              <Input
                value={caseNumber}
                onChange={(e) => setCaseNumber(e.target.value)}
                placeholder="Case #"
                aria-label="Case number"
                className="console-field"
              />
              <Input
                value={caseTitle}
                onChange={(e) => setCaseTitle(e.target.value)}
                placeholder="New authorized case title…"
                aria-label="New case title"
                className="console-field"
              />
              <select
                value={caseSens}
                onChange={(e) => setCaseSens(e.target.value as SensitivityLevel)}
                aria-label="Sensitivity level"
                className="console-field px-2"
              >
                <option value="public">Public</option>
                <option value="internal">Internal</option>
                <option value="confidential">Confidential</option>
                <option value="restricted">Restricted</option>
              </select>
              <Button type="submit" size="sm" className="console-action gap-1">
                <Plus aria-hidden="true" className="size-3.5" />
                Create
              </Button>
            </form>

            <ul className="console-list">
              {cases.map((c) => (
                <li key={c.id} className="console-row flex-col items-stretch gap-1 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold text-[var(--console-ink)]">
                      {c.title}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {c.isSyntheticDemo ? (
                        <Badge variant="outline" className="rounded-md text-[10px]">
                          synthetic demo
                        </Badge>
                      ) : null}
                      <Badge variant="secondary" className="rounded-md text-[10px]">
                        {c.sensitivity}
                      </Badge>
                    </div>
                  </div>
                  <p className="console-meta">
                    {c.number} · {c.authorizationScope}
                  </p>
                </li>
              ))}
            </ul>
          </>
        ) : null}

        {section === 'subjects' ? (
          <>
            <header className="space-y-1 border-b border-[var(--console-hairline)] pb-3">
              <h1 className="text-[20px] font-semibold tracking-[-0.02em]">Case-scoped subjects</h1>
              <p className="text-[13px] text-[var(--console-muted)]">
                Scoped strictly to {activeCase?.number ?? 'the active case'}. Never exposed as a
                global people directory.
              </p>
            </header>

            <form
              className="console-panel console-panel-pad grid gap-3 sm:grid-cols-[1fr_1fr_auto]"
              onSubmit={(e) => {
                e.preventDefault();
                if (!subjName.trim()) return;
                void onCreateSubject({
                  displayName: subjName.trim(),
                  roleLabel: subjRole.trim() || 'Associated Party',
                  notes: '',
                }).then(() => {
                  setSubjName('');
                  setSubjRole('');
                });
              }}
            >
              <Input
                value={subjName}
                onChange={(e) => setSubjName(e.target.value)}
                placeholder="Subject / witness name"
                aria-label="Subject name"
                className="console-field"
              />
              <Input
                value={subjRole}
                onChange={(e) => setSubjRole(e.target.value)}
                placeholder="Role in case"
                aria-label="Subject role"
                className="console-field"
              />
              <Button type="submit" size="sm" className="console-action">
                Add
              </Button>
            </form>

            <ul className="console-list">
              {subjects.map((s) => (
                <li key={s.id} className="console-row flex-col items-stretch gap-1 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-medium">{s.displayName}</span>
                    <Badge variant="outline" className="rounded-md text-[10px]">
                      {s.verificationStatus}
                    </Badge>
                  </div>
                  <p className="console-meta">{s.roleLabel}</p>
                  {s.notes ? (
                    <p className="text-[12px] text-[var(--console-body)]">{s.notes}</p>
                  ) : null}
                </li>
              ))}
            </ul>

            <section
              aria-labelledby="entity-linkage-heading"
              className="space-y-3 border-t border-[var(--console-hairline)] pt-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <h2
                    id="entity-linkage-heading"
                    className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--console-ink)]"
                  >
                    Correlation-safe entity linkage check
                  </h2>
                  <p className="console-meta">
                    Scores Fellegi-Sunter weights and hard must-not-link constraints (`DOB:` in
                    notes) without treating free-text note IDs as verified identity or auto-merging.
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="console-action"
                  disabled={!activeCase || subjects.length < 2 || checkingLinks}
                  onClick={() => {
                    void handleCheckEntityLinks();
                  }}
                >
                  {checkingLinks ? 'Checking…' : 'Check candidate links'}
                </Button>
              </div>

              {linkageReport ? (
                <div role="status" className="space-y-2">
                  <p className="console-meta">
                    {linkageReport.clusters.length} cluster(s) ·{' '}
                    {linkageReport.clusters.reduce((acc, c) => acc + c.mustNotLinkViolations, 0)}{' '}
                    must-not-link violations
                  </p>
                  <ul className="console-list">
                    {linkageReport.links.map((link) => {
                      const aName =
                        subjects.find((s) => s.id === link.aId)?.displayName ?? link.aId;
                      const bName =
                        subjects.find((s) => s.id === link.bId)?.displayName ?? link.bId;
                      const isBlocked = link.classification === 'must_not_link';
                      return (
                        <li
                          key={`${link.aId}-${link.bId}`}
                          className="console-row flex-col items-stretch gap-1.5 py-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[13px] font-medium text-[var(--console-ink)]">
                              {aName} ↔ {bName}
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge
                                variant="outline"
                                className={
                                  isBlocked
                                    ? 'rounded-md border-[var(--console-sensor)] text-[10px] text-[var(--console-sensor)]'
                                    : 'rounded-md text-[10px]'
                                }
                              >
                                {formatLinkClassification(link.classification)}
                              </Badge>
                              {link.requiresHumanApproval ? (
                                <Badge variant="secondary" className="rounded-md text-[10px]">
                                  Human approval required
                                </Badge>
                              ) : null}
                            </div>
                          </div>
                          <p className="console-meta">
                            log2 weight: {link.totalLog2Weight.toFixed(1)} · posterior:{' '}
                            {Math.round(link.posteriorProbability * 100)}%
                            {link.mustNotLinkReasons.length > 0
                              ? ` · blocked: ${link.mustNotLinkReasons.join(', ')}`
                              : ''}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}
            </section>
          </>
        ) : null}

        {section === 'evidence' ? (
          <>
            <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--console-hairline)] pb-3">
              <div className="space-y-1">
                <h1 className="text-[20px] font-semibold tracking-[-0.02em]">
                  Immutable evidence vault
                </h1>
                <p className="text-[13px] text-[var(--console-muted)]">
                  Single-pass BLAKE3 + SHA-256 sealing with read-only content-addressed originals.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="console-action gap-1.5"
                  onClick={onVerifyIntegrity}
                >
                  <ShieldCheck aria-hidden="true" className="size-3.5" />
                  Verify hashes
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="console-action"
                  onClick={onRunOcrAll}
                >
                  Run batch OCR
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="console-action gap-1.5"
                  onClick={onImportFiles}
                >
                  <UploadSimple aria-hidden="true" className="size-3.5" />
                  Import files
                </Button>
              </div>
            </header>

            <ul className="console-list">
              {evidence.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => onOpenEvidenceArtifact(item.id)}
                    className="console-row flex-col items-stretch gap-1 py-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[13px] font-medium text-[var(--console-ink)]">
                        {item.originalFilename}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Badge variant="outline" className="rounded-md text-[10px]">
                          {item.mediaKind}
                        </Badge>
                        <Badge variant="secondary" className="rounded-md text-[10px]">
                          ocr: {item.ocrStatus}
                        </Badge>
                      </div>
                    </div>
                    <p className="console-meta">
                      {formatBytes(item.byteSize)} · BLAKE3 {shortHash(item.blake3Hex)} · SHA-256{' '}
                      {shortHash(item.sha256Hex)}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : null}

        {section === 'activity' ? (
          <>
            <header className="space-y-1 border-b border-[var(--console-hairline)] pb-3">
              <h1 className="text-[20px] font-semibold tracking-[-0.02em]">Activity & audit log</h1>
              <p className="text-[13px] text-[var(--console-muted)]">
                Adjudicated findings, conflict flags, and hash-chained record of evidence access,
                OCR runs, integrity checks, and AI policy decisions.
              </p>
            </header>

            <section aria-labelledby="findings-heading" className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h2
                  id="findings-heading"
                  className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--console-ink)]"
                >
                  Adjudicated & conflicting findings
                </h2>
                <span className="console-meta">{findings.length} recorded</span>
              </div>
              {findings.length === 0 ? (
                <p className="console-meta py-2">
                  No persisted findings yet. Record a cognitive-forcing human review from chat or
                  run evidence analysis to surface conflicts.
                </p>
              ) : (
                <ul className="console-list">
                  {findings.map((finding) => {
                    const isConflict = finding.epistemicStatus === 'conflicting';
                    return (
                      <li
                        key={finding.id}
                        className="console-row flex-col items-stretch gap-2 py-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge
                              variant="outline"
                              className={
                                isConflict
                                  ? 'rounded-md border-[var(--console-sensor)] text-[10px] text-[var(--console-sensor)]'
                                  : finding.epistemicStatus === 'verified'
                                    ? 'rounded-md border-[var(--console-activity)] text-[10px] text-[var(--console-activity)]'
                                    : 'rounded-md text-[10px]'
                              }
                            >
                              {epistemicLabel(finding.epistemicStatus)}
                            </Badge>
                            {finding.requiresHumanReview ? (
                              <Badge
                                variant="secondary"
                                className="rounded-md text-[10px] text-[var(--console-sensor)]"
                              >
                                Needs review
                              </Badge>
                            ) : null}
                          </div>
                          <span className="console-meta">
                            {finding.methodology} · {finding.createdBy}
                          </span>
                        </div>
                        <p className="text-[13px] text-[var(--console-ink)]">{finding.summary}</p>
                        {finding.evidenceIds.length > 0 ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {finding.evidenceIds.map((eid) => (
                              <button
                                key={eid}
                                type="button"
                                onClick={() => onOpenEvidenceArtifact(eid)}
                                className="console-filter font-[family-name:var(--console-font-mono)] text-[11px]"
                              >
                                {eid}
                              </button>
                            ))}
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section aria-labelledby="audit-log-heading" className="space-y-2">
              <h2
                id="audit-log-heading"
                className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--console-ink)]"
              >
                Hash-chained audit ledger
              </h2>
              <ul className="console-list">
                {audit.map((a) => (
                  <li key={a.id} className="console-row flex-col items-stretch gap-1 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-medium">{a.action}</span>
                      <Badge variant="outline" className="rounded-md text-[10px]">
                        {a.outcome}
                      </Badge>
                    </div>
                    <p className="console-meta">
                      #{a.seq} · {a.actor} · {a.resource} · {shortHash(a.recordHash)}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          </>
        ) : null}

        {section === 'workspaces' || section === 'library' ? (
          <>
            <header className="space-y-1 border-b border-[var(--console-hairline)] pb-3">
              <h1 className="text-[20px] font-semibold tracking-[-0.02em]">
                {section === 'workspaces' ? 'Workspaces & artifacts' : 'Case library'}
              </h1>
              <p className="text-[13px] text-[var(--console-muted)]">
                Reopen any persisted OCR inspector, Photo Lab, custody vault, or media probe tab.
              </p>
            </header>
            <ul className="console-list">
              {artifacts.length === 0 ? (
                <li className="py-4 text-[13px] text-[var(--console-muted)]">
                  No saved artifacts yet. Ask the assistant to inspect evidence to create one.
                </li>
              ) : (
                artifacts.map((art) => (
                  <li key={art.id}>
                    <button
                      type="button"
                      onClick={() => onOpenArtifact(art.id)}
                      className="console-row justify-between py-2.5"
                    >
                      <span className="text-[13px] font-medium">{art.title}</span>
                      <Badge variant="outline" className="rounded-md text-[10px]">
                        {art.kind}
                      </Badge>
                    </button>
                  </li>
                ))
              )}
            </ul>
          </>
        ) : null}

        {section === 'sources' ? (
          <>
            <header className="space-y-1 border-b border-[var(--console-hairline)] pb-3">
              <h1 className="text-[20px] font-semibold tracking-[-0.02em]">Authorized sources</h1>
              <p className="text-[13px] text-[var(--console-muted)]">
                Local vault and hash-chained storage are always available. The policy-gated treg
                OSINT connector handles opt-in external people, company, WHOIS, and web lookups.
              </p>
            </header>
            <div className="console-panel console-panel-pad space-y-2 text-[13px] text-[var(--console-body)]">
              <p className="font-medium text-[var(--console-ink)]">Active local sources</p>
              <ul className="list-disc space-y-1 pl-5">
                <li>Content-addressed local Evidence Vault (read-only originals)</li>
                <li>SQLite WAL case database with SHA-256 hash-chained custody & audit tables</li>
                <li>Tantivy full-text index scoped by case authorization</li>
              </ul>
            </div>

            <div className="console-panel console-panel-pad space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[14px] font-semibold text-[var(--console-ink)]">
                    treg OSINT connector
                  </h2>
                  <p className="console-meta">
                    Case: {activeCase?.number ?? '—'} · Cap: $
                    {(systemStatus?.tregConfig.maxCostUsd ?? 0.05).toFixed(2)}/call · Results tagged
                    reported
                  </p>
                </div>
                <Badge
                  variant={systemStatus?.tregConfig.enabled ? 'secondary' : 'outline'}
                  className="rounded-md text-[10px]"
                >
                  {systemStatus?.tregConfig.enabled && systemStatus.tregConfig.hasToken
                    ? 'ready'
                    : 'disabled'}
                </Badge>
              </div>
              <form
                onSubmit={handleQuickTreg}
                className="grid gap-2.5 sm:grid-cols-[200px_1fr_auto]"
              >
                <select
                  aria-label="OSINT lookup operation"
                  value={tregOp}
                  onChange={(e) => setTregOp(e.target.value as TregOperation)}
                  className="console-field h-9 px-2 text-[12px]"
                >
                  {(
                    [
                      'companyAutocompleteFree',
                      'peopleSearch',
                      'emailVerify',
                      'identityResolve',
                      'companyEnrich',
                      'domainWhois',
                      'webSearch',
                    ] as TregOperation[]
                  ).map((op) => (
                    <option key={op} value={op}>
                      {TREG_OPERATION_META[op].label}
                    </option>
                  ))}
                </select>
                <Input
                  value={tregInputVal}
                  onChange={(e) => setTregInputVal(e.target.value)}
                  aria-label="OSINT lookup input"
                  placeholder={
                    tregOp === 'emailVerify' || tregOp === 'identityResolve'
                      ? 'person@example.com'
                      : tregOp === 'domainWhois'
                        ? 'example.com'
                        : 'stripe'
                  }
                  className="console-field h-9"
                />
                <Button type="submit" size="sm" disabled={tregRunning} className="console-action">
                  {tregRunning ? 'Running…' : 'Run OSINT'}
                </Button>
              </form>
              <p className="text-[12px] text-[var(--console-muted)]">
                Enable, opt in, and supply an in-memory token under Settings → External Research
                (treg OSINT). Restricted cases require explicit case authorization;
                biometricRestricted cases are always blocked.
              </p>
            </div>
          </>
        ) : null}

        {section === 'connections' ? (
          <>
            <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--console-hairline)] pb-3">
              <div className="space-y-1">
                <h1 className="text-[20px] font-semibold tracking-[-0.02em]">
                  Engines & connections
                </h1>
                <p className="text-[13px] text-[var(--console-muted)]">
                  Hardware-aware local OCR backends, FFmpeg/FFprobe availability, and live measured
                  benchmarks.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                className="console-action gap-1.5"
                disabled={benching}
                onClick={handleRunBenchmark}
              >
                <Gauge aria-hidden="true" className="size-3.5" />
                {benching ? 'Running…' : 'Run OCR benchmark'}
              </Button>
            </header>

            {systemStatus ? (
              <div className="space-y-4">
                <div className="console-metric-strip">
                  <div className="console-metric-cell">
                    <span className="console-meta">Runtime</span>
                    <span className="text-[13px] font-semibold">{systemStatus.runtime}</span>
                  </div>
                  <div className="console-metric-cell">
                    <span className="console-meta">OS / Threads</span>
                    <span className="text-[13px] font-semibold">
                      {systemStatus.os} · {systemStatus.cpuThreads} cores
                    </span>
                  </div>
                  <div className="console-metric-cell">
                    <span className="console-meta">FFprobe</span>
                    <span className="text-[13px] font-semibold">
                      {systemStatus.mediaTools.ffprobeAvailable ? 'Available' : 'Missing'}
                    </span>
                  </div>
                  <div className="console-metric-cell">
                    <span className="console-meta">FFmpeg</span>
                    <span className="text-[13px] font-semibold">
                      {systemStatus.mediaTools.ffmpegAvailable ? 'Available' : 'Missing'}
                    </span>
                  </div>
                </div>

                {benchResult ? (
                  <div className="console-panel console-panel-pad space-y-2">
                    <div className="flex items-center gap-2">
                      <Cpu aria-hidden="true" className="size-4 text-[var(--console-activity)]" />
                      <span className="text-[13px] font-semibold">
                        Measured OCR benchmark ({benchResult.engine})
                      </span>
                    </div>
                    <p className="console-meta">
                      {benchResult.pagesProcessed} pages · {benchResult.totalMs} ms total ·{' '}
                      {benchResult.avgMsPerPage.toFixed(2)} ms/page ·{' '}
                      {benchResult.pagesPerSecond.toFixed(2)} pages/sec · recall{' '}
                      {benchResult.tokenRecallPct.toFixed(1)}%
                    </p>
                  </div>
                ) : null}

                <section className="space-y-2">
                  <h2 className="text-[13px] font-semibold">OCR backends</h2>
                  <ul className="console-list">
                    {systemStatus.ocrEngines.map((eng) => (
                      <li key={eng.id} className="console-row flex-col items-stretch gap-1 py-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13px] font-medium">{eng.name}</span>
                          <Badge
                            variant={eng.available ? 'secondary' : 'outline'}
                            className="rounded-md text-[10px]"
                          >
                            {eng.available ? 'ready' : 'unavailable'}
                          </Badge>
                        </div>
                        <p className="console-meta">{eng.detail}</p>
                      </li>
                    ))}
                  </ul>
                </section>
              </div>
            ) : null}
          </>
        ) : null}

        {section === 'settings' ? (
          <>
            <header className="space-y-1 border-b border-[var(--console-hairline)] pb-3">
              <h1 className="text-[20px] font-semibold tracking-[-0.02em]">Settings & AI policy</h1>
              <p className="text-[13px] text-[var(--console-muted)]">
                Provider-independent routing. Restricted and biometricRestricted evidence is blocked
                from leaving this workstation.
              </p>
            </header>

            <form
              onSubmit={handleSaveProvider}
              className="console-panel console-panel-pad space-y-4"
            >
              <label className="block space-y-1 text-[12px]">
                <span className="font-medium text-[var(--console-ink)]">AI provider</span>
                <select
                  value={providerKind}
                  onChange={(e) => setProviderKind(e.target.value as AiProviderKind)}
                  className="console-field h-9 w-full px-2"
                >
                  <option value="deterministicLocal">
                    Deterministic Rust Engine (Local, offline)
                  </option>
                  <option value="ollama">Ollama (Localhost)</option>
                  <option value="openAiCompatible">OpenAI-compatible endpoint</option>
                  <option value="anthropic">Anthropic API</option>
                </select>
              </label>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1 text-[12px]">
                  <label
                    htmlFor="provider-base-url"
                    className="block font-medium text-[var(--console-ink)]"
                  >
                    Base URL
                  </label>
                  <Input
                    id="provider-base-url"
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    className="console-field h-9"
                  />
                </div>
                <div className="space-y-1 text-[12px]">
                  <label
                    htmlFor="provider-model"
                    className="block font-medium text-[var(--console-ink)]"
                  >
                    Model
                  </label>
                  <Input
                    id="provider-model"
                    value={modelName}
                    onChange={(e) => setModelName(e.target.value)}
                    className="console-field h-9"
                  />
                </div>
              </div>

              <div className="space-y-1 text-[12px]">
                <label
                  htmlFor="provider-api-key"
                  className="block font-medium text-[var(--console-ink)]"
                >
                  API key (kept in memory only — never logged)
                </label>
                <Input
                  id="provider-api-key"
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={
                    systemStatus?.providerConfig.hasApiKey ? 'Configured in session' : 'Optional'
                  }
                  className="console-field h-9"
                />
              </div>

              <label className="flex items-start gap-2.5 text-[12px] text-[var(--console-body)]">
                <input
                  type="checkbox"
                  checked={allowExternal}
                  onChange={(e) => setAllowExternal(e.target.checked)}
                  className="mt-0.5 accent-[var(--console-offence)]"
                />
                <span>
                  Allow external AI providers for public/internal/confidential excerpts only
                  (Restricted & BiometricRestricted stay strictly local).
                </span>
              </label>

              <Button type="submit" size="sm" className="console-action">
                Save provider settings
              </Button>
            </form>

            <form onSubmit={handleSaveTreg} className="console-panel console-panel-pad space-y-4">
              <div className="space-y-1">
                <h2 className="text-[14px] font-semibold text-[var(--console-ink)]">
                  External research (treg OSINT)
                </h2>
                <p className="text-[12px] text-[var(--console-muted)]">
                  Tokens stay in memory only (or read from the TREG_TOKEN environment variable) and
                  are never written to SQLite.
                </p>
              </div>

              <label className="flex items-start gap-2.5 text-[12px] text-[var(--console-body)]">
                <input
                  type="checkbox"
                  checked={tregEnabled}
                  onChange={(e) => setTregEnabled(e.target.checked)}
                  className="mt-0.5 accent-[var(--console-offence)]"
                />
                <span>Enable treg OSINT connector</span>
              </label>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1 text-[12px]">
                  <label
                    htmlFor="treg-base-url"
                    className="block font-medium text-[var(--console-ink)]"
                  >
                    treg base URL
                  </label>
                  <Input
                    id="treg-base-url"
                    value={tregBaseUrl}
                    onChange={(e) => setTregBaseUrl(e.target.value)}
                    className="console-field h-9"
                  />
                </div>
                <div className="space-y-1 text-[12px]">
                  <label
                    htmlFor="treg-max-cost"
                    className="block font-medium text-[var(--console-ink)]"
                  >
                    Max cost per call (USD)
                  </label>
                  <Input
                    id="treg-max-cost"
                    type="number"
                    min="0"
                    max="1"
                    step="0.01"
                    value={tregMaxCost}
                    onChange={(e) => setTregMaxCost(e.target.value)}
                    className="console-field h-9"
                  />
                </div>
              </div>

              <div className="space-y-1 text-[12px]">
                <label htmlFor="treg-token" className="block font-medium text-[var(--console-ink)]">
                  treg token (kept in memory only — never persisted)
                </label>
                <Input
                  id="treg-token"
                  type="password"
                  value={tregToken}
                  onChange={(e) => setTregToken(e.target.value)}
                  placeholder={
                    systemStatus?.tregConfig.hasToken ? 'Configured in session' : 'Optional'
                  }
                  className="console-field h-9"
                />
              </div>

              <label className="flex items-start gap-2.5 text-[12px] text-[var(--console-body)]">
                <input
                  type="checkbox"
                  checked={tregAllowExternal}
                  onChange={(e) => setTregAllowExternal(e.target.checked)}
                  className="mt-0.5 accent-[var(--console-offence)]"
                />
                <span>
                  Allow external OSINT queries for non-restricted cases (Restricted requires
                  explicit case authorization; BiometricRestricted is always blocked).
                </span>
              </label>

              <Button type="submit" size="sm" className="console-action">
                Save treg policy
              </Button>
            </form>
          </>
        ) : null}
      </div>
    </ScrollArea>
  );
}
