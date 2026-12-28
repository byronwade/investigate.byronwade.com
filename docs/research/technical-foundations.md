# Technical foundations

Primary source references for Investigate's research engine.

## Append-only cryptographic audit logs

- **Title:** Certificate Transparency Version 2.0
- **Authors:** Ben Laurie, Adam Langley, Emilia Kasper, Eran Messeri, Rob Stradling
- **Standard:** IETF RFC 9162
- **Date:** December 2021
- **Stable identifier:** `https://www.rfc-editor.org/info/rfc9162`
- **Document URL:** `https://www.rfc-editor.org/rfc/rfc9162.txt`
- **Scope in this repository:** Method provenance for Merkle-style append-only audit logs and verifiable link consistency. RFC 9162 does not validate any specific forensic workflow or claim advantage for content-defined segmentation over fixed blocks on Investigate records.
- **Verification note:** Operator retrieval pins the exact page and specification bytes by SHA-256 in the private research ledger before any local study run. No automatic network fetch occurs during offline inspection or tests.
