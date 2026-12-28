"""Local approval, immutable evidence and atomic preauthorization."""
import json
import sqlite3
import time
from contextlib import contextmanager
from datetime import datetime, timezone

from advisory import ROUTES
from science import encode, require

SCHEMA = """
CREATE TABLE IF NOT EXISTS policy(id INTEGER PRIMARY KEY CHECK(id=1), body TEXT);
CREATE TABLE IF NOT EXISTS jobs(
 id INTEGER PRIMARY KEY, fingerprint TEXT UNIQUE, plan TEXT NOT NULL,
 priority INTEGER, due INTEGER, state TEXT, step INTEGER DEFAULT 0,
 attempt INTEGER DEFAULT 0, token TEXT, expires INTEGER, created INTEGER);
CREATE TABLE IF NOT EXISTS events(
 id INTEGER PRIMARY KEY, job INTEGER, at INTEGER, kind TEXT, detail TEXT);
CREATE TABLE IF NOT EXISTS papers(sha TEXT PRIMARY KEY, body BLOB);
CREATE TABLE IF NOT EXISTS sources(
 sha TEXT PRIMARY KEY, metadata TEXT, body BLOB, fetched INTEGER);
CREATE TABLE IF NOT EXISTS charges(
 token TEXT PRIMARY KEY, job INTEGER, role TEXT, at INTEGER,
 reserved INTEGER, actual INTEGER, model TEXT, input_tokens INTEGER, output_tokens INTEGER);
CREATE TABLE IF NOT EXISTS checkpoints(
 job INTEGER, step INTEGER, result TEXT, PRIMARY KEY(job,step));
CREATE TABLE IF NOT EXISTS advisories(
 key TEXT PRIMARY KEY, response TEXT);
CREATE TABLE IF NOT EXISTS external_reviews(
 job INTEGER, reviewer TEXT, outcome TEXT, body TEXT, at INTEGER,
 PRIMARY KEY(job,reviewer));
"""
ROLES = ("planner", "solver", "reviewer")
LIMITS = ("month", "day", "investigation", *ROLES)


def connect(path):
    db = sqlite3.connect(path, isolation_level=None, timeout=10)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA journal_mode=WAL")
    db.execute("PRAGMA synchronous=FULL")
    db.executescript(SCHEMA)
    for table in ("events", "papers", "sources", "checkpoints", "external_reviews", "advisories"):
        for operation in ("UPDATE", "DELETE"):
            db.execute(
                f"""CREATE TRIGGER IF NOT EXISTS protect_{table}_{operation}
                    BEFORE {operation} ON {table} BEGIN SELECT RAISE(ABORT,'immutable'); END"""
            )
    return db


@contextmanager
def atomic(db):
    db.execute("BEGIN IMMEDIATE")
    try:
        yield
        db.commit()
    except BaseException:
        db.rollback()
        raise


def event(db, job, kind, detail):
    db.execute(
        "INSERT INTO events(job,at,kind,detail) VALUES(?,?,?,?)",
        (job, int(time.time()), kind, encode(detail)),
    )


def policy(db):
    row = db.execute("SELECT body FROM policy").fetchone()
    return json.loads(row[0]) if row else {"enabled": False}


def approve(db, body):
    require(set(body) == set(LIMITS) | {"enabled", "models"}, "unknown policy fields")
    require(body["enabled"] is True, "explicit local approval required")
    for name in LIMITS:
        require(type(body[name]) is int and 0 < body[name] <= 10**9, "invalid ceiling")
    require(
        set(body["models"]) == {"planner", "reviewer"}
        and all(m in ROUTES for m in body["models"].values()),
        "only offline models allowed",
    )
    with atomic(db):
        db.execute("REPLACE INTO policy VALUES(1,?)", (encode(body),))
        event(db, None, "local approval", body)


def emergency(db):
    with atomic(db):
        db.execute("DELETE FROM policy")
        db.execute(
            """UPDATE jobs SET attempt=attempt-(state='running'), state='suspended', token=NULL, expires=NULL
               WHERE state IN ('queued','running')"""
        )
        event(db, None, "emergency stop", {})


def reserve(db, job, role, token, now, rules):
    """Caller holds BEGIN IMMEDIATE. Lost responses remain charged at maximum."""
    require(db.in_transaction and rules["enabled"], "disabled")
    date = datetime.fromtimestamp(now, timezone.utc)
    day = date.replace(hour=0, minute=0, second=0, microsecond=0)
    month = day.replace(day=1)
    model = rules["models"].get(role, "local")
    units = 1 if model == "local" else ROUTES[model] * 2
    for name, where, value in (
        ("month", "at>=?", month.timestamp()),
        ("day", "at>=?", day.timestamp()),
        ("investigation", "job=?", job),
        (role, "role=? AND at>=?", (role, month.timestamp())),
    ):
        params = value if isinstance(value, tuple) else (value,)
        spent = db.execute(
            "SELECT COALESCE(SUM(COALESCE(actual,reserved)),0) FROM charges WHERE " + where,
            params,
        ).fetchone()[0]
        if spent + units > rules[name]:
            event(db, job, "budget exhausted", {"limit": name, "required": units})
            return None
    db.execute(
        "INSERT INTO charges(token,job,role,at,reserved,model) VALUES(?,?,?,?,?,?)",
        (token, job, role, now, units, model),
    )
    return model


def settle(db, token, usage, cache_hit=False):
    count_in, count_out = usage
    require(all(type(x) is int and x >= 0 for x in usage), "invalid usage")
    row = db.execute("SELECT reserved,model FROM charges WHERE token=?", (token,)).fetchone()
    units = (
        1
        if row["model"] == "local"
        else ((count_in + count_out + 99) // 100) * (2 if row["model"] == "mock-large" else 1)
    )
    if cache_hit:
        units, count_in, count_out = 1, 0, 0
    require(0 < units <= row["reserved"], "usage exceeds reservation")
    changed = db.execute(
        """UPDATE charges SET actual=?, input_tokens=?, output_tokens=?
           WHERE token=? AND actual IS NULL""",
        (units, count_in, count_out, token),
    )
    require(changed.rowcount == 1, "already settled")
