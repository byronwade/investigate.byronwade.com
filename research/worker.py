"""One leased checkpoint at a time. Never run provider or user-supplied code."""
import json
import time
import uuid

import advisory
import ledger
import review
import science as sci
from science import KINDS, PROTOCOL, digest, encode, require

CONDITIONS = KINDS
PANEL = len(PROTOCOL["seeds"]) + 1
LAST = PANEL + 1
LEASE = 120


def store_source(db):
    metadata, body, doc = sci.retrieve()
    with ledger.atomic(db):
        db.execute("INSERT OR IGNORE INTO papers VALUES(?,?)", (metadata["paper_sha256"], doc))
        db.execute(
            "INSERT OR IGNORE INTO sources VALUES(?,?,?,?)",
            (metadata["sha256"], encode(metadata), body, int(time.time())),
        )
        ledger.event(db, None, "source verified", metadata)
    return metadata


def enqueue(db, condition, priority=0, due=0):
    require(
        condition in CONDITIONS and -100 <= priority <= 100 and 0 <= due < 2**40,
        "invalid design or schedule",
    )
    env = sci.environment()
    dependencies = {
        key: value
        for key, value in env["sources_sha256"].items()
        if key.startswith("research/")
    }
    fingerprint = digest(encode([condition, PROTOCOL, dependencies, env["versions"]]).encode())
    with ledger.atomic(db):
        require(ledger.policy(db)["enabled"], "local budget disabled")
        source = db.execute("SELECT * FROM sources ORDER BY fetched DESC LIMIT 1").fetchone()
        require(source is not None, "run literature first")
        citation = sci.verify_source(source["body"])
        require(citation["sha256"] == source["sha"], "source integrity")
        previous = []
        for row in db.execute(
            "SELECT id,plan FROM jobs WHERE state='complete' ORDER BY id DESC LIMIT 12"
        ):
            finding = checkpoints(db, row["id"])[-1]["finding"]
            challenged = db.execute(
                "SELECT 1 FROM events WHERE job=? AND kind='contradiction'",
                (row["id"],),
            ).fetchone()
            previous.append(
                {
                    "job": row["id"],
                    "condition": json.loads(row["plan"])["condition"],
                    "verdict": "disputed" if challenged else finding["verdict"],
                    "mean_delta": finding["mean_delta"],
                }
            )
        plan = {
            "environment": env,
            "protocol": PROTOCOL,
            "condition": condition,
            "source": citation,
            "knowledge_review": previous,
            "dataset": "LCG synthetic records, then research/fixtures/control-case.json",
            "boundary": "insert one record at 0 (custody), floor(n/2) (timeline), or n (cross-ref)",
            "claim_scope": "paired simulation for specified panel only",
        }
        existing = db.execute("SELECT id FROM jobs WHERE fingerprint=?", (fingerprint,)).fetchone()
        if existing:
            return existing[0]
        cursor = db.execute(
            """INSERT INTO jobs(fingerprint,plan,priority,due,state,created)
               VALUES(?,?,?,?,'queued',?)""",
            (fingerprint, encode(plan), priority, due, int(time.time())),
        )
        ledger.event(db, cursor.lastrowid, "preregistered", {"fingerprint": fingerprint})
        return cursor.lastrowid


def control(db, job, action):
    transitions = {
        "pause": (("queued", "running"), "paused"),
        "stop": (("queued", "running", "paused", "suspended"), "stopped"),
        "resume": (("paused", "stopped", "suspended"), "queued"),
    }
    states, target = transitions[action]
    with ledger.atomic(db):
        row = db.execute("SELECT * FROM jobs WHERE id=?", (job,)).fetchone()
        require(row and row["state"] in states, "invalid transition")
        if target == "queued":
            require(ledger.policy(db)["enabled"], "local budget disabled")
        # An operator cancellation is not a failed scientific attempt.
        db.execute(
            """UPDATE jobs SET state=?,token=NULL,expires=NULL,attempt=attempt-?
               WHERE id=?""",
            (target, int(row["state"] == "running"), job),
        )
        ledger.event(db, job, action, {"step": row["step"]})


