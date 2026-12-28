# Investigate

Investigate is a TanStack Start workspace for reviewing case records, evidence and decisions. The console runs against typed example data. Changes such as approvals, intake decisions and closure are local to the current view. The feedback demo validates input on the server without saving it.

## Technology stack

| Area | Choice |
| --- | --- |
| Framework | TanStack Start (React) |
| Routing | TanStack Router (file-based) |
| Server state | TanStack Query (where client cache helps) |
| Build | Vite 8 |
| Deploy adapter | Nitro for Cloudflare Workers, with an explicit Node build |
| Language | TypeScript (strict) |
| Styling | Tailwind CSS v4 + CSS design tokens |
| Lint/format | Biome |
| Unit/component | Vitest + Testing Library |
| E2E / a11y | Playwright + axe |
| Dead code | Knip |
| Hooks | Lefthook + commitlint |
| Package manager | pnpm 10 |
| CI | GitHub Actions on standard Ubuntu 24.04 runners |

## Architecture overview

- Full-document SSR with route-level code splitting
- Server functions for privileged/server-only work
- Clear `client` / `server` / `shared` library boundaries
- Feature-oriented `src/features` modules
- Design tokens in `src/styles/tokens.css` (see DESIGN.md)

Details: [docs/architecture/overview.md](./docs/architecture/overview.md)

## Prerequisites

- Node.js 22.14 or newer
- pnpm 10.33.3
- Git
- Rust `1.101.0` (pinned automatically via `rust-toolchain.toml`) + platform Tauri v2 prerequisites (for desktop builds)
- Optional: `ffmpeg` / `ffprobe` on `PATH` for video/audio stream probing and keyframe extraction

## Quick start

```bash
pnpm install
cp .env.example .env
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000).

**Conversational AI Harness & Artifact Workspace:** [http://localhost:3000/workspace](http://localhost:3000/workspace) (Browser Preview mode using synthetic demo fixtures; launch the native Tauri desktop app for real BLAKE3/SHA-256 vault sealing, Windows OCR, Tantivy search, and FFprobe inspection).

**Investigation Console:** [http://localhost:3000/console](http://localhost:3000/console) redirects to the command center. Agency/media/system routes live under `/console/…`; case pages under `/console/cases/$caseId/…`. Exact Paper dumps: `/console/reference`.

Open [Northridge case chat](http://localhost:3000/console/cases/northridge/chat) to ask about the sample case. Start with “Why was invoice 8812 flagged?” and inspect a source, or use `@` to choose records and `/` for quick prompts. Case search works without an AI provider. [Case chat behavior and limits](docs/architecture/case-chat.md) covers optional on-device drafting, thread history and verification.

**Research portal:** [http://localhost:3000/research](http://localhost:3000/research) publishes signed, hash-verified research editions from `src/lib/shared/research/catalog.json`. The offline research engine, assisted operator plane, and publication console live under `research/` (see [RESEARCH.md](./RESEARCH.md) and [docs/operations/research-engine/README.md](./docs/operations/research-engine/README.md)). Execution is disabled by default.

## Native desktop app (Tauri v2 + Rust)

```bash
pnpm dev:desktop      # Vite desktop SPA dev server on :1420
pnpm build:desktop    # Build static SPA to dist-desktop/
pnpm tauri:dev        # Launch native Tauri v2 desktop window
pnpm tauri:build      # Build native release installer/binary
pnpm rust:check       # cargo check --workspace
pnpm rust:clippy      # cargo clippy --workspace --all-targets -- -D warnings
pnpm rust:test        # cargo test --workspace
```

On Windows hosts with limited free space on `C:`, redirect Cargo build artifacts (e.g., `$env:CARGO_TARGET_DIR='E:\tmp-cargo-target\investigate'`). See [ADR-0011](./docs/decisions/0011-tauri-rust-desktop-architecture.md).

**First command for a new owner:** `pnpm install && cp .env.example .env && pnpm verify`

## Development commands

Canonical commands are listed in [AGENTS.md](./AGENTS.md). Full local CI parity:

```bash
pnpm verify
```

## Environment variables

See `.env.example`. Access only through `src/lib/shared/env.ts`.

| Variable | Surface | Purpose |
| --- | --- | --- |
| `VITE_APP_NAME` | Public | App display name |
| `VITE_APP_URL` | Public | Public origin for metadata |
| `VITE_ENABLE_ANALYTICS` | Public | Feature flag placeholder (no vendor) |
| `NODE_ENV` | Server | Runtime mode |
| `SERVER_SESSION_SECRET` | Server | Optional future session signing |
| `TREG_TOKEN` | Server | Optional org-scoped token for the policy-gated `treg` OSINT connector (people, company, WHOIS, web lookups) |
| `TREG_BASE_URL` | Server | Optional `treg` gateway base URL (defaults to `https://treg.to`; HTTPS enforced except loopback) |
| `TREG_MAX_COST_USD` | Server | Optional hard per-call USD spend cap enforced server-side (defaults to `0.05`, max `1.0`) |

