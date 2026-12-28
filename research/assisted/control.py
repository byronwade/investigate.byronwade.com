"""Signed, finite Investigate plans in a separate instance of the V1 job ledger."""
from __future__ import annotations

import os
import re
import secrets
import sqlite3
import time
from pathlib import Path

import ledger
import worker
from publication import authority, events, records as r
from . import HERE, ROOT, providers, roles

STATE = HERE / ".state" / "operator"
NAMESPACE = "investigate-research-v1"
SIGNERS = {
    "review": "scientist",
    "reject": "scientist",
    "budget": "finance",
    "execute": "operator",
    "verify": "verifier",
    "dispute": "verifier",
    "settle": "finance",
}
SCHEMA = """
CREATE TABLE IF NOT EXISTS trust(id INTEGER PRIMARY KEY CHECK(id=1), nonce TEXT, keys TEXT);
CREATE TABLE IF NOT EXISTS proposals(
 id TEXT PRIMARY KEY, created INTEGER, body TEXT NOT NULL, fingerprint TEXT UNIQUE);
CREATE TABLE IF NOT EXISTS decisions(
 id INTEGER PRIMARY KEY, subject TEXT, epoch INTEGER, action TEXT, actor TEXT, at INTEGER,
 message BLOB NOT NULL, signature BLOB NOT NULL, UNIQUE(subject,epoch,action));
CREATE TABLE IF NOT EXISTS holds(
 job INTEGER, step INTEGER, at INTEGER, provider TEXT, study TEXT, role TEXT,
 model TEXT, maximum INTEGER, prompt TEXT, PRIMARY KEY(job,step));
CREATE TABLE IF NOT EXISTS dispatch(
 job INTEGER, step INTEGER, phase TEXT, at INTEGER, PRIMARY KEY(job,step,phase));
CREATE TABLE IF NOT EXISTS receipts(
 job INTEGER, step INTEGER, at INTEGER, input INTEGER, cached INTEGER, output INTEGER,
 actual INTEGER, request TEXT UNIQUE, result TEXT, response_sha TEXT,
 PRIMARY KEY(job,step));
CREATE TABLE IF NOT EXISTS settlements(
 job INTEGER, step INTEGER, at INTEGER, amount INTEGER, proof TEXT UNIQUE, status TEXT,
 PRIMARY KEY(job,step));
CREATE TABLE IF NOT EXISTS referrals(
 job INTEGER PRIMARY KEY, at INTEGER, source TEXT, study TEXT, version INTEGER, digest TEXT);
CREATE TABLE IF NOT EXISTS integrity(
 job INTEGER, step INTEGER, chain TEXT, PRIMARY KEY(job,step));
CREATE TRIGGER IF NOT EXISTS assisted_pin BEFORE UPDATE OF fingerprint,plan ON jobs
 BEGIN SELECT RAISE(ABORT,'pinned plan'); END;
CREATE TRIGGER IF NOT EXISTS assisted_retain BEFORE DELETE ON jobs
 BEGIN SELECT RAISE(ABORT,'permanent job'); END;
CREATE VIEW IF NOT EXISTS meter AS
 SELECT h.job,h.step,h.at,h.provider,h.study,h.role,h.model,h.maximum,
        c.input,c.cached,c.output,c.actual,s.amount,
        CASE WHEN s.amount<>c.actual OR s.amount>h.maximum THEN 'disputed'
             ELSE s.status END AS status,c.request,
        CASE WHEN s.status='disputed' OR s.amount<>c.actual OR s.amount>h.maximum
                  THEN MAX(s.amount,h.maximum)
             WHEN s.status='cleared' THEN s.amount
             ELSE COALESCE(c.actual,h.maximum) END AS committed
 FROM holds h LEFT JOIN receipts c USING(job,step) LEFT JOIN settlements s USING(job,step);
"""


def now():
    return int(time.time())


