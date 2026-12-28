# Investigate research engine V1

**Maturity:** Experimental

This local Python and Node.js application mirrors the four-layer DITS research architecture for
Investigate. Execution starts **disabled**. No worker, live provider call, or approval is needed to
inspect the record or run offline verification. The product web app stays independent of Python,
research databases, model providers, and credentials.

## Scientific record

Start with the [permanent record policy](RECORDS.md) and [append-only index](index.jsonl).
The initial baseline registers one proposed question (`INV-RES-0001`, round `INV-RES-0001-R01`)
awaiting independent review, with zero completed studies and zero historical claims.

## Where to work

| Concern | Owner |
| --- | --- |
| Commands and scheduling | [engine.py](engine.py) and [worker.py](worker.py) handle the queue, leases, controls, retries, and reproduction. |
| State and limits | [ledger.py](ledger.py) owns SQLite transactions, reservations, and suspension. [local.example.json](local.example.json) is a sample local policy. |
| Scientific inputs | [protocol.json](protocol.json) fixes the synthetic control experiment. [science.py](science.py) validates sources and calls [probe.mjs](probe.mjs). |
| Method and fixtures | [Control verification](experiments/control-verification.md) links the protocol, primary source, controls, and pinned synthetic fixtures. |
| Reasoning and findings | [advisory.py](advisory.py) uses offline fixtures. [review.py](review.py) audits arithmetic independently. [knowledge.py](knowledge.py) links reviews and disputes. |
| Assisted control plane | `research/assisted/` provides Ed25519 SSH-signed planning, budgets, mocked/bounded provider adapters, and the private loopback operator server. |
| Publication console | `research/publication/` projects verified Git-backed editions into `src/lib/shared/research/catalog.json`. |
| Provider release check | [release/openai_check.py](release/openai_check.py) and [release/test_openai_check.py](release/test_openai_check.py) provide an isolated one-shot slot. |

## Verify offline

From the repository root with Python 3.12.10 and Node.js 22+:

```sh
python -B -E -m unittest discover -s research -v
python -B -I -m unittest discover -s research/release -v
node research/verify-evidence.mjs
```

All tests use disposable temporary directories, mocked network/provider responses, and disposable
SSH signing keys when available. No credentials or network access are required.

## What belongs in Git

Track reviewed, small, redistributable fixtures, source metadata, protocol, method, manifests,
raw traces, decisions, and validation records. Preserve failed runs and counterexamples. Never edit
a historical result or prior `index.jsonl` line in place.

Keep SQLite databases, WAL/SHM sidecars, policy state, downloaded primary documents, credentials,
private datasets, and disposable outputs under ignored `.state/`, `private/`, `datasets/`, and
`outputs/` directories.
