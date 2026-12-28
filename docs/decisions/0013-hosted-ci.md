# ADR 0013. Use GitHub-hosted CI for the public repository

Accepted on 2026-12-28. Supersedes [ADR 0008](0008-self-hosted-runners.md) for Investigate.

## Context

GitHub reported zero registered runners while the PR jobs waited for the dedicated Linux runner label. The repository owner approved standard GitHub-hosted Ubuntu runners for this public repository.

## Decision

Use the standard x64 `ubuntu-24.04` image for all six workflows. Keep checkout credentials out of the worktree, grant read-only contents access and pin external actions to full commit IDs. Use the lockfile and project tool versions. Browser tests use synthetic fixtures and a local Worker. CI needs no deployment credentials.

Run the PR build, budgets, smoke and accessibility tests in the existing Quality pipeline job. Perform the Wrangler dry run on that build. Retain Performance for manual diagnostics. Run each selected browser project once per verification suite.

## Consequences

PRs no longer depend on a registered machine. Each job begins with a fresh image and can reuse the pnpm store cache. Review compute costs and data-handling requirements before making this repository private or using larger runners. [GitHub documents runner billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions).

## Alternatives and rollback

A dedicated runner would require approved isolated infrastructure and ongoing maintenance. If that becomes necessary, provision and test it before changing the workflow labels. [The former runner instructions](../operations/self-hosted-runners.md) remain available.
