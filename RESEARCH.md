# Investigate Research Agenda

**Maturity:** Design

This agenda governs research priorities for Investigate. The [V1 research engine](research/README.md)
currently implements a bounded synthetic integrity-verification protocol with execution **disabled**
by default. Changing priorities does not start workers, authorize provider spend, or establish any
product capability.

## Standing priorities

| Direction | Open question | Evidence that would matter |
| --- | --- | --- |
| Tamper-evident custody representation | When does content-defined segmentation recover more verified links than flat block hashing? | Explicit canonical model, paired counts, independent verification, and metadata overhead accounting. |
| Timeline consistency and ordering proofs | Which boundary markers stay stable under interior timeline insertions? | Matched synthetic and redacted real traces with explicit clock-uncertainty controls. |
| Cross-reference integrity under mutation | How should append-heavy records isolate tail invalidation without excessive metadata? | Byte/link recovery counts alongside final-segment invalidation and proof size. |
| Exact identity versus similarity signals | Which conformance tests catch accidental conflation of similarity with verified proof? | Positive, near-match, and tampered test vectors tied to immutable digests. |
| Reproducible bounded review workflows | How small can the auditable chain remain while preserving full replay and rollback? | Tested offline backup restoration, signature verification, and negative-finding retention. |

## Selecting investigations

1. Review prior records in [research/index.jsonl](research/index.jsonl), including negative
   results and failed attempts, before reserving a new `INV-RES-NNNN` ID.
2. State a testable claim, competing hypothesis, baseline, controls, falsification condition, and
   stopping limit before examining outcomes.
3. Evaluate feasibility, measurement quality, novelty, and comparative advantage separately.
   Preserve negative results intact.
4. Require independent verification before accepting a claim, and separate scientific review from
   public disclosure and product changes.

## Current boundary

- Execution starts disabled in all four layers (`research/engine.py`, `research/assisted/`,
  `research/release/openai_check.py`, and `research/publication/`).
- The web application in `src/` stays independent of Python, SQLite research ledgers, model
  providers, and credentials.
- `INV-RES-0001` (`INV-RES-0001-R01`) is a proposed question awaiting independent review. Zero
  experimental runs are published.

## Reproducible evaluation rules

1. Separate measured, simulated, modeled, and untested statements.
2. Tie every quantitative claim to a machine-readable manifest, commit SHA, toolchain, and seed.
3. Report negative findings and fixture reversals alongside positive panel means.
4. Do not extrapolate synthetic control fixtures to operational or forensic accuracy claims.

## Offline verification

```sh
python -B -E -m unittest discover -s research -v
python -B -I -m unittest discover -s research/release -v
node research/verify-evidence.mjs
pnpm research:operator:build
```

See [docs/research/README.md](docs/research/README.md),
[docs/architecture/research-engine.md](docs/architecture/research-engine.md), and
[docs/decisions/0014-research-engine-and-publication.md](docs/decisions/0014-research-engine-and-publication.md).