def claim(db, only=None):
    now = int(time.time())
    with ledger.atomic(db):
        rules = ledger.policy(db)
        if not rules["enabled"]:
            return None
        for row in db.execute(
            "SELECT * FROM jobs WHERE state='running' AND expires<=?", (now,)
        ).fetchall():
            ledger.event(
                db, row["id"], "lease expired", {"step": row["step"], "cause": "lost worker"}
            )
            db.execute(
                "UPDATE jobs SET state='queued',token=NULL,expires=NULL WHERE id=?", (row["id"],)
            )
        while True:
            row = db.execute(
                """SELECT * FROM jobs WHERE state='queued' AND due<=? AND (? IS NULL OR id=?)
                   ORDER BY priority DESC,id LIMIT 1""",
                (now, only, only),
            ).fetchone()
            if not row:
                return None
            job, step = row["id"], row["step"]
            if row["attempt"] >= PROTOCOL["max_attempts_per_step"]:
                db.execute("UPDATE jobs SET state='failed' WHERE id=?", (job,))
                ledger.event(db, job, "attempts exhausted", {"step": step})
                continue
            role = "planner" if step == 0 else "reviewer" if step == LAST else "solver"
            token = uuid.uuid4().hex
            model = ledger.reserve(db, job, role, token, now, rules)
            if not model:
                db.execute("UPDATE jobs SET state='suspended' WHERE id=?", (job,))
                continue
            db.execute(
                """UPDATE jobs SET state='running', token=?, expires=?, attempt=attempt+1
                   WHERE id=?""",
                (token, now + LEASE, job),
            )
            ledger.event(db, job, "claimed", {"step": step, "role": role, "model": model})
            return dict(row, token=token, model=model)


def checkpoints(db, job):
    return [
        json.loads(r[0])
        for r in db.execute("SELECT result FROM checkpoints WHERE job=? ORDER BY step", (job,))
    ]


def advice(db, ticket, stage, condition, finding=None):
    body = advisory.request(ticket["model"], stage, condition, finding)
    key = digest(encode(body).encode())
    row = db.execute("SELECT response FROM advisories WHERE key=?", (key,)).fetchone()
    cached = {key: json.loads(row[0])} if row else {}
    return advisory.advise(ticket["model"], stage, condition, finding, cached)


def compute(db, ticket, evidence):
    plan = json.loads(ticket["plan"])
    condition = plan["condition"]
    step = ticket["step"]
    env = sci.environment()
    for key in ("sources_sha256", "python", "probe_sha256", "node"):
        require(env[key] == plan["environment"][key], "environment drift")
    require(plan["protocol"] == PROTOCOL, "protocol drift")
    if step == 0:
        source = db.execute(
            "SELECT body FROM sources WHERE sha=?", (plan["source"]["sha256"],)
        ).fetchone()
        require(source and sci.verify_source(source[0]) == plan["source"], "source integrity")
        paper = db.execute("SELECT body FROM papers WHERE sha=?", (sci.PAPER,)).fetchone()
        require(paper, "missing paper")
        sci.verify_paper(paper[0])
        evidence["controls"] = []
        for n in (0, 1, 4, 16, 32):
            sample = sci.generate_records(0x12345678)[:n]
            trace = sci.probe(sci.payload_bytes(sample))
            evidence["controls"].append(trace)
            parts = sci.segments(sample, trace)
            require(sci.reused(parts, parts) == n, "unchanged control")
        evidence["advice"] = advice(db, ticket, "planning", condition)
    elif step <= PANEL:
        raw = sci.measure(step - 1, condition)
        evidence["raw"] = raw
        evidence["metrics"] = sci.validate(raw, step - 1, condition)
    else:
        panel = checkpoints(db, ticket["id"])[1:]
        evidence["finding"] = sci.analyze([item["metrics"] for item in panel])
        evidence["audit"] = review.audit(condition, panel, evidence["finding"])
        evidence["advice"] = advice(db, ticket, "review", condition, evidence["finding"])
        evidence["supports"] = {
            "job": ticket["id"],
            "steps": list(range(1, PANEL + 1)),
            "method_source": plan["source"]["sha256"],
        }
        evidence["limitations"] = PROTOCOL["limits"]


