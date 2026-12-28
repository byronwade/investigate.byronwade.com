"""Verify immutable Investigate research inputs and project the V1 disclosure schema."""
from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
from datetime import datetime, timezone
from fractions import Fraction
from functools import lru_cache
from pathlib import Path

if __package__ == "research.publication":
    from research import science
else:  # discovery with research/ as the test root
    import science

ROOT = Path(__file__).resolve().parents[2]
INDEX = "research/index.jsonl"
BASELINE: str | None = None
ROUND = r"INV-RES-[0-9]{4}-R[0-9]{2}"
CITATION = science.URL
PAPER = science.PAPER
CONDITIONS = science.KINDS


class Invalid(ValueError):
    """A fixed, operator-safe reason. Never include raw record or provider text."""


def require(ok, reason):
    if not ok:
        raise Invalid(reason)


def utc(epoch=None):
    t = datetime.now(timezone.utc) if epoch is None else datetime.fromtimestamp(epoch, timezone.utc)
    return t.isoformat(timespec="seconds").replace("+00:00", "Z")


def sha(data):
    return hashlib.sha256(data).hexdigest()


def encode(obj):
    return json.dumps(obj, sort_keys=True, allow_nan=False, separators=(",", ":"))


def digest(obj):
    return sha(encode(obj).encode())


def parse(data):
    def unique(items):
        require(len(dict(items)) == len(items), "duplicate JSON key")
        return dict(items)

    return json.loads(data, object_pairs_hook=unique)


def git(*args):
    safe = {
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
            "LOCALAPPDATA",
            "APPDATA",
            "LANG",
            "PATHEXT",
            "COMSPEC",
        )
    }
    return subprocess.run(
        ["git", "--no-replace-objects", *args],
        capture_output=True,
        cwd=ROOT,
        timeout=25,
        check=True,
        env=dict(
            safe,
            GIT_NO_LAZY_FETCH="1",
            GIT_ALLOW_PROTOCOL="file",
            GIT_OPTIONAL_LOCKS="0",
        ),
    ).stdout


@lru_cache(maxsize=128)
def blob(commit, path):
    require(
        re.fullmatch("[a-f0-9]{40}", commit)
        and re.fullmatch(r"[a-zA-Z0-9_./-]+", path)
        and ".." not in path,
        "invalid Git object",
    )
    obj = commit + ":" + path
    require(int(git("cat-file", "-s", obj)) < 8_000_000, "oversize evidence")
    return git("cat-file", "blob", obj)


def registry(commit):
    require(re.fullmatch("[a-f0-9]{40}", commit), "full Git revision required")
    git("merge-base", "--is-ancestor", commit, "HEAD")
    data = blob(commit, INDEX)
    if BASELINE is not None:
        require(data.startswith(blob(BASELINE, INDEX)), "rewritten scientific history")
    rows = {}
    for line in data.splitlines():
        item = parse(line)
        require(
            item["id"] not in rows and all(p in rows for p in item["parents"]),
            "invalid predecessor",
        )
        rows[item["id"]] = item
    return rows


def evidence(row, path):
    matches = [a for a in row["artifacts"] if a["access"] == "git" and a["locator"] == path]
    require(len(matches) == 1, "missing or ambiguous Git evidence")
    pin = matches[0]
    data = blob(pin["git_commit"], path)
    require(
        sha(data) == pin["sha256"]
        and len(data) == pin["bytes"]
        and pin["provenance"]
        and pin["id"] == "sha256:" + pin["sha256"],
        "evidence pin mismatch",
    )
    return data, {k: pin[k] for k in ("bytes", "sha256", "git_commit")}


def clean_hash(s):
    require(type(s) is str and re.fullmatch(r"[0-9a-f]{64}", s), "invalid checksum")
    return s


def safe_version(s):
    require(
        type(s) is str and re.fullmatch(r"v?\d+\.\d+\.\d+", s),
        "unrecognized software version",
    )
    return s


