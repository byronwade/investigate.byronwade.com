import { z } from 'zod';

/**
 * Shared TypeScript contracts + Zod validators matching Rust serde camelCase structs
 * in `crates/investigate-core` and `src-tauri/src/commands.rs`.
 */

const sensitivityLevelSchema = z.enum([
  'public',
  'internal',
  'confidential',
  'restricted',
  'biometricRestricted',
]);
export type SensitivityLevel = z.infer<typeof sensitivityLevelSchema>;

const caseStatusSchema = z.enum(['open', 'onHold', 'closed']);

const epistemicStatusSchema = z.enum([
  'verified',
  'corroborated',
  'reported',
  'inferred',
  'conflicting',
  'unknown',
]);
export type EpistemicStatus = z.infer<typeof epistemicStatusSchema>;

const mediaKindSchema = z.enum([
  'image',
  'pdf',
  'document',
  'spreadsheet',
  'text',
  'video',
  'audio',
  'binary',
]);

const custodyStateSchema = z.enum(['sealed', 'processing', 'reviewed', 'exported', 'legalHold']);

const ocrStatusSchema = z.enum(['notRun', 'pending', 'completed', 'notApplicable', 'failed']);

const artifactKindSchema = z.enum([
  'ocrInspector',
  'photoLab',
  'custodyVault',
  'mediaProbe',
  'searchResults',
  'externalResearch',
]);
export type ArtifactKind = z.infer<typeof artifactKindSchema>;

const aiProviderKindSchema = z.enum([
  'deterministicLocal',
  'ollama',
  'openAiCompatible',
  'anthropic',
]);
export type AiProviderKind = z.infer<typeof aiProviderKindSchema>;

export const normRectSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().min(0).max(1),
  h: z.number().min(0).max(1),
});
export type NormRect = z.infer<typeof normRectSchema>;