def record(db, ticket, evidence, failure=None):
    job, step = ticket["id"], ticket["step"]
    with ledger.atomic(db):
        current = db.execute("SELECT * FROM jobs WHERE id=?", (job,)).fetchone()
        if current["token"] != ticket["token"] or current["expires"] <= int(time.time()):
            ledger.event(
                db, job, "discarded stale result", {"step": step, "evidence": evidence}
            )
            return
        if failure:
            if failure == "replication mismatch":
                parent = json.loads(ticket["plan"]).get("parent_job")
                if parent:
                    quarantine(db, parent, f"failed replication {job}")
            retry = failure in (
                "TimeoutExpired",
                "CalledProcessError",
                "boundary error",
                "dataset mismatch",
                "trace divergence",
                "link conservation",
            )
            retry = retry and current["attempt"] < PROTOCOL["max_attempts_per_step"]
            target = "queued" if retry else "failed"
            ledger.event(
                db,
                job,
                "error",
                {
                    "step": step,
                    "cause": failure,
                    "evidence": evidence,
                    "correction": "regenerate from pinned inputs and revalidate once"
                    if retry
                    else "manual review required",
                    "outcome": target,
                },
            )
            db.execute(
                "UPDATE jobs SET state=?,token=NULL,expires=NULL WHERE id=?", (target, job)
            )
            return
        note = evidence.get("advice", {})
        if note and not note["cache_hit"]:
            response = advisory.fixture({"model": note["model"]}, note["stage"])
            db.execute(
                "INSERT OR IGNORE INTO advisories VALUES(?,?)",
                (note["prompt_sha256"], encode(response)),
            )
        usage = note.get("usage", {})
        ledger.settle(
            db,
            ticket["token"],
            (usage.get("input_tokens", 0), usage.get("output_tokens", 0)),
            note.get("cache_hit", False),
        )
        db.execute("INSERT INTO checkpoints VALUES(?,?,?)", (job, step, encode(evidence)))
        state = "complete" if step == LAST else "queued"
        db.execute(
            """UPDATE jobs SET step=step+1,attempt=0,state=?,token=NULL,expires=NULL
               WHERE id=?""",
            (state, job),
        )
        ledger.event(
            db,
            job,
            "verified",
            {"step": step, "outcome": state, "regenerated": current["attempt"] > 1},
        )
        if state == "complete":
            cross_check(db, job, json.loads(ticket["plan"]), evidence["finding"])


def cross_check(db, job, plan, finding):
    for other in db.execute(
        "SELECT id,plan FROM jobs WHERE id<>? AND state='complete'", (job,)
    ):
        old = json.loads(other["plan"])
        if (old["condition"], old["protocol"]) != (plan["condition"], plan["protocol"]):
            continue
        previous = checkpoints(db, other["id"])[-1]["finding"]
        if previous != finding:
            for affected, conflict in ((job, other["id"]), (other["id"], job)):
                quarantine(db, affected, f"unexpected disagreement with job {conflict}")


def once(db, only=None):
    ticket = claim(db, only)
    if not ticket:
        return False
    evidence = {}
    start = time.monotonic_ns()
    failure = None
    try:
        compute(db, ticket, evidence)
        expected = json.loads(ticket["plan"]).get("replicate")
        if expected:
            require(
                digest(encode(comparison(evidence)).encode()) == expected[ticket["step"]],
                "replication mismatch",
            )
    except Exception as exc:
        # Never serialize arbitrary exception text, subprocess stderr or environment.
        failure = str(exc) if isinstance(exc, sci.Invalid) else type(exc).__name__
    evidence["duration_ns"] = time.monotonic_ns() - start
    record(db, ticket, evidence, failure)
    return True


def comparison(item):
    """Ignore timings, advice and job-local links when comparing scientific results."""
    return {
        key: (
            {k: v for k, v in value.items() if k != "elapsed_ns"}
            if key == "raw"
            else value
        )
        for key, value in item.items()
        if key in ("raw", "metrics", "controls", "finding", "audit")
    }