def measured(checkpoints, protocol, fixture_hash, condition):
    """Recheck saved traces and exact arithmetic without running the probe."""
    panel = []
    require(len(checkpoints) == len(protocol["seeds"]) + 3, "incomplete record")
    for i, cp in enumerate(checkpoints[1:-1]):
        raw, metric = cp["raw"], cp["metrics"]
        require(raw["index"] == i and len(raw["sha256"]) == 2, "unmatched panel")
        original, edited = map(clean_hash, raw["sha256"])
        n = metric["total_links"]
        require(type(n) is int and 1 < n <= 4096, "invalid length")
        seed = protocol["seeds"][i] if i < len(protocol["seeds"]) else None
        require(
            n == protocol["record_count"] + 1 if seed is not None else original == fixture_hash,
            "dataset does not match protocol",
        )
        require(
            science.validate(raw, i, condition) == metric,
            "dataset, trace or fixed-control mismatch",
        )
        structured, flat, delta = (
            metric["structured_links"],
            metric["flat_links"],
            metric["delta"],
        )
        require(
            all(type(x) is int and 0 <= x <= n for x in (structured, flat)),
            "invalid link counts",
        )
        panel.append(
            dict(
                seed=seed,
                original=original,
                edited=edited,
                length=n,
                structured=structured,
                flat=flat,
                delta=delta,
            )
        )
    return panel


