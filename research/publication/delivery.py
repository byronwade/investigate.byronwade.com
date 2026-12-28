"""Finite, resumable delivery to the Investigate TanStack Start site."""
from __future__ import annotations

import http.client
import json
import os
import re
import shutil
import socket
import subprocess
import tempfile
import time
from contextlib import contextmanager
from pathlib import Path
from urllib.parse import urlsplit

from . import authority, store
from .records import ROOT, Invalid, encode, git, parse, require, sha, utc

CATALOG = ROOT / "src/lib/shared/research/catalog.json"
PRODUCTION = authority.WEBSITE
MAX_TRIES = 3
VERSION = r"[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}"


@contextmanager
def exclusive(path):
    """An OS lock releases after a crash. No lease can expire mid-deploy."""
    path.parent.mkdir(parents=True, exist_ok=True)
    require(
        not path.is_symlink()
        and (not path.exists() or (path.is_file() and path.stat().st_nlink == 1)),
        "unsafe delivery lock",
    )
    with path.open("a+b") as handle:
        if not handle.tell():
            handle.write(b"0")
            handle.flush()
        handle.seek(0)
        try:
            if os.name == "nt":
                import msvcrt

                msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl

                fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except (BlockingIOError, PermissionError) as error:
            raise Invalid("publication is already running") from error
        yield


def register_lock(db):
    """Serialize all consumers, even if two worktrees use the same --state."""
    main = next(row for row in db.execute("PRAGMA database_list") if row["name"] == "main")
    path = Path(main["file"])
    require(
        path.is_absolute() and path.name == "publication.sqlite",
        "private register required",
    )
    return exclusive(path.with_suffix(".delivery.lock"))


def _is_bootstrap_catalog(current):
    editions = current.get("editions") if isinstance(current, dict) else None
    return (
        isinstance(current, dict)
        and current.get("schema") == 1
        and isinstance(editions, list)
        and bool(editions)
        and all(
            isinstance(e, dict)
            and isinstance(e.get("report"), dict)
            and e["report"].get("status") == "proposed"
            for e in editions
        )
    )


def materialize(path, catalog, prior):
    """Replace exactly one generated public file with Biome-compliant sorted JSON."""
    require(path.name == "catalog.json" and not path.is_symlink(), "invalid catalog destination")
    require(
        path.resolve() == path.absolute()
        and (not path.exists() or (path.is_file() and path.stat().st_nlink == 1)),
        "redirected catalog path",
    )
    path.parent.mkdir(parents=True, exist_ok=True)
    data = (json.dumps(catalog, sort_keys=True, indent=2, allow_nan=False) + "\n").encode("utf-8")
    if path.exists():
        current = parse(path.read_bytes())
        if encode(current) == encode(catalog):
            return
        require(
            (prior and encode(current) == prior)
            or (prior is None and _is_bootstrap_catalog(current)),
            "unexpected catalog, reconcile before writing",
        )
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as temp:
        tmp = Path(temp.name)
        temp.write(data)
        temp.flush()
        os.fsync(temp.fileno())
    try:
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def request(base, path, status=200):
    target = urlsplit(base)
    if base == PRODUCTION:
        conn = http.client.HTTPSConnection("investigate.byronwade.com", timeout=15)
    else:
        require(re.fullmatch(r"http://127\.0\.0\.1:\d{1,5}", base), "untrusted verification origin")
        conn = http.client.HTTPConnection("127.0.0.1", target.port, timeout=15)
    try:
        conn.request("GET", path, headers={"Cache-Control": "no-cache", "Accept-Encoding": "identity"})
        r = conn.getresponse()
        require(r.status == status, "site returned an unexpected status")
        data = r.read(4_000_001)
        require(len(data) <= 4_000_000, "verification response too large")
        return data
    finally:
        conn.close()


