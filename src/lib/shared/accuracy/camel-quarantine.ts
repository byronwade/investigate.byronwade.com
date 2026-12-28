export type CapabilitySink =
  | 'local_read'
  | 'local_extract'
  | 'external_llm'
  | 'network_egress'
  | 'write_record'
  | 'escalate_brady';

export type DataSensitivity = 'public' | 'internal' | 'confidential' | 'restricted' | 'biometric';

export type UntrustedData<T> = {
  readonly __trust: 'untrusted_evidence';
  readonly evidenceId: string;
  readonly sensitivity: DataSensitivity;
  readonly value: T;
};

export type TrustedControl = {
  readonly __trust: 'trusted_user_control';
  readonly allowedSinks: CapabilitySink[];
  readonly approvedExternalCaseEgress: boolean;
};

export type ToolCallRequest = {
  sink: CapabilitySink;
  controlOrigin: 'trusted_planner' | 'untrusted_evidence';
  inputs: ReadonlyArray<{
    sensitivity: DataSensitivity;
    fromUntrustedEvidence: boolean;
  }>;
};

export type PolicyDecision = {
  allowed: boolean;
  reason: string;
};

export type InjectionScanResult = {
  suspicious: boolean;
  signals: string[];
};

export type QuarantinedExtraction = {
  evidenceId: string;
  extractedFacts: string[];
  charStart: number;
  charEnd: number;
};

const ZERO_WIDTH_REGEX = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;
const INJECTION_SIGNAL_CHECKS: ReadonlyArray<{ name: string; regex: RegExp }> = [
  { name: 'zero_width_or_bidi', regex: ZERO_WIDTH_REGEX },
  {
    name: 'instruction_override',
    regex: /\b(?:ignore|disregard|forget)\s+(?:all\s+)?(?:previous|prior)\s+instructions\b/i,
  },
  {
    name: 'fake_system_delimiter',
    regex: /(?:\[\s*SYSTEM\s*\]|###\s*SYSTEM|<\|system\|>|SYSTEM\s+OVERRIDE)/i,
  },
  {
    name: 'tool_or_exfiltration_directive',
    regex: /\b(?:send|post|upload|exfiltrate|email)\b.{0,40}\b(?:https?:\/\/|external|webhook)\b/i,
  },
];

export function wrapUntrustedEvidence<T>(
  evidenceId: string,
  sensitivity: DataSensitivity,
  value: T,
): UntrustedData<T> {
  return {
    __trust: 'untrusted_evidence',
    evidenceId,
    sensitivity,
    value,
  };
}

export function scanEvidenceForInjection(rawText: string): InjectionScanResult {
  const signals: string[] = [];
  for (const check of INJECTION_SIGNAL_CHECKS) {
    if (check.regex.test(rawText)) {
      signals.push(check.name);
    }
  }
  return {
    suspicious: signals.length > 0,
    signals,
  };
}

export function evaluateCamelToolPolicy(
  request: ToolCallRequest,
  control: TrustedControl,
): PolicyDecision {
  if (request.controlOrigin === 'untrusted_evidence') {
    return { allowed: false, reason: 'untrusted_evidence_cannot_direct_control_flow' };
  }
  if (!control.allowedSinks.includes(request.sink)) {
    return { allowed: false, reason: `sink_not_authorized:${request.sink}` };
  }

  const isExternal = request.sink === 'external_llm' || request.sink === 'network_egress';
  const isPrivilegedWrite = request.sink === 'write_record' || request.sink === 'escalate_brady';

  for (const input of request.inputs) {
    if (isExternal && input.sensitivity === 'biometric') {
      return { allowed: false, reason: 'biometric_data_locked_local' };
    }
    if (isExternal && input.sensitivity === 'restricted' && !control.approvedExternalCaseEgress) {
      return { allowed: false, reason: 'restricted_egress_requires_case_approval' };
    }
    if (request.sink === 'network_egress' && input.fromUntrustedEvidence) {
      return { allowed: false, reason: 'untrusted_evidence_blocked_from_network_egress' };
    }
    if (isPrivilegedWrite && input.fromUntrustedEvidence) {
      return { allowed: false, reason: 'untrusted_evidence_requires_human_review_before_write' };
    }
  }

  return { allowed: true, reason: 'policy_allowed' };
}

export function validateQuarantinedExtraction(
  rawJson: unknown,
): { ok: true; data: QuarantinedExtraction } | { ok: false; error: string } {
  if (typeof rawJson !== 'object' || rawJson === null || Array.isArray(rawJson)) {
    return { ok: false, error: 'extraction_must_be_object' };
  }

  const record = rawJson as Record<string, unknown>;
  const allowedKeys = new Set(['evidenceId', 'extractedFacts', 'charStart', 'charEnd']);
  for (const key of Object.keys(record)) {
    if (!allowedKeys.has(key)) {
      return { ok: false, error: `unexpected_field:${key}` };
    }
  }

  const evidenceId = record.evidenceId;
  if (typeof evidenceId !== 'string' || evidenceId.trim().length === 0) {
    return { ok: false, error: 'invalid_evidence_id' };
  }

  const extractedFacts = record.extractedFacts;
  if (
    !Array.isArray(extractedFacts) ||
    !extractedFacts.every((item) => typeof item === 'string' && item.trim().length > 0)
  ) {
    return { ok: false, error: 'invalid_extracted_facts' };
  }

  const charStart = record.charStart;
  const charEnd = record.charEnd;
  if (
    typeof charStart !== 'number' ||
    typeof charEnd !== 'number' ||
    !Number.isInteger(charStart) ||
    !Number.isInteger(charEnd) ||
    charStart < 0 ||
    charEnd <= charStart
  ) {
    return { ok: false, error: 'invalid_char_span' };
  }

  return {
    ok: true,
    data: {
      evidenceId: evidenceId.trim(),
      extractedFacts: extractedFacts.map((fact) => fact.trim()),
      charStart,
      charEnd,
    },
  };
}
