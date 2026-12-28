# Bounded AI assistance operator guide

**Maturity:** Experimental

All commands run from the repository root with Python 3.12.10 and system OpenSSH (`ssh-keygen -Y`).
Execution and provider dispatch start disabled.

## Read-only inspection (no credentials, keys, or database required)

```sh
python -B -E -m research.assisted --help
python -B -E -m research.assisted investigations
python -B -E -m research.assisted status
python -B -E -m research.assisted check-plan openai --preview
python -B -E -m research.assisted check-plan anthropic --preview
```

## Private loopback dashboard

Build and serve strictly on `127.0.0.1:8765/research/operator`:

```sh
pnpm research:operator
```

Set a temporary 24–128 character ASCII passphrase at the prompt. Do not expose this listener to
tunnels, proxies, or public networks. Never paste API keys or signing keys into the browser.

## Enrollment (once per private ledger)

Prepare a private JSON object containing four distinct bare `ssh-ed25519 <base64>` public keys for
`scientist`, `finance`, `operator`, and `verifier`, then run:

```sh
python -B -E -m research.assisted init C:\path\to\assisted-public-keys.json
```

Signatures use namespace `investigate-research-v1`.
