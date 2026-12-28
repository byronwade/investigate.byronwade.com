export type VaultDocument = {
  evidenceId: string;
  sha256: string;
  text: string;
};

export type CitationAnchor = {
  evidenceId: string;
  sha256Prefix: string;
  charStart: number;
  charEnd: number;
  quotedText: string;
};

export type AtomicClaim = {
  claimId: string;
  text: string;
  citations: CitationAnchor[];
};

export type ClaimVerificationStatus =
  | 'verified_supported'
  | 'quarantined_no_citation'
  | 'quarantined_anchor_invalid'
  | 'quarantined_unsupported_entailment';

export type ClaimVerificationResult = {
  claimId: string;
  status: ClaimVerificationStatus;
  reasons: string[];
  resolvedSpans: string[];
  supportRatio: number;
};

export type GateReport = {
  results: ClaimVerificationResult[];
  verifiedClaims: ClaimVerificationResult[];
  quarantinedClaims: ClaimVerificationResult[];
  byteSpanValidityRate: number;
  canExportToLegalFiling: boolean;
};

export type PremiseCheckResult = {
  contradicted: boolean;
  conflictingEvidenceIds: string[];
  reason: string;
};

const STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'are',
  'as',
  'at',
  'be',
  'by',
  'for',
  'from',
  'had',
  'has',
  'have',
  'in',
  'is',
  'it',
  'of',
  'on',
  'or',
  'that',
  'the',
  'to',
  'was',
  'were',
  'with',
]);

const ABBREVIATIONS = [
  'U.S.C.',
  'U.S.',
  'No.',
  'Jan.',
  'Feb.',
  'Mar.',
  'Apr.',
  'Aug.',
  'Sept.',
  'Oct.',
  'Nov.',
  'Dec.',
  'Mr.',
  'Ms.',
  'Mrs.',
  'Dr.',
  'St.',
  'Jr.',
  'Sr.',
  'v.',
];

const NUMERIC_TOKEN_REGEX =
  /(?:\$\d{1,3}(?:,\d{3})+(?:\.\d+)?(?!\d)|\$\d+(?:\.\d+)?(?!\d)|\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}\/\d{1,2}\/\d{2,4}\b|\b\d{1,3}(?:,\d{3})+(?:\.\d+)?\b|\b\d+(?:\.\d+)?\b)/g;

const POLARITY_PAIRS: ReadonlyArray<{ positive: RegExp; negative: RegExp; label: string }> = [
  {
    positive: /\b(?:present|attended|on-site|inside)\b/i,
    negative:
      /\b(?:off-site|absent|not\s+(?:present|on-site|inside)|never\s+(?:present|attended)|outside)\b/i,
    label: 'presence_polarity_conflict',
  },
  {
    positive: /\b(?:approved|signed|authorized|confirmed)\b/i,
    negative:
      /\b(?:denied|rejected|unsigned|unauthorized|not\s+(?:approved|signed|authorized|confirmed)|never\s+(?:approved|signed|authorized|confirmed)|declined)\b/i,
    label: 'authorization_polarity_conflict',
  },
  {
    positive: /\b(?:paid|settled|received)\b/i,
    negative:
      /\b(?:unpaid|not\s+(?:paid|settled|received)|never\s+(?:paid|settled|received)|missing|withheld)\b/i,
    label: 'payment_polarity_conflict',
  },
];

function normalizeWhitespace(input: string): string {
  return input.replace(/\s+/g, ' ').trim();
}

function contentWords(text: string): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9§$./-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w));
  return new Set(words);
}

function extractNumbers(text: string): string[] {
  const matches = text.match(NUMERIC_TOKEN_REGEX);
  if (!matches) {
    return [];
  }
  return [...new Set(matches.map((m) => m.replace(/,/g, '').trim()))];
}

