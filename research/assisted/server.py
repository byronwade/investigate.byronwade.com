"""A private, same-origin operator interface. Never run on a public server."""
from __future__ import annotations

import hashlib
import hmac
import secrets
import sys
import threading
import time
from contextlib import closing
from getpass import getpass
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import ledger
from publication import records as r
from . import HERE, ROOT, control as c, roles, runtime

BASE = "/research/operator"
ASSETS = ROOT / "target/operator"
UI = {
    BASE: ("index.html", "text/html; charset=utf-8"),
    BASE + "/app.js": ("app.js", "text/javascript; charset=utf-8"),
    BASE + "/app.css": ("app.css", "text/css; charset=utf-8"),
}
LOOPBACK = "127.0.0.1"
LIMIT = 16384


def study(round_id):
    entries = {e["id"]: e for e in roles.registered()}
    r.require(round_id in entries, "unregistered investigation")
    entry = entries[round_id]
    if entry["status"] == "awaiting-independent-review":
        return {
            "protocol": {
                "control-verification.md": (HERE / "experiments/control-verification.md").read_text(
                    encoding="utf-8"
                ),
                "protocol.json": (HERE / "protocol.json").read_text(encoding="utf-8"),
            },
            "restriction": (
                "Proposed registration awaiting independent review. No execution or provider spend "
                "is authorized."
            ),
        }
    return {"archive": roles.source(round_id, c.code())}


def inspect(db, subject):
    plan_body = c.get(db, subject)
    approvals = [
        dict(x)
        for x in db.execute(
            "SELECT epoch,at,actor,action FROM decisions WHERE subject=? ORDER BY id",
            (subject,),
        )
    ]
    row = db.execute("SELECT id FROM jobs WHERE fingerprint=?", (subject,)).fetchone()
    value = dict(plan=plan_body, approvals=approvals)
    if row:
        report_data = runtime.report(db, row["id"])
        ev = [
            dict(at=x["at"], kind=x["kind"], cause=x["detail"].get("cause"))
            for x in report_data["events"][-100:]
        ]
        items = []
        for item in report_data["checkpoints"]:
            safe = {
                k: v
                for k, v in item["evidence"].items()
                if k not in ("raw", "trace_audit", "environment")
            }
            items.append(dict(role=item["role"], evidence=safe, elapsed_ns=item["elapsed_ns"]))
        value["record"] = dict(events=ev, checkpoints=items, digest=report_data["evidence_sha256"])
    return value


class Console:
    """One ephemeral credential, one active session, no background queue consumer."""

    def __init__(self, state, password, operate=False, live=False):
        r.require(
            24 <= len(password) <= 128
            and password.isascii()
            and password.isprintable()
            and not password.lower().startswith(("sk-", "bearer ")),
            "choose a fresh local passphrase",
        )
        r.require(not live or operate, "live access requires operator mode")
        self.state, self.operate, self.live = state, operate, live
        self.salt = secrets.token_bytes(16)
        self.secret = hashlib.scrypt(password.encode(), salt=self.salt, n=16384, r=8, p=1)
        self.lock = threading.Lock()
        self.failures = []
        self.session = None
        self.expiry = 0
        self.workers = {}

    def login(self, text):
        with self.lock:
            now = time.monotonic()
            self.failures = [x for x in self.failures if now - x < 300]
            if len(self.failures) >= 6 or not isinstance(text, str) or len(text) > 128:
                return None
            given = hashlib.scrypt(text.encode(), salt=self.salt, n=16384, r=8, p=1)
            if not hmac.compare_digest(self.secret, given):
                self.failures.append(now)
                return None
            self.session = secrets.token_urlsafe(32)
            self.expiry = now + 1800
            return self.session

    def authorized(self, header):
        with self.lock:
            return (
                self.session
                and time.monotonic() < self.expiry
                and header.isascii()
                and hmac.compare_digest("Bearer " + self.session, header)
            )

    def work(self, job, live):
        try:
            with closing(c.connect(self.state)) as db:
                try:
                    runtime.run(db, job, live=live)
                except Exception as exc:
                    with ledger.atomic(db):
                        ledger.event(
                            db,
                            job,
                            "worker interrupted",
                            {"cause": str(exc) if isinstance(exc, r.Invalid) else type(exc).__name__},
                        )
        finally:
            with self.lock:
                self.workers.pop(job, None)

    def start(self, db, subject, action, job):
        r.require(self.live, "provider dispatch disabled on this console")
        with self.lock:
            r.require(not self.workers, "a bounded invocation is still exiting")
            if action == "start":
                job = c.start(db, subject)
            elif action == "resume":
                c.controls(db, job, action)
            else:
                row = c.job(db, job)
                r.require(
                    row["state"] == "queued"
                    or (row["state"] == "running" and row["expires"] <= c.now()),
                    "no interrupted job to recover",
                )
            thread = threading.Thread(target=self.work, args=(job, True), daemon=False)
            self.workers[job] = thread
            thread.start()
        return {"job": job}

    def command(self, db, request):
        op = request.get("op")
        subject = request.get("subject")
        if op == "logout":
            with self.lock:
                self.session = None
            return {}
        if op == "status":
            with self.lock:
                active = sorted(self.workers)
            return dict(
                runtime.status(db),
                operate=self.operate,
                live=self.live,
                active=active,
                now=c.now(),
            )
        if op == "study":
            return study(request.get("round"))
        if op == "inspect":
            return inspect(db, subject)
        if op == "challenge":
            message = c.challenge(db, subject, request["action"], request.get("detail"))
            return {"message": message.decode(), "sha256": r.sha(message), "namespace": c.NAMESPACE}

        r.require(self.operate, "read-only session")
        if op == "sign":
            return c.sign(
                db,
                subject,
                request["action"],
                request["signature"].encode("ascii"),
                request.get("detail"),
            )
        if op == "emergency":
            c.controls(db, None, op)
            return {"epoch": c.epoch(db)}
        r.require(op in ("start", "pause", "resume", "stop", "recover"), "operation denied")
        job = request.get("job")
        if op != "start":
            r.require(
                type(job) is int and c.job(db, job)["fingerprint"] == subject, "mismatched target"
            )
        if op in ("pause", "stop"):
            c.controls(db, job, op)
            return {"job": job}
        return self.start(db, subject, op, job)


