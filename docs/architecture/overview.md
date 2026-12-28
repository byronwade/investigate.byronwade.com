# Architecture Overview

## Rendering strategy

TanStack Start renders full documents on the server by default. Routes use loaders for server data. Client components are used where interactivity requires them (theme toggle, forms, Query refresh).

## Routing

File-based routes in `src/routes` via TanStack Router. The route tree is generated to `src/routeTree.gen.ts`.

Includes:

- Root layout, error, not-found, pending states
- Route metadata via `head`
- Intent preloading
- Focus management on navigation

## Server/client boundaries

| Path | Allowed to contain |
| --- | --- |
| `src/lib/server` | Secrets, privileged ops, Node APIs |
| `src/lib/client` | Browser APIs, Query client helpers |
| `src/lib/shared` | Isomorphic pure logic + public env |

Server functions (`createServerFn`) are the bridge for mutations/queries that must run on the server.

## Data flow

1. Route loader calls server function / server util
2. SSR sends HTML + dehydrated state as applicable
3. TanStack Query used only when client caching/refetch adds value (status panel)

No database is wired. Persistence is an extension point.

## Styling and design tokens

Tailwind CSS v4 via `@tailwindcss/vite`. Semantic tokens in `src/styles/tokens.css`. See DESIGN.md.

## Testing strategy

See docs/testing/strategy.md.

## Dependency boundaries

- Features may import components, hooks, lib
- Components should not import features
- Client modules must not import server modules
- Routes orchestrate; they should stay thin

## Performance strategy

- Route-level code splitting (framework default)
- Minimal root client JS
- Same-origin variable fonts with `font-display: swap` and a single Inter preload
- Preload destinations on intent. Lazy-load the command palette, creation menu and mobile sheet.
- Split case and media title loaders with their pages. Import case, command center and incident data directly. The home preview and the map share the same four example pins, without pulling in the rest of the agency records.
- Each Foundation mount owns a fresh QueryClient. Its status starts from a server UTC timestamp and uses a 15-second freshness window. Failed refreshes retain the previous reading.
- The [default Worker build](../decisions/0012-cloudflare-runtime.md) uses Wrangler locally. Use `pnpm build:node` for a Node entry point.
- Hashed assets from Vite for long-cache immutable files
- Bundle report + budgets in CI scripts
- Circular dependency check via madge

## CI architecture

GitHub Actions uses standard GitHub-hosted Ubuntu 24.04 runners for this public repository. The [CI guide](../operations/ci.md) describes the shared installation step and the local verification command for each event.

## Security posture

- Typed env separation
- Security header helper
- No untrusted HTML
- Dependency pinning + Dependabot
- Least-privilege workflow permissions
