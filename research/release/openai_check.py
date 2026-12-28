"""V1 only. One owner-approved Responses check, isolated from the research queue."""
import hashlib
import http.client
import json
import os
import re
import sqlite3
import sys
import time
from pathlib import Path

STATE = Path(__file__).resolve().parents[1] / ".state"
PROJECT_NAME = "Investigate-Research"
ROUTES = {
    "planner": ("gpt-5.4-mini-2026-03-17", (750, 75, 4500)),
    "reviewer": ("gpt-5.4-2026-03-05", (2500, 250, 15000)),
}
MAX_OUTPUT = 32
TERMS = (
    "owner_verified",
    "responses_permitted",
    "credit_eligible",
    "count_free_and_permitted",
    "standard_pricing_no_surcharges",
    "no_overages",
)
SCOPES = ("month", "day", "investigation", "role", "request")
PROMPT = (
    "Investigate release verification. Reply with only the word verified "
    "to identify a validated integrity check."
)


class Denied(Exception):
    pass


def check(ok, message):
    if not ok:
        raise Denied(message)


def fingerprint(value):
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def integer(value, low=0, high=10**12):
    check(type(value) is int and low <= value <= high, "invalid integer")
    return value


def network(path, identity=None, payload=None):
    """HTTPS only. No redirects, retries, raw provider errors, traces or proxies."""
    key = os.environ.get("OPENAI_API_KEY", "")
    check(key and key.isascii() and key.isprintable() and " " not in key, "credential unavailable")
    headers = {"Authorization": "Bearer " + key, "Accept": "application/json"}
    if identity:
        headers["OpenAI-Organization"], headers["OpenAI-Project"] = identity
    if payload is not None:
        headers["Content-Type"] = "application/json"
    conn = http.client.HTTPSConnection("api.openai.com", timeout=20)
    try:
        body = json.dumps(payload).encode() if payload is not None else None
        conn.request("GET" if body is None else "POST", "/v1/" + path, body, headers)
        response = conn.getresponse()
        pair = (response.getheader("openai-organization"), response.getheader("openai-project"))
        if response.status != 200:
            return response.status, pair, {}
        blob = response.read(2000001)
        check(len(blob) <= 2000000, "oversize response")
        return 200, pair, json.loads(blob)
    finally:
        conn.close()


def identity_ok(pair):
    return (
        len(pair) == 2
        and all(type(s) is str and re.fullmatch(r"[a-zA-Z0-9_-]{1,180}", s) for s in pair)
        and pair[1].startswith("proj_")
    )


def metadata(send, expected=None, costs=False, pins=None):
    if expected:
        check(identity_ok(expected) and expected[0].startswith("org-"), "invalid owner IDs")
        first_code, first, _ = send("models")
        check(
            first_code == 200 and identity_ok(first) and first[1] == expected[1],
            "credential default project mismatch",
        )
        check(
            first[0] == expected[0] or not first[0].startswith(("org-", "org_")),
            "organization ID mismatch",
        )
    status, pair, models = send("models", expected)
    check(status == 200, "model listing denied")
    check(identity_ok(pair) and (not expected or pair == first), "identity mismatch")
    if pins is not None:
        pins.append(fingerprint(pair[0]))
    available = {m["id"] for m in models["data"]}
    code, _, project = send("organization/projects/" + pair[1], expected)
    match = (
        (
            project.get("id") == pair[1]
            and project.get("name") == PROJECT_NAME
            and project.get("status") == "active"
        )
        if code == 200
        else None
    )
    result = {
        "models_http": status,
        "scoped": bool(expected),
        "organization_header_is_supplied_id": pair[0] == expected[0] if expected else None,
        "accessible_count": len(available),
        "organization_sha256_prefix": fingerprint(pair[0])[:12],
        "project_sha256_prefix": fingerprint(pair[1])[:12],
        "project_http": code,
        "active_project_match": match,
        "candidates": [m for m, _ in ROUTES.values() if m in available],
    }

    if costs:
        start = int(time.time()) - 3600
        path = f"organization/costs?start_time={start}&limit=1&project_ids%5B%5D={pair[1]}"
        result["costs_http"] = send(path, expected)[0]
        result["spend_authorized"] = False
    return result


