"""Local Investigate research controls. No API transport or credential reader."""
import argparse
import json
import signal
import sys
import threading
from pathlib import Path

import knowledge
import ledger
import science
import worker
from science import HERE, encode, require


def parser():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--state", type=Path, default=HERE / ".state")
    commands = cli.add_subparsers(dest="command", required=True)
    for action in ("literature", "status", "usage", "emergency", "history", "priorities", "knowledge"):
        commands.add_parser(action)
    budget = commands.add_parser("budget")
    budget.add_argument("--approve-local", type=Path)
    start = commands.add_parser("start")
    start.add_argument("condition", choices=(*worker.CONDITIONS, "next"))
    start.add_argument("--priority", type=int, default=0)
    start.add_argument("--due", type=int, default=0, help="Unix UTC seconds")
    service = commands.add_parser("worker")
    mode = service.add_mutually_exclusive_group()
    mode.add_argument("--once", action="store_true")
    mode.add_argument("--listen", action="store_true")
    for action in ("pause", "resume", "stop", "report", "export"):
        cmd = commands.add_parser(action)
        cmd.add_argument("job", type=int)
        if action == "export":
            cmd.add_argument("path", type=Path)
    review = commands.add_parser("review")
    review.add_argument("job", type=int)
    review.add_argument("path", type=Path)
    replay = commands.add_parser("reproduce")
    replay.add_argument("path", type=Path)
    return cli


def run_worker(db, args):
    stop = threading.Event()
    for sig in (signal.SIGINT, signal.SIGTERM):
        signal.signal(sig, lambda *_: stop.set())
    steps = 0
    while not stop.is_set():
        progressed = worker.once(db)
        steps += int(progressed)
        if args.once or (not progressed and not args.listen):
            break
        if not progressed:
            stop.wait(2)
    return {"steps": steps}


def read(path):
    with path.open("rb") as source:
        data = source.read(4000001)
    require(len(data) <= 4000000, "input too large")
    return json.loads(data)


def execute(db, args):
    action = args.command
    if action == "knowledge":
        return knowledge.explore(db)
    if action == "review":
        return knowledge.record_review(db, args.job, read(args.path))
    if action == "budget":
        if args.approve_local:
            ledger.approve(db, read(args.approve_local))
        return ledger.policy(db)
    if action == "emergency":
        ledger.emergency(db)
        return ledger.policy(db)
    if action == "literature":
        return worker.store_source(db)
    if action == "start":
        condition = args.condition
        if condition == "next":
            pending = worker.priorities(db)["untried"]
            require(pending, "all preregistered conditions already scheduled")
            condition = pending[0]
        return {"job": worker.enqueue(db, condition, args.priority, args.due)}
    if action == "worker":
        return run_worker(db, args)
    if action == "usage":
        return {
            "unit": "local test units",
            "provider_requests": 0,
            "entries": [
                dict(r)
                for r in db.execute(
                    """SELECT job,role,at,model,reserved,actual,
                       input_tokens,output_tokens FROM charges ORDER BY rowid"""
                )
            ],
        }
    if action in ("pause", "resume", "stop"):
        worker.control(db, args.job, action)
        return {"job": args.job, "action": action}
    if action == "history":
        return [
            dict(r, detail=json.loads(r["detail"]))
            for r in db.execute("SELECT job,at,kind,detail FROM events ORDER BY id")
        ]
    if action == "priorities":
        return worker.priorities(db)
    if action == "status":
        return {
            "policy": ledger.policy(db),
            "jobs": [
                dict(r)
                for r in db.execute(
                    """SELECT id,json_extract(plan,'$.condition') AS condition,priority,due,state,step,
                       attempt,expires FROM jobs ORDER BY priority DESC,id"""
                )
            ],
        }
    if action == "export":
        manifest = worker.manifest(db, args.job)
        payload = encode(manifest).encode()
        checksum = science.digest(payload)
        with args.path.open("xb") as output:
            output.write(encode({"manifest": manifest, "sha256": checksum}).encode())
        return {"sha256": checksum}
    if action == "reproduce":
        data = read(args.path)
        require(
            science.digest(encode(data["manifest"]).encode()) == data["sha256"],
            "manifest checksum mismatch",
        )
        job = worker.reproduce(db, data["manifest"])
        while worker.once(db, job):
            pass
        state = db.execute("SELECT state FROM jobs WHERE id=?", (job,)).fetchone()[0]
        return {"job": job, "state": state}
    if action == "report":
        row = db.execute("SELECT * FROM jobs WHERE id=?", (args.job,)).fetchone()
        require(row, "unknown job")
        events = worker.history(db, args.job)
        results = worker.checkpoints(db, args.job)
        classification = knowledge.classification(db, args.job)
        return {
            "job": args.job,
            "state": row["state"],
            "plan": json.loads(row["plan"]),
            "checkpoints": results,
            "events": events,
            "classification": classification,
        }
    raise science.Invalid("unknown command")


def main():
    args = parser().parse_args()
    args.state.mkdir(parents=True, exist_ok=True, mode=0o750 if sys.platform == "win32" else 0o700)
    db = ledger.connect(args.state / "research.sqlite")
    try:
        result = execute(db, args)
        print(json.dumps(result, indent=2))
        if args.command == "reproduce" and result["state"] != "complete":
            return 1
        return 0
    finally:
        db.close()


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as exc:
        print(str(exc) if isinstance(exc, science.Invalid) else type(exc).__name__, file=sys.stderr)
        sys.exit(2)