def connect(state: Path = STATE, *, create=False, inspect_only=False):
    state = state.absolute()
    r.require(
        state.resolve() == state
        and (
            not state.is_relative_to(ROOT)
            or state.is_relative_to(HERE / ".state")
            or state.is_relative_to(ROOT / "target")
        ),
        "protected operator directory required",
    )
    path = state / "assisted.sqlite"
    r.require(not (create and inspect_only), "choose read-only or initialization")
    if inspect_only and not path.exists() and not path.is_symlink():
        db = ledger.connect(":memory:")
        db.executescript(SCHEMA)
        db.execute("PRAGMA query_only=ON")
        return db
    if create:
        state.mkdir(exist_ok=True, parents=True, mode=0o700)
    r.require((create or path.is_file()) and state.is_dir(), "initialize operator custody first")
    for suffix in ("", "-wal", "-shm", "-journal"):
        file = path.with_name(path.name + suffix)
        r.require(
            not file.is_symlink()
            and (not file.exists() or (file.is_file() and file.stat().st_nlink == 1)),
            "unsafe state path",
        )
    if os.name != "nt":
        r.require(not state.stat().st_mode & 0o077, "operator directory must be private")
    if inspect_only:
        db = sqlite3.connect(path.as_uri() + "?mode=ro", uri=True, isolation_level=None, timeout=10)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA query_only=ON")
        return db
    db = ledger.connect(path)
    if create:
        db.executescript(SCHEMA)
        for name in (
            "trust",
            "proposals",
            "decisions",
            "holds",
            "dispatch",
            "receipts",
            "settlements",
            "referrals",
            "integrity",
        ):
            events.protect(db, name)
    return db


def enroll(db, keys):
    full = set(SIGNERS.values())
    r.require(type(keys) is dict and set(keys) == full, "four independent role keys required")
    authority.validate_keys(keys)
    with ledger.atomic(db):
        r.require(not db.execute("SELECT 1 FROM trust").fetchone(), "immutable trust already installed")
        db.execute("INSERT INTO trust VALUES(1,?,?)", (secrets.token_hex(24), r.encode(keys)))
        ledger.event(db, None, "authority established", {"keys_sha256": r.digest(keys)})


def trust(db):
    row = db.execute("SELECT * FROM trust WHERE id=1").fetchone()
    r.require(row, "operator not enrolled")
    return row["nonce"], r.parse(row["keys"])


def epoch(db):
    return db.execute("SELECT COALESCE(MAX(id),0) FROM events WHERE kind='emergency stop'").fetchone()[0]


def code():
    return r.git("rev-parse", "--verify", "HEAD").decode().strip()


def clean(commit):
    r.require(
        code() == commit and not r.git("status", "--porcelain", "--untracked-files=normal"),
        "use the exact clean approved checkout",
    )


def get(db, subject):
    row = db.execute("SELECT body FROM proposals WHERE id=?", (subject,)).fetchone()
    r.require(row, "unknown plan")
    body = r.parse(row[0])
    r.require(r.digest(body) == subject and body["ledger"] == trust(db)[0], "plan identity changed")
    return body


def job(db, job_id):
    row = db.execute("SELECT * FROM jobs WHERE id=?", (job_id,)).fetchone()
    r.require(row, "unknown job")
    return row


def proposed(db, plan_body):
    identifier = r.digest(plan_body)
    signature = r.digest([plan_body["mode"], plan_body["study"], plan_body["run"]])
    with ledger.atomic(db):
        if not db.execute("SELECT 1 FROM proposals WHERE id=?", (identifier,)).fetchone():
            r.require(
                not db.execute("SELECT 1 FROM proposals WHERE fingerprint=?", (signature,)).fetchone(),
                "run ID already reserved",
            )
            db.execute(
                "INSERT INTO proposals VALUES(?,?,?,?)",
                (identifier, now(), r.encode(plan_body), signature),
            )
            ledger.event(db, None, "plan proposed", {"subject": identifier, "round": plan_body["round"]})
    return identifier