class LocalHTTP(ThreadingHTTPServer):
    allow_reuse_address = False
    request_queue_size = 8

    def __init__(self, port, console, assets=ASSETS):
        r.require(
            type(port) is int and (port == 0 or 1024 <= port < 65536), "invalid operator port"
        )
        self.console = console
        self.pages = {}
        for path, (name, mime) in UI.items():
            file = assets / name
            r.require(
                file.resolve() == file and file.is_file() and file.stat().st_size <= 2_000_000,
                "build the operator assets first",
            )
            self.pages[path] = (file.read_bytes(), mime)
        super().__init__((LOOPBACK, port), Handler)
        self.host = f"{LOOPBACK}:{self.server_port}"
        self.origin = "http://" + self.host

    def get_request(self):
        client, address = super().get_request()
        client.settimeout(6)
        return client, address

    def handle_error(self, request, client_address):
        pass


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, code, data, mime="application/json; charset=utf-8"):
        body = data if isinstance(data, bytes) else r.encode(data).encode()
        self.send_response_only(code)
        self.send_header("Content-Type", mime)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'none'; frame-ancestors 'none'; script-src 'self'; "
            "style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'",
        )
        self.end_headers()
        self.wfile.write(body)

    def allowed(self):
        return (
            self.client_address[0] == LOOPBACK
            and self.headers.get_all("Host") == [self.server.host]
        )

    def do_GET(self):
        if self.allowed() and self.path in self.server.pages:
            return self.reply(200, *self.server.pages[self.path])
        self.reply(404, {})

    def do_POST(self):
        lengths = self.headers.get_all("Content-Length", [])
        if (
            "Transfer-Encoding" in self.headers
            or len(lengths) != 1
            or not lengths[0].isascii()
            or not lengths[0].isdigit()
            or len(lengths[0]) > 5
        ):
            return self.reply(400, {})
        size = int(lengths[0])
        if not 0 < size <= LIMIT:
            return self.reply(413, {})
        body = self.rfile.read(size)
        if (
            not self.allowed()
            or self.path != BASE + "/command"
            or self.headers.get_all("Origin") != [self.server.origin]
            or self.headers.get_all("Content-Type") != ["application/json"]
            or self.headers.get("Sec-Fetch-Site", "same-origin") != "same-origin"
            or len(body) != size
            or len(self.headers.get_all("Authorization", [])) > 1
        ):
            return self.reply(403, {})
        console = self.server.console
        try:
            packet = r.parse(body)
            if type(packet) is not dict:
                return self.reply(400, {})
            if packet.get("op") == "login":
                token = console.login(packet.get("passphrase"))
                return self.reply(200, {"token": token}) if token else self.reply(401, {})
            if not console.authorized(self.headers.get("Authorization", "")):
                return self.reply(401, {})
            with closing(c.connect(console.state, inspect_only=not console.operate)) as db:
                result = console.command(db, packet)
            self.reply(200, result)
        except r.Invalid as exc:
            self.reply(409, {"error": str(exc)})
        except Exception:
            self.reply(400, {"error": "Invalid command or unavailable record"})


def serve(port, operate, live):
    if operate:
        with closing(c.connect(inspect_only=True)) as db:
            c.trust(db)
    r.require(sys.stdin.isatty(), "start the local operator from a private terminal")
    console = Console(
        c.STATE,
        getpass("New temporary console passphrase (24-128 ASCII characters): "),
        operate,
        live,
    )
    with LocalHTTP(port, console) as server:
        print(server.origin + BASE, flush=True)
        print(
            "Operator" if operate else "Read only",
            "· provider dispatch",
            "enabled" if live else "disabled",
        )
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print("Listener closed. Use the emergency command to revoke any running job.")