def statistics(panel):
    values = [Fraction(row["delta"]) for row in panel[:-1]]
    n = len(values)
    total = sum(values)
    omissions = [(total - x) / (n - 1) for x in values]
    verdict = (
        "accepted"
        if min(omissions) > 0
        else "rejected" if max(omissions) <= 0 else "inconclusive"
    )
    return {
        "verdict": verdict,
        "mean_delta": str(total / n),
        "range": [str(min(values)), str(max(values))],
        "leave_one_out_range": [str(min(omissions)), str(max(omissions))],
        "prefix_means": [str(sum(values[:k]) / k) for k in (2, n // 2, n)],
        "fixture_delta": panel[-1]["delta"],
        "counterexamples_to_strict_dominance": [
            i for i, row in enumerate(panel) if Fraction(row["delta"]) <= 0
        ],
    }


def envelope(row):
    paths = [
        a["locator"]
        for a in row["artifacts"]
        if a["access"] == "git"
        and re.fullmatch(r"research/evidence/[a-zA-Z0-9_-]+\.json", a["locator"])
    ]
    require(len(paths) == 1, "expected one exported experiment")
    raw, pin = evidence(row, paths[0])
    obj = parse(raw)
    m = obj["manifest"]
    require(
        m["version"] == 1 and digest(m) == obj["sha256"] == row["manifest_sha256"],
        "manifest does not match sealed evidence",
    )
    return m, pin


def milestones(rows, round_id):
    """Optional, typed V1 progress. No internal titles, notes or links."""
    allowed = {
        "protocol-approval": "approved",
        "experiment-start": "started",
        "failure": "failed",
        "engineering-proposal": "proposed",
        "product-improvement": "implemented",
        "contradiction": "disputed",
        "correction": "corrected",
        "review": "completed",
        "independent-verification": "reproduced",
    }
    results = []
    for item in rows.values():
        if item.get("round") != round_id or item.get("disclosure") != "candidate":
            continue
        require(
            item["kind"] in allowed
            and allowed[item["kind"]] == item["status"]
            and round_id in item["parents"]
            and item["investigations"] == [round_id.rsplit("-", 1)[0]],
            "unsupported public event",
        )
        date = datetime.strptime(item["recorded"], "%Y-%m-%d").date().isoformat()
        require(item["artifacts"] and len(item["artifacts"]) <= 8, "missing event evidence")
        pins = []
        for pin in item["artifacts"]:
            require(
                pin["access"] == "git"
                and pin["locator"].startswith(
                    ("docs/decisions/", "research/evidence/", "research/experiments/")
                )
                and pin["locator"].endswith((".md", ".json")),
                "protected event reference",
            )
            _, ref = evidence(item, pin["locator"])
            pins.append(ref)
        results.append(dict(kind=item["kind"], date=date, evidence=pins))
    return results


def project(commit, round_id):
    """Free text, file paths, arbitrary clocks and private IDs never pass through."""
    require(re.fullmatch(ROUND, round_id), "unknown Investigate round")
    rows = registry(commit)
    row = rows[round_id]
    study = round_id.rsplit("-", 1)[0]
    require(row["investigations"] == [study], "ambiguous investigation")
    updates = milestones(rows, round_id)
    if row["kind"] == "registration":
        if row.get("status") == "awaiting-independent-review":
            require(
                row.get("approval") is None and row.get("result") is None,
                "outside proposal disclosure",
            )
            return dict(id=study, status="proposed", question=row["question"])
        protocol = parse(blob(commit, "research/protocol.json"))
        require(
            row["question"] == protocol["question"]
            and row["condition"] in CONDITIONS
            and any(u["kind"] == "protocol-approval" for u in updates),
            "unapproved progress",
        )
        return dict(
            id=study,
            status="active",
            round=round_id,
            question=protocol["question"],
            condition=row["condition"],
            hypothesis=protocol["hypothesis"],
            milestones=updates,
        )
    require(row["kind"] == "investigation", "unsupported publication type")
    env, pin = envelope(row)
    checkpoints, plan = env["checkpoints"], env["plan"]
    method = rows[row["protocol_id"]]
    protocol_bytes, protocol_pin = evidence(method, "research/protocol.json")
    protocol = parse(protocol_bytes)
    require(
        protocol == science.PROTOCOL
        and plan["protocol"] == protocol
        and plan["condition"] == row["condition"] in CONDITIONS
        and all(row[k] == protocol[k] for k in ("question", "hypothesis", "alternative")),
        "protocol mismatch",
    )
    citation = plan["source"]
    require(
        citation["url"] == CITATION
        and citation["paper_sha256"] == PAPER
        and citation["author"] == science.CITATION["author"]
        and citation["publication_date"] == science.CITATION["publication_date"],
        "citation mismatch",
    )
    platform = plan["environment"]
    source = platform["commit"]
    require(
        re.fullmatch("[0-9a-f]{40}", source) and row["source_commit"] == source,
        "commit mismatch",
    )
    git("merge-base", "--is-ancestor", source, commit)
    evidence_pins = {"export": pin, "protocol": protocol_pin}
    for key, path in (
        ("method", "research/experiments/control-verification.md"),
        ("fixture", "research/fixtures/control-case.json"),
        ("probe", "research/probe.mjs"),
        ("golden", "research/fixtures/golden.json"),
        ("lock", "pnpm-lock.yaml"),
    ):
        data, evidence_pins[key] = evidence(method, path)
        if key != "method":
            expected_sha = sha(data.replace(b"\r\n", b"\n"))
            require(
                platform["sources_sha256"][path] == expected_sha
                and data == blob(source, path),
                "source evidence mismatch",
            )
    fixture_raw = sha(blob(source, "research/fixtures/control-case.json"))
    fixture_norm = sha(blob(source, "research/fixtures/control-case.json").replace(b"\r\n", b"\n"))
    fixture_payload_sha = sha(
        encode(
            {
                "segment_links": protocol["segment_links"],
                "records": parse(blob(source, "research/fixtures/control-case.json")),
            }
        ).encode("utf-8")
    )
    require(fixture_raw and fixture_norm and fixture_payload_sha, "invalid fixture")
    panel = measured(checkpoints, protocol, fixture_payload_sha, plan["condition"])
    stats = statistics(panel)
    require(
        all(checkpoints[-1]["finding"][k] == v for k, v in stats.items())
        and row["mean_delta"] == stats["mean_delta"]
        and row["fixture_delta"] == stats["fixture_delta"]
        and row["status"] == stats["verdict"],
        "contradictory finding",
    )
    system, release, arch, _, threads = platform["hardware"]
    require(
        system in ("Windows", "Linux", "Darwin")
        and re.fullmatch(r"[0-9]+(?:\.[0-9]+){0,3}(?:-[0-9]+(?:-generic)?)?", release)
        and arch in ("AMD64", "x86_64", "arm64", "aarch64")
        and type(threads) is int
        and 0 < threads < 65536,
        "unsupported public hardware summary",
    )
    versions = {
        "investigate": safe_version(platform["versions"]["investigate"]),
        "node": safe_version(platform["node"]),
        "python": safe_version(platform["python"]),
        "sqlite": safe_version(platform["sqlite"]),
    }
    events = env["events"]
    require(
        events[0]["kind"] == "preregistered"
        and events[-1]["kind"] == "verified"
        and events[-1]["detail"]["outcome"] == "complete",
        "incomplete lifecycle",
    )
    report = dict(
        id=study,
        round=round_id,
        status="completed",
        condition=plan["condition"],
        question=protocol["question"],
        hypothesis=protocol["hypothesis"],
        alternative=protocol["alternative"],
        equation=protocol["equation"],
        limits=protocol["limits"],
        segmentLinks=protocol["segment_links"],
        commit=source,
        manifestSha256=row["manifest_sha256"],
        hardware=dict(system=system, release=release, arch=arch, threads=threads),
        versions=versions,
        started=utc(events[0]["at"]),
        completed=utc(events[-1]["at"]),
        reviewDate=None,
        source=dict(url=CITATION, paperSha256=PAPER),
        evidence=evidence_pins,
        panel=panel,
        result=stats,
    )
    if updates:
        report["milestones"] = updates
    return report
