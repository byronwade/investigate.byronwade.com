# Permanent Investigate research record

This policy applies to every Investigate research question, round, attempt, result, reproduction,
and conclusion, including negative findings and abandoned approaches. Keep the history recoverable
locally without a chat, network service, API key, or live research database. The
[index](index.jsonl) locates durable records. A catalog entry never schedules work.

## Query the record

```powershell
Get-Content -LiteralPath research/index.jsonl -Encoding utf8 |
  ForEach-Object { $_ | ConvertFrom-Json -Depth 64 } |
  Format-Table id, kind, status, title
```

## Register before work

1. Reserve a new permanent ID `INV-RES-NNNN` and first round `-R01` in Git before work. Check
   `research/index.jsonl` for collisions. Never renumber or reuse a reserved ID.
2. Preserve the verbatim question, motivation, hypotheses, nulls, assumptions, falsifiers, and
   stopping rules. Pin primary sources by stable identifier, date, license, and SHA-256.
3. Freeze protocols and approvals by revision and digest before observing outcomes. Record
   amendments as linked successor events.
4. Commit deterministic reproduction commands, toolchain versions, input hashes, and seeds.
5. Preserve raw outputs, intermediate records, failed attempts, and contradictions. Each retry is a
   separate attempt.
6. Append final decisions per claim alongside supporting and contrary evidence. Keep independent
   review and product adoption as separate decisions.

## Index contract

Use one UTF-8 JSON object per line with no blank rows. Append lines only:

- Unique `id`
- `investigations`: list of affected `INV-RES-NNNN` IDs (`[]` only for baseline context)
- `parents`: ordered list of earlier event IDs forming an acyclic DAG
- `kind`, `status`, `title`, `recorded`
- `artifacts`: array of objects referencing immutable Git blobs (commit, locator, bytes, SHA-256,
  `id: "sha256:<hex>"`, provenance, access class) or restricted custody entries

Never edit earlier lines in place. Verify integrity with `node research/verify-evidence.mjs`.