def verify_site(base, catalog, get=request):
    """Compare served bytes and page bindings with the locally sealed edition."""
    require(
        encode(parse(get(base, "/research/catalog.json"))) == encode(catalog),
        "remote catalog mismatch",
    )
    marker = f'data-research-revision="{catalog["revision"]}"'.encode()
    for suffix in ("", "/findings", "/experiments", "/timeline", "/roadmap"):
        require(marker in get(base, "/research" + suffix), "missing research index revision")
    latest = {}
    for edition in catalog["editions"]:
        report = edition["report"]
        root = "/research/" + report["id"]
        latest[root] = edition
        version = root + "/v/" + str(edition["version"])
        tag = f'data-report-sha256="{edition["sha256"]}"'.encode()
        require(tag in get(base, version), "missing versioned report")
        if report["status"] == "completed":
            raw = get(base, version + "/manifest.json")
            require(
                parse(raw) == report and sha(raw) == edition["sha256"],
                "public experiment differs from local record",
            )
        else:
            get(base, version + "/manifest.json", 404)
        for withdrawn in edition.get("removed", []):
            old = root + "/v/" + str(withdrawn["version"])
            get(base, old + "/manifest.json", 404)
            get(base, old, 404)
    for root, edition in latest.items():
        tag = f'data-report-sha256="{edition["sha256"]}"'.encode()
        require(tag in get(base, root), "stable URL points at a different edition")


def environment(production=False):
    safe = [
        "SystemRoot",
        "PATH",
        "PATHEXT",
        "COMSPEC",
        "HOME",
        "USERPROFILE",
        "APPDATA",
        "LOCALAPPDATA",
        "TEMP",
        "TMP",
        "TMPDIR",
        "LANG",
        "CI",
        "NUMBER_OF_PROCESSORS",
    ]
    if production:
        safe.extend(["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"])
    return {
        **{k: os.environ[k] for k in safe if k in os.environ},
        "DO_NOT_TRACK": "1",
        "WRANGLER_SEND_METRICS": "false",
        "NO_COLOR": "1",
        "npm_config_offline": "true",
        "npm_config_update_notifier": "false",
    }


def clean_head(*, allow_catalog=False):
    status = git("status", "--porcelain", "--untracked-files=normal").decode("utf-8", "replace")
    dirty = [line for line in status.splitlines() if line.strip()]
    if allow_catalog:
        catalog_rel = CATALOG.relative_to(ROOT).as_posix()
        dirty = [
            line
            for line in dirty
            if not (len(line) >= 4 and line[:2] == " M" and line[3:] == catalog_rel)
        ]
    require(not dirty, "promotion requires a clean, committed checkout")
    return git("rev-parse", "HEAD").decode().strip()


def preflight(root=ROOT):
    """The deployment never needs ignored assets, links or local dotenv secrets."""
    require(root.resolve() == root.absolute(), "unsafe website root")
    for name in (
        ".env",
        ".env.local",
        ".env.production",
        ".env.production.local",
        ".dev.vars",
        ".dev.vars.production",
    ):
        require(
            not (root / name).exists() and not (root / name).is_symlink(),
            "build in a clean checkout without local environment files",
        )
    for parts in ("public", "src/lib/shared/research"):
        folder = root / parts
        require(folder.resolve() == folder.absolute() and folder.is_dir(), "unsafe website input")
        for file in folder.rglob("*"):
            require(not file.is_symlink() and not file.is_junction(), "redirected website input")
            if file.is_dir():
                continue
            require(
                file.is_file()
                and file.stat().st_nlink == 1
                and not re.search(
                    r"(?:^\.|\.sqlite|\.db(?:-|$)|\.(?:pem|key|token|p12|pfx|log)$|"
                    r"^(?:secrets|credentials|auth|tokens)\.json$)",
                    file.name,
                    re.I,
                ),
                "private or invalid website input",
            )
    require(
        not git("ls-files", "--others", "--", "public"),
        "untracked static asset in public directory",
    )


