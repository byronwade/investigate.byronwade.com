import { Channel, invoke } from '@tauri-apps/api/core';
import { open as openNativeDialog } from '@tauri-apps/plugin-dialog';

import { evaluateCognitiveForcingGate } from '#/lib/shared/accuracy/conformal-calibration';
import {
  clusterCorrelationSafe,
  type EntityMention,
  scoreEntityPair,
} from '#/lib/shared/accuracy/entity-linkage';
import {
  calibrateTimestamp,
  evaluateAchMatrix,
  evaluateIntervalAlibi,
} from '#/lib/shared/accuracy/temporal-algebra';
import type {
  AchEvidenceItemDto,
  AchMatrixResultDto,
  AiProviderConfigDto,
  AiProviderKind,
  AlibiEvaluationDto,
  ArtifactAnnotationDto,
  ArtifactKind,
  AuditRecordDto,
  CaseRecordDto,
  ChatMessageDto,
  ConversationRecordDto,
  CustodyEventDto,
  DerivedArtifactDto,
  EnhancementRecipeDto,
  EntityMentionDto,
  EntityResolutionReportDto,
  EvidenceDetailResponseDto,
  EvidenceItemDto,
  FindingRecordDto,
  HarnessRunResponseDto,
  HumanReviewInputDto,
  ImageInspectionDto,
  IntegrityReportDto,
  NormRect,
  OcrBenchmarkResultDto,
  OcrDocumentResultDto,
  ProgressEventDto,
  SearchResponseDto,
  SensitivityLevel,
  SubjectRecordDto,
  SystemStatusDto,
  TregConnectorConfigDto,
  TregResearchRunResultDto,
  UncertainTimestampDto,
  WorkspaceArtifactDto,
} from '#/lib/shared/harness-types';
import { type TregResearchRequest, tregResearchRequestSchema } from '#/lib/shared/treg-research';

function toAccuracyMention(dto: EntityMentionDto): EntityMention {
  const mention: EntityMention = {
    mentionId: dto.mentionId,
    name: dto.name,
  };
  if (dto.dob !== undefined && dto.dob !== null) mention.dob = dto.dob;
  if (dto.city !== undefined && dto.city !== null) mention.city = dto.city;
  if (dto.verifiedIdentifier !== undefined && dto.verifiedIdentifier !== null) {
    mention.verifiedIdentifier = dto.verifiedIdentifier;
  }
  if (dto.identifierKind !== undefined && dto.identifierKind !== null) {
    mention.identifierKind = dto.identifierKind;
  }
  if (dto.locationWindow !== undefined && dto.locationWindow !== null) {
    mention.locationWindow = dto.locationWindow;
  }
  return mention;
}

/** Detect whether the UI is hosted inside the native Tauri v2 desktop runtime. */
export function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean((window as unknown as Record<string, unknown>).__TAURI_INTERNALS__)
  );
}

// ---------- Browser Preview State (honest synthetic demo when outside Tauri) ----------

const NOW_ISO = '2026-12-27T12:00:00.000Z';

