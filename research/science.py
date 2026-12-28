"""Preregistered Investigate verification experiment. All inputs are local or generated."""
import hashlib
import json
import os
import platform
import re
import shutil
import sqlite3
import subprocess
import time
import urllib.request
from fractions import Fraction
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
PROTOCOL = json.loads((HERE / "protocol.json").read_text(encoding="utf-8"))
PROBE = HERE / "probe.mjs"
FIXTURE = HERE / "fixtures/control-case.json"
GOLDEN = HERE / "fixtures/golden.json"
SOURCE = ROOT / "docs/research/technical-foundations.md"
URL = "https://www.rfc-editor.org/info/rfc9162"
# Operator must verify and replace with the pinned document digest retrieved
# from the primary source before any non-mocked V1 study run.
PAPER = "0000000000000000000000000000000000000000000000000000000000000000"
CITATION = {
    "title": "Certificate Transparency Version 2.0",
    "author": "Ben Laurie",
    "publication_date": "2021",
    "doc_url": "https://www.rfc-editor.org/rfc/rfc9162.txt",
}
KINDS = ("custody", "timeline", "cross-ref")
MIN_LINKS = 4
MAX_LINKS = 32
ENV = {
    k: v
    for k, v in os.environ.items()
    if k.upper()
    in (
        "PATH",
        "SYSTEMROOT",
        "WINDIR",
        "TEMP",
        "TMP",
        "HOME",
        "USERPROFILE",
        "PATHEXT",
        "LOCALAPPDATA",
    )
}


class Invalid(ValueError):
    pass