class Website:
    """The preview is a real production build, served only over loopback."""

    path = CATALOG
    lock = ROOT / "target/publication-delivery.lock"

    def __init__(self):
        pnpm = shutil.which("pnpm")
        require(pnpm is not None, "installed pnpm required")
        self.pnpm = pnpm

    def build(self, target):
        preflight()
        env = environment()
        if target == "preview":
            env["NITRO_PRESET"] = "node-server"
        run = subprocess.run(
            [self.pnpm, "build"],
            cwd=ROOT,
            env=env,
            timeout=1200,
            capture_output=True,
        )
        require(run.returncode == 0, "website build failed")
        build_marker = ROOT / ".output/BUILD_ID"
        build_marker.parent.mkdir(parents=True, exist_ok=True)
        build_marker.write_text(
            clean_head(allow_catalog=(target == "preview"))[:16] + "\n", encoding="utf-8"
        )
        return build_marker.read_text(encoding="utf-8").strip()

    def preview(self, catalog, build_id, *, inspect=None):
        require(
            (ROOT / ".output/BUILD_ID").read_text(encoding="utf-8").strip() == build_id,
            "build changed during preview",
        )
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        base = f"http://127.0.0.1:{port}"
        env = dict(environment(), PORT=str(port), HOST="127.0.0.1", NODE_ENV="production")
        with subprocess.Popen(
            [self.pnpm, "start"],
            cwd=ROOT,
            env=env,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        ) as proc:
            try:
                for _ in range(100):
                    require(proc.poll() is None, "loopback deployment exited")
                    try:
                        with socket.create_connection(("127.0.0.1", port), timeout=1):
                            break
                    except OSError:
                        time.sleep(0.1)
                verify_site(base, catalog)
                if inspect:
                    inspect(base)
            finally:
                proc.terminate()
                try:
                    proc.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    proc.kill()
        return base

    def check_dispatch(self):
        preflight()
        require(
            os.environ.get("CLOUDFLARE_API_TOKEN") and os.environ.get("CLOUDFLARE_ACCOUNT_ID"),
            "explicit deployment credentials required",
        )

    def deploy(self):
        self.check_dispatch()
        result = subprocess.run(
            [self.pnpm, "exec", "wrangler", "deploy"],
            cwd=ROOT,
            timeout=600,
            env=environment(True),
            capture_output=True,
        )
        match = re.search(
            r"Current Version ID:\s*(" + VERSION + ")",
            result.stdout.decode("utf-8", "replace"),
        )
        require(result.returncode == 0 and match, "deployment outcome unknown")
        return match[1]

    def verify(self, catalog):
        verify_site(PRODUCTION, catalog)


def note(db, job, phase, outcome, detail="", proof=None):
    db.execute(
        "INSERT INTO attempts(job,at,phase,outcome,detail,proof) VALUES(?,?,?,?,?,?)",
        (job, utc(), phase, outcome, detail, proof),
    )


def checkpoint(db, job, phase, deployment=None):
    with store.transaction(db):
        db.execute("UPDATE queue SET phase=?,deployment=? WHERE job=?", (phase, deployment, job))
        note(db, job, phase, "checkpoint", deployment or "")


def promote(db, signature):
    revision = store.current_release(db)
    require(
        db.execute(
            "SELECT 1 FROM receipts WHERE target='preview' AND revision=?", (revision,)
        ).fetchone(),
        "a verified local build is required",
    )
    code = clean_head()
    store.approved_catalog(db, revision)
    authority.verify(db, "promote", authority.release_action("promote", revision, code), signature)
    return store.enqueue(db, revision, "production", code, signature)


def reconciliation(db, job, deployment):
    require(
        job
        and job["target"] == "production"
        and job["phase"] == "dispatching"
        and (deployment == "not-deployed" or re.fullmatch(VERSION, deployment)),
        "unknown deployment expected",
    )
    attempt = db.execute(
        """SELECT max(seq) FROM attempts WHERE job=? AND phase='dispatching'
           AND outcome='checkpoint'""",
        (job["seq"],),
    ).fetchone()[0]
    require(attempt, "missing dispatch checkpoint")
    return authority.release_action("reconcile", job["revision"], job["code"], deployment, attempt)


