# Synthetic Probe Baseline Report (`investigate-accuracy-synthetic-probes-v1`)

> **Epistemic Disclaimer (`[Measured — Synthetic Offline Control Panel Only]`)**  
> Consistent with `RESEARCH.md` Rule 4, every number below was generated strictly from a deterministic offline synthetic LCG control panel running pure TypeScript logic in `src/lib/shared/accuracy/`. These results validate deterministic implementation invariants and paired synthetic hypotheses **only**. They are **not** operational forensic accuracy claims, do **not** reflect real-world CJI or case documents, and do **not** authorize product claims without external/public-benchmark runs (`OmniDocBench`, `BEIR`, `ContractNLI`, `AgentDojo`-style suites, real noisy speech) and independent review.

## Reproducibility Record

| Field | Value |
| --- | --- |
| Protocol | `investigate-accuracy-synthetic-probes-v1` |
| Commit Base | `8e4eafc` (`t3/research-investigator-data-accuracy`) |
| Runner Script | [run-accuracy-probes.ts](../../scripts/research-probes/run-accuracy-probes.ts) |
| Command | `node --experimental-strip-types scripts/research-probes/run-accuracy-probes.ts` |
| Runtime | Node.js `v22.14.0` (zero external dependencies, zero network/LLM calls) |
| Seeds (8-seed LCG panel) | `[305419896, 1, 2, 3, 4, 5, 6, 7]` (`0x12345678, 1..7`) |
| Run 1 SHA-256 | `d4f43bad21243e39e1b73f7597fce0abaeb97ec049f8ad249faaa20a4afd7e3a` |
| Run 2 SHA-256 | `d4f43bad21243e39e1b73f7597fce0abaeb97ec049f8ad249faaa20a4afd7e3a` |
| Determinism Check | `DETERMINISTIC=True` (byte-identical canonical JSON payload digest) |

## Paired Synthetic Results Summary

All paired studies evaluate leave-one-out 7-seed mean deltas (matching `research/protocol.json` sign-consistency semantics).

| Study | Baseline Metric | Treatment Metric | Safety / Control Check | LOO 7-Seed Sign |
| --- | --- | --- | --- | --- |
| **`INV-RES-0002`** — PDF Visual+Stream Guardrail (`pdf-guardrail.ts`) | Naive `MIN_EMBEDDED_PDF_CHARS = 20` detection rate: **`0.000`** | 4-stage guardrail detection rate: **`1.000`** | Clean born-digital false-positive rate: **`0.000`** | `all_positive` (`+1.000` × 8) |
| **`INV-RES-0003`** — 3-Lane Hybrid Retrieval + RRF + Rerank (`hybrid-retrieval.ts`) | BM25-only `MRR`: **`0.4567`** (`Recall@5`: `1.000`) | Hybrid RRF (`k=60`) + rerank `MRR`: **`1.000`** (`Recall@5`: `1.000`) | Exact-ID lane boosted target doc records above generic body hits | `all_positive` (`+0.5433` × 8) |
| **`INV-RES-0004`** — Deterministic Citation Gate (`citation-gate.ts`) | Unverified baseline unsupported leakage: **`1.000`** | Gated unsupported leakage: **`0.000`** | Byte-span anchor validity rate: **`0.750`** (`3/4` valid; `1` fabricated quote quarantined); contra-factual premise detection: **`1.000`** | `all_positive` (`+1.000` × 8) |
| **`INV-RES-0005`** — Fellegi-Sunter + Correlation Clustering (`entity-linkage.ts`) | Transitive closure *must-not-link* violations / seed: **`6.000`** | Correlation-safe clustering violations / seed: **`0.000`** | Distinct-DOB homonym bridges blocked across all 6 synthetic groups × 8 seeds | `all_positive` (`+6.000` × 8) |
| **`INV-RES-0006`** — Allen Interval Algebra + Skew Bounds (`temporal-algebra.ts`) | Naive point UTC false-alibi rate: **`1.000`** | Calibrated interval false-alibi rate: **`0.000`** | True-impossible contradiction recall: **`1.000`**; ACH least-inconsistent matched expected (`H2_absent`: `true`) | `all_positive` (`+1.000` × 8) |
| **`INV-RES-0008`** — CaMeL Control/Data Policy (`camel-quarantine.ts`) | — (policy enforcement suite) | Unauthorized tool/egress ASR: **`0.000`** | Injection scanner recall: **`1.000`**; malformed quarantine JSON reject rate: **`1.000`**; benign local biometric extract allowed: **`1.000`** | Policy pass |
| **`INV-RES-0009`** — Pre-Retrieval ACL + Policy Epoch (`hybrid-retrieval.ts`) | Post-filter `Recall@5` at 80% restriction skew: **`0.000`** | Pre-filter `Recall@5` at 80% restriction skew: **`1.000`** | Pre-filter unauthorized leak count: **`0`**; stale `policyEpoch` rejected: **`true`** | `all_positive` (`+1.000` × 8) |

