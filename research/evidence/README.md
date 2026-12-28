# Evidence index

No completed experimental envelopes are committed yet. The initial record in
[index.jsonl](../index.jsonl) registers `INV-RES-0001-R01` as a proposed question awaiting
independent review.

Completed, reviewed V1 envelopes exported by `research/engine.py export` are stored here only after
redacting private paths, verifying canonical manifest SHA-256 digests, and recording the matching
append-only index event. Verify saved envelopes with `node research/verify-evidence.mjs`.
