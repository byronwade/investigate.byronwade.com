"""Evidence views. Conclusions always point to the original checkpoint."""
import json
import re
import time

import ledger
import worker
from science import digest, encode, require


def reviews(db, job):
    return [
        dict(row)
        for row in db.execute(
            "SELECT reviewer,outcome,body AS review_sha256,at FROM external_reviews WHERE job=?",
            (job,),
        )
    ]


def record_review(db, job, review):
    """Operator-supplied digest of an independently retained, reviewed document."""
    require(
        set(review) == {"reviewer", "outcome", "review_sha256", "experiment_sha256"},
        "invalid review fields",
    )
    require(
        re.fullmatch("[a-f0-9]{64}", review["reviewer"])
        and re.fullmatch("[a-f0-9]{64}", review["review_sha256"]),
        "expected digest",
    )
    require(review["outcome"] in ("supports", "disputes", "inconclusive"), "invalid outcome")
    with ledger.atomic(db):
        experiment = worker.manifest(db, job)
        require(
            review["experiment_sha256"] == digest(encode(experiment).encode()),
            "review mismatch",
        )
        db.execute(
            "INSERT INTO external_reviews VALUES(?,?,?,?,?)",
            (job, review["reviewer"], review["outcome"], review["review_sha256"], int(time.time())),
        )
        ledger.event(db, job, "operator review reference", review)
        if review["outcome"] != "supports":
            worker.quarantine(db, job, "review challenge")
    return reviews(db, job)


def classification(db, job):
    row = db.execute("SELECT state FROM jobs WHERE id=?", (job,)).fetchone()
    require(row, "unknown job")
    if db.execute(
        "SELECT 1 FROM events WHERE job=? AND kind='contradiction'", (job,)
    ).fetchone():
        return "inconclusive pending replication"
    if row["state"] != "complete":
        return "unresolved"
    return worker.checkpoints(db, job)[-1]["finding"]["verdict"]


def explore(db):
    views = []
    for row in db.execute("SELECT id,state,plan FROM jobs ORDER BY id"):
        job = row["id"]
        plan = json.loads(row["plan"])
        protocol = plan["protocol"]
        observations = worker.checkpoints(db, job)
        complete = row["state"] == "complete"
        views.append(
            {
                "job": job,
                "condition": plan["condition"],
                "state": row["state"],
                "hypothesis": protocol["hypothesis"],
                "alternative": protocol["alternative"],
                "assumption": protocol["assumptions"],
                "derivation": protocol["equation"],
                "verified_fact": "golden matches" if len(observations) >= 2 else None,
                "method_evidence": plan["source"],
                "golden_evidence_step": 1 if len(observations) >= 2 else None,
                "simulation_steps": list(range(1, min(len(observations), worker.LAST))),
                "preliminary_finding": observations[-1]["finding"] if complete else None,
                "hypothesis_status": classification(db, job),
                "contradictions": [
                    e for e in worker.history(db, job) if e["kind"] == "contradiction"
                ],
                "operator_review_references": reviews(db, job),
                "physically_validated": False,
                "unresolved": "Does this direction generalize beyond these synthetic records and perturbations?",
            }
        )
    return views
