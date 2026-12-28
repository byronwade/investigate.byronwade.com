import { describe, expect, it } from 'vitest';

import {
  DEFAULT_ENHANCEMENT_RECIPE,
  epistemicLabel,
  formatBytes,
  shortHash,
} from './harness-display';
import {
  achEvidenceItemSchema,
  aiProviderConfigSchema,
  alibiEvaluationSchema,
  enhancementRecipeSchema,
  entityResolutionReportSchema,
  evidenceItemSchema,
  findingRecordSchema,
  fre902CertificationSchema,
  humanReviewInputSchema,
  normRectSchema,
  structuredTableSchema,
  tregConnectorConfigSchema,
  tregResearchRunResultSchema,
  uncertainTimestampSchema,
} from './harness-types';

describe('harness-types', () => {
  it('formats byte sizes across units', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KiB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MiB');
    expect(formatBytes(3 * 1024 * 1024 * 1024)).toBe('3.00 GiB');
  });

  it('truncates long hashes with ellipsis', () => {
    expect(shortHash('abcdef1234567890', 8)).toBe('abcdef12…');
    expect(shortHash('short', 12)).toBe('short');
  });

  it('maps every epistemic status to readable labels', () => {
    expect(epistemicLabel('verified')).toBe('Verified');
    expect(epistemicLabel('corroborated')).toBe('Corroborated');
    expect(epistemicLabel('reported')).toBe('Reported');
    expect(epistemicLabel('inferred')).toBe('Inferred');
    expect(epistemicLabel('conflicting')).toBe('Conflicting');
    expect(epistemicLabel('unknown')).toBe('Unknown');
  });

  it('validates normalized rectangles and rejects out-of-range bounds', () => {
    expect(normRectSchema.safeParse({ x: 0.1, y: 0.2, w: 0.3, h: 0.4 }).success).toBe(true);
    expect(normRectSchema.safeParse({ x: -0.1, y: 0, w: 0.5, h: 0.5 }).success).toBe(false);
    expect(normRectSchema.safeParse({ x: 0, y: 0, w: 1.5, h: 0.5 }).success).toBe(false);
  });

  it('validates default enhancement recipe', () => {
    const parsed = enhancementRecipeSchema.safeParse(DEFAULT_ENHANCEMENT_RECIPE);
    expect(parsed.success).toBe(true);
  });

  it('validates AI provider config and evidence item records', () => {
    expect(
      aiProviderConfigSchema.safeParse({
        providerKind: 'deterministicLocal',
        baseUrl: 'http://127.0.0.1:11434',
        model: 'deterministic-rust-v1',
        allowExternalForNonRestricted: false,
        hasApiKey: false,
      }).success,
    ).toBe(true);

    expect(
      evidenceItemSchema.safeParse({
        id: 'ev-1',
        caseId: 'case-1',
        originalFilename: 'photo.png',
        mimeType: 'image/png',
        byteSize: 1024,
        blake3Hex: 'a'.repeat(64),
        sha256Hex: 'b'.repeat(64),
        vaultRelPath: 'originals/aa/hash',
        mediaKind: 'image',
        sensitivity: 'confidential',
        custodyState: 'sealed',
        collectedAt: '2026-12-27T00:00:00.000Z',
        collectedBy: 'det-1',
        sourceAttribution: 'unit test',
        metadataJson: {},
        perceptualHash: null,
        ocrStatus: 'completed',
        isSyntheticDemo: true,
        createdAt: '2026-12-27T00:00:00.000Z',
      }).success,
    ).toBe(true);
  });

  it('validates finding records, human review inputs, and FRE 902 certification metadata', () => {
    expect(
      findingRecordSchema.safeParse({
        id: 'find-1',
        caseId: 'case-1',
        summary: 'Verified primary invoice totals match vault evidence pixels.',
        epistemicStatus: 'verified',
        evidenceIds: ['ev-1'],
        methodology: 'cognitive-forcing-human-review',
        createdBy: 'det-1',
        requiresHumanReview: false,
        createdAt: '2026-12-27T00:00:00.000Z',
      }).success,
    ).toBe(true);

    expect(
      humanReviewInputSchema.safeParse({
        caseId: 'case-1',
        messageId: 'msg-1',
        requiredEvidenceIds: ['ev-1'],
        viewedEvidenceIds: ['ev-1'],
        rationale: 'Verified invoice total directly against primary scanned pixels.',
        epistemicStatus: 'conflicting',
      }).success,
    ).toBe(true);
    expect(
      humanReviewInputSchema.safeParse({
        caseId: 'case-1',
        messageId: 'msg-1',
        requiredEvidenceIds: ['ev-1'],
        viewedEvidenceIds: ['ev-1'],
        rationale: 'too short',
        epistemicStatus: 'verified',
      }).success,
    ).toBe(false);
    expect(
      humanReviewInputSchema.safeParse({
        caseId: 'case-1',
        messageId: 'msg-1',
        requiredEvidenceIds: ['ev-1'],
        viewedEvidenceIds: ['ev-1'],
        rationale: 'Long enough rationale text for schema validation checks.',
        epistemicStatus: 'inferred',
      }).success,
    ).toBe(false);

    expect(
      fre902CertificationSchema.safeParse({
        ruleBasis: 'FRE 902(13)/(14)',
        hashAlgorithms: ['BLAKE3-256', 'SHA-256'],
        merkleAlgorithm: 'RFC 9162 SHA-256 MTH',
        toolName: 'investigate-desktop',
        toolVersion: '0.1.0',
        evidenceCount: 1,
        custodyEventCount: 2,
        custodyChainValid: true,
        auditChainValid: true,
        isSyntheticDemo: true,
      }).success,
    ).toBe(true);
  });

  it('validates structured tables, temporal alibi/ACH schemas, and entity resolution DTOs', () => {
    expect(
      structuredTableSchema.safeParse({
        title: 'Invoice Table 1',
        pageNumber: 1,
        headers: ['Item', 'Amount'],
        rows: [['Dock Fee', '$1,000.00']],
      }).success,
    ).toBe(true);

    expect(
      uncertainTimestampSchema.safeParse({
        rawTimestampStr: '2026-07-01T12:00:00Z',
        nominalEpochMs: 1_782_907_200_000,
        precisionWindowMs: 1000,
        tzCertainty: 'explicit_utc',
        skewModel: {
          sourceClockId: 'cam-1',
          offsetMs: 0,
          uncertaintyMs: 5000,
          driftPpm: 10,
          elapsedFromAnchorMs: 60_000,
        },
      }).success,
    ).toBe(true);

    expect(
      alibiEvaluationSchema.safeParse({
        status: 'ambiguous_verify_clock',
        relation: 'before',
        gapMs: 120_000,
        requiredTravelMs: 180_000,
      }).success,
    ).toBe(true);

    expect(
      achEvidenceItemSchema.safeParse({
        id: 'ev-1',
        ratings: { h1: 'consistent', h2: 'strong_inconsistent' },
      }).success,
    ).toBe(true);

    expect(
      entityResolutionReportSchema.safeParse({
        links: [
          {
            aId: 's1',
            bId: 's2',
            totalLog2Weight: -2,
            posteriorProbability: 0.2,
            classification: 'must_not_link',
            requiresHumanApproval: true,
            mustNotLinkReasons: ['distinct_dob'],
            fieldWeights: [{ field: 'dob', similarity: 0, log2Weight: -7 }],
          },
        ],
        clusters: [
          { clusterId: 'cc-s1', memberIds: ['s1'], mustNotLinkViolations: 0 },
          { clusterId: 'cc-s2', memberIds: ['s2'], mustNotLinkViolations: 0 },
        ],
      }).success,
    ).toBe(true);
  });

  it('validates treg connector config and research run result schemas', () => {
    expect(
      tregConnectorConfigSchema.safeParse({
        enabled: true,
        baseUrl: 'https://treg.to',
        maxCostUsd: 0.05,
        allowExternalForNonRestricted: true,
        hasToken: false,
      }).success,
    ).toBe(true);
    expect(
      tregConnectorConfigSchema.safeParse({
        enabled: true,
        baseUrl: 'https://treg.to',
        maxCostUsd: 2.0,
        allowExternalForNonRestricted: true,
        hasToken: false,
      }).success,
    ).toBe(false);
    expect(tregResearchRunResultSchema.safeParse({}).success).toBe(false);
  });
});