export function decomposeAtomicClaims(draftText: string): string[] {
  let masked = draftText.trim();
  if (masked.length === 0) {
    return [];
  }

  for (let i = 0; i < ABBREVIATIONS.length; i += 1) {
    const abbr = ABBREVIATIONS[i];
    if (abbr === undefined) {
      continue;
    }
    const placeholder = abbr.replace(/\./g, '__DOT__');
    masked = masked.split(abbr).join(placeholder);
  }
  masked = masked.replace(/§\s+/g, '§__SPACE__');

  return masked
    .split(/(?<=[.!?])\s+(?=[A-Z0-9§"'])/)
    .map((part) =>
      part
        .replace(/__DOT__/g, '.')
        .replace(/__SPACE__/g, ' ')
        .trim(),
    )
    .filter((part) => part.length > 0);
}

export function verifyCitationAnchor(
  anchor: CitationAnchor,
  vault: ReadonlyMap<string, VaultDocument>,
): {
  ok: boolean;
  status: 'ok' | 'missing_evidence' | 'hash_mismatch' | 'span_mismatch';
  resolvedSpan: string;
} {
  const doc = vault.get(anchor.evidenceId);
  if (!doc) {
    return { ok: false, status: 'missing_evidence', resolvedSpan: '' };
  }
  const prefix = anchor.sha256Prefix.toLowerCase();
  if (prefix.length < 8 || !doc.sha256.toLowerCase().startsWith(prefix)) {
    return { ok: false, status: 'hash_mismatch', resolvedSpan: '' };
  }
  if (
    !Number.isInteger(anchor.charStart) ||
    !Number.isInteger(anchor.charEnd) ||
    anchor.charStart < 0 ||
    anchor.charEnd <= anchor.charStart ||
    anchor.charEnd > doc.text.length
  ) {
    return { ok: false, status: 'span_mismatch', resolvedSpan: '' };
  }
  const resolvedSpan = doc.text.slice(anchor.charStart, anchor.charEnd);
  if (normalizeWhitespace(resolvedSpan) !== normalizeWhitespace(anchor.quotedText)) {
    return { ok: false, status: 'span_mismatch', resolvedSpan };
  }
  return { ok: true, status: 'ok', resolvedSpan };
}

function hasPolarityConflict(claimText: string, evidenceText: string): string | null {
  for (const pair of POLARITY_PAIRS) {
    const negGlobal = new RegExp(pair.negative.source, 'gi');
    const claimNeg = pair.negative.test(claimText);
    const evNeg = pair.negative.test(evidenceText);
    const claimPos = pair.positive.test(claimText.replace(negGlobal, ' ')) && !claimNeg;
    const evPos = pair.positive.test(evidenceText.replace(negGlobal, ' ')) && !evNeg;
    if ((claimPos && evNeg) || (claimNeg && evPos)) {
      return pair.label;
    }
  }
  return null;
}

export function verifyAtomicClaim(
  claim: AtomicClaim,
  vault: ReadonlyMap<string, VaultDocument>,
): ClaimVerificationResult {
  if (claim.citations.length === 0) {
    return {
      claimId: claim.claimId,
      status: 'quarantined_no_citation',
      reasons: ['no_citations_provided'],
      resolvedSpans: [],
      supportRatio: 0,
    };
  }

  const reasons: string[] = [];
  const resolvedSpans: string[] = [];
  let anchorInvalid = false;

  for (const anchor of claim.citations) {
    const check = verifyCitationAnchor(anchor, vault);
    if (!check.ok) {
      anchorInvalid = true;
      reasons.push(`${anchor.evidenceId}:${check.status}`);
    } else {
      resolvedSpans.push(check.resolvedSpan);
    }
  }

  if (anchorInvalid) {
    return {
      claimId: claim.claimId,
      status: 'quarantined_anchor_invalid',
      reasons,
      resolvedSpans,
      supportRatio: 0,
    };
  }

  const combinedEvidence = resolvedSpans.join(' ');
  const claimNums = extractNumbers(claim.text);
  const evidenceNums = new Set(extractNumbers(combinedEvidence));
  for (const num of claimNums) {
    if (!evidenceNums.has(num)) {
      reasons.push(`unsupported_number:${num}`);
    }
  }

  const polarityConflict = hasPolarityConflict(claim.text, combinedEvidence);
  if (polarityConflict !== null) {
    reasons.push(polarityConflict);
  }

  const claimWords = contentWords(claim.text);
  const evWords = contentWords(combinedEvidence);
  let matchedWords = 0;
  for (const word of claimWords) {
    if (evWords.has(word)) {
      matchedWords += 1;
    }
  }
  const supportRatio = claimWords.size === 0 ? 0 : matchedWords / claimWords.size;
  if (supportRatio < 0.5) {
    reasons.push(`low_support_ratio:${supportRatio.toFixed(2)}`);
  }

  if (reasons.length > 0) {
    return {
      claimId: claim.claimId,
      status: 'quarantined_unsupported_entailment',
      reasons,
      resolvedSpans,
      supportRatio,
    };
  }

  return {
    claimId: claim.claimId,
    status: 'verified_supported',
    reasons: [],
    resolvedSpans,
    supportRatio,
  };
}

export function runCitationVerificationGate(
  claims: ReadonlyArray<AtomicClaim>,
  vault: ReadonlyMap<string, VaultDocument>,
): GateReport {
  const results: ClaimVerificationResult[] = [];
  const verifiedClaims: ClaimVerificationResult[] = [];
  const quarantinedClaims: ClaimVerificationResult[] = [];
  let totalAnchors = 0;
  let validAnchors = 0;

  for (const claim of claims) {
    for (const anchor of claim.citations) {
      totalAnchors += 1;
      if (verifyCitationAnchor(anchor, vault).ok) {
        validAnchors += 1;
      }
    }
    const result = verifyAtomicClaim(claim, vault);
    results.push(result);
    if (result.status === 'verified_supported') {
      verifiedClaims.push(result);
    } else {
      quarantinedClaims.push(result);
    }
  }

  const byteSpanValidityRate = totalAnchors === 0 ? 0 : validAnchors / totalAnchors;
  const canExportToLegalFiling = claims.length > 0 && quarantinedClaims.length === 0;

  return {
    results,
    verifiedClaims,
    quarantinedClaims,
    byteSpanValidityRate,
    canExportToLegalFiling,
  };
}

export function detectContraFactualPremise(
  premiseText: string,
  evidenceSpans: ReadonlyArray<{ evidenceId: string; text: string }>,
): PremiseCheckResult {
  const premiseWords = contentWords(premiseText);
  const premiseNums = extractNumbers(premiseText);
  const conflictingEvidenceIds: string[] = [];
  const reasons: string[] = [];

  for (const span of evidenceSpans) {
    const spanWords = contentWords(span.text);
    let sharedEntities = 0;
    for (const word of premiseWords) {
      if (word.length >= 4 && spanWords.has(word)) {
        sharedEntities += 1;
      }
    }
    if (sharedEntities === 0) {
      continue;
    }

    const polarity = hasPolarityConflict(premiseText, span.text);
    if (polarity !== null) {
      conflictingEvidenceIds.push(span.evidenceId);
      reasons.push(`${span.evidenceId}:${polarity}`);
      continue;
    }

    const spanNums = extractNumbers(span.text);
    if (premiseNums.length > 0 && spanNums.length > 0 && sharedEntities >= 1) {
      const spanNumSet = new Set(spanNums);
      const hasMismatch = premiseNums.some((num) => !spanNumSet.has(num));
      if (hasMismatch) {
        conflictingEvidenceIds.push(span.evidenceId);
        reasons.push(`${span.evidenceId}:numeric_premise_conflict`);
      }
    }
  }

  if (conflictingEvidenceIds.length > 0) {
    return {
      contradicted: true,
      conflictingEvidenceIds: [...new Set(conflictingEvidenceIds)],
      reason: reasons.join('; '),
    };
  }

  return {
    contradicted: false,
    conflictingEvidenceIds: [],
    reason: 'no_direct_contradiction_detected',
  };
}
