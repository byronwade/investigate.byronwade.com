# V1 control verification protocol

**Maturity:** Experimental

Protocol definition: [protocol.json](../protocol.json)  
Deterministic probe: [probe.mjs](../probe.mjs)  
Synthetic holdout fixture: [control-case.json](../fixtures/control-case.json)  
Golden reference trace: [golden.json](../fixtures/golden.json)

## Question and hypotheses

- **Question:** For this Investigate synthetic control corpus does structured integrity verification
  recover more verified links after a single-record perturbation than flat record hashing?
- **H₁:** Mean paired verified-link recovery difference is positive.
- **H₀:** Mean paired verified-link recovery difference is zero or negative.
- **Estimand:** `delta = (structured_verified_links - flat_verified_links) / total_links`

## Conditions

1. `custody` — insert one synthetic record at offset `0` (prefix perturbation).
2. `timeline` — insert one synthetic record at `floor(length / 2)` (interior perturbation).
3. `cross-ref` — append one synthetic record at `length` (suffix perturbation).

## Controls and decision rule

- Panel: 8 deterministic 32-bit LCG sequences (`seeds = [0x12345678, 1..7]`, 128 records each).
- Holdout fixture: 48 synthetic records in `research/fixtures/control-case.json`, excluded from the
  panel mean.
- Verification checks: exact parity between `direct` and `incremental` probe traces, exact match to
  `golden.json` on seed 0, contiguous link conservation, SHA-256 segment identity accounting, and
  unchanged/empty controls.
- Decision rule: accept if every leave-one-out 7-input mean is strictly positive; reject if every
  leave-one-out mean is zero or negative; otherwise mark inconclusive.