def inspect_account():
    org, project = os.getenv("OPENAI_ORG_ID"), os.getenv("OPENAI_PROJECT_ID")
    check(bool(org) == bool(project), "supply both identity IDs")
    return metadata(network, (org, project) if org else None, costs=True)


def validate_approval(config):
    fields = set(TERMS) | {
        "organization",
        "project",
        "project_name",
        "expires_utc",
        "role",
        "model",
        "rates_nano",
        "limits_nano",
    }
    check(set(config) == fields and all(config[k] is True for k in TERMS), "approval incomplete")
    pair = (config["organization"], config["project"])
    check(identity_ok(pair) and config["project_name"] == PROJECT_NAME, "wrong scope")
    check(integer(config["expires_utc"]) > int(time.time()) + 60, "approval expired or expiring")
    check(config["role"] in ROUTES, "unapproved role")
    model, rates = ROUTES[config["role"]]
    check(
        config["model"] == model and tuple(map(integer, config["rates_nano"])) == rates,
        "unsupported model or pricing",
    )
    limits = config["limits_nano"]
    check(set(limits) == set(SCOPES), "incomplete limits")
    return pair, model, rates, min(integer(limits[s], 1) for s in SCOPES)


def database(path):
    db = sqlite3.connect(path, timeout=10)
    db.execute("PRAGMA synchronous=FULL")
    db.executescript(
        """
        CREATE TABLE IF NOT EXISTS run(
          id INTEGER PRIMARY KEY CHECK(id=1), at INTEGER, model TEXT,
          approval_sha256 TEXT, ceiling INTEGER, reserved INTEGER,
          status TEXT, input INTEGER, cached INTEGER, output INTEGER,
          computed INTEGER, provider INTEGER, response_sha256 TEXT);
        CREATE TABLE IF NOT EXISTS halt(id INTEGER PRIMARY KEY CHECK(id=1));
        """
    )
    return db


def abort(db):
    with db:
        db.execute("INSERT OR IGNORE INTO halt VALUES(1)")


def active(db):
    check(not db.execute("SELECT 1 FROM halt").fetchone(), "emergency stop active")


def report(db):
    row = db.execute(
        """SELECT at,model,ceiling,reserved,status,input,cached,output,
           computed,provider,response_sha256 FROM run"""
    )
    result = row.fetchone()
    return {
        "halted": bool(db.execute("SELECT 1 FROM halt").fetchone()),
        "currency_unit": "USD nanodollar",
        "run": dict(zip((c[0] for c in row.description), result)) if result else None,
    }


def bound(send, path, pair, body, pin):
    code, identity, data = send(path, pair, body)
    check(code == 200, "provider HTTP " + str(integer(code, 100, 599)))
    check(
        identity_ok(identity) and identity[1] == pair[1] and fingerprint(identity[0]) == pin,
        "response identity mismatch",
    )
    return data


