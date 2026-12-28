"""Private Investigate publication console. No engine execution or API client."""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

from . import authority, delivery, events, store
from .records import ROOT, Invalid, encode, git, parse, require


def parser():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--state", type=Path, default=ROOT / "research/.state/publication")
    sub = p.add_subparsers(dest="action", required=True)
    sub.add_parser("trust").add_argument("public_keys", type=Path)
    sub.add_parser("bind").add_argument("ledger", type=Path)
    sub.add_parser("sync").add_argument("--ledger", type=Path)
    sub.add_parser("status")
    sub.add_parser("history").add_argument("study", nargs="?")
    for name in ("stage", "revise"):
        cmd = sub.add_parser(name)
        cmd.add_argument("round")
        cmd.add_argument("--source", help="Full source index Git commit, default HEAD")
        if name == "revise":
            cmd.add_argument("--notice", choices=("correction", "updated-evidence"), required=True)
    for name in ("submit", "inspect", "review", "approve", "reject", "withdraw"):
        cmd = sub.add_parser(name)
        cmd.add_argument("study")
        if name in authority.ROLE:
            cmd.add_argument("signature", type=Path)
    cmd = sub.add_parser("challenge")
    cmd.add_argument("decision", choices=list(authority.ROLE))
    cmd.add_argument(
        "subject",
        help="Investigation ID, or deployment UUID for reconcile, or latest for promote",
    )
    for name in ("promote", "reconcile"):
        cmd = sub.add_parser(name)
        if name == "reconcile":
            cmd.add_argument("deployment")
        cmd.add_argument("signature", type=Path)
    for name in ("retry", "drain", "verify-source"):
        sub.add_parser(name)
    return p


def signature(path):
    require(path.is_file() and path.stat().st_size <= 4096, "invalid signature file")
    return path.read_bytes()


def challenge(db, action, subject):
    if action == "promote":
        require(subject == "latest", "promote only the current release")
        revision = store.current_release(db)
        msg = authority.release_action(action, revision, delivery.clean_head())
    elif action == "reconcile":
        job = store.pending(db)
        msg = delivery.reconciliation(db, job, subject)
    else:
        row = store.subject(db, subject, action)
        store.precondition(row, action)
        store.checked(db, row)
        msg = authority.decision(row, action)
    return msg


def execute(db, args):
    act = args.action
    if act == "bind":
        return {"captured": events.bind(args.ledger)}
    if act == "challenge":
        msg = challenge(db, args.decision, args.subject)
        path = args.state / (args.decision + "-" + authority.sha(msg) + ".json")
        if not path.exists():
            with path.open("xb") as f:
                f.write(msg)
        require(path.read_bytes() == msg, "challenge mismatch")
        return {"file": path.name, "sign": parse(msg)}
    if act in ("history", "status"):
        state = store.dashboard(db, getattr(args, "study", None))
        if act == "status":
            return {k: state[k] for k in ("summaries", "deliveries", "receipts")}
        return state
    if act == "inspect":
        row = store.latest(db, args.study)
        require(row, "unknown study")
        return {"edition": dict(row), "report": store.checked(db, row)}
    if act == "verify-source":
        data = parse(delivery.CATALOG.read_bytes())
        require(
            encode(store.approved_catalog(db, store.current_release(db))) == encode(data),
            "catalog differs from register",
        )
        return {"revision": data["revision"], "verified": True}
    with store.transaction(db):
        if act == "trust":
            keys = authority.trusted_keys(args.public_keys)
            db.execute("INSERT INTO authority VALUES(1,?)", (encode(keys),))
            return {"provisioned": sorted(keys)}
        if act == "sync":
            events.ingest(db, git("rev-parse", "HEAD").decode().strip(), args.ledger)
            return {"events": db.execute("SELECT count(*) FROM journal").fetchone()[0]}
        if act in ("stage", "revise"):
            source = args.source or git("rev-parse", "HEAD").decode().strip()
            return dict(store.stage(db, source, args.round, getattr(args, "notice", "initial")))
        if act in ("submit", "review", "reject", "approve", "withdraw"):
            sig = signature(args.signature) if act != "submit" else None
            revision = store.decide(db, args.study, act, sig)
            if not revision:
                return dict(store.latest(db, args.study))
        elif act == "promote":
            delivery.promote(db, signature(args.signature))
        elif act == "reconcile":
            delivery.reconcile(db, args.deployment, signature(args.signature))
    return {"delivery": delivery.drain(db, delivery.Website(), retry=act == "retry")}


def main():
    args = parser().parse_args()
    if os.name != "nt":
        os.umask(0o077)
    db = store.connect(args.state)
    try:
        print(json.dumps(execute(db, args), indent=2, ensure_ascii=True))
    finally:
        db.close()


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        reason = str(error) if isinstance(error, Invalid) else type(error).__name__
        print(f"Investigate publication failed ({reason}). Inspect status and history.", file=sys.stderr)
        sys.exit(2)