def require(condition, reason):
    if not condition:
        raise Invalid(reason)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def encode(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise Invalid("source redirected")


def verify_source(raw):
    require(len(raw) <= 250000, "oversize source")
    page = raw.decode("utf-8")
    for key, value in CITATION.items():
        require(f'<meta name="citation_{key}" content="{value}"' in page, "citation mismatch")
    require("rfc9162.txt" in SOURCE.read_text(encoding="utf-8"), "missing local citation")
    return dict(
        CITATION,
        url=URL,
        sha256=digest(raw),
        paper_sha256=PAPER,
        supports="Merkle audit log method provenance only",
        discovery=SOURCE.relative_to(ROOT).as_posix(),
    )


def retrieve():
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    with opener.open(URL, timeout=10) as response:
        require(response.geturl() == URL and response.status == 200, "source unavailable")
        raw = response.read(250001)
    metadata = verify_source(raw)
    with opener.open(CITATION["doc_url"], timeout=10) as response:
        require(response.geturl() == CITATION["doc_url"] and response.status == 200, "paper unavailable")
        doc = response.read(2000001)
    verify_paper(doc)
    return metadata, raw, doc


def verify_paper(doc):
    require(doc.startswith((b"%PDF-", b"RFC ", b"\n\n")) and digest(doc) == PAPER, "paper requires manual review")


def node_bin():
    exe = shutil.which("node", path=ENV.get("PATH"))
    require(exe is not None, "node runtime unavailable")
    return exe


def command(*args):
    return subprocess.check_output(
        args, cwd=ROOT, env=ENV, timeout=10, stderr=subprocess.DEVNULL, text=True
    ).strip()


def environment():
    require(
        platform.python_version() == (HERE / ".python-version").read_text(encoding="utf-8").strip(),
        "use pinned interpreter",
    )
    require(
        FIXTURE.stat().st_size <= 2097152 and 0 < PROTOCOL["record_count"] <= 4096,
        "oversize dataset",
    )
    require(
        len(set(PROTOCOL["seeds"])) == len(PROTOCOL["seeds"]) == 8
        and all(type(v) is int and 0 <= v < 2**32 for v in PROTOCOL["seeds"])
        and PROTOCOL["seeds"][0] == 0x12345678
        and tuple(PROTOCOL["conditions"]) == KINDS
        and PROTOCOL["segment_links"] == 16
        and PROTOCOL["timeout_seconds"] == 10
        and PROTOCOL["max_attempts_per_step"] == 2,
        "unsupported protocol",
    )
    files = [
        HERE / "protocol.json",
        HERE / ".python-version",
        *sorted(p for p in HERE.glob("*.py") if not p.name.startswith("test_")),
        PROBE,
        FIXTURE,
        GOLDEN,
        SOURCE,
        ROOT / "package.json",
        ROOT / "pnpm-lock.yaml",
    ]
    sums = {
        p.relative_to(ROOT).as_posix(): digest(p.read_bytes().replace(b"\r\n", b"\n"))
        for p in files
    }
    pkg = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
    return {
        "commit": command("git", "rev-parse", "HEAD"),
        "sources_sha256": sums,
        "probe_sha256": digest(PROBE.read_bytes().replace(b"\r\n", b"\n")),
        "python": platform.python_version(),
        "node": command(node_bin(), "--version"),
        "sqlite": sqlite3.sqlite_version,
        "text_checksum_normalization": "CRLF to LF",
        "hardware": [
            platform.system(),
            platform.release(),
            platform.machine(),
            platform.processor(),
            os.cpu_count(),
        ],
        "solver": "research/probe.mjs content-defined SHA-256 segmentation",
        "versions": {
            "investigate": pkg["version"],
            "node": command(node_bin(), "--version"),
            "python": platform.python_version(),
        },
        "commands": [
            "node research/verify-evidence.mjs",
            "python -B -E research/engine.py worker --once",
            "node research/probe.mjs < generated-input.json",
        ],
    }


def _next_byte(state):
    state = (1664525 * state + 1013904223) % (1 << 32)
    return state, state >> 24


def generate_records(seed):
    state = seed
    records = []
    for i in range(PROTOCOL["record_count"]):
        state, kind_byte = _next_byte(state)
        payload = bytearray()
        for _ in range(8):
            state, byte = _next_byte(state)
            payload.append(byte)
        state, ref_byte = _next_byte(state)
        records.append(
            {
                "id": f"rec-{i:04d}",
                "seq": i,
                "kind": KINDS[kind_byte % 3],
                "payload": payload.hex(),
                "ref": f"ref-{(ref_byte % 16):02d}",
            }
        )
    return records


def canonical_record(record):
    return json.dumps(
        [record["id"], record["seq"], record["kind"], record["payload"], record["ref"]],
        separators=(",", ":"),
        ensure_ascii=True,
    )


def payload_bytes(records):
    return encode({"segment_links": PROTOCOL["segment_links"], "records": records}).encode("utf-8")


def golden():
    data = json.loads(GOLDEN.read_text(encoding="utf-8"))
    require(isinstance(data, list) and len(data) > 0, "unrecognized golden vector")
    for row in data:
        require(
            isinstance(row, list)
            and len(row) == 3
            and type(row[0]) is int
            and type(row[1]) is int
            and re.fullmatch(r"[a-f0-9]{64}", row[2]),
            "unrecognized golden vector",
        )
    return data


def probe(raw_bytes):
    result = subprocess.run(
        [node_bin(), str(PROBE)],
        input=raw_bytes,
        capture_output=True,
        cwd=ROOT,
        env=ENV,
        timeout=PROTOCOL["timeout_seconds"],
        check=True,
    )
    traces = json.loads(result.stdout.decode("utf-8"))
    require(
        isinstance(traces, dict) and set(traces) == {"direct", "incremental"},
        "invalid probe output",
    )
    return traces


def segments(records, traces):
    rows = traces["direct"]
    require(rows == traces["incremental"], "trace divergence")
    parts = []
    cursor = 0
    for offset, count, identity in rows:
        require(
            type(offset) is int
            and type(count) is int
            and offset == cursor
            and 0 < count <= MAX_LINKS
            and (count >= MIN_LINKS or cursor + count == len(records)),
            "boundary error",
        )
        require(re.fullmatch(r"[a-f0-9]{64}", identity), "invalid identity")
        slice_records = records[offset : offset + count]
        joined = "".join(f"{canonical_record(r)}\n" for r in slice_records).encode("utf-8")
        require(digest(joined) == identity, "segment digest mismatch")
        cursor += count
        parts.append(tuple(canonical_record(r) for r in slice_records))
    require(cursor == len(records), "link conservation")
    return parts


def reused(before, after):
    known = set(before)
    return sum(len(part) for part in after if part in known)


def inputs(index, condition):
    require(condition in KINDS, "unknown condition")
    seeds = PROTOCOL["seeds"]
    base = (
        generate_records(seeds[index])
        if index < len(seeds)
        else json.loads(FIXTURE.read_text(encoding="utf-8"))
    )
    inserted = {
        "id": "rec-edit",
        "seq": 0,
        "kind": condition,
        "payload": "ffffffffffffffff",
        "ref": "ref-edit",
    }
    position = {
        "custody": 0,
        "timeline": len(base) // 2,
        "cross-ref": len(base),
    }[condition]
    return base, base[:position] + [inserted] + base[position:]


def measure(index, condition):
    start = time.monotonic()
    base, edited = inputs(index, condition)
    base_bytes = payload_bytes(base)
    edit_bytes = payload_bytes(edited)
    return {
        "index": index,
        "sha256": [digest(base_bytes), digest(edit_bytes)],
        "original": probe(base_bytes),
        "edited": probe(edit_bytes),
        "elapsed_ns": int((time.monotonic() - start) * 1e9),
    }


def validate(raw, index, condition):
    base, edited = inputs(index, condition)
    require(
        raw["index"] == index
        and raw["sha256"] == [digest(payload_bytes(base)), digest(payload_bytes(edited))],
        "dataset mismatch",
    )
    left, right = raw["original"], raw["edited"]
    old, new = segments(base, left), segments(edited, right)
    if index == 0:
        require(left["direct"] == golden(), "golden mismatch")
    structured = reused(old, new)
    ids = {(h, n) for _, n, h in left["incremental"]}
    check = sum(n for _, n, h in right["incremental"] if (h, n) in ids)
    require(check == structured, "identity accounting mismatch")
    size = PROTOCOL["segment_links"]
    flat_old = [tuple(canonical_record(r) for r in base[i : i + size]) for i in range(0, len(base), size)]
    flat_new = [tuple(canonical_record(r) for r in edited[i : i + size]) for i in range(0, len(edited), size)]
    flat = reused(flat_old, flat_new)
    require(0 <= structured <= len(edited) and 0 <= flat <= len(edited), "invalid units")
    return {
        "structured_links": structured,
        "flat_links": flat,
        "total_links": len(edited),
        "delta": str(Fraction(structured - flat, len(edited))),
    }


def analyze(records):
    count = len(PROTOCOL["seeds"])
    require(len(records) == count + 1 and count >= 2, "incomplete panel")
    values = [Fraction(row["delta"]) for row in records[:count]]
    total = sum(values)
    means = [sum(values[:n]) / n for n in (2, count // 2, count)]
    omissions = [(total - v) / (count - 1) for v in values]
    verdict = (
        "accepted"
        if min(omissions) > 0
        else "rejected" if max(omissions) <= 0 else "inconclusive"
    )
    holdout = Fraction(records[-1]["delta"])
    return {
        "verdict": verdict,
        "mean_delta": str(total / count),
        "range": [str(min(values)), str(max(values))],
        "leave_one_out_range": [str(min(omissions)), str(max(omissions))],
        "prefix_means": list(map(str, means)),
        "fixture_delta": str(holdout),
        "counterexamples_to_strict_dominance": [
            i for i, x in enumerate(values + [holdout]) if x <= 0
        ],
        "review": "Check tail-segment effects. The fixture is outside the synthetic estimand.",
        "next": "Test a different perturbation condition with identical seeds.",
    }
