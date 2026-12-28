# ADR 0014 — Research engine, signed operator plane, and public catalog boundary

## Status

Accepted

## Context

Investigate needs a disciplined, tamper-evident research workflow that mirrors the four-layer
architecture established in DITS without coupling the TanStack Start web application to Python,
SQLite state, external model providers, or credentials.

## Decision

1. Isolate the deterministic V1 engine, release check, bounded AI-assisted control plane, and
   signed publication console under `research/` (Python 3.12.10 + Node.js built-ins only).
2. Use a deterministic Node.js probe (`research/probe.mjs`) comparing content-defined SHA-256
   segmentation against flat 16-link block hashing on synthetic records (`custody`, `timeline`,
   `cross-ref`). Do not copy Rust/FastCDC binaries or unrelated DITS historical evidence.
3. Require distinct bare Ed25519 SSH signing keys (`ssh-keygen -Y`) for:
   - `investigate-research-v1` (`scientist`, `finance`, `operator`, `verifier`)
   - `investigate-publication-v1` (`scientist`, `publisher`, `release`)
4. Build the private operator dashboard (`src/operator/`) into ignored `target/operator/` via
   `scripts/build-operator.mjs`, served strictly on `127.0.0.1` with scrypt passphrase login.
5. Publish only schema-1 canonical JSON editions to `src/lib/shared/research/catalog.json`.
   Verify SHA-256 digests server-side in `src/lib/server/research-catalog.ts` and serve canonical
   JSON from `/research/catalog.json` and `/research/$id/v/$version/manifest.json` (returning `404`
   for non-completed editions).
6. Keep execution disabled by default across every layer.

## Consequences

- Offline verification (`pnpm research:test`, `pnpm research:verify`, `pnpm verify`) runs with zero
  secrets, zero network requests, and zero new npm or Python dependencies.
- Product builds and deployments stay free of Python, SQLite ledgers, and operator signing keys.
- Future research studies require explicit ID registration in `research/index.jsonl`, independent
  review, and separate signed disclosure before appearing on `/research/*`.

## Alternatives considered

- **Direct SQLite reads from TanStack routes:** rejected because it couples public deployments to
  local operator state and risks leaking private notes or signatures.
- **Porting DITS's Rust FastCDC crate:** rejected because Investigate is a TypeScript/Node project
  with different domain questions and does not need a Rust toolchain.
