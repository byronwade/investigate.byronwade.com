# Research publication console guide

**Maturity:** Experimental

`python -B -m research.publication` turns committed, verified `research/index.jsonl` records into
signed schema-1 editions materialized into `src/lib/shared/research/catalog.json`.

## Inspect offline

```sh
python -B -m research.publication --help
python -B -m research.publication status
```

## Custodian roles

Signatures use namespace `investigate-publication-v1` with distinct bare Ed25519 public keys:

- `scientist` — signs `review`
- `publisher` — signs `approve`, `reject`, or `withdraw`
- `release` — optional key signing `promote` or `reconcile` for `https://investigate.byronwade.com`

## Workflow

1. Provision custodians once via `trust <absolute-keys.json>`.
2. Stage a committed Git revision via `stage <INV-RES-NNNN-R01> --source <commit>`.
3. Move from `private` to `internal` via `submit <study>`.
4. Obtain detached signatures for `review` and `approve` (or `reject` / `withdraw`) using
   `challenge` and `ssh-keygen -Y sign -n investigate-publication-v1`.
5. Materialization writes formatted sorted-key JSON to `src/lib/shared/research/catalog.json`.
   Preview delivery checks `/research/catalog.json`, index revisions, report digests, and `404`
   responses for non-completed or withdrawn editions.
