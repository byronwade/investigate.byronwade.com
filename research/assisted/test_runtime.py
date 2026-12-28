"""Offline assisted runtime tests using disposable Ed25519 signers and mocked providers."""
from __future__ import annotations

import copy
import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from publication import authority, records as r
from . import control as c, providers, roles, runtime

REV = "a" * 40


class TestRuntime(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.keydir = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.keydir.cleanup)
        cls.keys = {}
        for role in set(c.SIGNERS.values()):
            key = Path(cls.keydir.name, role)
            subprocess.run(
                [authority.utility(), "-q", "-t", "ed25519", "-N", "", "-f", key],
                check=True,
                capture_output=True,
                timeout=15,
            )
            cls.keys[role] = " ".join(key.with_suffix(".pub").read_text().split()[:2])

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name).resolve()
        self.state = self.root / "operator"
        self.db = c.connect(self.state, create=True)
        self.addCleanup(self.db.close)
        c.enroll(self.db, self.keys)
        self.calls = []
        self.env = {
            "OPENAI_API_KEY": "sk-test-fake-openai-key-1234567890",
            "OPENAI_ORG_ID": "org-testorg",
            "OPENAI_PROJECT_ID": "proj_testproject",
            "ANTHROPIC_API_KEY": "sk-ant-api03-test-fake-key-1234567890",
            "ANTHROPIC_ORG_ID": "org_testanth",
            "ANTHROPIC_WORKSPACE_ID": "wrkspc_testworkspace",
        }
        p_env = patch.dict(os.environ, self.env, clear=False)
        p_code = patch.object(c, "code", return_value=REV)
        p_clean = patch.object(c, "clean", return_value=None)
        for p in (p_env, p_code, p_clean):
            p.start()
            self.addCleanup(p.stop)

    def signature(self, role, message):
        return subprocess.run(
            [authority.utility(), "-Y", "sign", "-n", c.NAMESPACE, "-f", Path(self.keydir.name, role)],
            input=message,
            capture_output=True,
            check=True,
            timeout=10,
        ).stdout

    def proposal(self, mode="smoke", model=providers.OPENAI, budget=None):
        rate = providers.price(model, 64 if mode == "smoke" else providers.LIMIT)
        b = budget or dict(
            cycle=providers.USD,
            day=providers.USD,
            investigation=max(rate["reserved_nano"] * 7, 10_000_000),
            role=max(rate["reserved_nano"], 10_000_000),
            request=max(rate["reserved_nano"], 10_000_000),
            requests=1 if mode == "smoke" else 7,
        )
        pin = providers.identity(rate["provider"])
        return c.plan(
            self.db,
            mode,
            "CONNECTIVITY" if mode == "smoke" else "INV-RES-0001-R01",
            f"test-{mode}-run",
            model,
            pin,
            b,
            c.now() + 3600,
            "Offline automated test verification plan",
        )

    def approve_all(self, subject):
        for action in ("review", "budget", "execute"):
            msg = c.challenge(self.db, subject, action)
            sig = self.signature(c.SIGNERS[action], msg)
            c.sign(self.db, subject, action, sig)

    def test_enrollment_rejects_duplicate_and_reenroll(self):
        dup = dict(self.keys)
        dup["finance"] = dup["scientist"]
        with self.assertRaises(r.Invalid):
            c.enroll(self.db, dup)
        with self.assertRaises(r.Invalid):
            c.enroll(self.db, self.keys)

    def test_smoke_openai_and_settlement_validation(self):
        subject = self.proposal("smoke", providers.OPENAI)
        with self.assertRaises(r.Invalid):
            c.start(self.db, subject)
        self.approve_all(subject)
        job = c.start(self.db, subject)

        def fake_send(host, endpoint, headers, body):
            self.calls.append((host, endpoint))
            meta = {"openai-project": "proj_testproject", "openai-organization": "org-testorg", "x-request-id": "req-1"}
            if endpoint == "responses/input_tokens":
                return meta, {"input_tokens": 12}
            return meta, {
                "model": body["model"],
                "status": "completed",
                "service_tier": "default",
                "output": [{"type": "message", "role": "assistant", "content": [{"type": "output_text", "text": "READY"}]}],
                "usage": {"input_tokens": 12, "output_tokens": 2, "total_tokens": 14, "input_tokens_details": {"cached_tokens": 0}},
            }

        with patch.object(providers, "transport", side_effect=fake_send):
            res = runtime.run(self.db, job, live=True)
        self.assertEqual(res["state"], "complete")
        usage = runtime.usage(self.db)
        self.assertEqual(usage["entries"][0]["actual"], 12 * 750 + 2 * 4500)
        self.assertEqual(usage["unmatched"], 1)

        detail = {"step": 0, "amount": 12 * 750 + 2 * 4500, "proof": r.sha(b"invoice-1")}
        msg = c.challenge(self.db, subject, "settle", detail)
        sig = self.signature("finance", msg)
        c.sign(self.db, subject, "settle", sig, detail)
        self.assertEqual(runtime.usage(self.db)["unmatched"], 0)

    def test_anthropic_adapter_and_role_validation(self):
        rate = providers.price(providers.CLAUDE, 64)
        pin = providers.identity("anthropic")
        seen = []

        def fake_send(host, endpoint, headers, body):
            self.assertEqual(host, "api.anthropic.com")
            meta = {
                "anthropic-workspace-id": "wrkspc_testworkspace",
                "anthropic-organization-id": "org_testanth",
                "request-id": "msg-1",
            }
            return meta, {
                "model": body["model"],
                "type": "message",
                "role": "assistant",
                "stop_reason": "end_turn",
                "content": [{"type": "text", "text": json.dumps({"note": "Check edge case.", "citations": ["protocol"], "concern": True})}],
                "usage": {"input_tokens": 50, "cache_read_input_tokens": 10, "cache_creation_input_tokens": 0, "output_tokens": 20, "service_tier": "standard"},
            }

        rec = providers.ADAPTERS["anthropic"].generate(rate, "test", pin, seen.append, fake_send)
        self.assertEqual(seen, ["dispatch"])
        self.assertEqual(rec.nano, 50 * 1000 + 10 * 100 + 20 * 5000)
        parsed = roles.validate("literature", rec.text, ["protocol"])
        self.assertTrue(parsed["concern"])
        with self.assertRaises(r.Invalid):
            roles.validate("literature", json.dumps({"note": "see https://evil.example", "citations": ["protocol"], "concern": False}), ["protocol"])
        with self.assertRaises(r.Invalid):
            roles.validate("literature", json.dumps({"note": "bad citation", "citations": ["other"], "concern": False}), ["protocol"])

    def test_audit_flow_and_independent_arithmetic(self):
        fake_report = {
            "id": "INV-RES-0001",
            "round": "INV-RES-0001-R01",
            "status": "completed",
            "condition": "custody",
            "question": "Q?",
            "hypothesis": "H1",
            "alternative": "H0",
            "equation": "delta",
            "limits": "synthetic",
            "segmentLinks": 16,
            "manifestSha256": "1" * 64,
            "source": {"url": r.CITATION, "paperSha256": r.PAPER},
            "panel": [
                {"seed": i, "original": "a" * 64, "edited": "b" * 64, "length": 129, "structured": 110, "flat": 0, "delta": "110/129"}
                for i in range(8)
            ]
            + [{"seed": None, "original": "c" * 64, "edited": "d" * 64, "length": 49, "structured": 41, "flat": 0, "delta": "41/49"}],
        }
        fake_report["result"] = r.statistics(fake_report["panel"])

        def fake_send(host, endpoint, headers, body):
            meta = {"openai-project": "proj_testproject", "openai-organization": "org-testorg", "x-request-id": f"req-{len(self.calls)}"}
            self.calls.append(endpoint)
            if endpoint == "responses/input_tokens":
                return meta, {"input_tokens": 100}
            return meta, {
                "model": body["model"],
                "status": "completed",
                "service_tier": "default",
                "output": [{"type": "message", "role": "assistant", "content": [{"type": "output_text", "text": json.dumps({"note": "Bounded observation.", "citations": ["protocol"], "concern": False})}]}],
                "usage": {"input_tokens": 100, "output_tokens": 20, "total_tokens": 120, "input_tokens_details": {"cached_tokens": 0}},
            }

        with patch.object(roles, "source", return_value=copy.deepcopy(fake_report)):
            subject = self.proposal("audit", providers.OPENAI)
            self.approve_all(subject)
            job = c.start(self.db, subject)
            with patch.object(providers, "transport", side_effect=fake_send):
                res = runtime.run(self.db, job, live=True)
            self.assertEqual(res["state"], "complete")
            self.assertEqual(res["step"], len(roles.FLOW))
            rep = runtime.report(self.db, job)
            self.assertEqual(rep["checkpoints"][6]["role"], "crosscheck")
            self.assertEqual(rep["checkpoints"][6]["evidence"]["verdict"], "accepted")


if __name__ == "__main__":
    unittest.main()
