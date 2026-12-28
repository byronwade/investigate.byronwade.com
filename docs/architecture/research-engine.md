# Investigate research engine architecture

**Maturity:** Experimental

Standalone local developer tooling modeled on DITS's four-layer research system. The Investigate
web application remains independent of Python, SQLite research ledgers, model providers, and
credentials.

## Four layers

1. **V1 deterministic engine (`research/`)** — lease-based SQLite WAL queue (`ledger.py`,
   `worker.py`, `engine.py`), fixed protocol (`protocol.json`), deterministic Node.js probe
   (`probe.mjs`), independent arithmetic audit (`review.py`), fixture advisory (`advisory.py`),
   external review reference store (`knowledge.py`), and append-only record (`index.jsonl`).
2. **Release-only provider check (`research/release/openai_check.py`)** — isolated one-shot
   SQLite slot (`v1-provider.sqlite`) and halt flag for verifying one scoped `Investigate-Research`
   Responses call in integer USD nanodollars.
3. **Bounded AI-assisted control plane (`research/assisted/` + `src/operator/`)** — Ed25519
   SSH-signed (`investigate-research-v1`) four-role approvals (`scientist`, `finance`, `operator`,
   `verifier`), nanodollar budget ceilings, non-streaming OpenAI/Anthropic REST adapters, durable
   publication bridge (`bridge.py`), and loopback-only scrypt-authenticated operator dashboard
   (`127.0.0.1:8765/research/operator`).
4. **Signed publication pipeline (`research/publication/` + `src/routes/research/`)** — Ed25519
   SSH-signed (`investigate-publication-v1`) custodian console projecting immutable Git-verified
   editions into `src/lib/shared/research/catalog.json`, served via server-verified endpoints
   `/research/catalog.json` and `/research/$id/v/$version/manifest.json`.

## State machine (V1 worker)

`queued -> running -> queued` after each verified checkpoint, then `complete`. Transient failures
allow one retry (`max_attempts_per_step = 2`). Pause, stop, and emergency revoke publishing rights
immediately and fence late writes via lease token and expiry checks. Failed and completed jobs are
terminal.

## Trust and storage boundaries

- Research state lives under ignored `research/.state/` (never in Git or public assets).
- Operator UI assets build into ignored `target/operator/` via `pnpm research:operator:build` and
  are served only over `127.0.0.1` with strict `Host`, `Origin`, `Sec-Fetch-Site`, `Cache-Control`,
  and CSP headers.
- Public `/research/*` routes read only the schema-1 catalog `src/lib/shared/research/catalog.json`
  and verify SHA-256 digests server-side in `src/lib/server/research-catalog.ts`.