def reconcile(db, deployment, signature):
    with register_lock(db):
        _reconcile(db, deployment, signature)


def _reconcile(db, deployment, signature):
    job = store.pending(db)
    msg = reconciliation(db, job, deployment)
    authority.verify(db, "reconcile", msg, signature)
    phase = "build" if deployment == "not-deployed" else "verify"
    db.execute(
        "UPDATE queue SET phase=?,state='queued',attempts=0,deployment=?,error=NULL WHERE job=?",
        (phase, None if phase == "build" else deployment, job["seq"]),
    )
    note(db, job["seq"], phase, "operator receipt", deployment, signature)


def deliver_once(db, job, site):
    catalog = store.approved_catalog(db, job["revision"])
    key = job["seq"]
    if job["target"] == "production":
        msg = authority.release_action("promote", job["revision"], job["code"])
        authority.verify(db, "promote", msg, job["signature"])
        require(clean_head() == job["code"], "signed website revision changed")
        require(
            job["revision"] == store.current_release(db)
            and encode(parse(site.path.read_bytes())) == encode(catalog),
            "website is missing the signed release",
        )
        if job["phase"] == "dispatching":
            raise Invalid("interrupted production dispatch requires reconciliation")
        if job["phase"] != "verify":
            checkpoint(db, key, "build")
            site.build("production")
            require(clean_head() == job["code"], "signed website revision changed during build")
            site.check_dispatch()
            checkpoint(db, key, "dispatching")
            deployment = site.deploy()
            checkpoint(db, key, "verify", deployment)
        else:
            deployment = job["deployment"]
        site.verify(catalog)
        url = PRODUCTION
    else:
        prior = db.execute(
            """SELECT p.body FROM releases r JOIN releases p
               ON r.previous=p.revision WHERE r.revision=?""",
            (job["revision"],),
        ).fetchone()
        materialize(site.path, catalog, prior[0] if prior else None)
        checkpoint(db, key, "build")
        deployment = site.build("preview")
        checkpoint(db, key, "verify", deployment)
        url = site.preview(catalog, deployment)
    with store.transaction(db):
        store.finish(db, job, catalog, deployment, url)
        note(db, key, "done", "verified", deployment)


def drain(db, site, *, retry=False, wait=time.sleep):
    """Bounded attempts. Preserve ambiguous external dispatches for signed reconciliation."""
    with register_lock(db), exclusive(site.lock):
        job = store.pending(db)
        if not job:
            return "idle"
        key = job["seq"]
        if retry:
            require(job["phase"] != "dispatching", "deployment receipt required")
            with store.transaction(db):
                db.execute(
                    "UPDATE queue SET attempts=0,state='queued',error=NULL WHERE job=?", (key,)
                )
                note(db, key, job["phase"], "operator retry")
        while True:
            job = store.pending(db)
            if job["attempts"] >= MAX_TRIES or job["phase"] == "dispatching":
                error = (
                    "reconcile deployment"
                    if job["phase"] == "dispatching"
                    else "retry limit reached"
                )
                db.execute(
                    "UPDATE queue SET state='blocked',error=coalesce(error,?) WHERE job=?",
                    (error, key),
                )
                raise Invalid("publication blocked, inspect status and history")
            with store.transaction(db):
                db.execute(
                    "UPDATE queue SET attempts=attempts+1,state='running' WHERE job=?", (key,)
                )
                note(db, key, job["phase"], "started")
            try:
                deliver_once(db, job, site)
                return "verified"
            except Exception as exc:
                error = str(exc) if isinstance(exc, Invalid) else type(exc).__name__
                with store.transaction(db):
                    phase = store.pending(db)["phase"]
                    db.execute("UPDATE queue SET state='failed',error=? WHERE job=?", (error, key))
                    note(db, key, phase, "failed", error)
                if job["attempts"] + 1 < MAX_TRIES and phase != "dispatching":
                    wait(2 ** job["attempts"])
