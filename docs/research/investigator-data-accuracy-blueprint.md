# Investigator Data Accuracy Blueprint

**Maturity:** Design / Literature Synthesis — Zero Local Runs Executed Yet  
**Date:** 2026-12-27  
**Target Platform:** Investigate (`investigate.byronwade.com` web console, Tauri v2 + Rust desktop workspace, citation-backed chat assistant, and 4-layer `research/` engine)

> **Epistemic legend** (aligned with `RESEARCH.md` and `research/RECORDS.md`):
> - **`[Measured]`** — Published empirical result from a cited peer-reviewed paper, preprint, or benchmark; does not by itself establish performance on Investigate data.
> - **`[Standard/Legal]`** — Authoritative statute, evidentiary rule, federal policy, RFC, or open technical specification.
> - **`[Modeled]`** — Architectural proposal derived from primary sources to address a specific gap observed in the Investigate codebase.
> - **`[Untested in Investigate]`** — Hypothesis requiring an offline, independently reviewed `INV-RES-NNNN` run before claiming any product capability.

## Scope and Cross-Branch Alignment

This synthesis covers **seven end-to-end data accuracy pillars** across the Investigate platform. It is authored without modifying sibling worktrees or `C:/Dev/dits`, and intentionally omits edits to `RESEARCH.md`, `research/index.jsonl`, `docs/research/README.md`, and `docs/research/technical-foundations.md` (which live uncommitted on `t3/inspect-dits-repo`, thread [Port DITS research system to Investigate](t3-thread://v2/3984ba45-55ec-426e-aa87-9f1da0602124/906a30f2-0b4b-4af6-b0c1-3d03cccb4d54)).

Codebase references below reflect an inspection of:
- **Web console & fixtures:** `src/features/console/data/types.ts`, `agency-types.ts`, and `northridge.ts` (current branch `8e4eafc`).
- **Tauri v2 + Rust desktop workspace:** `t3/tauri-desktop-app-ocr` (thread [Build Tauri desktop app with OCR](t3-thread://v2/3984ba45-55ec-426e-aa87-9f1da0602124/068224eb-92c5-40e5-beaa-5d0172e6b62f)), including `crates/investigate-core`, `crates/investigate-storage`, `crates/investigate-ocr`, `crates/investigate-media`, and `crates/investigate-harness`.
- **Citation-backed chat:** `t3/advanced-chat-ui` (thread [Upgrade Chat System and Message Action Bars](t3-thread://v2/3984ba45-55ec-426e-aa87-9f1da0602124/ef11a5b0-c045-44af-9e6e-d65b1082fa48)).
- **Proposed executable experiments:** Companion backlog in [proposed-investigations.md](./proposed-investigations.md).

No live provider calls, SSH signing keys, or execution flags are enabled by this document.

## Executive Summary Matrix

| Pillar | Current Investigate Gap | Primary-Source Standard / Paper | Concrete Architectural Upgrade (`[Modeled]`) | Proposed Study |
| --- | --- | --- | --- | --- |
| 1. Forensic Ingestion & Admissibility | Hash-chained vault & SQLite custody exist (`investigate-storage`), but no CASE/UCO JSON-LD export, C2PA/RFC 3161 checks, or FRE 902(13)/(14) bundle output. | FRE 902(13)/(14), FRE 702 (2023), ISO/IEC 27037, NIST SP 800-86, SWGDE/CFTT, CASE/UCO, C2PA v2.1/v2.2, RFC 3161, RFC 9162, *Brady*/*Giglio*, DOJ JM 9-5.001 | CASE/UCO JSON-LD lineage export with tool version + input/output BLAKE3+SHA-256; C2PA + RFC 3161 media verification auto-flagging tampered assets for *Brady* review; FRE 902 certification packager. | `INV-RES-0001-R01` (reserved); lineage specs below |
| 2. Document, PDF, OCR & Audio Extraction | `extract_pdf` uses `MIN_EMBEDDED_PDF_CHARS = 20` and sets `lines: Vec::new()` on embedded PDFs; no table AST, reading order, visual-vs-stream diff, or VAD/forced alignment ASR. | OmniDocBench (`arXiv:2412.07626`), IBM Docling (`arXiv:2408.09869`), olmOCR (`arXiv:2502.18443`), olmOCR 2 (`arXiv:2510.19817`), Careless Whisper (`arXiv:2402.08021`), WhisperX (`arXiv:2303.00747`) | Embedded-text quality scorer + raster-coverage OCR + dual-layer visual-vs-stream diff; table AST + numeric dual-engine consensus; VAD + phoneme forced alignment + diarization for interviews. | [`INV-RES-0002-R01`](./proposed-investigations.md#inv-res-0002-r01), [`INV-RES-0007-R01`](./proposed-investigations.md#inv-res-0007-r01) |
| 3. Entity Resolution & Bitemporal Graphs | `extract_entity_hints` produces regex hints only; `SubjectRecord` lacks probabilistic match weights, false-merge guards, and bitemporal history. | Fellegi & Sunter (1969), Splink (2022), W3C PROV-DM, RDF-star, correlation clustering vs. transitive closure | Separate `ExactIdentity` from explainable `CandidateLink` (Fellegi-Sunter weights); correlation clustering with hard *must-not-link* constraints; bitemporal reified assertions. | [`INV-RES-0005-R01`](./proposed-investigations.md#inv-res-0005-r01) |
| 4. Temporal Uncertainty & Contradiction / *Brady* | Point `DateTime<Utc>` timestamps drop skew/drift/TZ ambiguity; no formal ACH or element-level NLI matrix. | Allen's Interval Algebra (1983), DFRWS / Plaso, Heuer ACH (1999), Claimify (`arXiv:2502.10855`), MiniCheck (`arXiv:2404.10774`), ContractNLI (`arXiv:2110.01799`) | `(raw_ts, source_clock_id, tz_certainty, [t_min, t_max], skew_model_ref)` + Allen interval conflict checks; ACH & statutory element 3-valued NLI matrix; recall-first *Brady* sweep. | [`INV-RES-0006-R01`](./proposed-investigations.md#inv-res-0006-r01) |
| 5. Hybrid Retrieval & Citation Grounding | `SearchIndex` (`search.rs`) is BM25-only over whole pages with no exact-ID analyzer, dense vectors, reranker, or deterministic entailment gate. | BEIR (`arXiv:2104.08663`), RRF (Cormack et al. 2009), Contextual Retrieval (2024), Late Chunking (`arXiv:2409.04701`), Magesh et al. (`arXiv:2405.20362`), Dahl et al. (`arXiv:2401.01301`), ALCE (`arXiv:2305.14627`), FActScore (`arXiv:2305.14251`) | 3-lane hybrid retrieval (exact-ID + contextual BM25 + late-chunked dense) merged via RRF (`k=60`) + cross-encoder reranker; Claimify + vault byte-span + MiniCheck gate blocking unverified claims. | [`INV-RES-0003-R01`](./proposed-investigations.md#inv-res-0003-r01), [`INV-RES-0004-R01`](./proposed-investigations.md#inv-res-0004-r01) |
| 6. Compartment Pre-Filtering & Injection Defense | `SearchIndex` filters by `case_id` only (no compartment/sensitivity/sealed fields); `frame_untrusted_content` relies on text delimiters alone. | FBI CJIS Security Policy v6.0 (`CJISD-ITS-DOC-08140-6.0`), NIST SP 800-162 (ABAC), Zanzibar (Pang et al. 2019), CaMeL (`arXiv:2503.18813`), Instruction Hierarchy (`arXiv:2404.13208`) | Mandatory pre-scoring ACL predicates in Tantivy + vector store; monotonic policy epoch (*zookie*-style) cache fencing; CaMeL split between Privileged Planner and Quarantined Extractor. | [`INV-RES-0008-R01`](./proposed-investigations.md#inv-res-0008-r01), [`INV-RES-0009-R01`](./proposed-investigations.md#inv-res-0009-r01) |
| 7. Human Calibration & Continuous Validation | `northridge.ts` models `humanOnly` decisions, but no cognitive-forcing UI contract, conformal risk bounds, or FRE 702 validation receipts exist yet. | Buçinca et al. (`arXiv:2102.09692`), Angelopoulos & Bates (`arXiv:2107.07511`), NIST AI 100-1, NIST AI 600-1 | Evidence-first / on-demand AI synthesis UI for `humanOnly` decisions (no "Accept All"); split conformal prediction sets + abstention; pinned offline validation receipts via `research/`. | Cross-cutting calibration gates |

---

## Pillar 1 — Forensic Ingestion, Cryptographic Provenance & Legal Admissibility

### Problem & Current Gap

Accurate investigative data starts before parsing or AI analysis: if raw acquisition, tool lineage, and transformation history are incomplete or mutable, even correct downstream findings fail legal scrutiny. The desktop workspace (`crates/investigate-storage`) already implements a content-addressed immutable Evidence Vault with single-pass BLAKE3 + SHA-256 hashing and SHA-256 hash-chained SQLite custody/audit logs. However, it lacks standardized forensic export schemas, embedded media provenance verification, and self-authentication packaging.

### Primary-Source Basis

- **`[Standard/Legal]` Federal Rules of Evidence 902(13) & 902(14)** (effective December 1, 2017): Allow electronic evidence to be self-authenticating via written certification from a qualified person and advance notice, without live foundational testimony. `902(13)` covers certified records generated by an electronic process or system producing an accurate result; `902(14)` covers data copied from an electronic device, storage medium, or file authenticated by digital identification (cryptographic hash matching).
- **`[Standard/Legal]` Federal Rule of Evidence 702** (amended December 1, 2023): Clarifies that the proponent of expert testimony must establish *by a preponderance of the evidence* that the methodology is reliable and (`702(d)`) reliably applied to the facts of the case—tightening judicial gatekeeping against unvalidated software or overstated AI claims.
- **`[Standard/Legal]` ISO/IEC 27037, NIST SP 800-86, SWGDE & NIST CFTT**: Establish principles for non-destructive acquisition, write-protection, validated tooling, repeatable examination, and continuous chain-of-custody documentation across collection, examination, analysis, and reporting.
- **`[Standard/Legal]` CASE & UCO (Linux Foundation Cyber Domain Ontology)**: Vendor-neutral OWL 2 / RDF / JSON-LD ontologies (`caseontology.org`, `unifiedcyberontology.org`) modeling cyber/investigative observables via Facets, forensic Actions as first-class objects, analyst/tool attribution (including exact software version), and traceable lineage back to original items.
- **`[Standard/Legal]` C2PA Specification v2.1 (Sept 2024) / v2.2 (May 2025) & IETF RFC 3161**: C2PA binds tamper-evident Content Credentials (ingredient lineage, edit history, signing certs, soft bindings) to media assets. **RFC 3161** (*Internet X.509 PKI Time-Stamp Protocol*) cryptographically anchors signatures to a trusted Time Stamp Authority (TSA), preserving validity proof after signing certificates expire.
- **`[Standard/Legal]` IETF RFC 9162** (Certificate Transparency v2.0, December 2021; already referenced in `docs/research/technical-foundations.md`): Defines append-only Merkle-tree audit log consistency proofs supporting tamper-evident history verification.
- **`[Standard/Legal]` *Brady v. Maryland* (373 U.S. 83), *Giglio v. United States* (405 U.S. 150) & DOJ Justice Manual 9-5.001**: Impose an affirmative constitutional and policy duty to disclose material exculpatory and impeachment evidence—including technical metadata anomalies, altered edit histories, or broken provenance that undermine prosecution evidence reliability.

### Concrete Design Upgrades (`[Modeled]`)

1. **CASE/UCO JSON-LD Custody & Transformation Export**
   - Emit derived artifacts (OCR pages, transcripts, enhanced frames, entity hints, search chunks) alongside a CASE/UCO `InvestigativeAction` record referencing: input `evidence_id` + BLAKE3 + SHA-256, output artifact hash, exact tool binary/model/prompt digest, execution parameters, operator identity, UTC start/end timestamps, and platform version.
   - Keep originals strictly immutable and read-only; never mutate source media bytes during enhancement, orientation correction, or redaction.
2. **C2PA & RFC 3161 Verification on Media Intake**
   - Run offline manifest inspection on ingested images, audio, and video (without trusting external endpoints by default). Store `c2pa_status` as one of `{verified, tampered, invalid_signature, expired_no_tsa, absent}` plus parsed ingredient lineage and RFC 3161 TSA verification status.
   - Automatically route `tampered` or `invalid_signature` media to the *Brady*/*Giglio* review queue rather than silently treating the file as authentic.
3. **FRE 902(13)/(14) Certification Bundle Generator**
   - Produce a deterministic export manifest pairing each produced file with its intake SHA-256, export SHA-256, Merkle/chain inclusion proof over the SQLite custody ledger, tool validation references (FRE 702 / SWGDE), and a structured draft certification worksheet for human qualified-person sign-off.
4. **Merkle Inclusion Proofs for Long-Lived Case Archives**
   - Complement the linear SHA-256 hash chain in SQLite with periodic RFC 9162-style Merkle tree roots anchored via RFC 3161 timestamps, enabling compact append-only consistency verification without exposing unrelated sealed case rows.

---

## Pillar 2 — High-Accuracy Document, PDF, OCR & Audio/Video Extraction

### Problem & Current Gap

Downstream RAG, timeline reconstruction, and contradiction sweeps inherit every extraction error silently. Inspection of `t3/tauri-desktop-app-ocr` reveals two high-impact accuracy gaps:

1. **Naive PDF embedded-text gate (`crates/investigate-media/src/document_intel.rs`):** `extract_pdf` sets `MIN_EMBEDDED_PDF_CHARS = 20`. Any PDF page where `lopdf` extracts at least 20 non-whitespace characters **skips OCR completely** and writes `lines: Vec::new()` (no word bounding boxes). That causes three severe failure modes:
   - **Mixed digital/scanned pages:** A fax cover, header stamp, or Bates number (e.g., 25 chars) placed over a scanned invoice or receipt silently discards the entire scanned image content.
   - **Broken or missing `ToUnicode` CMaps:** Legacy PDFs or subset fonts yield glyph IDs (`cid:...`) or mojibake that exceed 20 chars and poison Tantivy and downstream LLM prompts.
   - **Adversarial hidden text layers:** A forged PDF can visually render `$10,000` while embedding `$1,000` (or an indirect prompt injection) inside an invisible text stream.
2. **Flat extraction & missing audio safeguards (`crates/investigate-ocr/src/engine.rs`, `video_audio.rs`):** `OcrRouter` selects the fastest local engine (`Windows.Media.Ocr`, `ocrs` 0.14/`rten` 0.28, or `tesseract` CLI) without multi-column reading-order reconstruction, structured table AST output (critical for invoices like `DE-1183` and badge logs like `EV-0091`), dual-engine numeric/date consensus, or VAD/forced-alignment audio pipelines.

### Primary-Source Basis

- **`[Measured]` OmniDocBench** (CVPR 2025, `arXiv:2412.07626`, `github.com/opendatalab/OmniDocBench`): Diverse PDF parsing benchmark spanning textbooks, financial reports, newspapers, exams, slides, magazines, and handwritten notes—scoring layout (mAP), table structure (TEDS/HTML/LaTeX), reading order, and normalized edit distance rather than clean academic text alone.
- **`[Measured]` IBM Docling** (`arXiv:2408.09869`): Hybrid modular pipeline combining programmatic PDF backends (`docling-parse`/`pypdfium`) with computer-vision layout detection (DocLayNet) and table structure recognition (TableFormer) into a unified structured document representation.
- **`[Measured]` AllenAI olmOCR & olmOCR 2** (Poznanski, Rangapur, Borchardt, Dunkelberger, Huff, Lin, Wilhelm, Lo & Soldaini, Feb 2025, `arXiv:2502.18443`; olmOCR 2, `arXiv:2510.19817`): Vision-first rasterized PDF parsing that reads rendered page pixels directly into linearized Markdown—making extraction structurally immune to broken `ToUnicode` CMaps and discrepancies between visual glyphs and hidden PDF text layers.
- **`[Measured]` *Careless Whisper: Speech-to-Text Hallucination Harms*** (Koenecke, Choi, Mei, Schellmann & Sloane, ACM FAccT 2024, `arXiv:2402.08021`): Evaluated OpenAI Whisper and found roughly **~1%** of audio transcriptions contained severe hallucinations, with **~38%** of those hallucinations introducing explicit harms (fabricated violence, false authority, incorrect associations), and hallucination rates spiking sharply during silence/non-vocal durations (e.g., speakers with aphasia).
- **`[Measured]` WhisperX** (Bain, Huh, Han & Zisserman, INTERSPEECH 2023, `arXiv:2303.00747`): Pairs Voice Activity Detection (Silero VAD) pre-segmentation (cutting non-vocal silence before ASR to reduce drift/hallucination), `wav2vec2` phoneme forced alignment (delivering millisecond word-level timestamps), and `pyannote.audio` speaker diarization.

### Concrete Design Upgrades (`[Modeled]`)

1. **Replace `MIN_EMBEDDED_PDF_CHARS = 20` with a 4-Stage PDF Visual-vs-Stream Guardrail**
   - **Stage A — Stream quality check:** Compute printable-ASCII/Unicode validity ratio, replacement-char (`\u{FFFD}`) rate, control-character rate, and `cid:`/`ToUnicode` anomaly signals; any anomalous page triggers visual OCR even if char count `>= 20`.
   - **Stage B — Raster-image coverage check:** Inspect PDF XObject images; if any embedded raster covers `> 5%` of page area (or `>= 1` large bitmap on a page with sparse overlay text), run OCR on that region/page and merge spatially without overwriting Bates stamps or headers.
   - **Stage C — Dual-layer visual-vs-embedded diff (forensic alert):** On high-stakes financial/legal pages (or all pages in `strict` forensic mode), compare rasterized OCR/VLM text against the embedded stream. Material token divergence—especially on numbers, currency, dates, names, or hidden low-contrast/tiny/off-page text—raises a **`text_layer_mismatch`** finding (simultaneously a fraud indicator and a prompt-injection detector).
   - **Stage D — Universal bounding boxes:** Emit word- and line-level normalized rectangles (`NormRect`) for *both* born-digital PDFs and OCR pages so every citation highlights the exact source pixels in the viewer.
2. **Structure-Aware Table & Reading-Order Pipeline**
   - Preserve tables as typed row/column ASTs (`headers`, `cells`, `rowspan`/`colspan`, `bbox`, `raw_text`) rather than whitespace-flattened lines so column-shifted dollar amounts or dates never swap rows.
   - Apply **dual-engine consensus** on high-consequence fields (currency totals, invoice numbers, dates, account/badge IDs, statutes): compare e.g. `Windows.Media.Ocr` vs. `ocrs`/local VLM; exact agreement marks `Corroborated (dual-OCR)`, while disagreement routes the cropped cell image to human `NeedsReview` with both candidate readings.
   - Record page preprocessing telemetry (effective DPI, skew angle, Laplacian blur score, exposure clipping) alongside extracted text so downstream consumers distinguish clean scans from degraded fax/receipt OCR.
3. **Forensic Audio & Interview Transcription Pipeline**
   - Enforce VAD pre-segmentation before ASR so silent intervals are never fed into autoregressive Whisper decoding windows.
   - Follow ASR with phoneme forced alignment for word-level `[start_ms, end_ms]` timestamps and speaker diarization (`SPEAKER_00`, `SPEAKER_01`, keeping human identity assignment a separate auditable step).
   - Flag low acoustic energy / low alignment confidence / repeated n-gram loops directly in the transcript UI; keep derived transcripts strictly separate from the immutable source audio hash and never silently edit verbatim disfluencies.

**Verification plan:** [`INV-RES-0002-R01`](./proposed-investigations.md#inv-res-0002-r01) (PDF visual+stream guardrail) and [`INV-RES-0007-R01`](./proposed-investigations.md#inv-res-0007-r01) (VAD + forced-alignment ASR).

---

## Pillar 3 — Probabilistic Entity Resolution & Bitemporal Assertion Graphs

### Problem & Current Gap

In `crates/investigate-media/src/document_intel.rs`, `extract_entity_hints` produces deterministic regex hints only; `SubjectRecord` in `crates/investigate-core/src/model.rs` holds flat strings (`display_name`, `role_label`, `notes`) with no principled cross-document linkage, no false-merge protection, and no temporal distinction between when a fact occurred and when investigators learned it. In real investigations, a single false merge ("John A. Smith" witness merged with "John B. Smith" vendor principal) contaminates timelines, link charts, and affidavits across the entire case.

### Primary-Source Basis

- **`[Standard/Legal]` Fellegi & Sunter (1969)** (*"A Theory for Record Linkage"*, *Journal of the American Statistical Association*): Foundational likelihood-ratio statistical framework computing per-field match/non-match probabilities (`m`/`u`) to classify candidate record pairs as match, non-match, or clerical review.
- **`[Measured]` / `[Standard/Legal]` Splink** (Linacre, Lindsay, Manassis, Slade & Hepworth, 2022, UK Ministry of Justice, `moj-analytical-services.github.io/splink`): Open-source SQL-backed implementation of Fellegi-Sunter using Expectation-Maximization (EM) parameter estimation and producing transparent, additive per-field match weight explanations—essential for auditability and cross-examination under FRE 702.
- **`[Standard/Legal]` W3C PROV-DM & RDF-star**: PROV-DM models provenance via *Entities*, *Activities*, and *Agents*. RDF-star enables statement-level metadata (source span, extractor version, confidence, epistemic status) directly on edges without sprawling reification boilerplate.
- **`[Modeled]` Bitemporal Knowledge Graphs & Correlation Clustering**: Separating **valid time** (when a fact held in reality) from **transaction/system time** (when the system recorded or retracted it) supports exact point-in-time historical reconstruction. Replacing naive **transitive closure** (if `A≈B` and `B≈C`, merge `{A,B,C}`) with **correlation clustering** plus hard *must-not-link* constraints prevents one spurious bridge edge from triggering cascading **snowball false merges**.

### Concrete Design Upgrades (`[Modeled]`)

1. **Strict Separation of `ExactIdentity` vs. `CandidateLink`**
   - Directly align with `RESEARCH.md`'s rule against conflating similarity with verified identity:
     - **`ExactIdentity`**: Requires a verified unique identifier (e.g., government ID, verified EIN, cryptographic key) or a signed human merge decision with written factual basis.
     - **`CandidateLink`**: Stores Fellegi-Sunter posterior probability, log2 Bayes factor, per-field comparison waterfall (`name_jaro_winkler`, `dob_exact`, `address_token`, `ocr_error_penalty`), blocking rule used, and model version.
   - Surface candidate links with explicit negative evidence (conflicting middle initial, incompatible DOB, simultaneous presence at disjoint locations) alongside positive evidence.
2. **Correlation Clustering with Hard *Must-Not-Link* Constraints**
   - Never auto-merge clusters via transitive closure. Solve linkage over signed pairwise weights (positive match evidence minus negative conflict evidence) with hard *must-not-link* constraints blocking merges across contradictory verified identifiers or physically impossible co-location.
   - Require human sign-off for any merge that changes a `SubjectRecord`, witness role, or cross-case link.
3. **Bitemporal Reified Assertion Store**
   - Replace destructive overwrites on entity attributes with append-only assertions:
     `(assertion_id, case_id, subject_ref, predicate, object_value, valid_interval, recorded_at, retracted_at, source_evidence_id, span_ref, extractor_version, epistemic_status, sensitivity)`
   - Enables two indispensable investigative queries:
     - *State-of-knowledge reconstruction:* "What exact record supported Affidavit `26-MJ-0417` as of `2026-02-18 09:41`?"
     - *Conflict preservation:* Conflicting statements (e.g., originating tip vs. badge log `EV-0091`) coexist natively with distinct `source_evidence_id` and `epistemic_status` tags rather than last-write-wins erasure.

**Verification plan:** [`INV-RES-0005-R01`](./proposed-investigations.md#inv-res-0005-r01) (false-merge rate and cluster purity against homonyms and OCR noise).

---

## Pillar 4 — Temporal Uncertainty, Clock-Skew Calibration & Contradiction / *Brady* Detection

### Problem & Current Gap

Current models use point timestamps (`DateTime<Utc>` in Rust; display strings like `'18 February 2026 · 11:04'` in `northridge.ts`). Real-world evidence contains unsynchronized CCTV DVRs, drifted laptop clocks, missing timezone offsets in EXIF headers, DST fold ambiguities, and imprecise witness recollections ("between 6 and 7 PM"). Coercing those inputs into single UTC instants fabricates false precision—producing phantom alibi conflicts or hiding genuine sequence anomalies like vendor invoice `DE-1183` predating the award vote by 11 days.

### Primary-Source Basis

- **`[Standard/Legal]` Allen's Interval Algebra** (James F. Allen, 1983): Defines 13 mutually exclusive qualitative relations between time intervals (`before`, `meets`, `overlaps`, `during`, `starts`, `finishes`, `equals`, and inverses) plus a composition table for consistent propagation over uncertain windows `[t_min, t_max]`.
- **`[Standard/Legal]` DFRWS & Plaso (`log2timeline`) Forensic Timeline Research**: Distinguishes **clock skew** (instantaneous offset between two device clocks) from **clock drift** (rate divergence over time). Best practice preserves original raw timestamp strings and source clock provenance alongside calibrated bounds rather than overwriting raw values.
- **`[Standard/Legal]` Analysis of Competing Hypotheses (ACH)** (Richards J. Heuer Jr., *Psychology of Intelligence Analysis*, CIA Center for the Study of Intelligence, 1999): Structured analytic method combating confirmation bias by listing all plausible hypotheses, evaluating every piece of evidence for **diagnosticity** (power to *refute* alternatives rather than confirm a favorite theory), and highlighting the hypothesis with the fewest disconfirming inconsistencies.
- **`[Measured]` Claimify** (Metropolitansky & Larson, Microsoft Research, ACL 2025, `arXiv:2502.10855`): Ambiguity-aware framework that decomposes prose into atomic, context-preserving factual claims, skipping or flagging irreducibly ambiguous sentences rather than distorting meaning before verification.
- **`[Measured]` MiniCheck** (Tang, Laban & Durrett, EMNLP 2024, `arXiv:2404.10774`): Specialized small fact-checking models (e.g., MiniCheck-FT5, ~770M parameters) matching GPT-4-level grounding accuracy at **~400x lower cost** on the unified `LLM-AggreFact` benchmark—making exhaustive claim-against-record checks feasible locally.
- **`[Measured]` ContractNLI** (Koreeda & Manning, EMNLP 2021, `arXiv:2110.01799`): Document-level natural language inference dataset (607 contracts) using three-valued classification (`entailed`, `contradicted`, `not mentioned`) paired with explicit supporting/contradicting evidence spans.

### Concrete Design Upgrades (`[Modeled]`)

1. **First-Class Uncertain Temporal Value**
   - Model every timeline timestamp as:
     `(raw_timestamp_str, source_clock_id, tz_certainty, precision_unit, calibrated_interval: [t_min, t_max], skew_model_ref, anchor_basis)`
   - Keep `raw_timestamp_str` immutable. Record clock calibration hypotheses (e.g., DVR `CAM-03` is `+4m12s ± 30s` relative to NTP anchor photographed on frame 1042) as versioned `skew_model_ref` entries so recalibrating a clock updates derived Allen relations transparently without mutating evidence.
   - Flag **alibi contradictions** only when the calibrated intervals are provably disjoint (`before` / `after`) *including* worst-case skew/drift bounds plus travel-time bounds; classify overlapping boundary cases as `Ambiguous — verify clock offset`.
2. **ACH Matrix + Statutory Element Proof Matrix**
   - Extend the `northridge.ts` `InvestigativePlan` hypotheses and statutory elements (`18 U.S.C. § 666`, `§ 1343`) into a structured matrix where every atomic Claimify-extracted assertion is evaluated as `{Supports, Contradicts, Insufficient / Not Mentioned}`—never collapsing `Not Mentioned` into `Supports`.
   - Highlight **diagnostic** items (items that differentiate competing hypotheses) and explicitly show **gaps in proof** (e.g., unsupported federal-funds threshold or benefit year) as first-class records.
3. **Recall-First *Brady*/*Giglio* Contradiction Sweep**
   - Run cross-document claim extraction (Claimify pattern) followed by batched three-valued NLI/MiniCheck screening across witness statements, tips, financial records, and logs.
   - Tune thresholds via conformal risk control (Pillar 7) to prioritize **high recall** for potentially exculpatory or impeachment items, routing every candidate contradiction to human prosecutorial review with linked opposing spans.

**Verification plan:** [`INV-RES-0006-R01`](./proposed-investigations.md#inv-res-0006-r01) (false-alibi rate and true-contradiction recall under realistic clock skew/drift).

---

## Pillar 5 — Hybrid Retrieval, Structure-Aware Chunking & Zero-Hallucination Citation Grounding

### Problem & Current Gap

In `crates/investigate-storage/src/search.rs`, `SearchIndex` runs lexical BM25 only via Tantivy over full OCR pages (`title`, `body`, `page_number`). It lacks: (1) an exact-identifier field/analyzer for case numbers, badge IDs, invoice IDs, routing numbers, and statute citations; (2) dense semantic retrieval for paraphrases and conceptual queries; (3) cross-encoder reranking; and (4) a deterministic post-generation citation verification gate ensuring assistant prose is actually entailed by cited vault bytes.

### Primary-Source Basis

- **`[Measured]` BEIR** (Thakur, Reimers, Rücklé, Srivastava & Gurevych, NeurIPS 2021, `arXiv:2104.08663`): Heterogeneous zero-shot IR benchmark showing BM25 remains a remarkably strong baseline that outperforms many zero-shot dense embedding models on out-of-distribution lexical and entity-heavy queries—establishing that vector search must *augment*, never replace, lexical search.
- **`[Measured]` Reciprocal Rank Fusion (RRF)** (Cormack, Clarke & Büttcher, ACM SIGIR 2009): Parameter-light, score-scale-free fusion summing $\sum_i \frac{1}{k + r_i(d)}$ (commonly $k = 60$) across heterogeneous retrievers, avoiding fragile score normalization between BM25 and cosine similarity.
- **`[Measured]` Anthropic Contextual Retrieval** (September 2024, `anthropic.com`): Prepending a short document-context summary to each chunk before embedding and BM25 indexing reduced top-20 retrieval failure rates by **49%**; adding a reranking stage reduced failure rates by **67%**.
- **`[Measured]` Late Chunking** (Günther et al., Jina AI, September 2024, `arXiv:2409.04701`): Feeds long documents through a long-context transformer *before* applying chunk pooling, preserving global document context in every chunk vector without per-chunk LLM rewrite calls—particularly advantageous for air-gapped or local-only investigative deployments.
- **`[Measured]` Stanford RegLab — *Hallucination-Free?*** (Magesh, Surani, Dahl, Suzgun, Manning & Ho, `arXiv:2405.20362`, *Journal of Empirical Legal Studies*, Vol. 22, Issue 2, June 2025, pp. 216–242): Preregistered empirical evaluation of commercial RAG-based legal AI tools (Lexis+ AI, Westlaw AI-Assisted Research, Ask Practical Law AI) found hallucinated or misleading outputs on roughly **17%–33%** of queries, separating failures into **correctness** and **groundedness**.
- **`[Measured]` *Large Legal Fictions*** (Dahl, Magesh, Suzgun & Ho, `arXiv:2401.01301`, *Journal of Legal Analysis*, Vol. 16, No. 1, 2024, pp. 64–93): General-purpose LLMs hallucinated on **58%–88%** of verifiable federal case queries (GPT-4 ~58%, GPT-3.5 ~69%, PaLM 2 ~72%, Llama 2 ~88%), frequently validated false premises in contra-factual prompts, and showed poor self-calibration.
- **`[Measured]` ALCE** (Gao, Yen, Yu & Chen, EMNLP 2023, `arXiv:2305.14627`) & **FActScore** (Min et al., EMNLP 2023, `arXiv:2305.14251`): Established atomic factual precision and citation recall/precision evaluation, showing LLMs frequently omit or misattribute citations (~50% incomplete citation support on complex multi-source tasks) without external verification.

### Concrete Design Upgrades (`[Modeled]`)

1. **Three-Lane Hybrid Retrieval in `investigate-storage`**
   - **Lane 1 — Exact-Identifier Tantivy Field:** Custom non-stemming keyword/punctuation-preserving + n-gram analyzer for invoice numbers (`8812`), warrant IDs (`26-MJ-0417`), badge IDs, routing/account numbers, plates, phone numbers, and statutes (`§ 666`).
   - **Lane 2 — Structure-Aware Contextual BM25:** Chunk along document structure boundaries (heading, clause, table row group, transcript turn) and prepend deterministic structural breadcrumbs (`[Case | DocTitle | Section | Page | TableHeaders]`)—plus optional local contextual summary when approved—before BM25 indexing.
   - **Lane 3 — Local Late-Chunked Dense Vector Index:** Run a local long-context embedding model using Late Chunking (keeping `Restricted`/`BiometricRestricted` data on-device with zero cloud egress).
   - **Fusion & Rerank:** Merge all three lanes via **RRF (`k = 60`)** and rerank the top 50 authorized candidates using a local cross-encoder before presenting context to chat or synthesis tools.
2. **Deterministic Four-Step Citation Verification Gate (Zero-Unverified-Claim Output)**
   - **Step 1 — Atomic decomposition:** Split draft assistant output into atomic, context-preserving factual claims (Claimify pattern).
   - **Step 2 — Cryptographic span check (non-LLM, deterministic):** Verify every cited handle `(evidence_id, sha256_prefix, page, char_start..char_end, norm_rect)` resolves byte-for-byte against the immutable vault blob and matches any quoted substring verbatim.
   - **Step 3 — Span-only entailment check:** Run a local NLI / MiniCheck verifier scoring whether *only* the cited span(s) entail each atomic claim—rejecting parametric-memory leakage and misattributed citations.
   - **Step 4 — Quarantine & hard-blocking:** Any claim failing Steps 2–3 is stripped or visibly quarantined as `[Unverified — insufficient direct record support]` and **hard-blocked** from export into warrant affidavits, prosecution memos, or court productions.
3. **Contra-Factual Premise Check**
   - Because Dahl et al. (`[Measured]`) showed LLMs readily agree with false legal premises, explicitly check user prompt assumptions against retrieved evidence before answering (e.g., if a user asks *"Why did Dunn attend the 09 Jan vote?"*, surface `EV-0091` contradicting presence before addressing the question).

**Verification plan:** [`INV-RES-0003-R01`](./proposed-investigations.md#inv-res-0003-r01) (3-lane hybrid retrieval vs. BM25-only) and [`INV-RES-0004-R01`](./proposed-investigations.md#inv-res-0004-r01) (deterministic citation gate vs. prompt-only RAG).

---

## Pillar 6 — Compartment Pre-Filtering, CJIS Compliance & Architectural Prompt-Injection Defense

### Problem & Current Gap

Accuracy includes **authorization accuracy** (never leaking sealed or out-of-compartment material into results, counts, or summaries) and **integrity against adversarial inputs** (seized emails, tips, and PDFs are untrusted data that can carry indirect prompt injections). Currently:
- `SearchIndex` in `crates/investigate-storage/src/search.rs` scopes queries by `case_id` only—it lacks `sensitivity`, `compartment_ids`, `clearance_tags`, and `sealed_flag` fields for pre-retrieval enforcement.
- `frame_untrusted_content` text delimiters in `investigate-core` reduce casual confusion but offer **no provable control-flow boundary** against indirect prompt injection inside hostile evidence.

### Primary-Source Basis

- **`[Standard/Legal]` FBI CJIS Security Policy v6.0** (`CJISD-ITS-DOC-08140-6.0`, approved December 27, 2024; superseding v5.9.5 of July 9, 2024; subsequently updated to v6.1 in 2026): Aligns criminal-justice IT controls with **NIST SP 800-53** families (`AC` Access Control, `AU` Audit & Accountability, `SC` System & Communications Protection), requiring FIPS 140-3 / AES-256 encryption and comprehensive immutable audit logging of queries, reads, modifications, and denials.
- **`[Standard/Legal]` NIST SP 800-162** (*Guide to Attribute Based Access Control — ABAC*): Authorizes operations via logical policy evaluation over **user**, **resource**, and **environment** attributes—matching case compartments, clearance levels, jurisdiction, and sensitivity tiers.
- **`[Standard/Legal]` / `[Measured]` Google Zanzibar** (Pang, Cáceres, Burrows et al., USENIX ATC 2019): Relationship-Based Access Control (ReBAC) achieving sub-10ms p95 latency with **external consistency via logical timestamps (*zookies*)**, explicitly preventing the **"new enemy" problem** where stale ACL caches let a revoked user read newly added content or vice versa.
- **`[Measured]` CaMeL: Defeating Prompt Injections by Design** (Debenedetti, Shumailov, Fan, Hayes, Carlini, Fabian, Kern, Shi, Terzis & Tramèr, Google / Google DeepMind / ETH Zurich, March 2025, `arXiv:2503.18813`): Wraps LLMs in a capability-based runtime separating **control flow** (derived strictly from trusted user intent) from **data flow** (provenance-tagged untrusted retrieved text). Demonstrated provable security guarantees against indirect prompt injection on *AgentDojo* without modifying model weights.
- **`[Measured]` The Instruction Hierarchy** (Wallace, Xiao, Leike, Weng, Heidecke & Beutel, OpenAI, April 2024, `arXiv:2404.13208` / ICLR 2025): Trains models to enforce privilege priority (`system > user > untrusted tool/document outputs`) as complementary defense-in-depth beneath architectural isolation.

### Concrete Design Upgrades (`[Modeled]`)

1. **Mandatory Index-Time Pre-Filtering in Tantivy & Vector Store**
   - Add `compartment_ids` (multi-value `STRING | FAST`), `sensitivity_rank` (`u64` `FAST`), `sealed_flag` (`u64` `FAST`), and `redaction_state` fields directly to `SearchIndex` and vector store metadata.
   - Inject mandatory ACL `BooleanQuery` predicates **before** BM25/KNN scoring and top-$k$ truncation—never post-filter.
   - Eliminate existence/count side channels: return authorized `total_hits` only (never leaking "4 matching sealed records exist" unless the user's policy explicitly grants redacted-existence visibility, as in `northridge.ts` `RUN 8841`'s audited summary).
2. **Zookie-Style Policy Epoch Consistency**
   - Maintain a monotonic `policy_epoch` integer incremented on every case ACL, seal, legal-hold, or clearance change. Bind every search cache entry, assistant turn, and export job to its `policy_epoch` so stale results are rejected immediately upon revocation.
3. **CaMeL Dual-LLM / Capability Split in `investigate-harness`**
   - **Privileged Planner:** Receives the investigator's trusted query plus typed metadata/schemas (`artifact_id`, `media_kind`, `sensitivity`, `page_count`), **never raw untrusted evidence text**. Outputs an explicit execution plan of typed tool calls checked against deterministic policy rules (including `BiometricRestricted` local-only egress rules).
   - **Quarantined Extractor:** Reads untrusted seized document/OCR/transcript text with **zero tool-calling authority, zero write capability, and zero network egress**. Returns strictly typed JSON validated against Serde/Zod schemas and re-anchored to exact vault byte spans before entering the planner's data graph.
   - Retain `frame_untrusted_content` and Instruction Hierarchy-compatible system prompts as defense-in-depth, never as the primary boundary.
4. **CJIS-Aligned Audit Record**
   - Log every query, pre-filter predicate, `policy_epoch`, accessed evidence IDs, denied access attempts (counts/reasons restricted by role), model/tool versions, and export events in the append-only hash-chained audit ledger.

**Verification plan:** [`INV-RES-0008-R01`](./proposed-investigations.md#inv-res-0008-r01) (CaMeL vs. delimiter framing) and [`INV-RES-0009-R01`](./proposed-investigations.md#inv-res-0009-r01) (pre-retrieval vs. post-retrieval ACL filtering).

---

## Pillar 7 — Human-in-the-Loop Calibration, Automation-Bias Defenses & Continuous Verification

### Problem & Current Gap

Even a low-error pipeline produces worse real-world investigative outcomes if investigators rubber-stamp confident-sounding AI summaries (**automation bias**) or if uncalibrated confidence scores hide ambiguity. `northridge.ts` models `humanOnly` decisions (accepting exculpatory findings, elevating POI to subject, approving warrant affidavits), yet the UI and engine need empirically grounded friction patterns, statistical calibration, and continuous validation receipts.

### Primary-Source Basis

- **`[Measured]` *To Trust or to Think: Cognitive Forcing Functions Can Reduce Overreliance on AI*** (Buçinca, Malaya & Gajos, ACM CSCW 2021, `arXiv:2102.09692`): Passive AI explanations alone often fail to prevent overreliance because users rely on fast heuristic judgment. **Cognitive forcing functions** (on-demand AI recommendation, delayed reveal, requiring an initial human assessment before revealing the AI proposal) significantly reduced overreliance when the AI was wrong—at a documented trade-off of higher perceived user friction.
- **`[Standard/Legal]` / `[Measured]` *A Gentle Introduction to Conformal Prediction*** (Angelopoulos & Bates, *Foundations and Trends in Machine Learning*, 2023, `arXiv:2107.07511`): Distribution-free, finite-sample uncertainty quantification producing calibrated **prediction sets** guaranteed to contain the true label at user-specified probability $1 - \alpha$ (e.g., 95%), enabling principled **selective abstention** instead of brittle point guesses.
- **`[Standard/Legal]` NIST AI RMF 1.0 (NIST AI 100-1, Jan 2023) & Generative AI Profile (NIST AI 600-1, July 2024)**: Structured risk lifecycle (`Govern`, `Map`, `Measure`, `Manage`) identifying 12 generative-AI risk categories including confabulation, information integrity, data privacy, and human-AI configuration.

### Concrete Design Upgrades (`[Modeled]`)

1. **Cognitive Forcing UI for `humanOnly` Decisions**
   - For high-consequence gates (warrant affidavit approval, *Brady*/*Giglio* routing, POI→subject elevation, entity merges, defense redaction sign-off):
     - Display raw cited source spans, bounding-box crops, and opposing/conflicting records **first**.
     - Make assistant synthesis **on-demand** or require explicit element-by-element attestation checkboxes with written rationale—**never** expose a one-click `"Accept All AI Findings"` button.
     - Accept lower friction for low-stakes triage (e.g., search grouping) so cognitive forcing is reserved where error cost justifies it, minimizing alert fatigue.
2. **Conformal Risk Control & First-Class Abstention**
   - Calibrate thresholds for entity-link candidate sets, OCR field acceptance, and *Brady* contradiction screening on held-out labeled calibration sets (never spent holdouts) so Investigate presents honest coverage guarantees (e.g., `"95% recall calibration set: 3 possible matches"`).
   - Treat **`Unknown / Insufficient Evidence`** as a successful, expected output state rather than forcing binary classifications.
3. **FRE 702 / NIST AI RMF Validation Receipts via `research/`**
   - Pin exact extractor binary, OCR backend, embedding/reranker digest, LLM identifier, prompt template SHA-256, and `policy_epoch` in every run manifest.
   - Tie every production accuracy claim in documentation or UI copy strictly to an immutable, independently reviewed validation receipt inside `research/index.jsonl` (never claiming operational accuracy from synthetic demo fixtures).

---

## Prioritized Engineering Roadmap

Sequenced by **accuracy-and-safety gain per unit of engineering effort**, keeping local-first/air-gapped operation viable at every stage:

### Wave 1 — Immediate High-ROI Data Hygiene (Deterministic, No Heavy Models)
1. Replace `MIN_EMBEDDED_PDF_CHARS = 20` with stream-quality + raster-coverage detection and universal `NormRect` word bounding boxes for both born-digital and OCR PDFs (`investigate-media`).
2. Add `compartment_ids`, `sensitivity_rank`, `sealed_flag`, and `redaction_state` fields plus mandatory pre-scoring ACL predicates and `policy_epoch` invalidation to `SearchIndex` (`investigate-storage`).
3. Add exact-identifier non-stemming Tantivy field/analyzer (`investigate-storage`).
4. Implement the deterministic vault byte-span citation checker before displaying any quoted citation or affidavit assertion (`investigate-harness` + chat UI).
5. Introduce bitemporal assertion and uncertain temporal interval (`raw_ts`, `source_clock_id`, `[t_min, t_max]`, `skew_model_ref`) schemas (`investigate-core`, `investigate-storage`).

### Wave 2 — Precision & Recall Multipliers
1. Dual-layer visual-vs-embedded PDF diff alerting (`text_layer_mismatch`), structured table AST extraction, and dual-engine OCR consensus on financial/date/ID fields (`investigate-media`, `investigate-ocr`).
2. Three-lane hybrid retrieval (exact-ID + contextual BM25 + local Late-Chunked dense vectors) merged with RRF (`k = 60`) and local cross-encoder reranking (`investigate-storage`).
3. Forensic interview audio pipeline: VAD pre-segmentation + phoneme forced alignment + speaker diarization + low-confidence pause flagging (WhisperX pattern).
4. Explainable Fellegi-Sunter record linkage (Splink-style match-weight waterfalls) + correlation clustering with hard *must-not-link* constraints separating `ExactIdentity` from `CandidateLink`.

### Wave 3 — High-Assurance Verification, Security & Legal Governance
1. Claimify-style atomic decomposition + local MiniCheck/NLI entailment gate and recall-first *Brady*/*Giglio* contradiction sweep feeding ACH & statutory element matrices.
2. CaMeL-style Privileged Planner / Quarantined Extractor separation inside `investigate-harness`.
3. Split conformal risk calibration + first-class abstention states across OCR fields, entity linkage, and contradiction screening.
4. Cognitive-forcing UI patterns on all `humanOnly` console workflows.
5. CASE/UCO JSON-LD export, C2PA v2.1/v2.2 + RFC 3161 media verification, RFC 9162 Merkle roots, and FRE 902(13)/(14) certification bundle generator.

---

## Primary Source Bibliography

| Short Key | Title & Authors / Issuer | Date / Venue | Stable Identifier | Pillar(s) |
| --- | --- | --- | --- | --- |
| **FRE 902(13)/(14)** | Federal Rules of Evidence 902(13) & 902(14) — Certified Electronic Process & Copied Data | Effective Dec 1, 2017 | U.S. Federal Rules of Evidence | 1 |
| **FRE 702** | Federal Rule of Evidence 702 — Testimony by Expert Witnesses (2023 Amendment) | Effective Dec 1, 2023 | U.S. Federal Rules of Evidence | 1, 3, 7 |
| **Brady / Giglio / JM 9-5.001** | *Brady v. Maryland*; *Giglio v. United States*; DOJ Justice Manual § 9-5.001 | 1963 / 1972 / DOJ Policy | `373 U.S. 83`; `405 U.S. 150`; `JM 9-5.001` | 1, 4 |
| **ISO/IEC 27037** | Guidelines for identification, collection, acquisition and preservation of digital evidence | International Standard | `ISO/IEC 27037` | 1 |
| **NIST SP 800-86** | Guide to Integrating Forensic Techniques into Incident Response | NIST | `NIST SP 800-86` | 1 |
| **SWGDE / NIST CFTT** | Scientific Working Group on Digital Evidence guidelines; Computer Forensic Tool Testing | Ongoing | `swgde.org` / NIST CFTT | 1, 7 |
| **CASE / UCO** | Cyber-investigation Analysis Standard Expression & Unified Cyber Ontology (Linux Foundation CDO) | Open Specification | `caseontology.org` / `unifiedcyberontology.org` | 1 |
| **C2PA v2.1 / v2.2** | Coalition for Content Provenance and Authenticity Technical Specification | Sept 2024 / May 2025 | `c2pa.org` Spec v2.1 / v2.2 | 1 |
| **RFC 3161** | Internet X.509 Public Key Infrastructure Time-Stamp Protocol (TSP) | IETF | `RFC 3161` | 1 |
| **RFC 9162** | Certificate Transparency Version 2.0 (Laurie, Langley, Kasper, Messeri, Stradling) | Dec 2021, IETF | `RFC 9162` | 1 |
| **OmniDocBench** | *OmniDocBench: Benchmarking Diverse PDF Document Parsing with Comprehensive Annotations* | CVPR 2025 | `arXiv:2412.07626` | 2 |
| **Docling** | *Docling Technical Report* (IBM Research) | 2024 | `arXiv:2408.09869` | 2 |
| **olmOCR / olmOCR 2** | *olmOCR: Unlocking Trillions of Tokens in PDFs with VLMs* (Poznanski et al., AI2); *olmOCR 2* | Feb 2025 / Oct 2025 | `arXiv:2502.18443` / `arXiv:2510.19817` | 2 |
| **Careless Whisper** | *Careless Whisper: Speech-to-Text Hallucination Harms* (Koenecke et al.) | ACM FAccT 2024 | `arXiv:2402.08021` | 2 |
| **WhisperX** | *WhisperX: Time-Accurate Speech Transcription of Long-Form Audio* (Bain et al.) | INTERSPEECH 2023 | `arXiv:2303.00747` | 2 |
| **Fellegi-Sunter** | *A Theory for Record Linkage* (Fellegi & Sunter) | 1969, *JASA* | Classic probabilistic linkage paper | 3 |
| **Splink** | *Splink: Free software for probabilistic record linkage at scale* (Linacre et al., UK MoJ) | 2022 | `moj-analytical-services.github.io/splink` | 3 |
| **W3C PROV-DM** | PROV-DM: The PROV Data Model | W3C Recommendation | `w3.org/TR/prov-dm/` | 3 |
| **Allen (1983)** | *Maintaining Knowledge about Temporal Intervals* (James F. Allen) | 1983, *CACM* | Allen's Interval Algebra | 4 |
| **ACH (Heuer, 1999)** | *Psychology of Intelligence Analysis* — Analysis of Competing Hypotheses (Richards J. Heuer Jr.) | 1999, CIA CSI | CIA monograph | 4 |
| **Claimify** | *Towards Effective Extraction and Evaluation of Factual Claims* (Metropolitansky & Larson, MSR) | ACL 2025 | `arXiv:2502.10855` | 4, 5 |
| **MiniCheck** | *MiniCheck: Efficient Fact-Checking of LLMs on Grounding Documents* (Tang, Laban & Durrett) | EMNLP 2024 | `arXiv:2404.10774` | 4, 5 |
| **ContractNLI** | *ContractNLI: A Dataset for Document-level NLI for Contracts* (Koreeda & Manning) | EMNLP 2021 | `arXiv:2110.01799` | 4, 5 |
| **BEIR** | *BEIR: A Heterogeneous Benchmark for Zero-shot Evaluation of IR Models* (Thakur et al.) | NeurIPS 2021 | `arXiv:2104.08663` | 5 |
| **RRF (Cormack 2009)** | *Reciprocal Rank Fusion outperforms Condorcet and individual Rank Learning Methods* (Cormack et al.) | ACM SIGIR 2009 | SIGIR 2009 | 5 |
| **Contextual Retrieval** | *Introducing Contextual Retrieval* (Anthropic) | Sept 2024 | `anthropic.com` engineering note | 5 |
| **Late Chunking** | *Late Chunking: Contextual Chunk Embeddings Using Long-Context Embedding Models* (Günther et al., Jina AI) | Sept 2024 | `arXiv:2409.04701` | 5 |
| **Hallucination-Free?** | *Hallucination-Free? Assessing the Reliability of Leading AI Legal Research Tools* (Magesh et al., Stanford RegLab) | *JELS* Vol. 22(2), pp. 216–242, June 2025 | `arXiv:2405.20362` | 5 |
| **Large Legal Fictions** | *Large Legal Fictions: Profiling Legal Hallucinations in LLMs* (Dahl et al.) | *J. Legal Analysis* 16(1), pp. 64–93, 2024 | `arXiv:2401.01301` | 5 |
| **ALCE** | *Enabling Large Language Models to Generate Text with Citations* (Gao, Yen, Yu & Chen) | EMNLP 2023 | `arXiv:2305.14627` | 5 |
| **FActScore** | *FActScore: Fine-grained Atomic Evaluation of Factual Precision* (Min et al.) | EMNLP 2023 | `arXiv:2305.14251` | 5 |
| **CJIS v6.0** | FBI Criminal Justice Information Services Security Policy v6.0 | Dec 27, 2024 | `CJISD-ITS-DOC-08140-6.0` | 6 |
| **NIST SP 800-162** | Guide to Attribute Based Access Control (ABAC) Definition and Considerations | NIST | `NIST SP 800-162` | 6 |
| **Zanzibar** | *Zanzibar: Google's Consistent, Global Authorization System* (Pang, Cáceres, Burrows et al.) | USENIX ATC 2019 | USENIX ATC '19 | 6 |
| **CaMeL** | *Defeating Prompt Injections by Design* (Debenedetti et al., Google / DeepMind / ETH Zurich) | March 2025 | `arXiv:2503.18813` | 6 |
| **Instruction Hierarchy** | *The Instruction Hierarchy: Training LLMs to Prioritize Privileged Instructions* (Wallace et al., OpenAI) | April 2024 / ICLR 2025 | `arXiv:2404.13208` | 6 |
| **To Trust or to Think** | *To Trust or to Think: Cognitive Forcing Functions Can Reduce Overreliance on AI* (Buçinca et al.) | ACM CSCW 2021 | `arXiv:2102.09692` | 7 |
| **Conformal Prediction** | *A Gentle Introduction to Conformal Prediction and Distribution-Free UQ* (Angelopoulos & Bates) | 2023, *FnTML* | `arXiv:2107.07511` | 7 |
| **NIST AI 100-1 / 600-1** | AI Risk Management Framework 1.0 & Generative AI Profile | Jan 2023 / July 2024 | `NIST AI 100-1` / `NIST AI 600-1` | 7 |
