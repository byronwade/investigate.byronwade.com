# Research budget policy

**Maturity:** Experimental

Current authorized live spend is **zero**.

## V1 local engine

`research/ledger.py` uses synthetic local test units (never USD). All six ceilings (`month`, `day`,
`investigation`, `planner`, `solver`, `reviewer`) must be positive integers `<= 10^9` and explicitly
approved before queueing work. Unsettled reservations retain their full maximum charge.

## Assisted provider control plane

`research/assisted/runtime.py` enforces integer USD nanodollars (`1 USD = 1,000,000,000`):

- Maximum ceiling: `$160` within a `$180` envelope (`$20` reserve).
- Enforces `cycle` (rolling 31 days), `day` (rolling 24 hours), `investigation` (lifetime),
  `role` (rolling 31 days), `request` (per call), and `requests` (max 7 per audit).
- Disputed settlements or unresolved reservations freeze further dispatch until finance signs a
  `settle` decision linked to the independent billing proof SHA-256.

## Release-only one-shot check

`research/release/openai_check.py` isolates one lifetime slot for `Investigate-Research` in
`research/.state/v1-provider.sqlite` with explicit per-scope nanodollar caps and an irreversible
halt flag (`stop`).
