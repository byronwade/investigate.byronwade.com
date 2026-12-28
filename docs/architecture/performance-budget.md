# Performance Budget

Starter budgets enforced by `pnpm perf` (uncompressed on-disk assets after build):

| Metric | Budget |
| --- | --- |
| Total JS (shared/entry) | 900 KiB |
| Lazy workspace shell | 200 KiB |
| Total CSS | 120 KiB |
| Largest JS chunk (shared/entry) | 450 KiB |

Each Paper artboard under `src/features/console/screens/paper/` loads on demand at `/console/reference/<slug>`. The build places those chunks in `assets/paper/`. The budget checks that each artboard has its own chunk and reports their total separately. The workspace shell has its own limit under `assets/workspace/`. Other working routes count toward both shared JavaScript limits, including routes with the same names as archived screens.

## Initial page load

The Chromium smoke tests open the production build in a fresh browser context for each route. Once the theme button is interactive, Resource Timing counts decoded JavaScript bytes. Home and Foundation each have a 450 KiB limit. Command center and case overview each have a 600 KiB limit. None may load a Paper chunk or the workspace shell. Use the production build when running these checks locally.

These measurements cover individual page loads. The on-disk limits above cover the complete app. Neither measures compressed transfer size or network latency.

## Deferred console controls

The command palette, New menu, and More sheet load on demand. The first successful download is shared across focus, pointer intent, and activation. If a request fails, the shell offers Quick links and preserves the current page. The next activation requests the same hashed chunk with a fresh retry parameter. A failed preload can recover on the first click.

The Vite `control-url` query exposes the URL of the existing dynamic chunk. Its small URL modules belong to the console shell, while the menu code stays deferred. Run `pnpm exec playwright test e2e/control-recovery.spec.ts` against a production build to check both persistent and temporary outages.

## Core Web Vitals / Lighthouse expectations

Configured in `lighthouserc.cjs` (warn-level initially to account for performance variance across runs):

| Category | Target |
| --- | --- |
| Performance | ≥ 0.85 (warn) |
| Accessibility | ≥ 0.95 (error) |
| Best practices | ≥ 0.90 (warn) |
| SEO | ≥ 0.90 (warn) |

## Enforcement

`pnpm verify` checks the built client once before starting Playwright. PRs then use that build for a Wrangler dry run. The manual Performance workflow reproduces the bundle report, Worker packaging check and budget limits independently. A budget breach fails either workflow.