def plan(db, mode, round_id, run, model, pin, budget, expires, reason):
    r.require(mode in ("audit", "replicate", "smoke") and model in providers.MENU, "unsupported provider plan")
    r.require(
        re.fullmatch("[A-Za-z0-9_-]{4,70}", run)
        and re.fullmatch("[a-zA-Z0-9 _.,()-]{12,200}", reason),
        "invalid run or reason",
    )
    r.require(
        not re.search(r"sk-[a-z0-9_-]{10,}|bearer\s|api[_ -]?key", run + " " + reason, re.I),
        "sensitive plan label",
    )
    r.require(type(expires) is int and now() + 60 < expires <= now() + 86400, "invalid UTC deadline")
    r.clean_hash(pin)
    rate = providers.price(model, 64 if mode == "smoke" else providers.LIMIT)
    validate_budget(budget, rate)
    revision = code()
    if mode == "smoke":
        r.require(round_id == "CONNECTIVITY" and budget["requests"] == 1, "isolated single test only")
        flow, ev, study = ["connectivity"], {}, round_id
    else:
        report = roles.source(round_id, revision)
        ev = {"report_sha256": r.digest(report), **roles.evidence(report)}
        study = report["id"]
        flow = list(roles.FLOW)
        if mode == "replicate":
            import science

            ev["environment"] = science.environment()
            flow[3:3] = [f"pair-{i}" for i in range(9)]
        r.require(budget["requests"] <= len(roles.TASKS), "too many requests")
    return proposed(
        db,
        dict(
            mode=mode,
            ledger=trust(db)[0],
            study=study,
            round=round_id,
            run=run,
            reason=reason,
            code=revision,
            evidence=ev,
            flow=flow,
            rate=rate,
            identity=pin,
            budget=budget,
            expires=expires,
            instructions=r.digest(roles.TASKS),
        ),
    )


def validate_budget(budget, rate):
    fields = ("cycle", "day", "investigation", "role", "request")
    r.require(
        type(budget) is dict
        and set(budget) == {*fields, "requests"}
        and all(type(budget[k]) is int and 0 < budget[k] <= 160 * providers.USD for k in fields)
        and type(budget["requests"]) is int
        and 1 <= budget["requests"] <= 7,
        "positive bounded integer nanodollar ceilings required",
    )
    r.require(
        rate["reserved_nano"] <= min(budget[k] for k in fields),
        "cannot cover one worst-case request",
    )


def decision(db, subject, action, current=None):
    if action in ("verify", "dispute", "reject", "settle"):
        return db.execute(
            "SELECT * FROM decisions WHERE subject=? AND action=?", (subject, action)
        ).fetchone()
    return db.execute(
        "SELECT * FROM decisions WHERE subject=? AND action=? AND epoch=?",
        (subject, action, epoch(db) if current is None else current),
    ).fetchone()


def approvals(_mode):
    return ("review", "budget", "execute")


def allowed(db, subject):
    mode = db.execute("SELECT json_extract(body,'$.mode') FROM proposals WHERE id=?", (subject,)).fetchone()
    return bool(
        mode
        and not decision(db, subject, "reject")
        and all(decision(db, subject, key) for key in approvals(mode[0]))
    )


def signed_authority(db, subject):
    plan_body = get(db, subject)
    nonce, keys = trust(db)
    current = epoch(db)
    records = []
    for op in approvals(plan_body["mode"]):
        row = decision(db, subject, op, current)
        r.require(row is not None and plan_body["ledger"] == nonce, "missing trusted authorization")
        message = r.parse(row["message"])
        name = SIGNERS[op]
        r.require(
            name in keys
            and message["plan"] == plan_body
            and message["subject"] == subject
            and message["epoch"] == current
            and message["purpose"] == NAMESPACE
            and message["role"] == name
            and message["action"] == op,
            "approval scope mismatch",
        )
        signer = authority.verify_signature(name, keys[name], NAMESPACE, row["message"], row["signature"])
        r.require(signer == row["actor"], "signer changed")
        records.append(
            dict(
                role=name,
                public=keys[name],
                at=row["at"],
                message=row["message"].decode(),
                signature=row["signature"].decode(),
            )
        )
    r.require(current == epoch(db) and allowed(db, subject), "authority revoked")
    return records


