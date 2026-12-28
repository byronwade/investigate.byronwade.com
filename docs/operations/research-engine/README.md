# Research operator guide

**Maturity:** Experimental

Execution is **disabled by default**. This directory documents how to inspect records offline and,
only after explicit authorization, operate the local research tools:

- [Assisted operator console](assisted.md) — Ed25519 SSH-signed plans, provider caps, and loopback UI.
- [Publication console](publication.md) — staging, independent review, approval, withdrawal, and
  delivery to `src/lib/shared/research/catalog.json`.
- [Budget policy](budget-policy.md) — synthetic V1 units, nanodollar caps, and reconciliation rules.
- [Known limitations](known-limitations.md) — scope and trust-model boundaries.

## Offline inspection and verification

```sh
python -B -E research/engine.py status
python -B -E -m unittest discover -s research -v
python -B -I -m unittest discover -s research/release -v
node research/verify-evidence.mjs
pnpm research:operator:build
```

## Emergency shutdown (V1 engine)

```sh
python -B -E research/engine.py --state research/.state/<dir> emergency
```

For the isolated one-shot provider slot:

```sh
python -B -I research/release/openai_check.py stop
```
