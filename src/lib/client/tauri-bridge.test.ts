import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const invokeMock = vi.fn();
const dialogOpenMock = vi.fn();

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
  Channel: class MockChannel<T> {
    onmessage: ((ev: T) => void) | null = null;
  },
}));

vi.mock('@tauri-apps/plugin-dialog', () => ({
  open: (...args: unknown[]) => dialogOpenMock(...args),
}));

import { DEFAULT_ENHANCEMENT_RECIPE } from '#/lib/shared/harness-display';

import { desktopBridge, isTauriRuntime } from './tauri-bridge';

function setTauriGlobal(enabled: boolean): void {
  const g = globalThis as unknown as {
    window?: Record<string, unknown>;
  };
  if (!g.window) {
    g.window = {};
  }
  if (enabled) {
    g.window.__TAURI_INTERNALS__ = {};
  } else {
    delete g.window.__TAURI_INTERNALS__;
  }
}

describe('tauri-bridge', () => {
  beforeEach(() => {
    invokeMock.mockReset();
    dialogOpenMock.mockReset();
    setTauriGlobal(false);
  });

  afterEach(() => {
    setTauriGlobal(false);
  });

  it('detects browser preview runtime when __TAURI_INTERNALS__ is absent', async () => {
    expect(isTauriRuntime()).toBe(false);
    const status = await desktopBridge.getSystemStatus();
    expect(status.runtime).toBe('browser-preview');
    expect(status.mediaTools.ffprobeAvailable).toBe(false);
  });

  it('serves honest synthetic preview CRUD, search, custody, and harness routing', async () => {
    const cases = await desktopBridge.listCases();
    expect(cases.length).toBeGreaterThanOrEqual(1);
    const caseId = cases[0]?.id ?? 'case-northridge-demo';

    const createdCase = await desktopBridge.createCase({
      number: 'NR-TEST',
      title: 'Test Case',
      description: 'desc',
      caseType: 'Synthetic',
      sensitivity: 'confidential',
      authorizationScope: 'test',
    });
    expect(createdCase.number).toBe('NR-TEST');

    const subj = await desktopBridge.createSubject({
      caseId,
      displayName: 'Test Witness',
      roleLabel: 'Witness',
      notes: 'Synthetic note',
    });
    expect((await desktopBridge.listSubjects(caseId)).some((s) => s.id === subj.id)).toBe(true);

    const searchRes = await desktopBridge.searchCaseIndex(caseId, 'manifest', 10);
    expect(searchRes.totalHits).toBeGreaterThanOrEqual(1);
    expect((await desktopBridge.searchCaseIndex(caseId, '', 10)).totalHits).toBe(0);

    const integrity = await desktopBridge.verifyCaseIntegrity(caseId);
    expect(integrity.chainVerification.valid).toBe(true);

    const manifest = await desktopBridge.exportCustodyManifest(caseId);
    expect(manifest.syntheticPreview).toBe(true);

    const reviewInput = {
      caseId,
      messageId: 'msg-demo-1',
      requiredEvidenceIds: ['ev-demo-photo-1'],
      viewedEvidenceIds: ['ev-demo-photo-1'],
      rationale: 'Verified synthetic manifest identifiers match the preview fixture.',
      epistemicStatus: 'verified' as const,
    };
    await expect(
      desktopBridge.recordHumanReview({
        ...reviewInput,
        viewedEvidenceIds: [],
      }),
    ).rejects.toThrow(/24 characters/);
    const finding = await desktopBridge.recordHumanReview(reviewInput);
    expect(finding.methodology).toBe('cognitive-forcing-human-review');
    expect((await desktopBridge.listCaseFindings(caseId)).some((f) => f.id === finding.id)).toBe(
      true,
    );

    const jsonld = await desktopBridge.exportCaseUcoJsonLd(caseId);
    expect(jsonld.syntheticPreview).toBe(true);
    expect(jsonld['@context']).toBeDefined();
    expect(Array.isArray(jsonld['@graph'])).toBe(true);
    expect(
      (jsonld['@graph'] as Array<Record<string, unknown>>).some(
        (node) => node['@type'] === 'uco-core:Annotation',
      ),
    ).toBe(true);

    const alibi = await desktopBridge.evaluateTemporalAlibi(
      caseId,
      {
        rawTimestampStr: '2026-07-01T12:00:00Z',
        nominalEpochMs: 1_782_907_200_000,
        precisionWindowMs: 0,
        tzCertainty: 'explicit_utc',
        skewModel: {
          sourceClockId: 'a',
          offsetMs: 0,
          uncertaintyMs: 15_000,
          driftPpm: 0,
          elapsedFromAnchorMs: 0,
        },
      },
      {
        rawTimestampStr: '2026-07-01T12:02:00Z',
        nominalEpochMs: 1_782_907_320_000,
        precisionWindowMs: 0,
        tzCertainty: 'explicit_utc',
        skewModel: {
          sourceClockId: 'b',
          offsetMs: 300_000,
          uncertaintyMs: 0,
          driftPpm: 0,
          elapsedFromAnchorMs: 0,
        },
      },
      180_000,
    );
    expect(alibi.status).toBe('ambiguous_verify_clock');

    const ach = await desktopBridge.evaluateAchMatrix(
      caseId,
      ['h1', 'h2'],
      [{ id: 'ev-1', ratings: { h1: 'consistent', h2: 'strong_inconsistent' } }],
    );
    expect(ach.leastInconsistentHypothesis).toBe('h1');
    expect(ach.diagnosticEvidenceIds).toEqual(['ev-1']);

    const resolved = await desktopBridge.resolveEntityMentions(caseId, [
      { mentionId: 's1', name: 'Alex Morgan', dob: '1980-01-01', city: 'Seattle' },
      { mentionId: 's2', name: 'Alex Morgan', dob: '1992-05-05', city: 'Seattle' },
    ]);
    expect(resolved.clusters).toHaveLength(2);
    expect(resolved.links[0]?.classification).toBe('must_not_link');

    expect((await desktopBridge.listAuditRecords(caseId, 10)).length).toBeGreaterThanOrEqual(1);
    expect((await desktopBridge.listCustodyEvents(caseId)).length).toBeGreaterThanOrEqual(1);
    expect((await desktopBridge.listEvidence(caseId)).length).toBeGreaterThanOrEqual(1);
    expect(await desktopBridge.pickEvidenceFiles()).toEqual([]);
    expect(await desktopBridge.cancelJob('job-1')).toBe(false);
    expect(await desktopBridge.getEvidencePreviewDataUrl('ev-demo-photo-1')).toBeNull();

    const detail = await desktopBridge.getEvidenceDetail('ev-demo-photo-1');
    expect(detail.item.id).toBe('ev-demo-photo-1');

    const insp = await desktopBridge.inspectImageEvidence('ev-demo-photo-1');
    expect(insp.width).toBe(1280);

    const derived = await desktopBridge.applyImageEnhancement(
      'ev-demo-photo-1',
      'Redacted preview',
      {
        ...DEFAULT_ENHANCEMENT_RECIPE,
        redactions: [{ rect: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, method: 'solidBlack' }],
      },
    );
    expect(derived.kind).toBe('redacted_image');

    const convo = await desktopBridge.createConversation(caseId, 'Test Thread');
    expect((await desktopBridge.listConversations(caseId)).some((c) => c.id === convo.id)).toBe(
      true,
    );

    const progressEvents: string[] = [];
    const runVerify = await desktopBridge.sendHarnessMessage(
      caseId,
      convo.id,
      'verify integrity hashes',
      [],
      (ev) => progressEvents.push(ev.phase),
    );
    expect(progressEvents).toContain('complete');
    expect(runVerify.openedArtifacts[0]?.kind).toBe('custodyVault');

    const runPhoto = await desktopBridge.sendHarnessMessage(
      caseId,
      convo.id,
      'open photo redact',
      [],
      () => {},
    );
    expect(runPhoto.openedArtifacts[0]?.kind).toBe('photoLab');

    expect((await desktopBridge.getConversationMessages(convo.id)).length).toBeGreaterThanOrEqual(
      2,
    );
    expect((await desktopBridge.listWorkspaceArtifacts(caseId)).length).toBeGreaterThanOrEqual(1);

    const art = await desktopBridge.openArtifactForEvidence(
      caseId,
      'ev-demo-photo-1',
      'custodyVault',
    );
    const ann = await desktopBridge.saveArtifactAnnotation({
      artifactId: art.id,
      caseId,
      note: 'Checked synthetic manifest',
      bounds: null,
    });
    expect((await desktopBridge.listArtifactAnnotations(art.id)).some((a) => a.id === ann.id)).toBe(
      true,
    );

    const updatedCfg = await desktopBridge.updateProviderConfig({
      providerKind: 'ollama',
      baseUrl: 'http://127.0.0.1:11434',
      model: 'llama3.2',
      allowExternalForNonRestricted: false,
      apiKey: 'secret-session',
    });
    expect(updatedCfg.hasApiKey).toBe(true);

    await expect(
      desktopBridge.runTregResearch(caseId, {
        operation: 'companyAutocompleteFree',
        surface: 'desktop-harness',
        routeVariant: 'pro',
        query: 'stripe',
      }),
    ).rejects.toThrow(/Enable the treg OSINT connector/i);

    const enabledTreg = await desktopBridge.updateTregConfig({
      enabled: true,
      baseUrl: 'https://treg.to',
      maxCostUsd: 0.05,
      allowExternalForNonRestricted: false,
      token: 'preview-tok',
    });
    expect(enabledTreg.hasToken).toBe(true);

    await expect(
      desktopBridge.runTregResearch(caseId, {
        operation: 'companyAutocompleteFree',
        surface: 'desktop-harness',
        routeVariant: 'pro',
        query: 'stripe',
      }),
    ).rejects.toThrow(/explicit opt-in/i);

    await desktopBridge.updateTregConfig({
      enabled: true,
      baseUrl: 'https://treg.to',
      maxCostUsd: 0.05,
      allowExternalForNonRestricted: true,
    });
    const tregRun = await desktopBridge.runTregResearch(caseId, {
      operation: 'companyAutocompleteFree',
      surface: 'desktop-harness',
      routeVariant: 'pro',
      query: 'stripe',
    });
    expect(tregRun.outcome.epistemicStatus).toBe('reported');
    expect(tregRun.artifact.kind).toBe('externalResearch');

    await expect(desktopBridge.runOcrBenchmark(4)).rejects.toThrow(/Tauri desktop/);
    await expect(desktopBridge.ingestEvidenceFiles(caseId, ['/a.png'], () => {})).rejects.toThrow(
      /Tauri desktop/,
    );
    await expect(desktopBridge.runBatchOcr(caseId, ['ev-1'], () => {})).rejects.toThrow(
      /Tauri desktop/,
    );
  });

  it('dispatches typed IPC calls when running inside Tauri runtime', async () => {
    setTauriGlobal(true);
    expect(isTauriRuntime()).toBe(true);

    invokeMock.mockResolvedValue({ runtime: 'tauri-rust-native' });
    await desktopBridge.getSystemStatus();
    expect(invokeMock).toHaveBeenCalledWith('get_system_status');

    dialogOpenMock.mockResolvedValue(['C:\\evidence\\a.png', 'C:\\evidence\\b.pdf']);
    expect(await desktopBridge.pickEvidenceFiles()).toEqual([
      'C:\\evidence\\a.png',
      'C:\\evidence\\b.pdf',
    ]);

    dialogOpenMock.mockResolvedValue('C:\\evidence\\single.png');
    expect(await desktopBridge.pickEvidenceFiles()).toEqual(['C:\\evidence\\single.png']);

    dialogOpenMock.mockResolvedValue(null);
    expect(await desktopBridge.pickEvidenceFiles()).toEqual([]);

    await desktopBridge.getEvidencePreviewDataUrl('ev-42', 'der-7');
    expect(invokeMock).toHaveBeenCalledWith('get_evidence_preview_data_url', {
      evidenceId: 'ev-42',
      derivedId: 'der-7',
    });

    await desktopBridge.runOcrBenchmark(8);
    expect(invokeMock).toHaveBeenCalledWith('run_ocr_benchmark', { pageCount: 8 });

    await desktopBridge.cancelJob('job-99');
    expect(invokeMock).toHaveBeenCalledWith('cancel_job', { jobId: 'job-99' });

    await desktopBridge.ingestEvidenceFiles('case-1', ['C:\\a.png'], () => {});
    expect(invokeMock).toHaveBeenCalledWith(
      'ingest_evidence_files',
      expect.objectContaining({ caseId: 'case-1', paths: ['C:\\a.png'] }),
    );

    await desktopBridge.runBatchOcr('case-1', ['ev-1'], () => {}, 'job-1');
    expect(invokeMock).toHaveBeenCalledWith(
      'run_batch_ocr',
      expect.objectContaining({ caseId: 'case-1', evidenceIds: ['ev-1'], jobId: 'job-1' }),
    );

    await desktopBridge.sendHarnessMessage('case-1', 'convo-1', 'hello', ['ev-1'], () => {});
    expect(invokeMock).toHaveBeenCalledWith(
      'send_harness_message',
      expect.objectContaining({ caseId: 'case-1', conversationId: 'convo-1', prompt: 'hello' }),
    );

    await desktopBridge.listCases();
    await desktopBridge.createCase({
      number: 'C-1',
      title: 'T',
      description: '',
      caseType: 'G',
      sensitivity: 'restricted',
      authorizationScope: 'scope',
    });
    await desktopBridge.listSubjects('case-1');
    await desktopBridge.createSubject({
      caseId: 'case-1',
      displayName: 'S',
      roleLabel: 'R',
      notes: '',
    });
    await desktopBridge.listEvidence('case-1');
    await desktopBridge.getEvidenceDetail('ev-1');
    await desktopBridge.inspectImageEvidence('ev-1');
    await desktopBridge.applyImageEnhancement('ev-1', 'enh', DEFAULT_ENHANCEMENT_RECIPE);
    await desktopBridge.verifyCaseIntegrity('case-1');
    await desktopBridge.exportCustodyManifest('case-1');
    await desktopBridge.exportCaseUcoJsonLd('case-1');
    expect(invokeMock).toHaveBeenCalledWith('export_case_uco_jsonld', { caseId: 'case-1' });
    await desktopBridge.recordHumanReview({
      caseId: 'case-1',
      messageId: 'msg-1',
      requiredEvidenceIds: ['ev-1'],
      viewedEvidenceIds: ['ev-1'],
      rationale: 'Verified primary evidence bytes match the cited statement.',
      epistemicStatus: 'conflicting',
    });
    expect(invokeMock).toHaveBeenCalledWith(
      'record_human_review',
      expect.objectContaining({
        input: expect.objectContaining({ caseId: 'case-1', epistemicStatus: 'conflicting' }),
      }),
    );
    await desktopBridge.listCaseFindings('case-1');
    expect(invokeMock).toHaveBeenCalledWith('list_case_findings', { caseId: 'case-1' });

    const tsBase = {
      rawTimestampStr: '2026-07-01T12:00:00Z',
      nominalEpochMs: 1_782_907_200_000,
      precisionWindowMs: 0,
      tzCertainty: 'explicit_utc' as const,
      skewModel: {
        sourceClockId: 'cam-1',
        offsetMs: 0,
        uncertaintyMs: 5000,
        driftPpm: 0,
        elapsedFromAnchorMs: 0,
      },
    };
    await desktopBridge.evaluateTemporalAlibi('case-1', tsBase, tsBase, 180_000);
    expect(invokeMock).toHaveBeenCalledWith(
      'evaluate_temporal_alibi_cmd',
      expect.objectContaining({ caseId: 'case-1', requiredTravelMs: 180_000 }),
    );
    await desktopBridge.evaluateAchMatrix('case-1', ['h1', 'h2'], []);
    expect(invokeMock).toHaveBeenCalledWith('evaluate_ach_matrix_cmd', {
      caseId: 'case-1',
      hypotheses: ['h1', 'h2'],
      evidenceItems: [],
    });
    await desktopBridge.resolveEntityMentions(
      'case-1',
      [{ mentionId: 's1', name: 'Alex Morgan' }],
      5.0,
    );
    expect(invokeMock).toHaveBeenCalledWith('resolve_entity_mentions_cmd', {
      caseId: 'case-1',
      mentions: [{ mentionId: 's1', name: 'Alex Morgan' }],
      minLog2Weight: 5.0,
    });
    await desktopBridge.listAuditRecords('case-1', 50);
    await desktopBridge.listCustodyEvents('case-1', 'ev-1');
    await desktopBridge.searchCaseIndex('case-1', 'pier', 10);
    await desktopBridge.listConversations('case-1');
    await desktopBridge.createConversation('case-1', 'Chat');
    await desktopBridge.getConversationMessages('convo-1');
    await desktopBridge.listWorkspaceArtifacts('case-1');
    await desktopBridge.openArtifactForEvidence('case-1', 'ev-1', 'ocrInspector');
    await desktopBridge.saveArtifactAnnotation({
      artifactId: 'art-1',
      caseId: 'case-1',
      note: 'note',
      bounds: null,
    });
    await desktopBridge.listArtifactAnnotations('art-1');
    await desktopBridge.updateProviderConfig({
      providerKind: 'deterministicLocal',
      baseUrl: 'http://127.0.0.1:11434',
      model: 'deterministic-rust-v1',
      allowExternalForNonRestricted: false,
    });
    await desktopBridge.updateTregConfig({
      enabled: true,
      baseUrl: 'https://treg.to',
      maxCostUsd: 0.02,
      allowExternalForNonRestricted: true,
      token: 'tok-1',
    });
    expect(invokeMock).toHaveBeenCalledWith(
      'update_treg_config',
      expect.objectContaining({
        input: expect.objectContaining({ enabled: true, maxCostUsd: 0.02 }),
      }),
    );
    await desktopBridge.runTregResearch('case-1', {
      operation: 'emailVerify',
      surface: 'desktop-harness',
      routeVariant: 'pro',
      email: 'person@example.com',
    });
    expect(invokeMock).toHaveBeenCalledWith(
      'run_treg_research',
      expect.objectContaining({
        caseId: 'case-1',
        input: expect.objectContaining({ operation: 'emailVerify', email: 'person@example.com' }),
      }),
    );
  });
});