def chain(db, row):
    value = row["fingerprint"]
    count = 0
    for cp in db.execute(
        """SELECT c.step,c.result,i.chain FROM checkpoints c LEFT JOIN integrity i
           USING(job,step) WHERE job=? ORDER BY c.step""",
        (row["id"],),
    ):
        value = r.digest([value, count, r.parse(cp["result"])])
        r.require(cp["step"] == count and cp["chain"] == value, "invalid evidence chain")
        count += 1
    r.require(count == row["step"], "missing checkpoint")
    return value


def verified_checkpoint(db, job_id):
    row = job(db, job_id)
    subject = row["fingerprint"]
    verdict = decision(db, subject, "verify")
    r.require(
        row["state"] == "complete" and verdict and not decision(db, subject, "dispute"),
        "missing independent verification",
    )
    plan_body = get(db, subject)
    r.require(r.parse(row["plan"]) == plan_body, "different verified job")
    expected = dict(
        purpose=NAMESPACE,
        action="verify",
        role="verifier",
        plan=plan_body,
        subject=subject,
        epoch=verdict["epoch"],
        evidence=chain(db, row),
        job=job_id,
    )
    r.require(r.parse(verdict["message"]) == expected, "verification scope mismatch")
    key = trust(db)[1]["verifier"]
    actor = authority.verify_signature("verifier", key, NAMESPACE, verdict["message"], verdict["signature"])
    r.require(actor == verdict["actor"], "independent verifier changed")
    return r.parse(
        db.execute(
            "SELECT result FROM checkpoints WHERE job=? AND step=?", (job_id, row["step"] - 1)
        ).fetchone()[0]
    )


def challenge(db, subject, action, detail=None):
    r.require(action in SIGNERS, "unknown approval")
    plan_body = get(db, subject)
    role = SIGNERS[action]
    r.require(role in trust(db)[1], "decision requires its own enrolled signer")
    prior = {name: decision(db, subject, name) for name in SIGNERS}
    r.require(not prior["reject"], "rejected proposal")
    row = db.execute("SELECT * FROM jobs WHERE fingerprint=?", (subject,)).fetchone()
    extra = {}
    if action in ("review", "reject"):
        r.require(not prior["review"] and not prior["execute"], "review already recorded")
    elif action in ("budget", "execute"):
        order = approvals(plan_body["mode"])
        r.require(
            action in order and all(prior[k] for k in order[: order.index(action)]),
            "missing prerequisite decision or invalid scope",
        )
        r.require(not prior[action] and plan_body["expires"] > now(), "duplicate or expired authority")
        extra["acknowledge"] = (
            "approved provider scope, rates and disclosure, credits eligible, no overages, "
            "no automatic purchases, no additional fees, free input counting if applicable"
        )
    elif action == "settle":
        r.require(
            row
            and type(detail) is dict
            and set(detail) == {"step", "amount", "proof"}
            and type(detail["step"]) is int
            and type(detail["amount"]) is int
            and 0 <= detail["amount"] <= 10**14,
            "invalid provider settlement",
        )
        r.clean_hash(detail["proof"])
        meter = db.execute(
            "SELECT * FROM meter WHERE job=? AND step=?", (row["id"], detail["step"])
        ).fetchone()
        r.require(
            meter and meter["status"] is None and row["state"] != "running", "no open settlement"
        )
        r.require(
            meter["actual"] is not None or now() - meter["at"] > worker.LEASE,
            "wait for a late provider receipt before resolving an unknown charge",
        )
        extra.update(settlement=detail, charge=dict(meter))
    else:
        r.require(
            row
            and row["state"] == "complete"
            and plan_body["mode"] != "smoke"
            and not prior["verify"]
            and not prior["dispute"],
            "completed unreviewed job required",
        )
        extra.update(evidence=chain(db, row), job=row["id"])
    if action != "settle":
        r.require(detail is None, "unexpected decision fields")
    return (
        r.encode(
            dict(
                purpose=NAMESPACE,
                action=action,
                role=role,
                plan=plan_body,
                subject=subject,
                epoch=epoch(db),
                **extra,
            )
        )
        + "\n"
    ).encode()