Both the web `/console` routes (People, Person Profile, Intelligence) and the desktop `/workspace` harness expose policy-gated `treg` OSINT research. All returned records are tagged `reported` (`requiresHumanReview: true`), attributed via `X-Treg-Meta`, capped via `X-Treg-Route-Max-Cost`, and logged with `X-Treg-Call-Id`. On desktop, tokens stay in memory only (or read from `TREG_TOKEN`), `BiometricRestricted` cases (and cases containing `BiometricRestricted` evidence) are always blocked, and `Restricted` cases require explicit per-case external transfer authorization.

## Testing

- Unit/integration: `pnpm test`, coverage via `pnpm test:coverage`
- E2E smoke: `pnpm test:e2e:smoke`
- Run Chromium, mobile, Firefox, WebKit and accessibility checks with `pnpm test:e2e:all`. Install the matching browsers with `pnpm exec playwright install`.
- Accessibility: `pnpm test:a11y`
- Strategy: [docs/testing/strategy.md](./docs/testing/strategy.md)

## Local CI

| Command | Browser coverage |
| --- | --- |
| `pnpm verify` | Pull request checks with Chromium smoke and accessibility tests |
| `pnpm verify main` | The same checks plus Chromium and mobile scenarios |
| `pnpm verify all` | Full Knip analysis and all Playwright projects, including Firefox and WebKit |

Each suite checks formatting, lint, types, coverage and dependencies, then builds the Worker once and tests that same output. PR validation also runs `pnpm worker:check` and `pnpm deps:audit`. The public repository uses standard GitHub-hosted Ubuntu 24.04 runners. See [CI operations](./docs/operations/ci.md) for setup and troubleshooting.

## Design system

Read [DESIGN.md](./DESIGN.md) before any UI work.

## Agent instructions

Coding agents must follow [AGENTS.md](./AGENTS.md).

## Repository structure

```text
src/
  components/     # shared UI (ui/ primitives)
  features/       # feature modules
  hooks/
  integrations/   # framework integrations (Query provider, etc.)
  lib/
    client/       # browser-safe modules
    server/       # server-only modules
    shared/       # isomorphic modules
  routes/         # TanStack file routes
  styles/         # tokens + global styles entry
  test/           # test setup + integration tests
  types/
docs/
  architecture/
  decisions/      # ADRs
  testing/
  operations/
.github/workflows # validation on GitHub-hosted Ubuntu
scripts/ci        # verify, budgets, release checks
e2e/              # Playwright tests
```

## Run a production build locally

| Purpose | Commands |
| --- | --- |
| Cloudflare Worker with local static assets | `pnpm build` then `pnpm start` |
| Package the Worker without publishing | `pnpm build` then `pnpm worker:check` |
| Standalone Node server | `pnpm build:node` then `pnpm start` |

`pnpm start` reads the Nitro preset of the last build. The Worker runs through the pinned Wrangler in local mode on `127.0.0.1:3000`. Set `PORT` to change the port. Rebuild after switching targets. See [the runtime decision](./docs/decisions/0012-cloudflare-runtime.md).

The [existing Vercel setup](./docs/operations/vercel.md) still uses the TanStack Start framework preset and Nitro detection on the hosted build. Deployment, domain changes and hosting policy remain separate release steps. The security headers helper requires deployment-specific integration.

## Generated files

| File | Committed? | Notes |
| --- | --- | --- |
| `src/routeTree.gen.ts` | Yes | Generated by `pnpm generate-routes` / dev/build. Do not edit. |

## Troubleshooting

| Problem | Fix |
| --- | --- |
| Route types missing | `pnpm generate-routes` |
| Env validation errors | Copy `.env.example` and set valid `VITE_APP_URL` |
| Playwright fails to start server | Ensure `pnpm build` works; check port `4173` |
| CI stays queued | Check the run’s requested image, Actions availability and concurrent job limits |
| Knip false positives | Narrow entry/ignore in `knip.config.ts` — do not ignore whole trees |
| Vercel build fails after framework migration | Confirm `vercel.json` sets `"framework": "tanstack-start"` and the Vercel project Framework Preset matches |

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md).

## Security

See [SECURITY.md](./SECURITY.md).

## License

MIT — see [LICENSE](./LICENSE).
