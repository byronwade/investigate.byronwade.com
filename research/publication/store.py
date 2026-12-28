"""Immutable editions and decisions, with a separate resumable delivery outbox."""
from __future__ import annotations

import sqlite3
from contextlib import contextmanager
from pathlib import Path

from . import authority, events
from .records import ROOT, digest, encode, parse, project, require, utc

SCHEMA = """
CREATE TABLE IF NOT EXISTS authority(id INTEGER PRIMARY KEY CHECK(id=1), keys TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS journal(
 seq INTEGER PRIMARY KEY, origin TEXT, source TEXT, kind TEXT, at TEXT, evidence TEXT,
 UNIQUE(origin,source,kind));
CREATE TABLE IF NOT EXISTS editions(
 study TEXT, version INTEGER, round TEXT, source TEXT, previous TEXT,
 notice TEXT, body TEXT, digest TEXT, PRIMARY KEY(study,version));
CREATE TABLE IF NOT EXISTS assisted_reviews(
 study TEXT, version INTEGER, assessment TEXT UNIQUE, reviewed INTEGER,
 PRIMARY KEY(study,version), FOREIGN KEY(study,version) REFERENCES editions);
CREATE TABLE IF NOT EXISTS history(
 seq INTEGER PRIMARY KEY, study TEXT, version INTEGER, at TEXT, action TEXT, status TEXT,
 actor TEXT, signature BLOB, FOREIGN KEY(study,version) REFERENCES editions);
CREATE TABLE IF NOT EXISTS releases(
 revision TEXT PRIMARY KEY, body TEXT, issued TEXT, previous TEXT);
CREATE TABLE IF NOT EXISTS delivery(
 seq INTEGER PRIMARY KEY, revision TEXT REFERENCES releases, target TEXT, code TEXT, signature BLOB,
 UNIQUE(revision,target));
CREATE TABLE IF NOT EXISTS queue(
 job INTEGER PRIMARY KEY REFERENCES delivery, phase TEXT, attempts INTEGER DEFAULT 0,
 state TEXT, error TEXT, deployment TEXT, url TEXT);
CREATE TABLE IF NOT EXISTS attempts(
 seq INTEGER PRIMARY KEY, job INTEGER REFERENCES delivery, at TEXT, phase TEXT, outcome TEXT,
 detail TEXT, proof BLOB);
CREATE TABLE IF NOT EXISTS receipts(
 job INTEGER REFERENCES delivery, study TEXT, version INTEGER, at TEXT, target TEXT, url TEXT,
 deployment TEXT, revision TEXT, PRIMARY KEY(job,study,version));
CREATE VIEW IF NOT EXISTS summaries AS
 SELECT e.study,e.version,e.round,e.source,e.previous,e.notice,e.digest,h.action,h.status,h.at,h.actor
 FROM editions e JOIN history h USING(study,version)
 WHERE h.seq=(SELECT max(seq) FROM history WHERE study=e.study AND version=e.version);
"""


def connect(state: Path):
    require(not state.is_symlink() and not state.is_junction(), "redirected state directory")
    state = state.resolve()
    require(
        not state.is_relative_to(ROOT)
        or state.is_relative_to(ROOT / "research/.state")
        or state.is_relative_to(ROOT / "target"),
        "private state required",
    )
    state.mkdir(parents=True, exist_ok=True, mode=0o700)
    path = state / "publication.sqlite"
    for suffix in ("", "-wal", "-shm", "-journal"):
        item = path.with_name(path.name + suffix)
        require(
            not item.is_symlink()
            and (not item.exists() or (item.is_file() and item.stat().st_nlink == 1)),
            "unsafe publisher database",
        )
    db = sqlite3.connect(path, timeout=15, isolation_level=None)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA journal_mode=WAL")
    db.execute("PRAGMA synchronous=FULL")
    db.execute("PRAGMA foreign_keys=ON")
    db.executescript(SCHEMA)
    for table in (
        "authority",
        "journal",
        "editions",
        "assisted_reviews",
        "history",
        "releases",
        "delivery",
        "attempts",
        "receipts",
    ):
        events.protect(db, table)
    return db


@contextmanager
def transaction(db):
    db.execute("BEGIN IMMEDIATE")
    try:
        yield
        db.commit()
    except BaseException:
        db.rollback()
        raise


def latest(db, study):
    return db.execute(
        "SELECT * FROM summaries WHERE study=? ORDER BY version DESC LIMIT 1", (study,)
    ).fetchone()


def log(db, study, version, action, status, actor, signature=None):
    db.execute(
        """INSERT INTO history(study,version,at,action,status,actor,signature)
           VALUES(?,?,?,?,?,?,?)""",
        (study, version, utc(), action, status, actor, signature),
    )


def reviewed_projection(body, reviewed):
    """Only an event and the original public experiment pin can cross this boundary."""
    require(body["status"] == "completed" and type(reviewed) is int, "verified V1 finding required")
    return dict(
        body,
        milestones=[
            *body.get("milestones", []),
            {"kind": "review", "date": utc(reviewed)[:10], "evidence": [body["evidence"]["export"]]},
        ],
    )