def verify(db, config, send):
    pair, model, rates, ceiling = validate_approval(config)
    active(db)
    pins = []
    info = metadata(send, pair, pins=pins)
    check(
        info["active_project_match"] is True or info["project_http"] == 403,
        "project lookup failed or disagreed with owner",
    )
    check(model in info["candidates"], "model not listed")
    prompt = {"model": model, "input": PROMPT, "tools": []}
    approval = fingerprint(json.dumps(config, sort_keys=True))
    with db:
        db.execute("BEGIN IMMEDIATE")
        active(db)
        check(not db.execute("SELECT 1 FROM run").fetchone(), "release check already reserved")
        db.execute(
            """INSERT INTO run(id,at,model,approval_sha256,ceiling,reserved,status)
               VALUES(1,?,?,?,?,?,'counting')""",
            (int(time.time()), model, approval, ceiling, ceiling),
        )
    try:
        count = bound(send, "responses/input_tokens", pair, prompt, pins[0])
        n = integer(count["input_tokens"], 1, 256)
        maximum = n * rates[0] + MAX_OUTPUT * rates[2]
        with db:
            db.execute("BEGIN IMMEDIATE")
            active(db)
            validate_approval(config)
            if maximum > ceiling:
                db.execute("UPDATE run SET status='suspended',reserved=0")
            else:
                db.execute("UPDATE run SET status='dispatched',reserved=?", (maximum,))
        check(maximum <= ceiling, "budget exhausted")
        active(db)
        data = bound(
            send,
            "responses",
            pair,
            dict(
                prompt,
                max_output_tokens=MAX_OUTPUT,
                store=False,
                service_tier="default",
                reasoning={"effort": "none"},
            ),
            pins[0],
        )
        check(data["model"] == model and data["service_tier"] == "default", "model or tier mismatch")
        usage = data["usage"]
        before = integer(usage["input_tokens"], 1, n)
        cached = integer(usage["input_tokens_details"]["cached_tokens"], 0, before)
        after = integer(usage["output_tokens"], 0, MAX_OUTPUT)
        check(integer(usage["total_tokens"]) == before + after, "usage mismatch")
        charge = (before - cached) * rates[0] + cached * rates[1] + after * rates[2]
        check(charge <= maximum, "reservation exceeded")
        messages = data.get("output", [])
        valid = (
            data.get("status") == "completed"
            and len(messages) == 1
            and messages[0].get("type") == "message"
            and messages[0].get("role") == "assistant"
            and len(messages[0]["content"]) == 1
            and messages[0]["content"][0].get("type") == "output_text"
            and messages[0]["content"][0]["text"].strip().lower() == "verified"
        )
        with db:
            db.execute(
                """UPDATE run SET status=?,input=?,cached=?,output=?,computed=?,
                   response_sha256=?""",
                (
                    "measured" if valid else "invalid_output",
                    before,
                    cached,
                    after,
                    charge,
                    fingerprint(data["id"]),
                ),
            )
        check(valid, "response validation failed")
        return report(db)
    except Exception:
        with db:
            db.execute("UPDATE run SET status='unknown' WHERE status IN ('counting','dispatched')")
        raise


def reconcile(db, provider):
    """Operator supplies the isolated charge from the provider cost ledger."""
    integer(provider)
    with db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT computed,status FROM run").fetchone()
        check(row and row[1] == "measured", "no measured request")
        same = provider == row[0]
        db.execute("UPDATE run SET provider=?,status=?", (provider, "matched" if same else "disputed"))
    check(same, "cost discrepancy")
    return report(db)


def main():
    if sys.argv[1:] == ["metadata"]:
        return inspect_account()
    STATE.mkdir(exist_ok=True)
    db = database(STATE / "v1-provider.sqlite")
    try:
        if sys.argv[1:] == ["stop"]:
            abort(db)
        elif sys.argv[1:] == ["verify", "--approved-single-request"]:
            with (STATE / "v1-approval.json").open("rb") as f:
                raw = f.read(8193)
            check(len(raw) <= 8192, "oversize approval")
            return verify(db, json.loads(raw), network)
        elif len(sys.argv) == 3 and sys.argv[1] == "reconcile":
            return reconcile(db, int(sys.argv[2]))
        else:
            check(sys.argv[1:] == ["status"], "choose metadata, status, verify, stop or reconcile")
        return report(db)
    finally:
        db.close()


if __name__ == "__main__":
    try:
        print(json.dumps(main(), indent=2))
    except Exception as error:
        print(str(error) if isinstance(error, Denied) else type(error).__name__, file=sys.stderr)
        sys.exit(2)