def sign(db, subject, action, signature, detail=None):
    message = challenge(db, subject, action, detail)
    role = SIGNERS[action]
    actor = authority.verify_signature(role, trust(db)[1][role], NAMESPACE, message, signature)
    with ledger.atomic(db):
        r.require(challenge(db, subject, action, detail) == message, "decision changed during signing")
        data = r.parse(message)
        rec = action
        if action == "settle":
            charge = data["charge"]
            kind = "matched" if charge["actual"] == detail["amount"] else "disputed"
            if charge["actual"] is None and detail["amount"] <= charge["maximum"]:
                kind = "cleared"
            db.execute(
                "INSERT INTO settlements VALUES(?,?,?,?,?,?)",
                (charge["job"], charge["step"], now(), detail["amount"], detail["proof"], kind),
            )
            rec += "/" + str(charge["step"])
        db.execute(
            """INSERT INTO decisions(subject,epoch,action,actor,at,message,signature)
               VALUES(?,?,?,?,?,?,?)""",
            (subject, epoch(db), rec, actor, now(), message, signature),
        )
        if action == "execute":
            db.execute("INSERT OR REPLACE INTO policy VALUES(1,?)", (r.encode({"enabled": True}),))
        ledger.event(db, None, "signed " + rec, {"subject": subject, "actor": actor})
    result = {"action": rec, "subject": subject, "actor": actor}
    if action == "verify" and data["plan"]["mode"] in ("audit", "replicate"):
        from . import bridge

        result["disclosure"] = bridge.handoff(db, data["job"])
    return result


def controls(db, job_id, action):
    if action == "emergency":
        ledger.emergency(db)
        return
    if action == "resume":
        row = job(db, job_id)
        validate_active(db, row["fingerprint"])
        r.require(
            not db.execute(
                "SELECT 1 FROM meter WHERE job=? AND actual IS NULL", (job_id,)
            ).fetchone(),
            "ambiguous request, no automatic replay",
        )
    worker.control(db, job_id, action)


def validate_active(db, subject):
    plan_body = get(db, subject)
    r.require(
        allowed(db, subject) and plan_body["expires"] > now(),
        "missing or expired signed approval",
    )
    r.require(plan_body["instructions"] == r.digest(roles.TASKS), "role instructions changed")
    rate = plan_body["rate"]
    r.require(rate == providers.price(rate["model"], rate["max_output"]), "provider pricing drift")
    validate_budget(plan_body["budget"], rate)
    return plan_body


def start(db, subject):
    plan_body = validate_active(db, subject)
    signed_authority(db, subject)
    clean(plan_body["code"])
    with ledger.atomic(db):
        validate_active(db, subject)
        r.require(
            not db.execute("SELECT 1 FROM jobs WHERE fingerprint=?", (subject,)).fetchone(),
            "already launched, recover the original job",
        )
        if plan_body["mode"] == "smoke":
            r.require(
                not db.execute(
                    """SELECT 1 FROM jobs WHERE json_extract(plan,'$.mode')='smoke'
                       AND json_extract(plan,'$.rate.provider')=?""",
                    (plan_body["rate"]["provider"],),
                ).fetchone(),
                "one-time check already launched",
            )
        db.execute("INSERT OR REPLACE INTO policy VALUES(1,?)", (r.encode({"enabled": True}),))
        cursor = db.execute(
            """INSERT INTO jobs(fingerprint,plan,priority,due,state,created)
               VALUES(?,?,0,0,'queued',?)""",
            (subject, r.encode(plan_body), now()),
        )
        ledger.event(db, cursor.lastrowid, "preregistered", {"subject": subject, "round": plan_body["round"]})
        return cursor.lastrowid
