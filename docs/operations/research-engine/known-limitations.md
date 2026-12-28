# Known limitations

**Maturity:** Experimental

- `research/science.py` pins a placeholder `PAPER` digest (`000...000`) until an operator retrieves
  and independently verifies the exact primary RFC 9162 bytes. Offline tests patch this digest with
  synthetic test bytes.
- Synthetic LCG control sequences measure exact segment recovery only. They exclude metadata
  overhead, storage layout, clock skew, witness credibility, and forensic validity.
- SSH signature verification proves possession of a registered private key under local OS trust; it
  cannot verify reviewer independence or scientific correctness.
- Loopback security in `research/assisted/server.py` protects against casual cross-origin browser
  requests on a single-user workstation; it cannot defend against a compromised OS account.
- No live provider call, enrollment, or production deployment has been executed or authorized.
