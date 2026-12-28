"""Independent arithmetic audit using raw trace offsets and direct canonical equality."""
from fractions import Fraction
import json
from statistics import mean

from science import FIXTURE, KINDS, PROTOCOL, canonical_record, digest, generate_records, payload_bytes, require


def audit(condition, rows, finding):
    require(condition in KINDS, "unknown condition")
    seeds = PROTOCOL["seeds"]
    require(len(rows) == len(seeds) + 1, "panel length")
    differences = []
    for i, row in enumerate(rows):
        if i == len(seeds):
            source = json.loads(FIXTURE.read_text(encoding="utf-8"))
        else:
            source = generate_records(seeds[i])
        inserted = {
            "id": "rec-edit",
            "seq": 0,
            "kind": condition,
            "payload": "ffffffffffffffff",
            "ref": "ref-edit",
        }
        cut = (
            0
            if condition == "custody"
            else len(source)
            if condition == "cross-ref"
            else len(source) // 2
        )
        changed = source[:cut] + [inserted] + source[cut:]
        raw = row["raw"]
        require(
            raw["sha256"] == [digest(payload_bytes(source)), digest(payload_bytes(changed))],
            "independent input mismatch",
        )

        def blocks(data, key):
            parts = [tuple(canonical_record(r) for r in data[pos : pos + n]) for pos, n, _ in raw[key]["incremental"]]
            require(sum(len(p) for p in parts) == len(data), "independent reconstruction")
            return parts

        def lost(old, new):
            return sum(len(block) for block in new if block not in old)

        def fixed(data):
            size = PROTOCOL["segment_links"]
            return [tuple(canonical_record(r) for r in data[k : k + size]) for k in range(0, len(data), size)]

        loss = lost(blocks(source, "original"), blocks(changed, "edited"))
        control = lost(fixed(source), fixed(changed))
        effect = Fraction(control - loss, len(changed))
        require(
            row["metrics"]
            == {
                "delta": str(effect),
                "total_links": len(changed),
                "flat_links": len(changed) - control,
                "structured_links": len(changed) - loss,
            },
            "independent metric mismatch",
        )
        differences.append(effect)
    fixture_delta = differences.pop()
    n = len(differences)
    low = (sum(differences) - max(differences)) / (n - 1)
    high = (sum(differences) - min(differences)) / (n - 1)
    decision = "accepted" if low > 0 else "rejected" if high <= 0 else "inconclusive"
    require(
        finding["verdict"] == decision
        and finding["mean_delta"] == str(mean(differences))
        and finding["leave_one_out_range"] == [str(low), str(high)]
        and finding["fixture_delta"] == str(fixture_delta),
        "independent decision mismatch",
    )
    return {
        "arithmetic": "verified",
        "shared_dependency": "research/probe.mjs boundary traces",
        "external_review": "pending",
        "holdout_agrees_with_panel": (fixture_delta > 0) == (mean(differences) > 0),
    }
