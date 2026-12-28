import copy
import json
import sqlite3
import subprocess
import sys
import time
import unittest
import uuid
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

import advisory
import engine
import knowledge
import ledger
import review
import science as s
import worker


class Trial(unittest.TestCase):
    def setUp(self):
        self.root = s.HERE / ".state" / uuid.uuid4().hex
        self.root.mkdir(parents=True)
        self.addCleanup(self.clean_trial)
        self.path = self.root / "research.sqlite"
        self.db = ledger.connect(self.path)
        self.addCleanup(lambda: self.db.close())
        self.policy = json.loads((s.HERE / "local.example.json").read_text(encoding="utf-8"))
        self.page = "".join(
            f'<meta name="citation_{k}" content="{v}" />' for k, v in s.CITATION.items()
        ).encode("utf-8")
        paper = b"RFC test-only content"
        pinned = patch.object(s, "PAPER", s.digest(paper))
        pinned.start()
        self.addCleanup(pinned.stop)
        with patch.object(s, "retrieve", return_value=(s.verify_source(self.page), self.page, paper)):
            worker.store_source(self.db)

    def clean_trial(self):
        for item in self.root.iterdir():
            item.unlink()
        self.root.rmdir()

    def approve(self, **kwargs):
        ledger.approve(self.db, dict(self.policy, **kwargs))

    def status(self, job=1):
        return self.db.execute("SELECT * FROM jobs WHERE id=?", (job,)).fetchone()

    def run_all(self):
        for _ in range(30):
            if not worker.once(self.db):
                return
        self.fail("unbounded work")

    def cli(self, *args):
        return subprocess.run(
            [sys.executable, "-B", "-E", str(s.HERE / "engine.py"), "--state", str(self.root), *args],
            capture_output=True,
            timeout=45,
            env=dict(s.ENV, OPENAI_API_KEY="CANARY_NEVER_OUTPUT"),
            text=True,
        )

    def test_disabled_and_no_live_models(self):
        with self.assertRaises(s.Invalid):
            worker.enqueue(self.db, "custody")
        for invalid in (
            {"day": True},
            {"month": -2},
            {"enabled": False},
            {"models": {"planner": "live", "reviewer": "mock-large"}},
        ):
            with self.assertRaises(s.Invalid):
                self.approve(**invalid)
        self.assertFalse(worker.once(self.db))
        self.assertFalse(ledger.policy(self.db)["enabled"])

    def test_source_and_boundary_rejection(self):
        with self.assertRaises(s.Invalid):
            s.verify_source(self.page.replace(b"Ben Laurie", b"Other"))
        sample = s.generate_records(0x12345678)[:8]
        trace = s.probe(s.payload_bytes(sample))
        trace["direct"][0][0] = 1
        with self.assertRaisesRegex(s.Invalid, "divergence"):
            s.segments(sample, trace)
        trace["incremental"] = trace["direct"]
        with self.assertRaisesRegex(s.Invalid, "boundary"):
            s.segments(sample, trace)
        self.assertEqual(s.segments([], s.probe(s.payload_bytes([]))), [])
        with self.assertRaises(subprocess.CalledProcessError):
            s.probe(b"x" * 2_097_153)

    def test_schedule_dedupe_and_controls(self):
        self.approve()
        a = worker.enqueue(self.db, "custody")
        self.assertEqual(a, worker.enqueue(self.db, "custody"))
        worker.enqueue(self.db, "timeline", 99, int(time.time()) + 3600)
        c = worker.enqueue(self.db, "cross-ref", 3)
        ticket = worker.claim(self.db)
        self.assertEqual(ticket["id"], c)
        worker.control(self.db, c, "pause")
        worker.record(self.db, ticket, {})
        self.assertEqual(worker.checkpoints(self.db, c), [])
        worker.control(self.db, c, "resume")
        worker.control(self.db, c, "stop")
        self.assertEqual(worker.claim(self.db)["id"], a)
        ledger.emergency(self.db)
        self.assertIsNone(worker.claim(self.db))
        self.assertEqual(self.status()["state"], "suspended")
        with self.assertRaises(s.Invalid):
            worker.control(self.db, c, "resume")
        self.approve()
        worker.control(self.db, c, "resume")
        self.assertEqual(self.status(c)["state"], "queued")

    def test_process_crash_and_durable_resume(self):
        self.approve()
        args = engine.parser().parse_args(["start", "next"])
        self.assertEqual(engine.execute(self.db, args)["job"], 1)
        self.assertEqual(worker.priorities(self.db)["untried"], ["timeline", "cross-ref"])
        worker.once(self.db)
        code = (
            "import os, sys, ledger, worker; "
            "db=ledger.connect(sys.argv[1]); "
            "ticket=worker.claim(db); os._exit(23 if ticket else 24)"
        )
        child = subprocess.run(
            [sys.executable, "-B", "-E", "-c", code, str(self.path)],
            cwd=s.HERE,
            env=s.ENV,
            timeout=15,
        )
        self.assertEqual(child.returncode, 23)
        self.db.execute("UPDATE jobs SET expires=? WHERE id=1", (int(time.time()) - 1,))
        worker.once(self.db)
        self.assertEqual(len(worker.checkpoints(self.db, 1)), 2)
        events = [e["kind"] for e in worker.history(self.db, 1)]
        self.assertIn("lease expired", events)

    def test_full_lifecycle_export_reproduce_and_review(self):
        self.approve()
        job = worker.enqueue(self.db, "custody")
        self.run_all()
        self.assertEqual(self.status(job)["state"], "complete")
        self.assertEqual(len(worker.checkpoints(self.db, job)), worker.LAST + 1)
        finding = worker.checkpoints(self.db, job)[-1]["finding"]
        self.assertEqual(finding["verdict"], "accepted")
        self.assertEqual(knowledge.classification(self.db, job), "accepted")

        saved = worker.manifest(self.db, job)
        out = self.root / "export-1.json"
        exported = engine.execute(self.db, engine.parser().parse_args(["export", str(job), str(out)]))
        self.assertEqual(exported["sha256"], s.digest(s.encode(saved).encode()))
        with self.assertRaises(FileExistsError):
            engine.execute(self.db, engine.parser().parse_args(["export", str(job), str(out)]))

        replica = worker.reproduce(self.db, saved)
        self.run_all()
        self.assertEqual(self.status(replica)["state"], "complete")
        self.assertEqual(
            worker.checkpoints(self.db, replica)[-1]["finding"],
            finding,
        )

        # Dispute propagates to child replication without rewriting historical manifest.
        review_doc = {
            "reviewer": s.digest(b"independent-reviewer"),
            "outcome": "disputes",
            "review_sha256": s.digest(b"signed-dispute-doc"),
            "experiment_sha256": exported["sha256"],
        }
        knowledge.record_review(self.db, job, review_doc)
        self.assertEqual(knowledge.classification(self.db, job), "inconclusive pending replication")
        self.assertEqual(knowledge.classification(self.db, replica), "inconclusive pending replication")
        self.assertEqual(worker.manifest(self.db, job), saved)

    def test_negative_condition_and_independent_audit(self):
        self.approve()
        job = worker.enqueue(self.db, "cross-ref")
        self.run_all()
        self.assertEqual(self.status(job)["state"], "complete")
        panel = worker.checkpoints(self.db, job)[1:]
        finding = panel.pop()["finding"]
        self.assertEqual(finding["verdict"], "rejected")
        audit = review.audit("cross-ref", panel, finding)
        self.assertEqual(audit["arithmetic"], "verified")

        tampered = copy.deepcopy(panel)
        tampered[0]["metrics"]["structured_links"] += 1
        with self.assertRaises(s.Invalid):
            review.audit("cross-ref", tampered, finding)

    def test_budget_ceilings_and_concurrent_reservations(self):
        self.approve(day=1, month=10, investigation=10, planner=2, solver=10, reviewer=4)
        job = worker.enqueue(self.db, "custody")
        self.assertFalse(worker.once(self.db))
        self.assertEqual(self.status(job)["state"], "suspended")

        self.approve(month=100, day=100, investigation=100, planner=10, solver=3, reviewer=10)
        def attempt(idx):
            conn = ledger.connect(self.path)
            try:
                with ledger.atomic(conn):
                    return ledger.reserve(
                        conn, job, "solver", f"tok-{idx}", int(time.time()), ledger.policy(conn)
                    )
            finally:
                conn.close()

        with ThreadPoolExecutor(max_workers=6) as pool:
            results = list(pool.map(attempt, range(6)))
        self.assertEqual(sum(r is not None for r in results), 3)

    def test_immutability_and_advisory_validation(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("DELETE FROM events")
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("UPDATE sources SET metadata='{}'")
        body = advisory.request("mock-small", "planning", "custody")
        bad = advisory.fixture(body, "planning")
        bad["output"][0]["content"][0]["text"] = "injected"
        with self.assertRaises(s.Invalid):
            advisory.validate(bad, body, "planning")

    def test_cli_hides_api_canary_and_reports_status(self):
        res = self.cli("status")
        self.assertEqual(res.returncode, 0)
        self.assertNotIn("CANARY_NEVER_OUTPUT", res.stdout + res.stderr)
        parsed = json.loads(res.stdout)
        self.assertFalse(parsed["policy"]["enabled"])
        self.assertEqual(parsed["jobs"], [])

        prio = self.cli("priorities")
        self.assertEqual(prio.returncode, 0)
        self.assertEqual(json.loads(prio.stdout)["untried"], list(worker.CONDITIONS))

        usage = self.cli("usage")
        self.assertEqual(usage.returncode, 0)
        self.assertEqual(json.loads(usage.stdout)["provider_requests"], 0)


if __name__ == "__main__":
    unittest.main()
