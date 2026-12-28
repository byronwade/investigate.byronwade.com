"""Injected fault recovery and timeout-exhaustion verification for the V1 worker."""
import json
import subprocess
import unittest
import uuid
from unittest.mock import patch

import ledger
import science as s
import worker


class FaultExercise(unittest.TestCase):
    def setUp(self):
        self.root = s.HERE / ".state" / uuid.uuid4().hex
        self.root.mkdir(parents=True)
        self.addCleanup(self.clean)
        self.db = ledger.connect(self.root / "research.sqlite")
        self.addCleanup(lambda: self.db.close())
        policy = json.loads((s.HERE / "local.example.json").read_text(encoding="utf-8"))
        ledger.approve(self.db, policy)
        page = "".join(
            f'<meta name="citation_{k}" content="{v}" />' for k, v in s.CITATION.items()
        ).encode("utf-8")
        paper = b"RFC fault-test content"
        pinned = patch.object(s, "PAPER", s.digest(paper))
        pinned.start()
        self.addCleanup(pinned.stop)
        with patch.object(s, "retrieve", return_value=(s.verify_source(page), page, paper)):
            worker.store_source(self.db)

    def clean(self):
        for item in self.root.iterdir():
            item.unlink()
        self.root.rmdir()

    def test_transient_fault_retries_once_then_succeeds(self):
        job = worker.enqueue(self.db, "custody")
        self.assertTrue(worker.once(self.db, job))
        original = s.measure
        calls = 0

        def flaky(index, condition):
            nonlocal calls
            calls += 1
            if calls == 1:
                data = original(index, condition)
                data["sha256"][0] = "0" * 64
                return data
            return original(index, condition)

        with patch.object(s, "measure", side_effect=flaky):
            self.assertTrue(worker.once(self.db, job))
            self.assertEqual(
                self.db.execute("SELECT state FROM jobs WHERE id=?", (job,)).fetchone()[0],
                "queued",
            )
            self.assertTrue(worker.once(self.db, job))
        row = self.db.execute("SELECT state, step FROM jobs WHERE id=?", (job,)).fetchone()
        self.assertEqual((row["state"], row["step"]), ("queued", 2))
        kinds = [e["kind"] for e in worker.history(self.db, job)]
        self.assertIn("error", kinds)
        self.assertIn("verified", kinds)

    def test_repeated_timeout_exhausts_retry_limit_and_fails(self):
        job = worker.enqueue(self.db, "cross-ref")
        self.assertTrue(worker.once(self.db, job))
        with patch.object(
            s, "measure", side_effect=subprocess.TimeoutExpired(cmd="probe.mjs", timeout=10)
        ):
            self.assertTrue(worker.once(self.db, job))
            self.assertTrue(worker.once(self.db, job))
        row = self.db.execute("SELECT state FROM jobs WHERE id=?", (job,)).fetchone()
        self.assertEqual(row["state"], "failed")
        errors = [e for e in worker.history(self.db, job) if e["kind"] == "error"]
        self.assertEqual(len(errors), 2)
        self.assertEqual(errors[-1]["detail"]["outcome"], "failed")


if __name__ == "__main__":
    unittest.main()