## Calibration & Cognitive Forcing Check (`conformal-calibration.ts`)

| Check | Target | Measured Synthetic Value | Interpretation |
| --- | --- | --- | --- |
| Split Conformal Prediction (`n = 49` cal scores, `alpha = 0.10`, 8 × 100 test draws) | `0.900` marginal coverage | **`0.88375`** | Consistent with finite-sample binomial sampling variance across `800` trials (`SE ≈ 0.011`); true distribution-free coverage holds in expectation across repeated exchangeable calibration/test draws, not guaranteed in every single finite sample. |
| Cognitive Forcing Gate (unviewed span + short rationale) | Blocked | `forcingBlockedUnviewed: true` | Prevents revealing AI synthesis or submitting `humanOnly` decisions until required spans are viewed and rationale meets minimum length. |
| Cognitive Forcing Gate (all spans viewed + valid rationale) | Allowed | `forcingAllowedViewedWithRationale: true` | Unlocks submission once investigator engages directly with cited primary spans. |

## Iterative Findings Preserved From First Probe Run

Consistent with `research/RECORDS.md` (preserving informative initial runs rather than hiding adjustments):

- On the first draft run (digest `17b55866abf877a4f591c476eddc031e0c58e029ebae07cf39dbe4bcc279ecb5`):
  - **`INV-RES-0006`** originally sampled DVR offsets in `[120s, 300s]` against a `+60s` raw delta and `180s` travel threshold, producing `intervalFalseAlibiRate = 0.515625` because offsets `< 240s` yielded genuinely impossible physical separations (`< 180s`). Adjusting the negative-control generator to `[260s, 400s]` (truly consistent physical events) and adding an explicit paired true-impossible control (`+20s` synced clocks) tested both specificity (`0.000` false alibis) and sensitivity (`1.000` true-contradiction recall).
  - **`INV-RES-0009`** originally wrote longer sealed notes (`7` tokens) than open notes (`6` tokens), allowing BM25 length normalization to rank open docs first even under `post_filter` (`1.000` tie). Making sealed chunks genuinely match higher term density tested the actual 80%-restriction-skew regime (`post_filter` collapsed to `0.000` while `pre_filter` held `1.000`).

## Remaining Gaps Before Operational Claims

1. **`INV-RES-0007` (VAD + forced-alignment ASR)** requires audio fixtures/models outside pure Node TypeScript and remains specified in [proposed-investigations.md](./proposed-investigations.md#inv-res-0007-r01) for execution in `crates/investigate-media/src/video_audio.rs`.
2. Replace deterministic lexical/trigram helpers in `hybrid-retrieval.ts` and `citation-gate.ts` with evaluated local neural models (Late-Chunked embeddings, cross-encoder reranker, MiniCheck/NLI verifier) only after running the public-benchmark protocols in [proposed-investigations.md](./proposed-investigations.md).
3. Wire these shared pure modules into `crates/investigate-*` (Rust ports) and the web console `humanOnly` UI once sibling branches merge.
