# ADR 0012. Run the Nitro Worker locally and keep the Node build explicit

Accepted on 2026-12-27. This updates the runtime choice in [ADR 0002](./0002-vite-nitro-build.md).

## Context

The default Nitro build emits a Cloudflare module. Running that module directly with Node can exit successfully without starting a listener. A production check must exercise server rendering, TanStack server functions and the static assets binding together.

## Decision

- Keep one TanStack Start and Nitro build. Use the Cloudflare module preset locally and in CI. The existing Vercel environment keeps Nitro provider detection.
- Use the project’s pinned Wrangler and checked-in `wrangler.jsonc` for local Worker execution. Serve `.output/public` through `ASSETS` and the matching server entry at `.output/server/index.mjs`. Never infer a working server from an exit code.
- `pnpm start` checks `.output/nitro.json` before choosing the local Worker or the standalone Node listener. `pnpm build:node` explicitly builds the Node preset. Both builds write to the same output directory.
- `pnpm worker:check` runs a dry run. Run it on a fresh Worker build. No publish or account configuration change is part of verification.
- Use immutable caching for fingerprinted `/assets/*` via Nitro’s generated `_headers`. Keep HTML and server-function results outside that rule. Server rendering must never share a mutable query client between requests.
- Use intent preloading and the route-specific freshness window for Foundation status. Split archive chunks into `assets/paper/` so console pages with the same name are counted against working-app budgets. Load the desktop preview shell from `assets/workspace/` only on demand. Check its 200 KiB budget separately. Client source maps are for local `ANALYZE=true` builds.

## Consequences

Full verification builds once, checks the assets and starts a matching server for smoke and accessibility tests. Verification sets `E2E_PREBUILT=1` so every selected Playwright project shares a single Worker. Leave that variable unset for independent runs. Use a free `E2E_PORT` when another server is already running.

The Node build is an independent fallback. To return to Worker testing, stop the local process, run `pnpm build` and start the result. Never publish a Node output directory as a Worker.

## Alternatives considered

Running the Worker entry directly with Node skips the Worker runtime. Adding another framework adapter would duplicate the existing Nitro integration. Both options would make local behavior harder to compare with the deployment artifact.
