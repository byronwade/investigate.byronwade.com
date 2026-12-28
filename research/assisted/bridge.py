"""Durable, idempotent handoff to the private publication queue."""
from __future__ import annotations

from contextlib import closing
from pathlib import Path

import ledger
from publication import authority, events, records as r, store
from . import control as c, roles


def pending(db):
    rows = db.execute(
        """SELECT j.id AS job,d.at AS verified FROM jobs j
           JOIN decisions d ON j.fingerprint=d.subject AND d.action='verify'
           LEFT JOIN referrals t ON t.job=j.id WHERE t.job IS NULL AND j.state='complete'
           AND json_extract(j.plan,'$.mode') IN ('audit','replicate') ORDER BY d.id"""
    )
    return [dict(x) for x in rows]


def handoff(db, job):
    folder = Path(db.execute("PRAGMA database_list").fetchone()[2]).parent.parent / "publication"
    try:
        r.require(
            folder.resolve() == folder and (folder / "publication.sqlite").is_file(),
            "existing private publication register required",
        )
        with closing(store.connect(folder)) as register:
            return {"state": "pending publication review", **refer(db, register, job)}
    except Exception as exc:
        reason = str(exc) if isinstance(exc, r.Invalid) else type(exc).__name__
        with ledger.atomic(db):
            ledger.event(db, job, "private referral pending", {"cause": reason})
        return {"state": "pending handoff", "cause": reason}


def refer(db, register, job_id):
    row = c.job(db, job_id)
    subject = row["fingerprint"]
    plan_body = c.get(db, subject)
    r.require(
        plan_body["mode"] in ("audit", "replicate") and row["state"] == "complete",
        "only completed V1 findings can enter this disclosure schema",
    )
    signed = c.decision(db, subject, "verify")
    r.require(signed and not c.decision(db, subject, "dispute"), "independent disposition required")
    message = r.parse(signed["message"])
    r.require(
        message["action"] == "verify"
        and message["subject"] == subject
        and message["plan"] == plan_body
        and message["evidence"] == c.chain(db, row),
        "review does not bind this evidence",
    )
    keys = c.trust(db)[1]
    authority.verify_signature("verifier", keys["verifier"], c.NAMESPACE, signed["message"], signed["signature"])
    authority_row = register.execute("SELECT keys FROM authority WHERE id=1").fetchone()
    r.require(authority_row, "enroll independent publication custodians first")
    public_keys = r.parse(authority_row[0])
    r.require(
        public_keys["publisher"] not in keys.values()
        and public_keys["scientist"] not in (keys["operator"], keys["finance"]),
        "publication and operating responsibilities overlap",
    )
    report_data = roles.source(plan_body["round"], plan_body["code"])
    r.require(r.digest(report_data) == plan_body["evidence"]["report_sha256"], "evidence drift")
    assessment = r.sha(signed["message"])
    with store.transaction(register):
        edition = register.execute(
            """SELECT s.* FROM summaries s JOIN assisted_reviews a
               USING(study,version) WHERE a.assessment=?""",
            (assessment,),
        ).fetchone()
        if not edition:
            previous = store.latest(register, plan_body["study"])
            r.require(not previous or previous["status"] != "withdrawn", "withdrawn report")
            edition = store.stage(
                register,
                plan_body["code"],
                plan_body["round"],
                "updated-evidence" if previous else "initial",
                assessment=(assessment, signed["at"]),
            )
            store.decide(register, plan_body["study"], "submit")
            events.emit(
                register,
                "assisted",
                assessment,
                "review_completed",
                r.utc(signed["at"]),
                [assessment, edition["digest"]],
            )
        store.checked(register, edition)
    with ledger.atomic(db):
        values = (plan_body["code"], edition["study"], edition["version"], edition["digest"])
        prior = db.execute(
            "SELECT source,study,version,digest FROM referrals WHERE job=?", (job_id,)
        ).fetchone()
        if prior:
            r.require(tuple(prior) == values, "publication reference mismatch")
        else:
            db.execute("INSERT INTO referrals VALUES(?,?,?,?,?,?)", (job_id, c.now(), *values))
            ledger.event(
                db,
                job_id,
                "submitted privately",
                {"version": edition["version"], "digest": edition["digest"]},
            )
    return dict(study=edition["study"], version=edition["version"], digest=edition["digest"])
