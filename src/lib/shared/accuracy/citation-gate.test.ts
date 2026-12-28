import { describe, expect, it } from 'vitest';
import {
  decomposeAtomicClaims,
  detectContraFactualPremise,
  runCitationVerificationGate,
  type VaultDocument,
  verifyAtomicClaim,
  verifyCitationAnchor,
} from './citation-gate.ts';

const HASH_A = 'a1b2c3d4e5f60718293a4b5c6d7e8f901234567890abcdef1234567890abcdef';
const DOC_A_TEXT =
  'The badge-access log EV-0091 places Dunn off-site at 18:40 on 2026-01-09. Invoice DE-1183 dated 2026-01-05 totals $10,000.';

function makeVault(): Map<string, VaultDocument> {
  return new Map([
    [
      'EV-0091',
      {
        evidenceId: 'EV-0091',
        sha256: HASH_A,
        text: DOC_A_TEXT,
      },
    ],
  ]);
}

describe('citation-gate', () => {
  it('splits prose into atomic claims without breaking legal abbreviations', () => {
    const claims = decomposeAtomicClaims(
      'Under 18 U.S.C. § 666, Dr. Smith met on Jan. 9. The invoice totaled $10,000.',
    );
    expect(claims).toHaveLength(2);
    expect(claims[0]).toContain('18 U.S.C. § 666');
    expect(claims[0]).toContain('Jan. 9.');
    expect(claims[1]).toBe('The invoice totaled $10,000.');
    expect(decomposeAtomicClaims('   ')).toEqual([]);
  });

  it('verifies exact vault byte spans and catches missing, hash, and span mismatches', () => {
    const vault = makeVault();
    const quoted = 'places Dunn off-site at 18:40 on 2026-01-09.';
    const start = DOC_A_TEXT.indexOf(quoted);
    const end = start + quoted.length;

    expect(
      verifyCitationAnchor(
        {
          evidenceId: 'EV-0091',
          sha256Prefix: HASH_A.slice(0, 12),
          charStart: start,
          charEnd: end,
          quotedText: quoted,
        },
        vault,
      ).ok,
    ).toBe(true);

    expect(
      verifyCitationAnchor(
        {
          evidenceId: 'MISSING',
          sha256Prefix: HASH_A.slice(0, 12),
          charStart: 0,
          charEnd: 10,
          quotedText: 'anything',
        },
        vault,
      ).status,
    ).toBe('missing_evidence');

    expect(
      verifyCitationAnchor(
        {
          evidenceId: 'EV-0091',
          sha256Prefix: 'deadbeef',
          charStart: start,
          charEnd: end,
          quotedText: quoted,
        },
        vault,
      ).status,
    ).toBe('hash_mismatch');

    expect(
      verifyCitationAnchor(
        {
          evidenceId: 'EV-0091',
          sha256Prefix: HASH_A.slice(0, 8),
          charStart: start,
          charEnd: end,
          quotedText: 'places Dunn present at 18:40 on 2026-01-09.',
        },
        vault,
      ).status,
    ).toBe('span_mismatch');
  });

  it('quarantines uncited, polarity-flipped, numeric-swapped, and low-overlap claims', () => {
    const vault = makeVault();
    const quote = 'places Dunn off-site at 18:40 on 2026-01-09.';
    const start = DOC_A_TEXT.indexOf(quote);
    const anchor = {
      evidenceId: 'EV-0091',
      sha256Prefix: HASH_A.slice(0, 12),
      charStart: start,
      charEnd: start + quote.length,
      quotedText: quote,
    };

    expect(
      verifyAtomicClaim({ claimId: 'c0', text: 'Dunn left.', citations: [] }, vault).status,
    ).toBe('quarantined_no_citation');

    const flipped = verifyAtomicClaim(
      { claimId: 'c1', text: 'Dunn was present at 18:40 on 2026-01-09.', citations: [anchor] },
      vault,
    );
    expect(flipped.status).toBe('quarantined_unsupported_entailment');
    expect(flipped.reasons).toContain('presence_polarity_conflict');

    const badNum = verifyAtomicClaim(
      { claimId: 'c2', text: 'Dunn was off-site at 19:40 on 2026-01-09.', citations: [anchor] },
      vault,
    );
    expect(badNum.status).toBe('quarantined_unsupported_entailment');
    expect(badNum.reasons).toContain('unsupported_number:19');

    const supported = verifyAtomicClaim(
      { claimId: 'c3', text: 'Dunn was off-site at 18:40 on 2026-01-09.', citations: [anchor] },
      vault,
    );
    expect(supported.status).toBe('verified_supported');

    const report = runCitationVerificationGate(
      [
        { claimId: 'c3', text: 'Dunn was off-site at 18:40 on 2026-01-09.', citations: [anchor] },
        { claimId: 'c1', text: 'Dunn was present at 18:40 on 2026-01-09.', citations: [anchor] },
      ],
      vault,
    );
    expect(report.byteSpanValidityRate).toBe(1);
    expect(report.verifiedClaims).toHaveLength(1);
    expect(report.quarantinedClaims).toHaveLength(1);
    expect(report.canExportToLegalFiling).toBe(false);

    const cleanReport = runCitationVerificationGate(
      [{ claimId: 'c3', text: 'Dunn was off-site at 18:40 on 2026-01-09.', citations: [anchor] }],
      vault,
    );
    expect(cleanReport.canExportToLegalFiling).toBe(true);
  });

  it('detects contra-factual user premises against retrieved evidence', () => {
    const check = detectContraFactualPremise('Why was Dunn present at the vote?', [
      { evidenceId: 'EV-0091', text: 'Badge log confirms Dunn was off-site at 18:40.' },
    ]);
    expect(check.contradicted).toBe(true);
    expect(check.conflictingEvidenceIds).toEqual(['EV-0091']);

    const numConflict = detectContraFactualPremise('Why did invoice 8812 total $1,000?', [
      { evidenceId: 'DE-1183', text: 'Vendor invoice 8812 totals $10,000.' },
    ]);
    expect(numConflict.contradicted).toBe(true);

    const clean = detectContraFactualPremise('When did invoice 8812 arrive?', [
      { evidenceId: 'EV-0091', text: 'Badge log confirms Dunn was off-site at 18:40.' },
    ]);
    expect(clean.contradicted).toBe(false);
  });

  it('matches complete ungrouped currency amounts so $100 cannot verify against $10000', () => {
    const text = 'Invoice total $10000.';
    const vault = new Map<string, VaultDocument>([
      ['EV-10K', { evidenceId: 'EV-10K', sha256: HASH_A, text }],
    ]);
    const anchor = {
      evidenceId: 'EV-10K',
      sha256Prefix: HASH_A.slice(0, 12),
      charStart: 0,
      charEnd: text.length,
      quotedText: text,
    };

    const mismatch = runCitationVerificationGate(
      [{ claimId: 'c-bad', text: 'Invoice total $100.', citations: [anchor] }],
      vault,
    );
    expect(mismatch.results[0]?.status).toBe('quarantined_unsupported_entailment');
    expect(mismatch.canExportToLegalFiling).toBe(false);

    const exact = runCitationVerificationGate(
      [{ claimId: 'c-ok', text: 'Invoice total $10000.', citations: [anchor] }],
      vault,
    );
    expect(exact.results[0]?.status).toBe('verified_supported');
    expect(exact.canExportToLegalFiling).toBe(true);
  });

  it('matches non-currency decimals completely and detects negated payment predicates', () => {
    const weightText = 'The measured weight was 12.34 kg.';
    const weightVault = new Map<string, VaultDocument>([
      ['EV-WT', { evidenceId: 'EV-WT', sha256: HASH_A, text: weightText }],
    ]);
    const weightAnchor = {
      evidenceId: 'EV-WT',
      sha256Prefix: HASH_A.slice(0, 12),
      charStart: 0,
      charEnd: weightText.length,
      quotedText: weightText,
    };

    const swapped = runCitationVerificationGate(
      [
        {
          claimId: 'c-wt-bad',
          text: 'The measured weight was 34.12 kg.',
          citations: [weightAnchor],
        },
      ],
      weightVault,
    );
    expect(swapped.results[0]?.status).toBe('quarantined_unsupported_entailment');
    expect(swapped.canExportToLegalFiling).toBe(false);

    const matched = runCitationVerificationGate(
      [
        {
          claimId: 'c-wt-ok',
          text: 'The measured weight was 12.34 kg.',
          citations: [weightAnchor],
        },
      ],
      weightVault,
    );
    expect(matched.results[0]?.status).toBe('verified_supported');

    const paidText = 'The invoice was paid.';
    const paidVault = new Map<string, VaultDocument>([
      ['EV-PAY', { evidenceId: 'EV-PAY', sha256: HASH_A, text: paidText }],
    ]);
    const paidAnchor = {
      evidenceId: 'EV-PAY',
      sha256Prefix: HASH_A.slice(0, 12),
      charStart: 0,
      charEnd: paidText.length,
      quotedText: paidText,
    };

    const negated = runCitationVerificationGate(
      [{ claimId: 'c-pay-bad', text: 'The invoice was not paid.', citations: [paidAnchor] }],
      paidVault,
    );
    expect(negated.results[0]?.status).toBe('quarantined_unsupported_entailment');
    expect(negated.results[0]?.reasons).toContain('payment_polarity_conflict');
    expect(negated.canExportToLegalFiling).toBe(false);
  });
});
