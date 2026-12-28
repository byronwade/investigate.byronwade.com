"""Private event journal. The original engine's source fingerprints stay intact."""
from __future__ import annotations

import sqlite3
from pathlib import Path

from .records import Invalid, digest, parse, registry, require, utc

RULES = {
    "investigation_created": "e.kind='preregistered'",
    "hypothesis_added": "e.kind='preregistered'",
    "experiment_started": "e.kind='claimed' AND json_extract(e.detail,'$.step')=0",
    "experiment_failed": "e.kind IN ('error','attempts exhausted')",
    "experiment_completed": "e.kind='verified' AND json_extract(e.detail,'$.outcome')='complete'",
    "finding_accepted": "json_extract(c.result,'$.finding.verdict')='accepted'",
    "finding_rejected": "json_extract(c.result,'$.finding.verdict')='rejected'",
    "finding_inconclusive": "json_extract(c.result,'$.finding.verdict')='inconclusive'",
    "replication_requested": "e.kind='replication requested'",
    "replication_completed": (
        "json_extract(j.plan,'$.parent_manifest_sha256') IS NOT NULL "
        "AND json_extract(c.result,'$.finding.verdict') IS NOT NULL"
    ),
    "review_reference_recorded": "e.kind='operator review reference'",
    "finding_challenged": "e.kind='contradiction'",
}
INDEX_KINDS = {
    "registration": ("investigation_created",),
    "hypothesis": ("hypothesis_added",),
    "protocol-approval": ("protocol_approved",),
    "experiment-start": ("experiment_started",),
    "experiment": ("experiment_completed",),
    "failure": ("experiment_failed",),
    "failure-and-correction": ("experiment_failed", "correction_recorded"),
    "independent-verification": ("independent_review_completed",),
    "review": ("review_completed",),
    "engineering-proposal": ("engineering_proposal_created",),
    "product-improvement": ("product_improvement_implemented",),
    "contradiction": ("finding_challenged",),
    "correction": ("correction_recorded",),
}


def protect(db, table):
    for op in ("DELETE", "UPDATE"):
        db.execute(
            f"""CREATE TRIGGER IF NOT EXISTS preserve_{table}_{op} BEFORE {op} ON {table}
                BEGIN SELECT RAISE(ABORT,'append-only record'); END"""
        )


def bind(path: Path):
    """One explicit operator action per mutable engine ledger. No worker or budget changes."""
    require(
        path.name == "research.sqlite" and path.is_file() and not path.is_symlink(),
        "expected a live research.sqlite, never an archive",
    )
    db = sqlite3.connect(path.resolve().as_uri() + "?mode=rw", uri=True, timeout=10)
    try:
        db.execute("BEGIN IMMEDIATE")
        require(
            db.execute("SELECT count(*) FROM policy").fetchone()[0] == 0,
            "bind only a disabled ledger",
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS publication_events(
               event INTEGER NOT NULL, job INTEGER NOT NULL, at INTEGER NOT NULL, kind TEXT NOT NULL,
               PRIMARY KEY(event,kind), FOREIGN KEY(event) REFERENCES events(id))"""
        )
        protect(db, "publication_events")
        for kind, condition in RULES.items():
            query = f"""INSERT OR IGNORE INTO publication_events
                SELECT e.id,e.job,e.at,'{kind}' FROM events e JOIN jobs j ON j.id=e.job
                LEFT JOIN checkpoints c ON c.job=e.job AND e.kind='verified'
                AND c.step=json_extract(e.detail,'$.step') WHERE ({condition})"""
            db.execute(query)
            db.execute(
                f"""CREATE TRIGGER IF NOT EXISTS emit_{kind} AFTER INSERT ON events
                    WHEN NEW.job IS NOT NULL BEGIN {query} AND e.id=NEW.id; END"""
            )
        db.commit()
        return db.execute("SELECT count(*) FROM publication_events").fetchone()[0]
    finally:
        db.close()


def emit(db, origin, key, kind, at, refs):
    body = (origin, key, kind, at, digest(refs))
    db.execute(
        "INSERT OR IGNORE INTO journal(origin,source,kind,at,evidence) VALUES(?,?,?,?,?)", body
    )
    existing = db.execute(
        "SELECT origin,source,kind,at,evidence FROM journal WHERE origin=? AND source=? AND kind=?",
        body[:3],
    ).fetchone()
    require(tuple(existing) == body, "historical event mismatch")


def ingest(db, commit, ledger=None):
    rows = registry(commit)
    for row in rows.values():
        kind, status = row["kind"], row["status"]
        ev_names = INDEX_KINDS.get(kind, ())
        if kind == "investigation" and status in ("accepted", "rejected", "inconclusive"):
            ev_names = (
                "investigation_created",
                "hypothesis_added",
                "experiment_started",
                "experiment_completed",
                "finding_" + status,
            )
        elif kind == "independent-verification" and status == "reproduced":
            ev_names += ("results_independently_reproduced",)
        elif kind == "protocol-approval" and status != "approved":
            ev_names = ()
        for name in ev_names:
            emit(db, "index", row["id"], name, row["recorded"], row)
    if ledger is None:
        return
    require(ledger.name == "research.sqlite", "invalid engine source")
    engine = sqlite3.connect(ledger.resolve().as_uri() + "?mode=ro", uri=True)
    try:
        for event_id, job, at, kind, fp, detail in engine.execute(
            """SELECT p.event,p.job,p.at,p.kind,j.fingerprint,e.detail FROM publication_events p
               JOIN jobs j ON p.job=j.id JOIN events e ON p.event=e.id ORDER BY p.event"""
        ):
            emit(db, "engine", f"{fp}:{event_id}", kind, utc(at), [job, parse(detail)])
    except sqlite3.Error as exc:
        raise Invalid("bind the disabled engine ledger before importing events") from exc
    finally:
        engine.close()