def stage(db, source, round_id, notice="initial", *, assessment=None):
    body = project(source, round_id)
    if assessment:
        body = reviewed_projection(body, assessment[1])
    study = body["id"]
    current = latest(db, study)
    if current:
        require(
            current["status"] in ("published", "withdrawn") or current["action"] == "reject",
            "an edition is already in review or delivery",
        )
        require(notice in ("correction", "updated-evidence"), "explicit revision notice required")
        require(
            current["digest"] != digest(body) or current["action"] == "reject",
            "duplicate publication",
        )
    else:
        require(notice == "initial", "no previous edition")
    events.ingest(db, source)
    version = current["version"] + 1 if current else 1
    db.execute(
        "INSERT INTO editions VALUES(?,?,?,?,?,?,?,?)",
        (
            study,
            version,
            round_id,
            source,
            current["digest"] if current else None,
            notice,
            encode(body),
            digest(body),
        ),
    )
    if assessment:
        db.execute("INSERT INTO assisted_reviews VALUES(?,?,?,?)", (study, version, *assessment))
    log(db, study, version, "stage", "private", "engine")
    return latest(db, study)


def checked(db, row):
    body = parse(
        db.execute(
            "SELECT body FROM editions WHERE study=? AND version=?",
            (row["study"], row["version"]),
        ).fetchone()[0]
    )
    require(digest(body) == row["digest"], "record digest mismatch")
    if row["notice"] == "withdrawal":
        require(body == {"id": row["study"], "status": "withdrawn"}, "invalid tombstone")
    else:
        expected = project(row["source"], row["round"])
        linked = db.execute(
            "SELECT reviewed FROM assisted_reviews WHERE study=? AND version=?",
            (row["study"], row["version"]),
        ).fetchone()
        if linked:
            expected = reviewed_projection(expected, linked[0])
        require(body == expected, "projection drift")
    return body


def subject(db, study, action):
    if action == "withdraw":
        return db.execute(
            "SELECT * FROM summaries WHERE study=? AND status='published'",
            (study,),
        ).fetchone()
    return latest(db, study)


def precondition(row, action):
    require(row is not None and row["action"] != "reject", "closed or absent edition")
    transitions = {
        "submit": ("private",),
        "review": ("internal",),
        "reject": ("internal", "pending_review"),
        "approve": ("pending_review",),
        "withdraw": ("published",),
    }
    require(row["status"] in transitions[action], "invalid decision order")


def decide(db, study, action, signature=None):
    row = subject(db, study, action)
    precondition(row, action)
    if action == "submit":
        log(db, study, row["version"], action, "internal", "operator")
        return None
    checked(db, row)
    actor = authority.verify(db, action, authority.decision(row, action), signature)
    version = row["version"]
    if action == "withdraw":
        draft = latest(db, study)
        if draft["version"] > version and draft["action"] != "reject":
            log(db, study, draft["version"], "close-on-withdrawal", "superseded", actor)
        version = draft["version"] + 1
        body = {"id": study, "status": "withdrawn"}
        db.execute(
            "INSERT INTO editions VALUES(?,?,?,?,?,?,?,?)",
            (study, version, row["round"], row["source"], row["digest"], "withdrawal", encode(body), digest(body)),
        )
    state = {"review": "pending_review", "reject": "private"}.get(action, "approved_for_publication")
    log(db, study, version, action, state, actor, signature)
    if action == "review":
        events.emit(
            db,
            "decision",
            f"{study}-v{version}",
            "scientific_review_completed",
            utc(),
            [actor, row["digest"]],
        )
    if state == "approved_for_publication":
        return seal(db)
    return None


def pending(db):
    return db.execute(
        """SELECT d.*,q.* FROM delivery d JOIN queue q ON d.seq=q.job
           WHERE q.state<>'verified' ORDER BY d.seq LIMIT 1"""
    ).fetchone()


def enqueue(db, revision, target, code=None, signature=None):
    require(pending(db) is None, "finish previous delivery first")
    job = db.execute(
        "INSERT INTO delivery(revision,target,code,signature) VALUES(?,?,?,?)",
        (revision, target, code, signature),
    ).lastrowid
    db.execute("INSERT INTO queue(job,phase,state) VALUES(?,'materialize','queued')", (job,))
    return job


def seal(db, *, issued=None):
    """One atomic JSON catalog drives every route and every manifest download."""
    prior = db.execute("SELECT revision,body FROM releases ORDER BY rowid DESC LIMIT 1").fetchone()
    editions = parse(prior["body"])["editions"] if prior else []
    issued = issued or utc()
    rows = db.execute(
        "SELECT * FROM summaries WHERE status='approved_for_publication' ORDER BY study"
    ).fetchall()
    require(rows, "nothing approved")
    for row in rows:
        body = checked(db, row)
        entry = dict(
            version=row["version"],
            issued=issued,
            notice=row["notice"],
            sha256=row["digest"],
            report=body,
        )
        if row["notice"] == "withdrawal":
            entry["removed"] = []
            for old in editions:
                if old["report"]["id"] == row["study"]:
                    entry["removed"].extend(old.get("removed", []))
                    entry["removed"].append({k: old[k] for k in ("version", "issued", "sha256")})
            editions = [e for e in editions if e["report"]["id"] != row["study"]]
        editions.append(entry)
    revision = digest(editions)
    body = encode({"schema": 1, "revision": revision, "editions": editions})
    db.execute(
        "INSERT INTO releases VALUES(?,?,?,?)",
        (revision, body, issued, prior["revision"] if prior else None),
    )
    enqueue(db, revision, "preview")
    return revision