def manifest(db, job):
    row = db.execute("SELECT * FROM jobs WHERE id=?", (job,)).fetchone()
    require(row and row["state"] == "complete", "complete job required")
    plan = json.loads(row["plan"])
    return {
        "version": 1,
        "plan": plan,
        "checkpoints": checkpoints(db, job),
        "events": [
            e
            for e in history(db, job)
            if e["kind"] not in ("operator review reference", "contradiction", "discarded stale result")
        ],
    }


def history(db, job):
    return [
        dict(row, detail=json.loads(row["detail"]))
        for row in db.execute("SELECT at,kind,detail FROM events WHERE job=? ORDER BY id", (job,))
    ]


def reproduce(db, saved):
    require(saved["version"] == 1 and len(saved["checkpoints"]) == LAST + 1, "manifest shape")
    old = saved["plan"]
    require(old["protocol"] == PROTOCOL and old["condition"] in CONDITIONS, "unknown protocol")
    env = sci.environment()
    require(
        old["environment"]["sources_sha256"] == env["sources_sha256"],
        "checkout source revision",
    )
    expected = [digest(encode(comparison(x)).encode()) for x in saved["checkpoints"]]
    fingerprint = digest(encode(["replication", old["condition"], expected]).encode())
    with ledger.atomic(db):
        require(ledger.policy(db)["enabled"], "local budget disabled")
        source = db.execute("SELECT body FROM sources ORDER BY fetched DESC LIMIT 1").fetchone()
        require(source, "matching literature cache required")
        citation = sci.verify_source(source[0])
        require(
            dict(old["source"], sha256=citation["sha256"]) == citation,
            "matching primary source required",
        )
        plan = {
            "condition": old["condition"],
            "environment": env,
            "protocol": PROTOCOL,
            "source": citation,
            "replicate": expected,
            "parent_manifest_sha256": digest(encode(saved).encode()),
        }
        for candidate in db.execute("SELECT id FROM jobs WHERE state='complete'"):
            if manifest(db, candidate["id"]) == saved:
                plan["parent_job"] = candidate["id"]
                break
        prior = db.execute("SELECT id FROM jobs WHERE fingerprint=?", (fingerprint,)).fetchone()
        if prior:
            return prior[0]
        job = db.execute(
            """INSERT INTO jobs(fingerprint,plan,priority,due,state,created)
               VALUES(?,?,100,0,'queued',?)""",
            (fingerprint, encode(plan), int(time.time())),
        ).lastrowid
        if (
            "parent_job" in plan
            and db.execute(
                "SELECT 1 FROM events WHERE job=? AND kind='contradiction'",
                (plan["parent_job"],),
            ).fetchone()
        ):
            quarantine(db, job, "parent under review")
        ledger.event(
            db, job, "replication requested", {"parent": plan["parent_manifest_sha256"]}
        )
        return job


def quarantine(db, job, reason):
    # Replications inherit challenges to the parent. Historical records are never relabeled.
    pending = [job]
    seen = set()
    while pending:
        item = pending.pop()
        if item in seen:
            continue
        seen.add(item)
        ledger.event(db, item, "contradiction", {"origin": job, "reason": reason})
        pending.extend(
            r[0]
            for r in db.execute(
                "SELECT id FROM jobs WHERE json_extract(plan,'$.parent_job')=?", (item,)
            )
        )


def priorities(db):
    """Rank remaining controlled perturbations without scheduling new work."""
    remaining = list(CONDITIONS)
    basis = "Start with the custody prefix perturbation."
    for row in db.execute("SELECT id,plan,state FROM jobs ORDER BY id"):
        plan = json.loads(row["plan"])
        if "replicate" in plan or plan["protocol"] != PROTOCOL:
            continue
        condition = plan["condition"]
        if condition in remaining:
            remaining.remove(condition)
        if row["state"] != "complete" or condition != "custody":
            continue
        last = checkpoints(db, row["id"])[-1]
        if (
            last["finding"]["counterexamples_to_strict_dominance"]
            or not last["audit"]["holdout_agrees_with_panel"]
        ):
            remaining.sort(key=lambda loc: loc != "cross-ref")
            basis = "Counterexample or fixture disagreement. Isolate end-boundary effects."
        else:
            basis = "Test whether the custody result survives an interior timeline edit, then inspect cross-ref."
    return {"untried": remaining, "basis": basis, "question": PROTOCOL["question"]}