const caseRecordSchema = z.object({
  id: z.string(),
  number: z.string(),
  title: z.string(),
  description: z.string(),
  caseType: z.string(),
  status: caseStatusSchema,
  sensitivity: sensitivityLevelSchema,
  authorizationScope: z.string(),
  isSyntheticDemo: z.boolean(),
  leadInvestigator: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type CaseRecordDto = z.infer<typeof caseRecordSchema>;

const subjectRecordSchema = z.object({
  id: z.string(),
  caseId: z.string(),
  displayName: z.string(),
  roleLabel: z.string(),
  notes: z.string(),
  verificationStatus: epistemicStatusSchema,
  createdAt: z.string(),
});
export type SubjectRecordDto = z.infer<typeof subjectRecordSchema>;

export const evidenceItemSchema = z.object({
  id: z.string(),
  caseId: z.string(),
  originalFilename: z.string(),
  mimeType: z.string(),
  byteSize: z.number(),
  blake3Hex: z.string(),
  sha256Hex: z.string(),
  vaultRelPath: z.string(),
  mediaKind: mediaKindSchema,
  sensitivity: sensitivityLevelSchema,
  custodyState: custodyStateSchema,
  collectedAt: z.string(),
  collectedBy: z.string(),
  sourceAttribution: z.string(),
  metadataJson: z.record(z.string(), z.unknown()),
  perceptualHash: z.string().nullable(),
  ocrStatus: ocrStatusSchema,
  isSyntheticDemo: z.boolean(),
  createdAt: z.string(),
});
export type EvidenceItemDto = z.infer<typeof evidenceItemSchema>;

const derivedArtifactSchema = z.object({
  id: z.string(),
  caseId: z.string(),
  sourceEvidenceId: z.string(),
  kind: z.string(),
  label: z.string(),
  vaultRelPath: z.string(),
  blake3Hex: z.string(),
  sha256Hex: z.string(),
  recipeJson: z.record(z.string(), z.unknown()),
  toolName: z.string(),
  toolVersion: z.string(),
  createdBy: z.string(),
  createdAt: z.string(),
});
export type DerivedArtifactDto = z.infer<typeof derivedArtifactSchema>;

const ocrWordBoxSchema = z.object({
  text: z.string(),
  bounds: normRectSchema,
  confidence: z.number().nullable(),
});

const ocrLineSchema = z.object({
  text: z.string(),
  words: z.array(ocrWordBoxSchema),
});

const ocrPageResultSchema = z.object({
  pageNumber: z.number(),
  width: z.number(),
  height: z.number(),
  engine: z.string(),
  extractionMethod: z.string(),
  durationMs: z.number(),
  textAngleDeg: z.number().nullable(),
  fullText: z.string(),
  lines: z.array(ocrLineSchema),
});

const ocrDocumentResultSchema = z.object({
  evidenceId: z.string(),
  caseId: z.string(),
  engine: z.string(),
  totalDurationMs: z.number(),
  pageCount: z.number(),
  wordCount: z.number(),
  pages: z.array(ocrPageResultSchema),
  completedAt: z.string(),
});
export type OcrDocumentResultDto = z.infer<typeof ocrDocumentResultSchema>;

const pdfPageWarningSchema = z.object({
  pageNumber: z.number(),
  chosenSource: z.string(),
  flags: z.array(z.string()),
  visualDivergence: z.number(),
  embeddedNumericTokens: z.array(z.string()),
  visualNumericTokens: z.array(z.string()),
});
export type PdfPageWarningDto = z.infer<typeof pdfPageWarningSchema>;

export const structuredTableSchema = z.object({
  title: z.string(),
  pageNumber: z.number(),
  headers: z.array(z.string()),
  rows: z.array(z.array(z.string())),
  truncated: z.boolean().optional(),
});
export type StructuredTableDto = z.infer<typeof structuredTableSchema>;

const clockSkewModelSchema = z.object({
  sourceClockId: z.string(),
  offsetMs: z.number(),
  uncertaintyMs: z.number().nonnegative(),
  driftPpm: z.number().nonnegative(),
  elapsedFromAnchorMs: z.number(),
});
export type ClockSkewModelDto = z.infer<typeof clockSkewModelSchema>;

const tzCertaintySchema = z.enum([
  'explicit_utc',
  'explicit_offset',
  'local_ambiguous_dst',
  'unknown_tz',
]);
export type TzCertaintyDto = z.infer<typeof tzCertaintySchema>;

export const uncertainTimestampSchema = z.object({
  rawTimestampStr: z.string(),
  nominalEpochMs: z.number(),
  precisionWindowMs: z.number(),
  tzCertainty: tzCertaintySchema,
  skewModel: clockSkewModelSchema,
});
export type UncertainTimestampDto = z.infer<typeof uncertainTimestampSchema>;

const allenRelationSchema = z.enum([
  'before',
  'meets',
  'overlaps',
  'finished_by',
  'contains',
  'starts',
  'equals',
  'started_by',
  'during',
  'finishes',
  'overlapped_by',
  'met_by',
  'after',
]);
export type AllenRelationDto = z.infer<typeof allenRelationSchema>;

const alibiStatusSchema = z.enum([
  'provably_disjoint_contradiction',
  'ambiguous_verify_clock',
  'consistent_overlap',
  'interval_separation_only',
]);
export type AlibiStatusDto = z.infer<typeof alibiStatusSchema>;

export const alibiEvaluationSchema = z.object({
  status: alibiStatusSchema,
  relation: allenRelationSchema,
  gapMs: z.number(),
  requiredTravelMs: z.number(),
});
export type AlibiEvaluationDto = z.infer<typeof alibiEvaluationSchema>;

const achCellSchema = z.enum(['strong_inconsistent', 'inconsistent', 'neutral', 'consistent']);
export type AchCellDto = z.infer<typeof achCellSchema>;

export const achEvidenceItemSchema = z.object({
  id: z.string(),
  ratings: z.record(z.string(), achCellSchema),
});
export type AchEvidenceItemDto = z.infer<typeof achEvidenceItemSchema>;

const achMatrixResultSchema = z.object({
  inconsistencyScores: z.record(z.string(), z.number()),
  leastInconsistentHypothesis: z.string().nullable(),
  diagnosticEvidenceIds: z.array(z.string()),
});
export type AchMatrixResultDto = z.infer<typeof achMatrixResultSchema>;

const locationWindowSchema = z.object({
  startMs: z.number(),
  endMs: z.number(),
  place: z.string(),
});
export type LocationWindowDto = z.infer<typeof locationWindowSchema>;

const entityMentionSchema = z.object({
  mentionId: z.string(),
  name: z.string(),
  dob: z.string().nullable().optional(),
  city: z.string().nullable().optional(),
  verifiedIdentifier: z.string().nullable().optional(),
  identifierKind: z.string().nullable().optional(),
  locationWindow: locationWindowSchema.nullable().optional(),
});
export type EntityMentionDto = z.infer<typeof entityMentionSchema>;

const fieldWeightSchema = z.object({
  field: z.string(),
  similarity: z.number(),
  log2Weight: z.number(),
});
export type FieldWeightDto = z.infer<typeof fieldWeightSchema>;

const linkClassificationSchema = z.enum([
  'exact_identity',
  'candidate_link',
  'non_match',
  'must_not_link',
]);
export type LinkClassificationDto = z.infer<typeof linkClassificationSchema>;

const candidateLinkSchema = z.object({
  aId: z.string(),
  bId: z.string(),
  totalLog2Weight: z.number(),
  posteriorProbability: z.number(),
  classification: linkClassificationSchema,
  requiresHumanApproval: z.boolean(),
  mustNotLinkReasons: z.array(z.string()),
  fieldWeights: z.array(fieldWeightSchema),
});
export type CandidateLinkDto = z.infer<typeof candidateLinkSchema>;

const linkageClusterSchema = z.object({
  clusterId: z.string(),
  memberIds: z.array(z.string()),
  mustNotLinkViolations: z.number(),
});
export type LinkageClusterDto = z.infer<typeof linkageClusterSchema>;

export const entityResolutionReportSchema = z.object({
  links: z.array(candidateLinkSchema),
  clusters: z.array(linkageClusterSchema),
});
export type EntityResolutionReportDto = z.infer<typeof entityResolutionReportSchema>;

const exifEntrySchema = z.object({
  tag: z.string(),
  value: z.string(),
});

const imageInspectionSchema = z.object({
  width: z.number(),
  height: z.number(),
  aspectRatio: z.number(),
  meanLuminance: z.number(),
  contrastStdDev: z.number(),
  overexposedRatio: z.number(),
  underexposedRatio: z.number(),
  sharpnessLaplacianVar: z.number(),
  blurAssessment: z.string(),
  dhashHex: z.string(),
  hasGpsMetadata: z.boolean(),
  exif: z.array(exifEntrySchema),
});
export type ImageInspectionDto = z.infer<typeof imageInspectionSchema>;

const channelModeSchema = z.enum(['all', 'red', 'green', 'blue']);
export type ChannelMode = z.infer<typeof channelModeSchema>;

const redactionMethodSchema = z.enum(['solidBlack', 'pixelate']);

const redactionBoxSchema = z.object({
  rect: normRectSchema,
  method: redactionMethodSchema,
});
export type RedactionBoxDto = z.infer<typeof redactionBoxSchema>;

export const enhancementRecipeSchema = z.object({
  exposureEv: z.number().min(-3).max(3),
  contrast: z.number().min(-100).max(100),
  sharpen: z.number().min(0).max(3),
  rotateDeg: z.number(),
  grayscale: z.boolean(),
  channel: channelModeSchema,
  crop: normRectSchema.nullable(),
  redactions: z.array(redactionBoxSchema),
});
export type EnhancementRecipeDto = z.infer<typeof enhancementRecipeSchema>;

const mediaStreamInfoSchema = z.object({
  index: z.number(),
  codecType: z.string(),
  codecName: z.string(),
  width: z.number().nullable(),
  height: z.number().nullable(),
  frameRate: z.string().nullable(),
  sampleRate: z.string().nullable(),
  channels: z.number().nullable(),
  creationTime: z.string().nullable(),
});

const timestampSourceSchema = z.object({
  source: z.string(),
  value: z.string(),
});

const mediaProbeResultSchema = z.object({
  formatName: z.string(),
  durationSeconds: z.number().nullable(),
  bitRate: z.number().nullable(),
  byteSize: z.number(),
  streams: z.array(mediaStreamInfoSchema),
  timestamps: z.array(timestampSourceSchema),
  timestampConflicts: z.array(z.string()),
});
export type MediaProbeResultDto = z.infer<typeof mediaProbeResultSchema>;

const searchHitSchema = z.object({
  docId: z.string(),
  caseId: z.string(),
  evidenceId: z.string(),
  kind: z.string(),
  title: z.string(),
  snippet: z.string(),
  pageNumber: z.number(),
  sourceLabel: z.string(),
  score: z.number(),
});
export type SearchHitDto = z.infer<typeof searchHitSchema>;

const searchResponseSchema = z.object({
  query: z.string(),
  totalHits: z.number(),
  latencyUs: z.number(),
  hits: z.array(searchHitSchema),
  denseTruncated: z.boolean().optional(),
});
export type SearchResponseDto = z.infer<typeof searchResponseSchema>;

const custodyEventSchema = z.object({
  seq: z.number(),
  id: z.string(),
  caseId: z.string(),
  evidenceId: z.string(),
  action: z.string(),
  actor: z.string(),
  notes: z.string(),
  prevEventHash: z.string(),
  eventHash: z.string(),
  timestamp: z.string(),
});
export type CustodyEventDto = z.infer<typeof custodyEventSchema>;

const auditRecordSchema = z.object({
  seq: z.number(),
  id: z.string(),
  caseId: z.string().nullable(),
  actor: z.string(),
  action: z.string(),
  resource: z.string(),
  outcome: z.string(),
  detailsJson: z.record(z.string(), z.unknown()),
  prevHash: z.string(),
  recordHash: z.string(),
  timestamp: z.string(),
});
export type AuditRecordDto = z.infer<typeof auditRecordSchema>;

const integrityCheckItemSchema = z.object({
  evidenceId: z.string(),
  originalFilename: z.string(),
  ok: z.boolean(),
  expectedBlake3: z.string(),
  actualBlake3: z.string().nullable(),
  expectedSha256: z.string(),
  actualSha256: z.string().nullable(),
  detail: z.string(),
});

const chainVerificationSchema = z.object({
  valid: z.boolean(),
  eventCount: z.number(),
  brokenAtSeq: z.number().nullable(),
  detail: z.string(),
});

export const fre902CertificationSchema = z.object({
  ruleBasis: z.string(),
  hashAlgorithms: z.array(z.string()),
  merkleAlgorithm: z.string(),
  toolName: z.string(),
  toolVersion: z.string(),
  evidenceCount: z.number(),
  custodyEventCount: z.number(),
  custodyChainValid: z.boolean(),
  auditChainValid: z.boolean(),
  isSyntheticDemo: z.boolean(),
});
export type Fre902CertificationDto = z.infer<typeof fre902CertificationSchema>;

export const findingRecordSchema = z.object({
  id: z.string(),
  caseId: z.string(),
  summary: z.string(),
  epistemicStatus: epistemicStatusSchema,
  evidenceIds: z.array(z.string()),
  methodology: z.string(),
  createdBy: z.string(),
  requiresHumanReview: z.boolean(),
  createdAt: z.string(),
});
export type FindingRecordDto = z.infer<typeof findingRecordSchema>;

const humanReviewStatusSchema = z.enum(['verified', 'corroborated', 'conflicting', 'unknown']);
export type HumanReviewStatus = z.infer<typeof humanReviewStatusSchema>;

export const humanReviewInputSchema = z.object({
  caseId: z.string().min(1),
  messageId: z.string().min(1),
  requiredEvidenceIds: z.array(z.string().min(1)).min(1),
  viewedEvidenceIds: z.array(z.string().min(1)),
  rationale: z.string().trim().min(24),
  epistemicStatus: humanReviewStatusSchema,
});
export type HumanReviewInputDto = z.infer<typeof humanReviewInputSchema>;

const integrityReportSchema = z.object({
  caseId: z.string(),
  checkedAt: z.string(),
  totalFiles: z.number(),
  verifiedFiles: z.number(),
  checks: z.array(integrityCheckItemSchema),
  chainVerification: chainVerificationSchema,
});
export type IntegrityReportDto = z.infer<typeof integrityReportSchema>;

const executionStepSchema = z.object({
  id: z.string(),
  label: z.string(),
  engine: z.string(),
  status: z.string(),
  durationMs: z.number(),
  detail: z.string().nullable(),
});

const conversationRecordSchema = z.object({
  id: z.string(),
  caseId: z.string(),
  title: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ConversationRecordDto = z.infer<typeof conversationRecordSchema>;

const chatMessageSchema = z.object({
  id: z.string(),
  conversationId: z.string(),
  role: z.string(),
  content: z.string(),
  steps: z.array(executionStepSchema),
  citations: z.array(z.string()),
  epistemicStatus: epistemicStatusSchema.nullable(),
  createdAt: z.string(),
});
export type ChatMessageDto = z.infer<typeof chatMessageSchema>;

const workspaceArtifactSchema = z.object({
  id: z.string(),
  caseId: z.string(),
  kind: artifactKindSchema,
  title: z.string(),
  evidenceId: z.string().nullable(),
  payloadJson: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type WorkspaceArtifactDto = z.infer<typeof workspaceArtifactSchema>;

const artifactAnnotationSchema = z.object({
  id: z.string(),
  artifactId: z.string(),
  caseId: z.string(),
  author: z.string(),
  note: z.string(),
  bounds: normRectSchema.nullable(),
  createdAt: z.string(),
});
export type ArtifactAnnotationDto = z.infer<typeof artifactAnnotationSchema>;

export const aiProviderConfigSchema = z.object({
  providerKind: aiProviderKindSchema,
  baseUrl: z.string(),
  model: z.string(),
  allowExternalForNonRestricted: z.boolean(),
  hasApiKey: z.boolean(),
});
export type AiProviderConfigDto = z.infer<typeof aiProviderConfigSchema>;

export const tregConnectorConfigSchema = z.object({
  enabled: z.boolean(),
  baseUrl: z.string(),
  maxCostUsd: z.number().min(0).max(1),
  allowExternalForNonRestricted: z.boolean(),
  hasToken: z.boolean(),
});
export type TregConnectorConfigDto = z.infer<typeof tregConnectorConfigSchema>;

const tregOperationSchema = z.enum([
  'peopleSearch',
  'peopleEnrich',
  'identityResolve',
  'emailVerify',
  'companyEnrich',
  'companyAutocompleteFree',
  'domainWhois',
  'webSearch',
]);

const tregResearchRecordSchema = z.object({
  id: z.string(),
  title: z.string(),
  subtitle: z.string().nullable(),
  summary: z.string().nullable(),
  url: z.string().nullable(),
  email: z.string().nullable(),
  emailVerdict: z.string().nullable(),
  domain: z.string().nullable(),
  sourceLabel: z.string(),
});

const tregResearchStatusSchema = z.enum([
  'ok',
  'empty',
  'unconfigured',
  'invalidRequest',
  'policyBlocked',
  'optedOut',
  'budgetExceeded',
  'upstreamError',
]);

const tregResearchResponseSchema = z.object({
  ok: z.boolean(),
  status: tregResearchStatusSchema,
  operation: tregOperationSchema,
  endpointId: z.string(),
  servedBy: z.string().nullable(),
  callId: z.string().nullable(),
  costMicro: z.number().int().nullable(),
  resultState: z.string().nullable(),
  optedOutRows: z.number().int().min(0),
  verificationVerdict: z.string().nullable(),
  domainMatch: z.boolean().nullable(),
  epistemicStatus: z.literal('reported'),
  requiresHumanReview: z.literal(true),
  message: z.string(),
  records: z.array(tregResearchRecordSchema),
  rawPreview: z.string().nullable(),
  fetchedAt: z.string(),
});

export const tregResearchRunResultSchema = z.object({
  outcome: tregResearchResponseSchema,
  artifact: workspaceArtifactSchema,
});
export type TregResearchRunResultDto = z.infer<typeof tregResearchRunResultSchema>;

const ocrEngineStatusSchema = z.object({
  id: z.string(),
  name: z.string(),
  available: z.boolean(),
  supportsPdf: z.boolean(),
  hardwareAccelerated: z.boolean(),
  detail: z.string(),
});

const mediaToolAvailabilitySchema = z.object({
  ffprobeAvailable: z.boolean(),
  ffmpegAvailable: z.boolean(),
  ffprobeVersion: z.string().nullable(),
  ffmpegVersion: z.string().nullable(),
});

const systemStatusSchema = z.object({
  runtime: z.string(),
  os: z.string(),
  cpuThreads: z.number(),
  dataDir: z.string(),
  vaultRoot: z.string(),
  ocrEngines: z.array(ocrEngineStatusSchema),
  mediaTools: mediaToolAvailabilitySchema,
  providerConfig: aiProviderConfigSchema,
  tregConfig: tregConnectorConfigSchema,
});
export type SystemStatusDto = z.infer<typeof systemStatusSchema>;

const ocrBenchmarkResultSchema = z.object({
  engine: z.string(),
  pagesProcessed: z.number(),
  totalMs: z.number(),
  avgMsPerPage: z.number(),
  pagesPerSecond: z.number(),
  tokenRecallPct: z.number(),
  sampleRecognizedText: z.string(),
});
export type OcrBenchmarkResultDto = z.infer<typeof ocrBenchmarkResultSchema>;

const progressEventSchema = z.object({
  jobId: z.string(),
  phase: z.string(),
  completed: z.number(),
  total: z.number(),
  message: z.string(),
  done: z.boolean(),
});
export type ProgressEventDto = z.infer<typeof progressEventSchema>;

const harnessRunResponseSchema = z.object({
  userMessage: chatMessageSchema,
  assistantMessage: chatMessageSchema,
  openedArtifacts: z.array(workspaceArtifactSchema),
  providerUsed: z.string(),
  policyBlockedExternal: z.boolean(),
});
export type HarnessRunResponseDto = z.infer<typeof harnessRunResponseSchema>;

const evidenceDetailResponseSchema = z.object({
  item: evidenceItemSchema,
  ocrResult: ocrDocumentResultSchema.nullable(),
  derivedArtifacts: z.array(derivedArtifactSchema),
  custodyEvents: z.array(custodyEventSchema),
});
export type EvidenceDetailResponseDto = z.infer<typeof evidenceDetailResponseSchema>;
