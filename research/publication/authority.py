"""Operator decisions are signed outside the engine. This module holds no secret."""
from __future__ import annotations

import base64
import binascii
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

from .records import Invalid, encode, parse, require, sha

NAMESPACE = "investigate-publication-v1"
WEBSITE = "https://investigate.byronwade.com"
ROLE = {
    "review": "scientist",
    "approve": "publisher",
    "withdraw": "publisher",
    "reject": "publisher",
    "promote": "release",
    "reconcile": "release",
}


def trusted_keys(path: Path):
    require(
        path.is_absolute()
        and path.is_file()
        and not path.is_symlink()
        and path.stat().st_size < 4096,
        "invalid operator trust file",
    )
    keys = parse(path.read_bytes())
    require(
        set(keys) in ({"scientist", "publisher"}, {"scientist", "publisher", "release"}),
        "independent scientific and publication keys are required",
    )
    return validate_keys(keys)


def validate_keys(keys):
    identities = set()
    for value in keys.values():
        require(
            isinstance(value, str) and re.fullmatch(r"ssh-ed25519 [A-Za-z0-9+/]{68}", value),
            "only bare Ed25519 public keys are supported",
        )
        try:
            key = base64.b64decode(value.split()[1], validate=True)
        except binascii.Error as exc:
            raise Invalid("malformed public key") from exc
        require(len(key) == 51 and key.startswith(b"\0\0\0\x0bssh-ed25519\0\0\0 "), "bad key")
        identities.add(key)
    require(len(identities) == len(keys), "reviewer and publisher must be distinct")
    return keys


def utility():
    exe = (
        Path(os.environ["SystemRoot"]) / "System32/OpenSSH/ssh-keygen.exe"
        if os.name == "nt"
        else Path(shutil.which("ssh-keygen", path="/usr/bin:/bin") or "")
    )
    require(exe.is_absolute() and exe.is_file(), "system OpenSSH ssh-keygen is required")
    return exe


def verify(db, action, message: bytes, signature: bytes):
    role = ROLE[action]
    record = db.execute("SELECT keys FROM authority WHERE id=1").fetchone()
    require(record and role in parse(record[0]), "no trusted key for this role")
    return verify_signature(role, parse(record[0])[role], NAMESPACE, message, signature)


def verify_signature(role, key, namespace, message, signature):
    """Check a pinned public key without passing provider credentials to OpenSSH."""
    names = ("SystemRoot", "WINDIR", "TEMP", "TMP", "LANG", "PROGRAMDATA", "SYSTEMDRIVE")
    safe = {k: os.environ[k] for k in names if k in os.environ}
    require(
        0 < len(signature) <= 4096 and signature.startswith(b"-----BEGIN SSH SIGNATURE-----"),
        "detached signature required",
    )
    with tempfile.TemporaryDirectory(prefix="investigate-verify-") as directory:
        signers = Path(directory, "allowed")
        sig = Path(directory, "signature")
        signers.write_bytes(f"{role} {key}\n".encode())
        sig.write_bytes(signature)
        result = subprocess.run(
            [utility(), "-Y", "verify", "-f", signers, "-I", role, "-n", namespace, "-s", sig],
            input=message,
            capture_output=True,
            env=safe,
            timeout=10,
        )
    require(result.returncode == 0, "signature rejected")
    return sha(key.encode())


def decision(row, action):
    return (
        encode(
            {
                "purpose": NAMESPACE,
                "action": action,
                "role": ROLE[action],
                "study": row["study"],
                "version": row["version"],
                "source": row["source"],
                "round": row["round"],
                "report": row["digest"],
                "previous": row["previous"],
                "notice": row["notice"],
            }
        )
        + "\n"
    ).encode()


def release_action(action, revision, code, deployment=None, attempt=None):
    require(action in ("promote", "reconcile"), "unknown release action")
    return (
        encode(
            {
                "purpose": NAMESPACE,
                "action": action,
                "revision": revision,
                "website": WEBSITE,
                "code": code,
                "deployment": deployment,
                "dispatch": attempt,
            }
        )
        + "\n"
    ).encode()
