# Performance Budget

Starter budgets enforced by `pnpm perf` (uncompressed on-disk assets after build):

| Metric | Budget |
| --- | --- |
| Total JS (shared/entry) | 900 KiB |
| Total CSS | 120 KiB |
| Largest JS chunk (shared/entry) | 450 KiB |

Each Paper artboard under `src/features/console/screens/paper/` loads on demand at `/console/reference/<slug>`. The build places those chunks in `assets/paper/`. The budget checks that each artboard has its own chunk and reports their total separately. Every working route counts toward both JavaScript limits, including routes with the same names as archived screens.

## Initial page load

The Chromium smoke tests open the production build in a fresh browser context for each route. Once the theme button is interactive, Resource Timing counts decoded JavaScript bytes. Home and Foundation each have a 450 KiB limit. Command center and case overview each have a 600 KiB limit. None may load a Paper chunk. Use the production build when running these checks locally.

These measurements cover individual page loads. The on-disk limits above cover the complete app. Neither measures compressed transfer size or network latency.

## Core Web Vitals / Lighthouse expectations

Configured in `lighthouserc.cjs` (warn-level initially for performance variance on self-hosted hardware):

| Category | Target |
| --- | --- |
| Performance | ≥ 0.85 (warn) |
| Accessibility | ≥ 0.95 (error) |
| Best practices | ≥ 0.90 (warn) |
| SEO | ≥ 0.90 (warn) |

## Promoting to blocking

1. Collect baselines on the self-hosted runner for a week
2. Tighten budgets to p75 observations + margin
3. Remove `continue-on-error: true` from `.github/workflows/performance.yml`