const previewState: {
  cases: CaseRecordDto[];
  subjects: SubjectRecordDto[];
  evidence: EvidenceItemDto[];
  conversations: ConversationRecordDto[];
  messages: ChatMessageDto[];
  artifacts: WorkspaceArtifactDto[];
  annotations: ArtifactAnnotationDto[];
  custody: CustodyEventDto[];
  audit: AuditRecordDto[];
  findings: FindingRecordDto[];
  providerConfig: AiProviderConfigDto;
  tregConfig: TregConnectorConfigDto;
} = {
  cases: [
    {
      id: 'case-northridge-demo',
      number: 'NR-2026-0419',
      title: '[SYNTHETIC DEMO] Northridge Harbor — Missing Vessel & Cargo Review',
      description:
        'Synthetic demonstration case shown in Browser Preview mode. Run the Tauri desktop app for native BLAKE3/SHA-256 vault storage, Windows OCR, Tantivy FTS, and FFprobe media analysis.',
      caseType: 'Missing Person / Marine Incident (Synthetic)',
      status: 'open',
      sensitivity: 'confidential',
      authorizationScope: 'Browser preview synthetic dataset',
      isSyntheticDemo: true,
      leadInvestigator: 'Local Investigator',
      createdAt: NOW_ISO,
      updatedAt: NOW_ISO,
    },
  ],
  subjects: [
    {
      id: 'subj-demo-1',
      caseId: 'case-northridge-demo',
      displayName: 'Elena Morales (Synthetic)',
      roleLabel: 'Witness — Dock Supervisor',
      notes: 'Provided synthetic harbor gate log statement at 06:15 UTC.',
      verificationStatus: 'reported',
      createdAt: NOW_ISO,
    },
    {
      id: 'subj-demo-2',
      caseId: 'case-northridge-demo',
      displayName: 'Harbor Freight LLC (Synthetic)',
      roleLabel: 'Organization of Interest',
      notes: 'Listed on fictional manifest MF-4410.',
      verificationStatus: 'reported',
      createdAt: NOW_ISO,
    },
  ],
  evidence: [
    {
      id: 'ev-demo-photo-1',
      caseId: 'case-northridge-demo',
      originalFilename: 'pier4_gate_manifest_synthetic.png',
      mimeType: 'image/png',
      byteSize: 48240,
      blake3Hex: 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90',
      sha256Hex: '9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a39281706f5e4d3c2b1a0',
      vaultRelPath: 'originals/a1/preview-synthetic',
      mediaKind: 'image',
      sensitivity: 'confidential',
      custodyState: 'sealed',
      collectedAt: NOW_ISO,
      collectedBy: 'Local Investigator',
      sourceAttribution: 'Synthetic preview fixture',
      metadataJson: {
        inspection: {
          width: 1280,
          height: 720,
          aspectRatio: 1.78,
          meanLuminance: 142.3,
          contrastStdDev: 48.6,
          overexposedRatio: 0.01,
          underexposedRatio: 0.02,
          sharpnessLaplacianVar: 312.4,
          blurAssessment: 'sharp',
          dhashHex: '0123456789abcdef',
          hasGpsMetadata: false,
          exif: [
            { tag: 'Model', value: 'Synthetic Test Fixture' },
            { tag: 'DateTimeOriginal', value: '2026-12-27 06:15:00' },
          ],
        },
      },
      perceptualHash: '0123456789abcdef',
      ocrStatus: 'completed',
      isSyntheticDemo: true,
      createdAt: NOW_ISO,
    },
  ],
  conversations: [
    {
      id: 'convo-demo-1',
      caseId: 'case-northridge-demo',
      title: 'Initial evidence triage',
      createdAt: NOW_ISO,
      updatedAt: NOW_ISO,
    },
  ],
  messages: [
    {
      id: 'msg-demo-1',
      conversationId: 'convo-demo-1',
      role: 'assistant',
      content:
        'Browser Preview mode is active using synthetic Northridge demo fixtures. Launch the native Tauri desktop binary (`pnpm tauri:dev` or `investigate-desktop.exe`) to run real BLAKE3/SHA-256 immutable vault storage, Windows.Media.Ocr, Tantivy full-text indexing, and FFprobe media forensics.',
      steps: [],
      citations: ['ev-demo-photo-1'],
      epistemicStatus: 'reported',
      createdAt: NOW_ISO,
    },
  ],
  artifacts: [
    {
      id: 'ocr-ev-demo-photo-1',
      caseId: 'case-northridge-demo',
      kind: 'ocrInspector',
      title: 'OCR · pier4_gate_manifest_synthetic.png',
      evidenceId: 'ev-demo-photo-1',
      payloadJson: {
        ocr: {
          evidenceId: 'ev-demo-photo-1',
          caseId: 'case-northridge-demo',
          engine: 'preview-synthetic-fixture',
          totalDurationMs: 0,
          pageCount: 1,
          wordCount: 7,
          completedAt: NOW_ISO,
          pages: [
            {
              pageNumber: 1,
              width: 1280,
              height: 720,
              engine: 'preview-synthetic-fixture',
              extractionMethod: 'synthetic_demo',
              durationMs: 0,
              textAngleDeg: 0,
              fullText: 'CASE 2026-0419 PIER 4 MANIFEST MF-4410',
              lines: [
                {
                  text: 'CASE 2026-0419 PIER 4 MANIFEST MF-4410',
                  words: [
                    {
                      text: 'CASE',
                      bounds: { x: 0.08, y: 0.14, w: 0.12, h: 0.08 },
                      confidence: null,
                    },
                    {
                      text: '2026-0419',
                      bounds: { x: 0.22, y: 0.14, w: 0.2, h: 0.08 },
                      confidence: null,
                    },
                    {
                      text: 'PIER',
                      bounds: { x: 0.45, y: 0.14, w: 0.1, h: 0.08 },
                      confidence: null,
                    },
                    {
                      text: '4',
                      bounds: { x: 0.57, y: 0.14, w: 0.04, h: 0.08 },
                      confidence: null,
                    },
                    {
                      text: 'MANIFEST',
                      bounds: { x: 0.08, y: 0.28, w: 0.2, h: 0.08 },
                      confidence: null,
                    },
                    {
                      text: 'MF-4410',
                      bounds: { x: 0.3, y: 0.28, w: 0.18, h: 0.08 },
                      confidence: null,
                    },
                  ],
                },
              ],
            },
          ],
        },
      },
      createdAt: NOW_ISO,
      updatedAt: NOW_ISO,
    },
  ],
  annotations: [],
  custody: [
    {
      seq: 1,
      id: 'cust-demo-1',
      caseId: 'case-northridge-demo',
      evidenceId: 'ev-demo-photo-1',
      action: 'synthetic_fixture_loaded',
      actor: 'system',
      notes: 'Synthetic browser preview fixture — not real sealed media',
      prevEventHash: '0'.repeat(64),
      eventHash: 'f'.repeat(64),
      timestamp: NOW_ISO,
    },
  ],
  audit: [
    {
      seq: 1,
      id: 'audit-demo-1',
      caseId: 'case-northridge-demo',
      actor: 'system',
      action: 'init_preview_mode',
      resource: 'case-northridge-demo',
      outcome: 'ok',
      detailsJson: { synthetic: true },
      prevHash: '0'.repeat(64),
      recordHash: 'e'.repeat(64),
      timestamp: NOW_ISO,
    },
  ],
  findings: [],
  providerConfig: {
    providerKind: 'deterministicLocal',
    baseUrl: 'http://127.0.0.1:11434',
    model: 'deterministic-rust-v1',
    allowExternalForNonRestricted: false,
    hasApiKey: false,
  },
  tregConfig: {
    enabled: false,
    baseUrl: 'https://treg.to',
    maxCostUsd: 0.05,
    allowExternalForNonRestricted: false,
    hasToken: false,
  },
};

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

// ---------- Typed IPC + Preview Client ----------

