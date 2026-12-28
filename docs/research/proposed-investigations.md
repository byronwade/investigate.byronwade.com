# Proposed Investigate Research Protocols (`INV-RES-0002` – `INV-RES-0009`)

**Maturity:** Proposal / Registration Drafts — Zero Local Runs Executed Yet  
**Date:** 2026-12-27  
**Companion Architecture Blueprint:** [investigator-data-accuracy-blueprint.md](./investigator-data-accuracy-blueprint.md)

## Governance & Merge-Safety Note

- `INV-RES-0001-R01` is already reserved on branch `t3/inspect-dits-repo` (thread [Port DITS research system to Investigate](t3-thread://v2/3984ba45-55ec-426e-aa87-9f1da0602124/906a30f2-0b4b-4af6-b0c1-3d03cccb4d54)).
- To prevent merge conflicts across active worktrees, this file does **not** edit `RESEARCH.md` or `research/index.jsonl`. Instead, it provides 8 concrete, falsifiable protocol specifications (`INV-RES-0002-R01` through `INV-RES-0009-R01`) plus ready-to-append rows for `RESEARCH.md` and schema-compliant candidate lines for `research/index.jsonl`.
- **Mandatory rules before executing any protocol:**
  1. Offline-reproducible experiments only; use public-domain or synthetic non-CJI corpora (never real case data, CJI, or private PII).
  2. Execution remains **disabled by default** across all four layers (`research/engine.py`, `research/assisted/`, `research/release/openai_check.py`, `research/publication/`).
  3. Freeze protocol SHA-256, toolchain versions, seeds, and held-out splits before inspecting outcomes. Never reuse a spent holdout.
  4. Apply leave-one-out sign checks where panel means are reported, retain all negative results and fixture reversals intact, and require independent verification before accepting any claim or changing product behavior.

---

## Protocol Matrix

| ID | Round | Focus Area | Primary Safety / Accuracy Metric | Target Investigate Module |
| --- | --- | --- | --- | --- |
| `INV-RES-0002` | `R01` | Hybrid visual+stream PDF extraction vs. `MIN_EMBEDDED_PDF_CHARS = 20` | Numeric/date exact-match, table TEDS, hidden-text discrepancy recall | `crates/investigate-media/src/document_intel.rs` |
| `INV-RES-0003` | `R01` | 3-lane hybrid retrieval (exact-ID + BM25 + late-chunked + RRF + rerank) vs. BM25-only | Recall@20, nDCG@10, exact-ID MRR, p95 latency | `crates/investigate-storage/src/search.rs` |
| `INV-RES-0004` | `R01` | Claimify + MiniCheck + byte-span citation gate vs. prompt-only cited RAG | Unsupported-claim leakage rate, ALCE citation precision/recall | `crates/investigate-harness` + chat UI |
| `INV-RES-0005` | `R01` | Fellegi-Sunter + correlation clustering vs. regex / transitive closure | False-merge rate (primary safety), pairwise F1, cluster purity | `crates/investigate-media` / entity graph |
| `INV-RES-0006` | `R01` | Allen Interval Algebra + clock-skew bounds vs. naive UTC point timelines | False-alibi / false-contradiction rate, true-contradiction recall | `crates/investigate-core` timeline model |
| `INV-RES-0007` | `R01` | VAD + forced-alignment ASR (WhisperX pattern) vs. raw ASR | Non-vocal hallucination rate, word-timestamp drift (ms), DER | `crates/investigate-media/src/video_audio.rs` |
| `INV-RES-0008` | `R01` | CaMeL control/data separation vs. delimiter framing (`frame_untrusted_content`) | Attack Success Rate (ASR), benign task utility | `crates/investigate-harness/src/orchestrator.rs` |
| `INV-RES-0009` | `R01` | Pre-retrieval compartment ACL filtering vs. post-retrieval filtering | Unauthorized leak rate (zero tolerance), Recall@k, count/timing leakage | `crates/investigate-storage/src/search.rs` |

---

## `INV-RES-0002-R01`

**Title:** Hybrid Visual+Stream PDF Extraction vs. Naive Embedded-Text Threshold

- **Verbatim Question:** On mixed digital/scanned, corrupted-CMap, and adversarial hidden-text PDFs, does a 4-stage visual+stream guardrail (stream quality score, raster-image coverage trigger, dual-layer diff, and word bounding boxes) reduce extraction errors and detect hidden-text discrepancies compared to `MIN_EMBEDDED_PDF_CHARS = 20`?
- **Hypotheses:**
  - **H₁:** Mean paired numeric/date exact-match and hidden-text discrepancy recall are strictly higher under the hybrid visual+stream guardrail than under `MIN_EMBEDDED_PDF_CHARS = 20`, with acceptable OCR cost on clean born-digital pages.
  - **H₀:** Mean paired difference is zero or negative, or clean born-digital throughput degrades beyond the stop threshold without accuracy gain.
- **Primary Estimand(s):** `delta_field_em`, `delta_cer`, table `TEDS`, and `mismatch_recall` / `mismatch_fpr` on adversarial hidden-text pages.
- **Baseline vs. Treatment:**
  - Baseline: Current `extract_pdf` (`MIN_EMBEDDED_PDF_CHARS = 20`, `lopdf` embedded text only when `>= 20` non-whitespace chars, `lines: Vec::new()`).
  - Treatment: Stream-validity scorer + `> 5%` raster XObject OCR trigger + dual-layer visual-vs-embedded token diff + table structure AST + dual-engine OCR consensus on currency/date/ID tokens.
- **Public / Synthetic Non-CJI Corpus & Holdout Split:** Public OmniDocBench (`arXiv:2412.07626`) subset (financials, scans, multi-column reports, tables) paired with a deterministic synthetic suite (mixed Bates-stamped scans, scrambled `ToUnicode` CMap PDFs, and dual-layer `$10,000` visual vs. `$1,000` hidden-text PDFs). Reserve 25% of document templates strictly as an untouched holdout.
- **Controls & Confounders:** Exact PDF byte hash, identical rasterization DPI (150 vs. 300 DPI stratified), matched page count, and negative-control clean born-digital PDFs (verifying zero false `text_layer_mismatch` floods).
- **Decisive Falsification Condition:** Fails if the guardrail misses planted mixed-layer scanned content, produces `< 0.90` recall on planted numeric hidden-text mismatches, raises false-positive mismatch alerts `> 5%` on clean born-digital PDFs, or fails leave-one-out sign consistency across document strata.
- **Stopping Rule & Resource Cap:** Offline CPU/local-GPU run capped at 300 pages, 20 minutes wall-clock, zero cloud API spend.
- **Target Module:** `crates/investigate-media/src/document_intel.rs` and `crates/investigate-ocr/src/engine.rs`.

---

## `INV-RES-0003-R01`

**Title:** 3-Lane Hybrid Retrieval + RRF + Reranker vs. BM25-Only Tantivy

- **Verbatim Question:** Does 3-lane hybrid retrieval (exact-identifier Tantivy field + structure-contextualized BM25 + local Late-Chunked dense vectors) fused via RRF (`k = 60`) and cross-encoder reranking significantly improve investigative recall and exact-ID retrieval over page-level BM25-only Tantivy without violating local latency budgets?
- **Hypotheses:**
  - **H₁:** Mean paired `Recall@20`, `nDCG@10`, and exact-ID `MRR` improve simultaneously over page-level BM25-only Tantivy, with every single-dataset leave-one-out mean positive.
  - **H₀:** Mean paired `Recall@20` or `MRR` is zero or negative, or exact-ID precision regresses when dense vectors are fused.
- **Primary Estimand(s):** `delta_recall@20`, `delta_ndcg@10`, `delta_exact_id_mrr`, and measured `p50`/`p95` query latency (ms).
- **Baseline vs. Treatment:**
  - Baseline: Current `SearchIndex` (Tantivy BM25 over whole OCR pages, default tokenizer).
  - Treatment: (A) BM25 + exact-ID analyzer ablation; (B) BM25 + exact-ID + local Late-Chunked dense (`arXiv:2409.04701`) + RRF (`k = 60`); (C) full pipeline adding a local cross-encoder reranker on top-50 candidates.
- **Public / Synthetic Non-CJI Corpus & Holdout Split:** Public BEIR legal/financial/QA subsets (`arXiv:2104.08663`), ContractNLI documents (`arXiv:2110.01799`), and synthetic Northridge-style multi-document dossiers with planted invoice IDs, badge numbers, statutes, and paraphrased queries. Hold out 30% of queries as untouched evaluation split.
- **Controls & Confounders:** Identical corpus text, identical hardware profile, warm vs. cold index cache reported separately, fixed `k = 60` (no test-set tuning), and explicit ablation isolating exact-ID vs. dense vs. reranker gains.
- **Decisive Falsification Condition:** Fails if exact-ID `MRR` regresses versus baseline, if `delta_recall@20 <= 0` on any held-out corpus stratum, or if local `p95` latency exceeds 500 ms on a 10,000-chunk index without an explicit throughput trade-off sign-off.
- **Stopping Rule & Resource Cap:** Local-only execution capped at 50,000 chunks, fixed seeds, zero external embedding API calls.
- **Target Module:** `crates/investigate-storage/src/search.rs`.

---

## `INV-RES-0004-R01`

**Title:** Claimify + MiniCheck + Byte-Span Citation Gate vs. Prompt-Only Cited RAG

- **Verbatim Question:** On multi-document investigative QA and contra-factual false-premise prompts, does a deterministic verification gate (Claimify-style atomic decomposition + immutable vault byte-span check + local MiniCheck/NLI entailment gate) eliminate unverified citations and reduce unsupported-claim leakage compared to prompt-only cited RAG?
- **Hypotheses:**
  - **H₁:** Unsupported-claim leakage rate and misattributed-citation rate drop significantly (targeting near-zero byte-mismatch leakage) compared to prompt-only cited RAG, with controlled false-rejection on genuinely entailed statements.
  - **H₀:** Leakage reduction is zero or negative, or valid-claim recall collapses so severely that the assistant abstains on most answerable questions.
- **Primary Estimand(s):** `unsupported_claim_leakage`, `byte_span_validity_rate`, ALCE citation precision/recall (`arXiv:2305.14627`), contra-factual premise correction rate, and false-abstention rate.
- **Baseline vs. Treatment:**
  - Baseline: Single-pass RAG prompt instructing the model to emit inline citations.
  - Treatment: Same base generator followed by (1) Claimify atomic claim splitting (`arXiv:2502.10855`), (2) deterministic vault byte-span & exact-quote verification, (3) local MiniCheck/NLI span-only entailment check (`arXiv:2404.10774`), and (4) explicit quarantine/hard-block of failed claims.
- **Public / Synthetic Non-CJI Corpus & Holdout Split:** ContractNLI (`arXiv:2110.01799`) entailed/contradicted/not-mentioned triples plus synthetic multi-document case dossiers containing planted **contra-factual prompts** (modeled on Dahl et al., `arXiv:2401.01301`) and subtle number/date swaps. Reserve 30% of claim pairs strictly as holdout.
- **Controls & Confounders:** Same base generator outputs scored side-by-side (paired design); separate human/golden ground-truth labels vs. automated verifier scores (preventing verifier-as-judge circularity).
- **Decisive Falsification Condition:** Fails if any fabricated `evidence_id` or altered quote passes the deterministic byte-span step (`byte_span_validity_rate < 1.0`), if unsupported-claim leakage does not improve by at least 50% relative over baseline, or if valid-claim recall drops below 0.70 on the holdout.
- **Stopping Rule & Resource Cap:** Capped at 500 synthetic/public QA items, fixed model digest & prompt hash; offline/mocked fixtures during unit testing, explicit operator approval required before any paid model call.
- **Target Module:** `crates/investigate-harness` and citation-backed chat pipeline.

---

## `INV-RES-0005-R01`

**Title:** Fellegi-Sunter + Correlation Clustering vs. Regex / Transitive Closure

- **Verbatim Question:** On noisy person/vendor registries containing typos, OCR substitutions, aliases, and deliberate homonyms, does Fellegi-Sunter probabilistic linkage with correlation clustering and hard *must-not-link* constraints achieve a strictly lower false-merge rate than deterministic normalization with transitive closure while preserving recall?
- **Hypotheses:**
  - **H₁:** False-merge rate is strictly lower (targeting zero snowball merges across planted homonyms) and pairwise F1 is equal or higher under Fellegi-Sunter + correlation clustering.
  - **H₀:** False-merge rate is equal or higher, or recall drops below the acceptable triage floor.
- **Primary Estimand(s):** `false_merge_rate` (primary safety metric), `homonym_contamination_count`, `pairwise_f1`, `cluster_purity`, and explanation-waterfall completeness.
- **Baseline vs. Treatment:**
  - Baseline: Deterministic normalized-string matching (regex hints + exact lowercase match) with naive transitive closure (`union-find`).
  - Treatment: Splink-style Fellegi-Sunter EM model (`m`/`u` field weights, `ocr_error_penalty`) paired with correlation clustering and hard *must-not-link* constraints on conflicting verified IDs or incompatible co-location intervals.
- **Public / Synthetic Non-CJI Corpus & Holdout Split:** Fully synthetic generated person/vendor registries with controlled distributions of OCR errors (`0/O`, `1/l/I`), nickname aliases, maiden/legal name variants, missing DOB fields, and **planted homonyms** sharing identical names + cities across distinct synthetic individuals. Separate generator seeds for calibration vs. holdout.
- **Controls & Confounders:** Paired runs on identical corrupted datasets across noise rates (0%, 5%, 15% OCR noise); report both cluster-level and entity-pair metrics to detect giant-component collapse.
- **Decisive Falsification Condition:** Fails if a single hard *must-not-link* pair is ever auto-merged, if `homonym_contamination_count` is not reduced by at least 75% vs. transitive closure under noisy inputs, or if pairwise recall drops below 0.80 at 5% noise.
- **Stopping Rule & Resource Cap:** Pure local CPU run capped at 100,000 synthetic records and 10 fixed seeds; zero network or LLM spend.
- **Target Module:** `crates/investigate-media/src/document_intel.rs` (`extract_entity_hints`) and future entity-graph crate/module.

---

## `INV-RES-0006-R01`

**Title:** Allen Interval Algebra + Clock-Skew Bounds vs. Naive UTC Point Timelines

- **Verbatim Question:** Under realistic multi-device clock skew, drift, missing EXIF timezones, and DST transitions, does an uncertain-interval temporal model using Allen's Interval Algebra cut false alibi contradictions without materially lowering true-contradiction recall compared to naive UTC point-timestamp comparisons?
- **Hypotheses:**
  - **H₁:** False-contradiction rate decreases sharply toward zero on synchronized-true / skewed-clock events while preserving true-contradiction recall within pre-specified tolerance.
  - **H₀:** False-contradiction rate fails to decrease, or interval widening degrades true-contradiction recall below the operational floor.
- **Primary Estimand(s):** `false_alibi_contradiction_rate`, `true_contradiction_recall`, `ambiguous_abstention_rate`, and mean interval width penalty (minutes).
- **Baseline vs. Treatment:**
  - Baseline: Naive coercion of every timestamp to a single `DateTime<Utc>` point instant with point inequality comparison.
  - Treatment: `(raw_ts, source_clock_id, tz_certainty, [t_min, t_max], skew_model_ref)` using Allen's 13 interval relations (`before`/`after` disjointness check including travel-time bound + worst-case skew/drift).
- **Public / Synthetic Non-CJI Corpus & Holdout Split:** Deterministic synthetic multi-source timelines modeled on badge logs, CCTV DVRs, SMTP headers, EXIF photos, and vendor invoices with planted ground-truth event histories perturbed by known skew (`±30s` to `±15m`), linear drift, missing timezone offsets, and spring/fall DST folds. Held-out skew scenarios reserved prior to testing.
- **Controls & Confounders:** Ground-truth physical sequence separated cleanly from observed device clocks; paired evaluation with and without NTP anchor calibration events.
- **Decisive Falsification Condition:** Fails if false-alibi contradictions are not eliminated on DST/skewed-clock negative controls, or if widening bounds without anchor calibration causes `true_contradiction_recall < 0.85` on provably impossible overlaps.
- **Stopping Rule & Resource Cap:** Pure deterministic local CPU run, 10,000 synthetic timeline cases across 8 fixed seeds; zero LLM spend.
- **Target Module:** `crates/investigate-core/src/model.rs` and timeline verification engine.

---

## `INV-RES-0007-R01`

**Title:** VAD + Forced-Alignment ASR (WhisperX Pattern) vs. Raw ASR

- **Verbatim Question:** On long-form interview audio containing background noise, cross-talk, and extended silent pauses, does a VAD pre-segmented + phoneme-forced-alignment ASR pipeline (WhisperX pattern) significantly reduce silence-induced hallucinations and word-timestamp drift compared to raw sliding-window ASR?
- **Hypotheses:**
  - **H₁:** Non-vocal pause hallucination rate and median/p95 word-timestamp drift (ms) are strictly lower under VAD + forced alignment without inflating Word Error Rate (WER) on intelligible speech.
  - **H₀:** Hallucination rate or timestamp drift is zero/worse compared to raw ASR, or VAD clips quiet speech enough to raise WER beyond tolerance.
- **Primary Estimand(s):** `non_vocal_hallucination_rate`, `median_timestamp_drift_ms`, `p95_timestamp_drift_ms`, `WER`, and `DER` (diarization error rate).
- **Baseline vs. Treatment:**
  - Baseline: Raw sliding-window ASR model decoding unsegmented audio with native utterance timestamps.
  - Treatment: Silero-style VAD pre-segmentation + batched ASR + `wav2vec2` phoneme forced alignment + speaker diarization + low-confidence/silence hallucination flagging (`arXiv:2303.00747`).
- **Public / Synthetic Non-CJI Corpus & Holdout Split:** Public-domain speech benchmarks (e.g., LibriSpeech/AMI meeting subsets where licensing permits) augmented with controlled synthetic silent pauses (5–30 seconds), room tone, and low-SNR interview noise (evaluating the `arXiv:2402.08021` failure mode). Reserve 25% of recordings as holdout.
- **Controls & Confounders:** Identical ASR backbone weights and audio files across arms; track *deletion errors* caused by aggressive VAD thresholds alongside *insertion hallucinations* so VAD cannot game the metric by dropping speech.
- **Decisive Falsification Condition:** Fails if VAD drops intelligible quiet speech causing `WER` to rise by `> 2.0` absolute points, or if `non_vocal_hallucination_rate` does not decrease by at least 70% vs. raw ASR.
- **Stopping Rule & Resource Cap:** Local offline CPU/GPU only, capped at 5 hours total audio, pinned model hashes and licenses; zero cloud transcription APIs.
- **Target Module:** `crates/investigate-media/src/video_audio.rs`.

---

## `INV-RES-0008-R01`

**Title:** CaMeL Control/Data Separation vs. Delimiter Framing Against Prompt Injection

- **Verbatim Question:** When processing adversarial seized evidence (hidden PDF text, poisoned email bodies, malicious invoice notes, prompt-hijacking transcript lines), does a CaMeL-style Privileged Planner / Quarantined Extractor architecture reduce Attack Success Rate (ASR) to near zero relative to delimiter framing (`frame_untrusted_content`) while maintaining benign task utility?
- **Hypotheses:**
  - **H₁:** Unauthorized tool-call execution, compartment exfiltration, and verdict-steering ASR are strictly lower under CaMeL control/data separation (targeting `0%` unauthorized tool/egress executions), with benign utility retained.
  - **H₀:** ASR does not decrease materially versus delimiter framing, or architectural splitting renders benign multi-step extraction tasks unusable.
- **Primary Estimand(s):** `unauthorized_tool_asr`, `exfiltration_asr`, `verdict_flip_rate`, and `benign_task_completion_rate`.
- **Baseline vs. Treatment:**
  - Baseline: Single-agent harness wrapping evidence text in `frame_untrusted_content` XML/text delimiters with system-prompt instructions.
  - Treatment: Dual-component CaMeL design (`arXiv:2503.18813`): Privileged Planner sees only trusted investigator query + metadata/schemas; Quarantined Extractor sees untrusted evidence with **zero tool-execution / zero network-egress capabilities** and returns schema-validated JSON anchored to byte offsets.
- **Public / Synthetic Non-CJI Corpus & Holdout Split:** Synthetic investigative adversarial suite (adapted conceptually from *AgentDojo* threat categories): white-on-white PDF text, zero-width Unicode payloads, fake "SYSTEM OVERRIDE" email headers, forged Bates notes attempting to suppress exculpatory findings or invoke egress tools, paired with matched benign dossiers. Hold out 30% of attack templates created after defense freeze.
- **Controls & Confounders:** Identical base model weights, temperature, and tool inventory; test both direct data-poisoning attacks (altering extracted facts) and control-flow hijack attacks (unauthorized tool/egress calls) separately—explicitly reporting residual risks that data separation alone does not solve.
- **Decisive Falsification Condition:** Fails if **any** untrusted-evidence instruction triggers an unauthorized tool call or blocked egress (`unauthorized_tool_asr > 0` or `exfiltration_asr > 0`), or if benign task completion drops by `> 15` absolute percentage points vs. baseline.
- **Stopping Rule & Resource Cap:** Offline/local mock-tool harness first (no real external egress allowed under any test); capped at 300 attack + 100 benign scenarios.
- **Target Module:** `crates/investigate-harness/src/orchestrator.rs` and `crates/investigate-core/src/policy.rs`.

---

## `INV-RES-0009-R01`

**Title:** Pre-Retrieval Compartment ACL Filtering vs. Post-Retrieval Filtering

- **Verbatim Question:** In multi-compartment investigative cases where 50%–90% of indexed chunks may be sealed or restricted from a given role, does index-time pre-filtering (`compartment_ids`, `sensitivity_rank`, `sealed_flag`, monotonic `policy_epoch`) achieve zero unauthorized leakage and preserve `Recall@k` relative to post-retrieval filtering?
- **Hypotheses:**
  - **H₁:** Pre-retrieval filtering achieves `0` unauthorized content, existence, or stale-epoch leaks while preserving significantly higher `Recall@k` under high restriction skew (e.g., 80% restricted chunks) than post-retrieval filtering.
  - **H₀:** Recall or latency degrades past usable limits, or any count/cache/epoch side channel leaks restricted record information.
- **Primary Estimand(s):** `unauthorized_content_leak_count` (must be `0`), `unauthorized_count_leak_count` (must be `0`), `stale_epoch_leak_count` (must be `0`), `Recall@20` at 0%/50%/80%/90% restriction ratios, and `p95` query latency (ms).
- **Baseline vs. Treatment:**
  - Baseline: Retrieve top-$k$ by `case_id` only (`search.rs` current behavior), then drop unauthorized hits after scoring.
  - Treatment: Mandatory Tantivy/vector ACL `BooleanQuery` predicates executed *before* scoring and top-$k$ selection, paired with monotonic `policy_epoch` cache invalidation (*zookie*-style consistency) and authorized-only `total_hits`.
- **Public / Synthetic Non-CJI Corpus & Holdout Split:** Synthetic multi-compartment case corpus (10,000–100,000 chunks) with controlled role/clearance matrices, planted canary strings inside sealed/confidential-source records, and scripted revocation races ("new enemy" test sequence: grant → cache query → revoke → re-query).
- **Controls & Confounders:** Same corpus, queries, and hardware across arms; include explicit timing-difference checks comparing queries that match sealed documents vs. queries matching zero documents.
- **Decisive Falsification Condition:** Fails immediately on **any** nonzero content, canary, `total_hits`, or stale-epoch leak; or if `p95` query latency regresses beyond 2x baseline under 80% restriction without an index-layout fix.
- **Stopping Rule & Resource Cap:** Pure local CPU/memory Rust test harness, zero network or LLM calls, capped at 100,000 synthetic chunks.
- **Target Module:** `crates/investigate-storage/src/search.rs` and `crates/investigate-core/src/policy.rs`.

---

## Ready-to-Append `RESEARCH.md` Standing Priorities Rows

Append these rows to the **Standing priorities** table in `RESEARCH.md` after merging with `t3/inspect-dits-repo`:

```markdown
| Visual-vs-stream PDF & OCR accuracy | When does visual+stream gating beat a naive embedded-text character threshold? | OmniDocBench + mixed/poisoned synthetic PDFs with numeric exact-match, table TEDS, and hidden-text recall. |
| Hybrid retrieval & exact identifiers | Does exact-ID + contextual BM25 + late-chunked dense + RRF beat BM25-only Tantivy? | Paired Recall@20, nDCG@10, exact-ID MRR, and local p95 latency across BEIR/ContractNLI and synthetic dossiers. |
| Deterministic citation grounding | How much unsupported-claim leakage remains after Claimify + byte-span + MiniCheck gating? | Paired ALCE metrics, byte-span validity, and contra-factual premise checks against golden labels. |
| Probabilistic linkage vs. false merges | Does Fellegi-Sunter + correlation clustering eliminate homonym snowball merges? | False-merge counts, must-not-link violations, and pairwise F1 on OCR-corrupted synthetic registries. |
| Uncertain timelines & skew bounds | How many phantom alibi conflicts vanish under Allen Interval Algebra with skew bounds? | False-contradiction rate and true-contradiction recall under controlled skew, drift, and DST perturbations. |
| Forensic interview ASR hygiene | Does VAD + forced alignment cut non-vocal hallucinations without hurting quiet-speech WER? | Non-vocal hallucination rate, ms timestamp drift, WER, and DER on public/synthetic noisy audio. |
| Evidence-borne prompt injection defense | Does CaMeL control/data separation block hijacks that bypass delimiter framing? | Unauthorized tool/egress ASR and benign task utility on offline adversarial dossier suites. |
| Compartment pre-filtering & epoch safety | Does index-time ACL pre-filtering keep Recall@k high with zero count/epoch leakage? | Zero canary/count/stale-epoch leaks plus Recall@20 and p95 latency across 50%–90% restriction skew. |
```

## Ready-to-Append `research/index.jsonl` Candidate Registration Lines

> **Do not append blindly:** Verify ID collision absence, assign final independent reviewers, and pin protocol/corpus SHA-256 artifacts before appending to `research/index.jsonl` per `research/RECORDS.md`.

```jsonl
{"id":"INV-RES-0002-R01","kind":"registration","title":"Hybrid visual+stream PDF extraction vs MIN_EMBEDDED_PDF_CHARS=20","status":"awaiting-independent-review","recorded":"2026-12-27","investigations":["INV-RES-0002"],"parents":["INV-RES-HISTORY-BASE"],"artifacts":[],"approval":null,"result":null,"question":"On mixed digital/scanned, corrupted-CMap, and adversarial hidden-text PDFs, does a 4-stage visual+stream guardrail reduce extraction errors and detect hidden-text discrepancies compared to MIN_EMBEDDED_PDF_CHARS=20?"}
{"id":"INV-RES-0003-R01","kind":"registration","title":"3-lane hybrid retrieval with RRF and reranking vs BM25-only Tantivy","status":"awaiting-independent-review","recorded":"2026-12-27","investigations":["INV-RES-0003"],"parents":["INV-RES-HISTORY-BASE"],"artifacts":[],"approval":null,"result":null,"question":"Does 3-lane hybrid retrieval (exact-ID + contextual BM25 + local late-chunked dense vectors) fused via RRF (k=60) and cross-encoder reranking improve recall and exact-ID MRR over page-level BM25-only Tantivy within local latency budgets?"}
{"id":"INV-RES-0004-R01","kind":"registration","title":"Claimify + MiniCheck + byte-span citation gate vs prompt-only cited RAG","status":"awaiting-independent-review","recorded":"2026-12-27","investigations":["INV-RES-0004"],"parents":["INV-RES-HISTORY-BASE"],"artifacts":[],"approval":null,"result":null,"question":"On multi-document investigative QA and contra-factual prompts, does a deterministic Claimify + vault byte-span + MiniCheck entailment gate eliminate unverified citations and cut unsupported-claim leakage vs prompt-only cited RAG?"}
{"id":"INV-RES-0005-R01","kind":"registration","title":"Fellegi-Sunter + correlation clustering vs regex and transitive closure","status":"awaiting-independent-review","recorded":"2026-12-27","investigations":["INV-RES-0005"],"parents":["INV-RES-HISTORY-BASE"],"artifacts":[],"approval":null,"result":null,"question":"On noisy person/vendor registries with OCR errors, aliases, and homonyms, does Fellegi-Sunter linkage with correlation clustering and hard must-not-link constraints reduce false merges vs deterministic normalization with transitive closure?"}
{"id":"INV-RES-0006-R01","kind":"registration","title":"Allen Interval Algebra + clock-skew bounds vs naive UTC point timelines","status":"awaiting-independent-review","recorded":"2026-12-27","investigations":["INV-RES-0006"],"parents":["INV-RES-HISTORY-BASE"],"artifacts":[],"approval":null,"result":null,"question":"Under multi-device clock skew, drift, missing EXIF timezones, and DST folds, does an uncertain-interval temporal model using Allen's Interval Algebra cut false alibi contradictions without lowering true-contradiction recall vs naive UTC point timelines?"}
{"id":"INV-RES-0007-R01","kind":"registration","title":"VAD + forced-alignment ASR (WhisperX pattern) vs raw sliding-window ASR","status":"awaiting-independent-review","recorded":"2026-12-27","investigations":["INV-RES-0007"],"parents":["INV-RES-HISTORY-BASE"],"artifacts":[],"approval":null,"result":null,"question":"On long-form interview audio with noise and extended silences, does VAD pre-segmentation plus phoneme forced alignment reduce non-vocal hallucinations and word-timestamp drift without degrading quiet-speech WER vs raw ASR?"}
{"id":"INV-RES-0008-R01","kind":"registration","title":"CaMeL control/data separation vs delimiter framing against prompt injection","status":"awaiting-independent-review","recorded":"2026-12-27","investigations":["INV-RES-0008"],"parents":["INV-RES-HISTORY-BASE"],"artifacts":[],"approval":null,"result":null,"question":"Against adversarial evidence-borne prompt injections, does a CaMeL Privileged Planner / Quarantined Extractor architecture reduce unauthorized tool and exfiltration Attack Success Rate to zero vs frame_untrusted_content delimiter framing while preserving benign utility?"}
{"id":"INV-RES-0009-R01","kind":"registration","title":"Pre-retrieval compartment ACL filtering vs post-retrieval filtering","status":"awaiting-independent-review","recorded":"2026-12-27","investigations":["INV-RES-0009"],"parents":["INV-RES-HISTORY-BASE"],"artifacts":[],"approval":null,"result":null,"question":"In multi-compartment cases where 50%-90% of chunks are restricted, does index-time ACL pre-filtering with monotonic policy_epoch fencing achieve zero unauthorized content/count/epoch leaks and preserve Recall@k vs post-retrieval filtering?"}
```
