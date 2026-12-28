# ADR: Dual-Target Tauri v2 + Rust Investigative Desktop Architecture

- **Status:** Accepted
- **Date:** 2026-12-27

## Context

The Investigate Master Development Prompt calls for a Rust-first investigative intelligence harness capable of immutable evidence preservation (BLAKE3 + SHA-256), sub-millisecond full-text search, hardware-aware local OCR with word bounding boxes, non-destructive image/document/video forensics, case-scoped authorization, and a conversational interface with dynamic interactive artifacts. At the same time, the repository already hosts a production TanStack Start web foundation (`vite.config.ts`, `/console/*`, `pnpm verify`).

## Decision

Adopt a **dual-target repository layout** that preserves the existing TanStack Start web build intact while adding a standalone Tauri v2 + Rust Cargo workspace:

- **Rust workspace (`Cargo.toml` + `rust-toolchain.toml` pinned to `1.101.0`):**
  - `crates/investigate-core` — domain models, epistemic status taxonomy (`Verified`, `Corroborated`, `Reported`, `Inferred`, `Conflicting`, `Unknown`), explicit case-level authorization, external AI sensitivity gates (`BiometricRestricted` never leaves local machine; `Restricted` requires explicit case grant), and prompt-injection quarantine envelopes (`frame_untrusted_content`).
  - `crates/investigate-storage` — content-addressed immutable Evidence Vault (single-pass streaming BLAKE3 + SHA-256, atomic write + read-only originals, strict traversal containment), SQLite WAL database with SHA-256 hash-chained custody and audit logs, and Tantivy full-text index scoped per case.
  - `crates/investigate-ocr` — tiered local OCR router: native `Windows.Media.Ocr` + `Windows.Data.Pdf` rasterizer on Windows (zero-download, word bounding boxes), pure-Rust `ocrs` 0.14 + `rten` 0.28 neural inference when local models are present, and `tesseract` CLI TSV fallback. Includes Rayon parallel batch processing with cancellation and deterministic synthetic benchmark fixtures.
  - `crates/investigate-media` — bounded image decoding, EXIF extraction, Laplacian sharpness/blur and exposure metrics, 64-bit dHash near-duplicate detection, non-destructive enhancement & privacy redaction pipeline, PDF (embedded text with automatic scanned-page OCR fallback), DOCX, spreadsheet/CSV/text extraction, and `ffprobe`/`ffmpeg` media inspection preserving separate timestamp sources without silent normalization.
  - `crates/investigate-harness` — provider-independent autonomous orchestration routing natural-language objectives + attached evidence to deterministic Rust tools, emitting streaming `ProgressEvent`s and dynamic artifact directives while enforcing sensitivity policies before contacting non-local AI providers.
  - `src-tauri` — Tauri v2 desktop shell exposing typed IPC commands with case-level authorization enforcement on every read/write/preview command.
- **Desktop SPA (`desktop.html`, `vite.desktop.config.ts`, `src/desktop/main.tsx`):** Zero-server static Vite bundle built into `dist-desktop/` with direct `@tauri-apps/api` IPC calls.
- **Web Preview (`/workspace`):** Lazy-loaded TanStack Router route reusing the same `WorkspaceShell` UI backed by clearly labeled synthetic browser-preview fixtures when `__TAURI_INTERNALS__` is absent. Budgeted separately (`workspaceJs <= 200 KiB`) in `scripts/ci/perf-budget.mjs`.

## Consequences

- Zero impact on the existing marketing site or `/console` Paper Investigation Console.
- Full native desktop speed for hashing, SQLite WAL, Tantivy search, OCR, and media probing with zero required cloud dependencies.
- Build disk footprint: Cargo builds produce multi-GB `target/` directories; on hosts with low `C:` free space, set `CARGO_TARGET_DIR` to another drive.
- Local-only authentication model on desktop; multi-user tenant isolation, remote connectors (Phase 4), and knowledge graph/timeline/report engines (Phase 3) remain follow-on phases.

## Alternatives considered

- **Tauri-only replacement:** Rejected to preserve existing TanStack Start web app and CI gates.
- **Electron + Node.js OCR:** Rejected due to memory overhead, slower cold start, and weaker memory-safety guarantees for untrusted forensic inputs.
- **Cloud-only OCR:** Rejected due to evidence privacy, offline operation requirements, and external egress restrictions on `Restricted` / `BiometricRestricted` records.
