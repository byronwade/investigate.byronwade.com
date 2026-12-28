"""Operator commands for bounded, independently authorized Investigate research work."""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

from publication import records as r
from . import bridge, control as c, providers, roles, runtime


def parser():
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest="command", required=True)
    sub.add_parser("init").add_argument("keys", type=Path)
    sub.add_parser("scope").add_argument("provider", choices=list(providers.ADAPTERS))
    q = sub.add_parser(
        "check-plan", help="Prepare a one-generation proposal only. No network or approval."
    )
    q.add_argument("provider", choices=list(providers.ADAPTERS))
    q.add_argument(
        "--preview", action="store_true", help="Inspect limits without credentials or ledger access."
    )
    sub.add_parser(
        "plan", help="Propose an audit or replication of registered V1 evidence."
    ).add_argument("configuration", type=Path)
    for name in ("status", "usage", "emergency", "investigations"):
        sub.add_parser(name)
    for name in ("inspect", "start"):
        sub.add_parser(name).add_argument("subject")
    for name in ("challenge", "sign"):
        q = sub.add_parser(name)
        q.add_argument("subject")
        q.add_argument("action", choices=list(c.SIGNERS))
        q.add_argument("--detail", type=Path, help="Independent settlement record")
        if name == "sign":
            q.add_argument("signature", type=Path)
    for name in ("pause", "resume", "stop", "report", "refer", "work", "export"):
        q = sub.add_parser(name)
        q.add_argument("job", type=int)
        if name == "work":
            q.add_argument("--live", action="store_true", help="Permit signed provider-backed stages only")
            q.add_argument("--once", action="store_true")
        elif name == "export":
            q.add_argument("file", type=Path)
    q = sub.add_parser("serve")
    q.add_argument("--port", type=int, default=8765)
    q.add_argument("--operate", action="store_true", help="Allow local operator actions")
    q.add_argument("--live", action="store_true", help="Permit explicit work on signed live plans")
    return p


def file(path, limit=32768):
    r.require(path.is_file() and not path.is_symlink() and path.stat().st_size <= limit, "invalid input")
    return path.read_bytes()


def export(db, job_id, path):
    path = path.absolute()
    r.require(path.resolve() == path and path.is_relative_to(c.STATE), "export under private custody only")
    subject = c.job(db, job_id)["fingerprint"]
    proof = [
        dict(
            action=d["action"],
            at=d["at"],
            actor=d["actor"],
            challenge=d["message"].decode(),
            signature=d["signature"].decode(),
        )
        for d in db.execute("SELECT * FROM decisions WHERE subject=? ORDER BY id", (subject,))
    ]
    packet = {
        "plan": c.get(db, subject),
        "approvals": proof,
        "report": runtime.report(db, job_id),
        "usage": [row for row in runtime.usage(db)["entries"] if row["job"] == job_id],
    }
    with path.open("xb") as f:
        f.write(r.encode({"sha256": r.digest(packet), "record": packet}).encode())
    return {"sha256": r.digest(packet), "private": True}


def connectivity(provider):
    model, cap = (
        (providers.OPENAI, 10_000_000) if provider == "openai" else (providers.CLAUDE, 210_000_000)
    )
    rate = providers.price(model, 64)
    budget = dict(
        cycle=160 * providers.USD,
        day=providers.USD,
        investigation=cap,
        request=cap,
        role=providers.USD,
        requests=1,
    )
    c.validate_budget(budget, rate)
    return dict(
        approved=False,
        network=False,
        prompt=roles.prompt("connectivity", None, {})[0],
        rate=rate,
        model=model,
        cap_nano=cap,
        budget=budget,
        expires_after_seconds=3600,
        free_counts=int(provider == "openai"),
        generations=1,
        retries=0,
    )


def execute(db, args):
    cmd = args.command
    if cmd == "init":
        c.enroll(db, r.parse(file(args.keys)))
        return {"enrolled": True, "execution": False}
    if cmd == "plan":
        cfg = r.parse(file(args.configuration))
        r.require(
            set(cfg) == {"mode", "round_id", "run", "model", "pin", "budget", "expires", "reason"},
            "unknown plan fields",
        )
        r.require(
            cfg["mode"] in ("audit", "replicate"),
            "custom plans require audit or replicate. Use check-plan for connectivity",
        )
        return {"subject": c.plan(db, **cfg)}
    if cmd == "check-plan":
        provider = args.provider
        view = connectivity(provider)
        if args.preview:
            return view
        subject = c.plan(
            db,
            "smoke",
            "CONNECTIVITY",
            "check-" + provider + "-" + str(c.now()),
            view["model"],
            providers.identity(provider),
            view["budget"],
            c.now() + view["expires_after_seconds"],
            "One READY response and receipt check only",
        )
        return dict(subject=subject, **view)
    if cmd == "inspect":
        return c.get(db, args.subject)
    if cmd in ("challenge", "sign"):
        detail = r.parse(file(args.detail)) if args.detail else None
        if cmd == "sign":
            return c.sign(db, args.subject, args.action, file(args.signature, 4096), detail)
        msg = c.challenge(db, args.subject, args.action, detail)
        path = c.STATE / f"{args.action}-{r.sha(msg)}.json"
        if not path.exists():
            with path.open("xb") as f:
                f.write(msg)
        r.require(file(path, 4_000_000) == msg, "challenge changed")
        return {"file": path.name, "sha256": r.sha(msg), "namespace": c.NAMESPACE}
    if cmd in ("status", "usage"):
        return getattr(runtime, cmd)(db)
    if cmd == "start":
        return {"job": c.start(db, args.subject)}
    if cmd in ("pause", "resume", "stop", "emergency"):
        c.controls(db, getattr(args, "job", None), cmd)
        return {"action": cmd}
    if cmd == "report":
        return runtime.report(db, args.job)
    if cmd == "work":
        return runtime.run(db, args.job, live=args.live, single=args.once)
    if cmd == "export":
        return export(db, args.job, args.file)
    if cmd == "refer":
        r.require(args.job in [x["job"] for x in bridge.pending(db)], "no pending handoff")
        return bridge.handoff(db, args.job)
    raise r.Invalid("unsupported command")


def main():
    args = parser().parse_args()
    if os.name != "nt":
        os.umask(0o077)
    if args.command == "scope":
        result = {"pin": providers.identity(args.provider), "network": False}
    elif args.command == "check-plan" and args.preview:
        result = execute(None, args)
    elif args.command == "investigations":
        result = roles.registered()
    elif args.command == "serve":
        from .server import serve

        serve(args.port, args.operate, args.live)
        return 0
    else:
        db = c.connect(
            create=args.command == "init",
            inspect_only=args.command in ("status", "usage", "inspect", "report", "export"),
        )
        try:
            result = execute(db, args)
        finally:
            db.close()
    print(json.dumps(result, ensure_ascii=True, indent=2, allow_nan=False))
    if args.command == "work" and result["state"] not in ("complete", "queued"):
        return 1
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as exc:
        print(str(exc) if isinstance(exc, r.Invalid) else type(exc).__name__, file=sys.stderr)
        sys.exit(2)