def current_release(db):
    row = db.execute("SELECT revision FROM releases ORDER BY rowid DESC LIMIT 1").fetchone()
    require(row, "no approved release")
    return row["revision"]


def approved_catalog(db, revision):
    entry = db.execute("SELECT * FROM releases WHERE revision=?", (revision,)).fetchone()
    require(entry, "unknown release")
    catalog = parse(entry["body"])
    require(
        set(catalog) == {"revision", "editions", "schema"}
        and type(catalog["schema"]) is int
        and catalog["schema"] == 1
        and catalog["revision"] == revision == digest(catalog["editions"]),
        "catalog digest mismatch",
    )
    for item in catalog["editions"]:
        study, v = item["report"]["id"], item["version"]
        row = db.execute(
            "SELECT * FROM summaries WHERE study=? AND version=?", (study, v)
        ).fetchone()
        require(
            row
            and row["status"] in ("approved_for_publication", "published", "superseded", "withdrawn")
            and row["notice"] == item["notice"]
            and row["digest"] == digest(item["report"]) == item["sha256"]
            and checked(db, row) == item["report"],
            "unapproved edition",
        )
        decisions = {
            h["action"]: h
            for h in db.execute(
                "SELECT * FROM history WHERE study=? AND version=?", (study, v)
            )
        }
        if "withdraw" in decisions:
            previous = db.execute(
                """SELECT s.* FROM summaries s WHERE s.study=? AND s.version<?
                   AND EXISTS(SELECT 1 FROM history h WHERE h.study=s.study AND h.version=s.version
                   AND h.status='published') ORDER BY s.version DESC LIMIT 1""",
                (study, v),
            ).fetchone()
            require(previous and previous["digest"] == row["previous"], "unknown withdrawal subject")
            authority.verify(
                db, "withdraw", authority.decision(previous, "withdraw"), decisions["withdraw"]["signature"]
            )
        else:
            for action in ("review", "approve"):
                require(action in decisions, "missing sign-off")
                authority.verify(
                    db, action, authority.decision(row, action), decisions[action]["signature"]
                )
    return catalog


def finish(db, job, catalog, deployment, base_url):
    versions = {e["report"]["id"]: e["version"] for e in catalog["editions"]}
    for entry in catalog["editions"]:
        study, version = entry["report"]["id"], entry["version"]
        if job["target"] == "preview":
            row = latest(db, study)
            if row["version"] == version and row["status"] == "approved_for_publication":
                prior = db.execute(
                    "SELECT version FROM summaries WHERE study=? AND status='published'",
                    (study,),
                ).fetchall()
                for v in prior:
                    log(db, study, v[0], "supersede", "superseded", "delivery")
                state = "withdrawn" if entry["notice"] == "withdrawal" else "published"
                log(db, study, version, "verify", state, "delivery")
        url = base_url + "/research/" + study
        if version != versions[study]:
            url += f"/v/{version}"
        db.execute(
            "INSERT INTO receipts VALUES(?,?,?,?,?,?,?,?)",
            (job["seq"], study, version, utc(), job["target"], url, deployment, job["revision"]),
        )
    db.execute(
        "UPDATE queue SET state='verified',phase='done',error=NULL,deployment=?,url=? WHERE job=?",
        (deployment, base_url, job["seq"]),
    )


def dashboard(db, study=None):
    data = {}
    for table in ("summaries", "history", "receipts", "journal", "attempts"):
        clause = " WHERE study=?" if study and table in ("summaries", "history", "receipts") else ""
        data[table] = [
            {k: r[k] for k in r.keys() if k not in ("signature", "proof")}
            for r in db.execute("SELECT * FROM " + table + clause, (study,) if clause else ())
        ]
    for edition in data["summaries"]:
        receipts = [
            item
            for item in data["receipts"]
            if item["study"] == edition["study"] and item["version"] == edition["version"]
        ]
        edition["delivery_targets"] = sorted({item["target"] for item in receipts})
        edition["public_url"] = next(
            (r["url"] for r in reversed(receipts) if r["target"] == "production"), None
        )
        edition["review"] = next(
            (
                h["action"]
                for h in reversed(data["history"])
                if h["study"] == edition["study"]
                and h["version"] == edition["version"]
                and h["action"] in ("review", "withdraw")
            ),
            "unreviewed",
        )
    data["deliveries"] = [
        dict(row)
        for row in db.execute(
            "SELECT d.revision,d.target,q.* FROM delivery d JOIN queue q ON d.seq=q.job ORDER BY d.seq"
        )
    ]
    return data