export const desktopBridge = {
  async getSystemStatus(): Promise<SystemStatusDto> {
    if (isTauriRuntime()) {
      return invoke<SystemStatusDto>('get_system_status');
    }
    return {
      runtime: 'browser-preview',
      os: 'web',
      cpuThreads: typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 1 : 1,
      dataDir: 'in-memory (browser preview)',
      vaultRoot: 'unavailable in browser preview',
      ocrEngines: [
        {
          id: 'windows-media-ocr',
          name: 'Windows Native OCR (WinRT Media.Ocr + Data.Pdf)',
          available: false,
          supportsPdf: true,
          hardwareAccelerated: true,
          detail: 'Available only inside the native Tauri Windows desktop binary.',
        },
        {
          id: 'ocrs-neural',
          name: 'Pure-Rust ocrs Neural Engine (RTen/ONNX)',
          available: false,
          supportsPdf: false,
          hardwareAccelerated: false,
          detail: 'Available inside the native Tauri desktop binary once local models are placed.',
        },
      ],
      mediaTools: {
        ffprobeAvailable: false,
        ffmpegAvailable: false,
        ffprobeVersion: null,
        ffmpegVersion: null,
      },
      providerConfig: previewState.providerConfig,
      tregConfig: previewState.tregConfig,
    };
  },

  async runOcrBenchmark(pageCount = 6): Promise<OcrBenchmarkResultDto> {
    if (isTauriRuntime()) {
      return invoke<OcrBenchmarkResultDto>('run_ocr_benchmark', { pageCount });
    }
    throw new Error(
      'Native OCR benchmarks run only in the Tauri desktop app (cannot run WinRT OCR inside a browser).',
    );
  },

  async updateProviderConfig(input: {
    providerKind: AiProviderKind;
    baseUrl: string;
    model: string;
    allowExternalForNonRestricted: boolean;
    apiKey?: string;
  }): Promise<AiProviderConfigDto> {
    if (isTauriRuntime()) {
      return invoke<AiProviderConfigDto>('update_provider_config', { input });
    }
    previewState.providerConfig = {
      providerKind: input.providerKind,
      baseUrl: input.baseUrl,
      model: input.model,
      allowExternalForNonRestricted: input.allowExternalForNonRestricted,
      hasApiKey: Boolean(input.apiKey?.trim()) || previewState.providerConfig.hasApiKey,
    };
    return previewState.providerConfig;
  },

  async updateTregConfig(input: {
    enabled: boolean;
    baseUrl: string;
    maxCostUsd: number;
    allowExternalForNonRestricted: boolean;
    token?: string;
  }): Promise<TregConnectorConfigDto> {
    if (isTauriRuntime()) {
      return invoke<TregConnectorConfigDto>('update_treg_config', { input });
    }
    previewState.tregConfig = {
      enabled: input.enabled,
      baseUrl: input.baseUrl.trim() || 'https://treg.to',
      maxCostUsd: Math.min(1, Math.max(0, input.maxCostUsd)),
      allowExternalForNonRestricted: input.allowExternalForNonRestricted,
      hasToken: Boolean(input.token?.trim()) || previewState.tregConfig.hasToken,
    };
    return previewState.tregConfig;
  },

  async runTregResearch(
    caseId: string,
    input: TregResearchRequest,
  ): Promise<TregResearchRunResultDto> {
    const validated = tregResearchRequestSchema.parse(input);
    if (isTauriRuntime()) {
      return invoke<TregResearchRunResultDto>('run_treg_research', {
        caseId,
        input: {
          operation: validated.operation,
          routeVariant: validated.routeVariant,
          subjectId: validated.subjectId ?? null,
          query: validated.query ?? null,
          fullName: validated.fullName ?? null,
          email: validated.email ?? null,
          linkedinUrl: validated.linkedinUrl ?? null,
          domain: validated.domain ?? null,
          companyDomain: validated.companyDomain ?? null,
          title: validated.title ?? null,
          location: validated.location ?? null,
          limit: validated.limit ?? null,
          maxCostUsd: validated.maxCostUsd ?? null,
        },
      });
    }

    const activeCase = previewState.cases.find((c) => c.id === caseId);
    const now = new Date().toISOString();
    const caseHasBiometric = previewState.evidence.some(
      (e) => e.caseId === caseId && e.sensitivity === 'biometricRestricted',
    );
    if (activeCase?.sensitivity === 'biometricRestricted' || caseHasBiometric) {
      throw new Error('biometricRestricted cases or evidence block external OSINT connectors');
    }
    if (!previewState.tregConfig.enabled || !previewState.tregConfig.hasToken) {
      throw new Error(
        'Enable the treg OSINT connector and provide an in-memory token in Settings first.',
      );
    }
    if (!previewState.tregConfig.allowExternalForNonRestricted) {
      throw new Error('External OSINT queries require explicit opt-in in Settings.');
    }
    if (activeCase?.sensitivity === 'restricted') {
      throw new Error(
        `Restricted case '${caseId}' lacks explicit external transfer authorization.`,
      );
    }

    const label =
      validated.fullName ??
      validated.query ??
      validated.email ??
      validated.domain ??
      validated.operation;
    const outcome = {
      ok: true,
      status: 'ok' as const,
      operation: validated.operation,
      endpointId: `preview.${validated.operation}`,
      servedBy: 'browser-preview-synthetic',
      callId: `preview-${makeId('call')}`,
      costMicro: 0,
      resultState: null,
      optedOutRows: 0,
      verificationVerdict: validated.operation === 'emailVerify' ? 'unknown' : null,
      domainMatch: null,
      epistemicStatus: 'reported' as const,
      requiresHumanReview: true as const,
      message: `Browser Preview synthetic OSINT result for "${label}". Launch the native Tauri desktop app for live Rust treg queries.`,
      records: [
        {
          id: makeId('treg-rec'),
          title: `${label} (Synthetic Preview)`,
          subtitle: 'Browser Preview · not a live upstream record',
          summary:
            'Run this lookup in the native Tauri desktop app or via the web /console server routes to query live treg providers.',
          url: null,
          email: validated.email ?? null,
          emailVerdict: validated.operation === 'emailVerify' ? 'unknown' : null,
          domain: validated.domain ?? validated.companyDomain ?? null,
          sourceLabel: 'browser-preview-synthetic',
        },
      ],
      rawPreview: JSON.stringify(
        { syntheticPreview: true, operation: validated.operation },
        null,
        2,
      ),
      fetchedAt: now,
    };
    const artifact: WorkspaceArtifactDto = {
      id: `treg-${caseId}-${makeId('art')}`,
      caseId,
      kind: 'externalResearch',
      title: `OSINT · ${validated.operation}`,
      evidenceId: null,
      payloadJson: outcome as unknown as Record<string, unknown>,
      createdAt: now,
      updatedAt: now,
    };
    previewState.artifacts = [artifact, ...previewState.artifacts];
    previewState.audit = [
      {
        seq: previewState.audit.length + 1,
        id: makeId('audit'),
        caseId,
        actor: 'Local Investigator',
        action: 'treg_external_research',
        resource: outcome.callId,
        outcome: 'ok',
        detailsJson: { syntheticPreview: true, operation: validated.operation },
        prevHash: '0'.repeat(64),
        recordHash: 'd'.repeat(64),
        timestamp: now,
      },
      ...previewState.audit,
    ];
    return { outcome, artifact };
  },

  async listCases(): Promise<CaseRecordDto[]> {
    if (isTauriRuntime()) {
      return invoke<CaseRecordDto[]>('list_cases');
    }
    return [...previewState.cases];
  },

  async createCase(input: {
    number: string;
    title: string;
    description: string;
    caseType: string;
    sensitivity: SensitivityLevel;
    authorizationScope: string;
  }): Promise<CaseRecordDto> {
    if (isTauriRuntime()) {
      return invoke<CaseRecordDto>('create_case', { input });
    }
    const now = new Date().toISOString();
    const record: CaseRecordDto = {
      id: makeId('case'),
      number: input.number || 'INV-PREVIEW',
      title: input.title,
      description: input.description,
      caseType: input.caseType || 'General Investigation',
      status: 'open',
      sensitivity: input.sensitivity,
      authorizationScope: input.authorizationScope || 'Browser preview scope',
      isSyntheticDemo: true,
      leadInvestigator: 'Local Investigator',
      createdAt: now,
      updatedAt: now,
    };
    previewState.cases = [record, ...previewState.cases];
    return record;
  },

  async listSubjects(caseId: string): Promise<SubjectRecordDto[]> {
    if (isTauriRuntime()) {
      return invoke<SubjectRecordDto[]>('list_subjects', { caseId });
    }
    return previewState.subjects.filter((s) => s.caseId === caseId);
  },

  async createSubject(input: {
    caseId: string;
    displayName: string;
    roleLabel: string;
    notes: string;
  }): Promise<SubjectRecordDto> {
    if (isTauriRuntime()) {
      return invoke<SubjectRecordDto>('create_subject', { input });
    }
    const subj: SubjectRecordDto = {
      id: makeId('subj'),
      caseId: input.caseId,
      displayName: input.displayName,
      roleLabel: input.roleLabel,
      notes: input.notes,
      verificationStatus: 'reported',
      createdAt: new Date().toISOString(),
    };
    previewState.subjects = [subj, ...previewState.subjects];
    return subj;
  },

  async listEvidence(caseId: string): Promise<EvidenceItemDto[]> {
    if (isTauriRuntime()) {
      return invoke<EvidenceItemDto[]>('list_evidence', { caseId });
    }
    return previewState.evidence.filter((e) => e.caseId === caseId);
  },

  async pickEvidenceFiles(): Promise<string[]> {
    if (!isTauriRuntime()) {
      return [];
    }
    const selected = await openNativeDialog({
      multiple: true,
      title: 'Import Authorized Evidence into Immutable Vault',
    });
    if (!selected) return [];
    return Array.isArray(selected) ? selected : [selected];
  },

  async ingestEvidenceFiles(
    caseId: string,
    paths: string[],
    onProgress: (ev: ProgressEventDto) => void,
    sensitivity?: SensitivityLevel,
    sourceAttribution?: string,
  ): Promise<EvidenceItemDto[]> {
    if (isTauriRuntime()) {
      const ch = new Channel<ProgressEventDto>();
      ch.onmessage = onProgress;
      return invoke<EvidenceItemDto[]>('ingest_evidence_files', {
        caseId,
        paths,
        sensitivity: sensitivity ?? 'confidential',
        sourceAttribution: sourceAttribution ?? 'local-file-import',
        onProgress: ch,
      });
    }
    throw new Error('File vault ingestion requires the native Tauri desktop runtime.');
  },

  async runBatchOcr(
    caseId: string,
    evidenceIds: string[],
    onProgress: (ev: ProgressEventDto) => void,
    jobId?: string,
  ): Promise<OcrDocumentResultDto[]> {
    if (isTauriRuntime()) {
      const ch = new Channel<ProgressEventDto>();
      ch.onmessage = onProgress;
      return invoke<OcrDocumentResultDto[]>('run_batch_ocr', {
        caseId,
        evidenceIds,
        jobId: jobId ?? null,
        onProgress: ch,
      });
    }
    throw new Error('Batch native OCR requires the Tauri desktop runtime.');
  },

  async cancelJob(jobId: string): Promise<boolean> {
    if (isTauriRuntime()) {
      return invoke<boolean>('cancel_job', { jobId });
    }
    return false;
  },

  async getEvidenceDetail(evidenceId: string): Promise<EvidenceDetailResponseDto> {
    if (isTauriRuntime()) {
      return invoke<EvidenceDetailResponseDto>('get_evidence_detail', { evidenceId });
    }
    const item = previewState.evidence.find((e) => e.id === evidenceId) ?? previewState.evidence[0];
    if (!item) {
      throw new Error(`Evidence ${evidenceId} not found`);
    }
    return {
      item,
      ocrResult: null,
      derivedArtifacts: [],
      custodyEvents: previewState.custody.filter((c) => c.evidenceId === item.id),
    };
  },

  async getEvidencePreviewDataUrl(evidenceId: string, derivedId?: string): Promise<string | null> {
    if (isTauriRuntime()) {
      return invoke<string>('get_evidence_preview_data_url', {
        evidenceId,
        derivedId: derivedId ?? null,
      });
    }
    return null;
  },

  async inspectImageEvidence(evidenceId: string): Promise<ImageInspectionDto> {
    if (isTauriRuntime()) {
      return invoke<ImageInspectionDto>('inspect_image_evidence', { evidenceId });
    }
    const item = previewState.evidence.find((e) => e.id === evidenceId);
    const insp = item?.metadataJson.inspection as ImageInspectionDto | undefined;
    if (insp) return insp;
    throw new Error('Image inspection requires the native Tauri desktop runtime.');
  },

  async applyImageEnhancement(
    evidenceId: string,
    label: string,
    recipe: EnhancementRecipeDto,
  ): Promise<DerivedArtifactDto> {
    if (isTauriRuntime()) {
      return invoke<DerivedArtifactDto>('apply_image_enhancement', { evidenceId, label, recipe });
    }
    const now = new Date().toISOString();
    return {
      id: makeId('derived'),
      caseId: 'case-northridge-demo',
      sourceEvidenceId: evidenceId,
      kind: recipe.redactions.length > 0 ? 'redacted_image' : 'enhanced_image',
      label,
      vaultRelPath: 'derived/preview-non-destructive.png',
      blake3Hex: 'b'.repeat(64),
      sha256Hex: 'c'.repeat(64),
      recipeJson: recipe as unknown as Record<string, unknown>,
      toolName: 'browser-preview-recipe',
      toolVersion: '0.1.0',
      createdBy: 'Local Investigator',
      createdAt: now,
    };
  },

  async verifyCaseIntegrity(caseId: string): Promise<IntegrityReportDto> {
    if (isTauriRuntime()) {
      return invoke<IntegrityReportDto>('verify_case_integrity', { caseId });
    }
    const items = previewState.evidence.filter((e) => e.caseId === caseId);
    return {
      caseId,
      checkedAt: new Date().toISOString(),
      totalFiles: items.length,
      verifiedFiles: items.length,
      checks: items.map((e) => ({
        evidenceId: e.id,
        originalFilename: e.originalFilename,
        ok: true,
        expectedBlake3: e.blake3Hex,
        actualBlake3: e.blake3Hex,
        expectedSha256: e.sha256Hex,
        actualSha256: e.sha256Hex,
        detail: 'Browser preview synthetic match — use Tauri desktop for real disk hashing',
      })),
      chainVerification: {
        valid: true,
        eventCount: previewState.custody.length,
        brokenAtSeq: null,
        detail: `Preview chain (${previewState.custody.length} synthetic event)`,
      },
    };
  },

  async exportCustodyManifest(caseId: string): Promise<Record<string, unknown>> {
    if (isTauriRuntime()) {
      return invoke<Record<string, unknown>>('export_custody_manifest', { caseId });
    }
    return {
      caseId,
      syntheticPreview: true,
      exportedAt: new Date().toISOString(),
      evidence: previewState.evidence.filter((e) => e.caseId === caseId),
      custodyEvents: previewState.custody.filter((c) => c.caseId === caseId),
      findings: previewState.findings.filter((f) => f.caseId === caseId),
    };
  },

  async exportCaseUcoJsonLd(caseId: string): Promise<Record<string, unknown>> {
    if (isTauriRuntime()) {
      return invoke<Record<string, unknown>>('export_case_uco_jsonld', { caseId });
    }
    const caseObj = previewState.cases.find((c) => c.id === caseId);
    const items = previewState.evidence.filter((e) => e.caseId === caseId);
    const events = previewState.custody.filter((c) => c.caseId === caseId);
    const findings = previewState.findings.filter((f) => f.caseId === caseId);
    return {
      syntheticPreview: true,
      '@context': {
        'case-investigation': 'https://ontology.caseontology.org/case/investigation/',
        'uco-core': 'https://ontology.unifiedcyberontology.org/uco/core/',
        'uco-observable': 'https://ontology.unifiedcyberontology.org/uco/observable/',
        'uco-action': 'https://ontology.unifiedcyberontology.org/uco/action/',
        'uco-types': 'https://ontology.unifiedcyberontology.org/uco/types/',
        xsd: 'http://www.w3.org/2001/XMLSchema#',
      },
      '@graph': [
        {
          '@id': `urn:investigate:case:${caseId}`,
          '@type': 'case-investigation:Investigation',
          'uco-core:name': caseObj?.title ?? caseId,
          'case-investigation:exportedAt': new Date().toISOString(),
          'case-investigation:fre902Certification': {
            ruleBasis: 'FRE 902(13)/(14)',
            isSyntheticDemo: true,
          },
        },
        ...items.map((ev) => ({
          '@id': `urn:investigate:evidence:${ev.id}`,
          '@type': 'uco-observable:File',
          'uco-core:name': ev.originalFilename,
        })),
        ...events.map((ev) => ({
          '@id': `urn:investigate:custody:${ev.id}`,
          '@type': 'case-investigation:InvestigativeAction',
          'uco-core:name': ev.action,
        })),
        ...findings.map((f) => ({
          '@id': `urn:investigate:finding:${f.id}`,
          '@type': 'uco-core:Annotation',
          'uco-core:description': f.summary,
          'case-investigation:epistemicStatus': f.epistemicStatus,
        })),
      ],
    };
  },

  async recordHumanReview(input: HumanReviewInputDto): Promise<FindingRecordDto> {
    if (isTauriRuntime()) {
      return invoke<FindingRecordDto>('record_human_review', { input });
    }
    const gate = evaluateCognitiveForcingGate({
      requiredSpanIds: input.requiredEvidenceIds,
      viewedSpanIds: input.viewedEvidenceIds,
      writtenRationale: input.rationale,
      aiSynthesisRevealed: true,
    });
    if (!gate.canSubmitDecision) {
      throw new Error(
        'Human review requires viewing all cited evidence and entering at least 24 characters.',
      );
    }
    const now = new Date().toISOString();
    const deterministicId = `review-${input.caseId}-${input.messageId}`;
    const finding: FindingRecordDto = {
      id: deterministicId,
      caseId: input.caseId,
      summary: input.rationale.trim(),
      epistemicStatus: input.epistemicStatus,
      evidenceIds: [...input.requiredEvidenceIds],
      methodology: 'cognitive-forcing-human-review',
      createdBy: 'Local Investigator',
      requiresHumanReview: false,
      createdAt: now,
    };
    const existingIdx = previewState.findings.findIndex((f) => f.id === deterministicId);
    if (existingIdx >= 0) {
      const next = [...previewState.findings];
      next[existingIdx] = finding;
      previewState.findings = next;
    } else {
      previewState.findings = [finding, ...previewState.findings];
    }
    previewState.audit = [
      {
        seq: previewState.audit.length + 1,
        id: makeId('audit'),
        caseId: input.caseId,
        actor: 'Local Investigator',
        action: 'record_human_review',
        resource: input.messageId,
        outcome: 'ok',
        detailsJson: {
          findingId: finding.id,
          evidenceIds: finding.evidenceIds,
          epistemicStatus: finding.epistemicStatus,
        },
        prevHash: previewState.audit[0]?.recordHash ?? '0'.repeat(64),
        recordHash: 'a'.repeat(64),
        timestamp: now,
      },
      ...previewState.audit,
    ];
    return finding;
  },

  async listCaseFindings(caseId: string): Promise<FindingRecordDto[]> {
    if (isTauriRuntime()) {
      return invoke<FindingRecordDto[]>('list_case_findings', { caseId });
    }
    return previewState.findings.filter((f) => f.caseId === caseId);
  },

  async evaluateTemporalAlibi(
    caseId: string,
    eventA: UncertainTimestampDto,
    eventB: UncertainTimestampDto,
    requiredTravelMs: number,
  ): Promise<AlibiEvaluationDto> {
    if (isTauriRuntime()) {
      return invoke<AlibiEvaluationDto>('evaluate_temporal_alibi_cmd', {
        caseId,
        eventA,
        eventB,
        requiredTravelMs,
      });
    }
    const intervalA = calibrateTimestamp(eventA);
    const intervalB = calibrateTimestamp(eventB);
    return evaluateIntervalAlibi(intervalA, intervalB, requiredTravelMs);
  },

  async evaluateAchMatrix(
    caseId: string,
    hypotheses: string[],
    evidenceItems: AchEvidenceItemDto[],
  ): Promise<AchMatrixResultDto> {
    if (isTauriRuntime()) {
      return invoke<AchMatrixResultDto>('evaluate_ach_matrix_cmd', {
        caseId,
        hypotheses,
        evidenceItems,
      });
    }
    return evaluateAchMatrix({ hypotheses, evidenceItems });
  },

  async resolveEntityMentions(
    caseId: string,
    mentions: EntityMentionDto[],
    minLog2Weight?: number,
  ): Promise<EntityResolutionReportDto> {
    if (isTauriRuntime()) {
      return invoke<EntityResolutionReportDto>('resolve_entity_mentions_cmd', {
        caseId,
        mentions,
        minLog2Weight: minLog2Weight ?? null,
      });
    }
    const accuracyMentions = mentions.map(toAccuracyMention);
    const links = [];
    for (let i = 0; i < accuracyMentions.length; i += 1) {
      for (let j = i + 1; j < accuracyMentions.length; j += 1) {
        const a = accuracyMentions[i];
        const b = accuracyMentions[j];
        if (a && b) {
          links.push(scoreEntityPair(a, b));
        }
      }
    }
    const clusters = clusterCorrelationSafe(accuracyMentions, links, minLog2Weight ?? 4.0);
    return { links, clusters };
  },

  async listAuditRecords(caseId?: string, limit = 100): Promise<AuditRecordDto[]> {
    if (isTauriRuntime()) {
      return invoke<AuditRecordDto[]>('list_audit_records', {
        caseId: caseId ?? null,
        limit,
      });
    }
    return previewState.audit.filter((a) => !caseId || a.caseId === caseId).slice(0, limit);
  },

  async listCustodyEvents(caseId: string, evidenceId?: string): Promise<CustodyEventDto[]> {
    if (isTauriRuntime()) {
      return invoke<CustodyEventDto[]>('list_custody_events', {
        caseId,
        evidenceId: evidenceId ?? null,
      });
    }
    return previewState.custody.filter(
      (c) => c.caseId === caseId && (!evidenceId || c.evidenceId === evidenceId),
    );
  },

  async searchCaseIndex(
    caseId: string | null,
    query: string,
    limit = 25,
  ): Promise<SearchResponseDto> {
    if (isTauriRuntime()) {
      return invoke<SearchResponseDto>('search_case_index', { caseId, query, limit });
    }
    const q = query.trim().toLowerCase();
    const hits =
      q.length === 0
        ? []
        : previewState.evidence
            .filter(
              (e) =>
                (!caseId || e.caseId === caseId) &&
                (e.originalFilename.toLowerCase().includes(q) ||
                  'case 2026-0419 pier 4 manifest mf-4410'.includes(q)),
            )
            .map((e) => ({
              docId: `${e.id}:p1`,
              caseId: e.caseId,
              evidenceId: e.id,
              kind: 'preview_fixture',
              title: e.originalFilename,
              snippet: 'CASE 2026-0419 PIER 4 MANIFEST MF-4410 (Browser Preview)',
              pageNumber: 1,
              sourceLabel: e.sourceAttribution,
              score: 1.0,
            }));
    return {
      query: query.trim(),
      totalHits: hits.length,
      latencyUs: 120,
      hits: hits.slice(0, limit),
    };
  },

  async listConversations(caseId: string): Promise<ConversationRecordDto[]> {
    if (isTauriRuntime()) {
      return invoke<ConversationRecordDto[]>('list_conversations', { caseId });
    }
    return previewState.conversations.filter((c) => c.caseId === caseId);
  },

  async createConversation(caseId: string, title: string): Promise<ConversationRecordDto> {
    if (isTauriRuntime()) {
      return invoke<ConversationRecordDto>('create_conversation', { caseId, title });
    }
    const now = new Date().toISOString();
    const convo: ConversationRecordDto = {
      id: makeId('convo'),
      caseId,
      title: title.trim() || 'New investigation chat',
      createdAt: now,
      updatedAt: now,
    };
    previewState.conversations = [convo, ...previewState.conversations];
    return convo;
  },

  async getConversationMessages(conversationId: string): Promise<ChatMessageDto[]> {
    if (isTauriRuntime()) {
      return invoke<ChatMessageDto[]>('get_conversation_messages', { conversationId });
    }
    return previewState.messages.filter((m) => m.conversationId === conversationId);
  },

  async sendHarnessMessage(
    caseId: string,
    conversationId: string,
    prompt: string,
    attachedEvidenceIds: string[],
    onProgress: (ev: ProgressEventDto) => void,
  ): Promise<HarnessRunResponseDto> {
    if (isTauriRuntime()) {
      const ch = new Channel<ProgressEventDto>();
      ch.onmessage = onProgress;
      return invoke<HarnessRunResponseDto>('send_harness_message', {
        caseId,
        conversationId,
        prompt,
        attachedEvidenceIds,
        onProgress: ch,
      });
    }

    const now = new Date().toISOString();
    onProgress({
      jobId: 'preview-job',
      phase: 'complete',
      completed: 4,
      total: 4,
      message: 'Preview response ready',
      done: true,
    });
    const userMessage: ChatMessageDto = {
      id: makeId('msg'),
      conversationId,
      role: 'user',
      content: prompt,
      steps: [],
      citations: attachedEvidenceIds,
      epistemicStatus: null,
      createdAt: now,
    };
    const opened: WorkspaceArtifactDto[] = [];
    const lower = prompt.toLowerCase();
    if (lower.includes('verify') || lower.includes('hash') || lower.includes('custody')) {
      const report = await desktopBridge.verifyCaseIntegrity(caseId);
      opened.push({
        id: `vault-${caseId}`,
        caseId,
        kind: 'custodyVault',
        title: 'Custody & Integrity',
        evidenceId: null,
        payloadJson: report as unknown as Record<string, unknown>,
        createdAt: now,
        updatedAt: now,
      });
    } else if (lower.includes('photo') || lower.includes('redact') || lower.includes('enhance')) {
      const ev = previewState.evidence[0];
      if (ev) {
        opened.push({
          id: `photolab-${ev.id}`,
          caseId,
          kind: 'photoLab',
          title: `Photo Lab · ${ev.originalFilename}`,
          evidenceId: ev.id,
          payloadJson: {
            evidenceId: ev.id,
            inspection: ev.metadataJson.inspection ?? null,
          },
          createdAt: now,
          updatedAt: now,
        });
      }
    } else if (previewState.artifacts[0]) {
      opened.push(previewState.artifacts[0]);
    }

    const assistantMessage: ChatMessageDto = {
      id: makeId('msg'),
      conversationId,
      role: 'assistant',
      content: `Browser Preview processed "${prompt}" against synthetic demo data and updated ${opened.length} artifact tab(s). Launch the Tauri desktop app for native Rust OCR, Tantivy FTS, and vault hashing.`,
      steps: [
        {
          id: makeId('step'),
          label: 'Preview harness routing',
          engine: 'browser-preview',
          status: 'done',
          durationMs: 1,
          detail: 'Run native Tauri app for full Rust processing',
        },
      ],
      citations: previewState.evidence.slice(0, 1).map((e) => e.id),
      epistemicStatus: 'reported',
      createdAt: now,
    };
    previewState.messages = [...previewState.messages, userMessage, assistantMessage];
    for (const art of opened) {
      const idx = previewState.artifacts.findIndex((a) => a.id === art.id);
      if (idx >= 0) previewState.artifacts[idx] = art;
      else previewState.artifacts = [art, ...previewState.artifacts];
    }
    return {
      userMessage,
      assistantMessage,
      openedArtifacts: opened,
      providerUsed: 'browser-preview',
      policyBlockedExternal: false,
    };
  },

  async listWorkspaceArtifacts(caseId: string): Promise<WorkspaceArtifactDto[]> {
    if (isTauriRuntime()) {
      return invoke<WorkspaceArtifactDto[]>('list_workspace_artifacts', { caseId });
    }
    return previewState.artifacts.filter((a) => a.caseId === caseId);
  },

  async openArtifactForEvidence(
    caseId: string,
    evidenceId: string,
    kind: ArtifactKind,
  ): Promise<WorkspaceArtifactDto> {
    if (isTauriRuntime()) {
      return invoke<WorkspaceArtifactDto>('open_artifact_for_evidence', {
        caseId,
        evidenceId,
        kind,
      });
    }
    const existing = previewState.artifacts.find(
      (a) => a.caseId === caseId && a.evidenceId === evidenceId && a.kind === kind,
    );
    const ev = previewState.evidence.find((e) => e.id === evidenceId);
    const now = new Date().toISOString();
    const targetPayload = existing?.payloadJson ?? ev?.metadataJson ?? {};
    let qualifyingReceipt = false;
    if (kind === 'ocrInspector') {
      const ocrObj =
        typeof targetPayload.ocr === 'object' && targetPayload.ocr !== null
          ? (targetPayload.ocr as Record<string, unknown>)
          : targetPayload;
      const ne = (v: unknown) =>
        typeof v === 'string' &&
        v.replace(/[\s\p{Cc}\uFEFF\u200B-\u200D\u2060\u00AD]/gu, '').length > 0;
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
      const tablesOk =
        Array.isArray(targetPayload.tables) &&
        targetPayload.tables.some((t) => {
          if (typeof t !== 'object' || t === null) return false;
          const r = t as Record<string, unknown>;
          return (
            (Array.isArray(r.headers) && r.headers.some(ne)) ||
            (Array.isArray(r.rows) && r.rows.some((row) => Array.isArray(row) && row.some(ne)))
          );
        });
      qualifyingReceipt = pagesOk || tablesOk;
    } else if (kind === 'photoLab') {
      const insp = targetPayload.inspection;
      if (typeof insp === 'object' && insp !== null) {
        const rec = insp as Record<string, unknown>;
        qualifyingReceipt = Number(rec.width) > 0 && Number(rec.height) > 0;
      }
    } else if (kind === 'mediaProbe') {
      qualifyingReceipt =
        (Array.isArray(targetPayload.streams) && targetPayload.streams.length > 0) ||
        (Array.isArray(targetPayload.timestamps) && targetPayload.timestamps.length > 0);
    }
    previewState.audit = [
      {
        seq: previewState.audit.length + 1,
        id: makeId('audit'),
        caseId,
        actor: 'Local Investigator',
        action: 'open_artifact',
        resource: evidenceId,
        outcome: qualifyingReceipt ? 'ok' : 'empty_payload',
        detailsJson: { kind, qualifyingReceipt },
        prevHash: previewState.audit[0]?.recordHash ?? '0'.repeat(64),
        recordHash: 'b'.repeat(64),
        timestamp: now,
      },
      ...previewState.audit,
    ];
    if (existing) return existing;
    const art: WorkspaceArtifactDto = {
      id: `${kind}-${evidenceId}`,
      caseId,
      kind,
      title: `${kind} · ${ev?.originalFilename ?? evidenceId}`,
      evidenceId,
      payloadJson: ev?.metadataJson ?? {},
      createdAt: now,
      updatedAt: now,
    };
    previewState.artifacts = [art, ...previewState.artifacts];
    return art;
  },

  async saveArtifactAnnotation(input: {
    artifactId: string;
    caseId: string;
    note: string;
    bounds: NormRect | null;
  }): Promise<ArtifactAnnotationDto> {
    if (isTauriRuntime()) {
      return invoke<ArtifactAnnotationDto>('save_artifact_annotation', { input });
    }
    const ann: ArtifactAnnotationDto = {
      id: makeId('ann'),
      artifactId: input.artifactId,
      caseId: input.caseId,
      author: 'Local Investigator',
      note: input.note,
      bounds: input.bounds,
      createdAt: new Date().toISOString(),
    };
    previewState.annotations = [...previewState.annotations, ann];
    return ann;
  },

  async listArtifactAnnotations(artifactId: string): Promise<ArtifactAnnotationDto[]> {
    if (isTauriRuntime()) {
      return invoke<ArtifactAnnotationDto[]>('list_artifact_annotations', { artifactId });
    }
    return previewState.annotations.filter((a) => a.artifactId === artifactId);
  },
};
