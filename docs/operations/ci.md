# Investigate CI

The public repository uses standard GitHub-hosted Ubuntu 24.04 runners. The shared [setup action](../../.github/actions/setup/action.yml) reads the pnpm version from `package.json` and Node from `.nvmrc`. It restores the pnpm store and installs against the frozen lockfile. Playwright uses the Chromium headless shell without a custom browser channel.

## Validation by event

| Event | Local equivalent | Browsers |
| --- | --- | --- |
| PR into main | `pnpm verify`, `pnpm worker:check`, `pnpm deps:audit` | Headless Chromium for smoke and axe |
| Push to main | `pnpm verify main` | PR coverage plus Chromium and mobile projects |
| Weekly or scheduled dispatch | `pnpm audit`, `pnpm verify all`, `pnpm deps:check` | All projects with Chromium, Firefox and WebKit |
| Manual validation | `pnpm verify`, `pnpm test:e2e:all` or `pnpm release:check` | All three engines for the full E2E option, otherwise Chromium |
| Release tag or readiness dispatch | `pnpm release:check` | Headless Chromium |
| Performance dispatch | `pnpm build`, `pnpm bundle:report`, `pnpm worker:check`, `pnpm perf` | None |

Use `pnpm exec playwright install --with-deps --only-shell chromium` to reproduce the Chromium setup on Ubuntu. Append `firefox webkit` for all engines. Standalone Playwright runs build by default. Verification builds once, checks the output and starts one local Worker for the selected projects.

## Diagnosis

1. Check the PR head SHA and the run's requested runner. A queued job has no test timings yet. Runs created under ADR 0008 retain their original labels. Retrying an old revision will use its old workflow.
2. Check Actions availability and concurrent job limits for a hosted job that remains queued. New pushes supersede older runs on the same PR.
3. Check the first failed step. The hosted runner executes type checking and coverage together and waits for both. Local verification runs them sequentially to limit memory use. Each verification command prints elapsed time. Reproduce it with the pinned tools and a clean install.
4. Cloudflare runs `wrangler preview` on PR branches. Keep an empty `previews` block in `wrangler.jsonc` and keep the ASSETS binding at the top level. Read the Cloudflare preview logs separately for a failed Workers Builds check. The GitHub dry run validates packaging without deploying. [Cloudflare documents read access for build logs](https://developers.cloudflare.com/api/builds/methods/logs/).

Keep fork PRs free of secrets. Do not reuse build outputs or test data from another revision. A green status from a previous head cannot establish readiness for a new one.
