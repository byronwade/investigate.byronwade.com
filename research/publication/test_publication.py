"""Offline publication acceptance. No signed science or real web deployments."""
import copy
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

if __package__ == "research.publication":
    from research import ledger
else:
    import ledger
from . import authority, delivery, events, records, store
from .records import Invalid, digest, encode, parse

FIRST = "INV-RES-0001"
REV = "b" * 40
UUID = "a811abbb-f367-4eca-b5a7-4d18d68bf11a"


class LocalFixture:
    """A deterministic transport double. All source checks run on actual bytes."""

    def __init__(self, folder):
        self.path = folder / "site/catalog.json"
        self.lock = folder / "site.lock"
        self.builds = self.deploys = self.verifications = 0
        self.fault = ""
        self.stale = False

    def build(self, target):
        self.builds += 1
        if self.fault == "build":
            raise OSError("private log must not appear in history")
        return "build-" + str(self.builds)

    def fetch(self, _, path, status=200):
        catalog = parse(self.path.read_bytes())
        if status == 404:
            for e in catalog["editions"]:
                root = f'/research/{e["report"]["id"]}/v/{e["version"]}'
                if path == root or (
                    path == root + "/manifest.json" and e["report"]["status"] == "completed"
                ):
                    raise Invalid("page still available")
            return b""
        if path == "/research/catalog.json":
            return encode(catalog).encode()
        if path.endswith(".json"):
            for e in catalog["editions"]:
                if f'/{e["report"]["id"]}/v/{e["version"]}/' in path:
                    return b"{}" if self.stale else encode(e["report"]).encode()
            raise AssertionError(path)
        return (
            f'data-research-revision="{catalog["revision"]}" '
            + " ".join(f'data-report-sha256="{e["sha256"]}"' for e in catalog["editions"])
        ).encode()

    def preview(self, body, deployment):
        self.verify(body)
        return "http://127.0.0.1:4001"

    def check_dispatch(self):
        if self.fault == "missing-credentials":
            raise Invalid("explicit deployment credentials required")

    def deploy(self):
        self.deploys += 1
        if self.fault == "dispatch":
            raise TimeoutError
        return UUID

    def verify(self, body):
        self.verifications += 1
        delivery.verify_site("fixture", body, self.fetch)


class Publication(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.sample_report = {
            "id": FIRST,
            "round": FIRST + "-R01",
            "status": "completed",
            "condition": "custody",
            "question": "For this Investigate synthetic control corpus does structured integrity verification recover more verified links after a single-record perturbation than flat record hashing?",
            "hypothesis": "Mean paired verified-link recovery difference is positive.",
            "alternative": "Mean paired verified-link recovery difference is zero or negative.",
            "equation": "delta = (structured_verified_links - flat_verified_links) / total_links",
            "limits": "Synthetic LCG control panel and one checked-in fixture. No operational accuracy or forensic validity claim.",
            "segmentLinks": 16,
            "commit": REV,
            "manifestSha256": "1" * 64,
            "hardware": {"system": "Windows", "release": "11", "arch": "AMD64", "threads": 8},
            "versions": {"investigate": "0.1.0", "node": "v22.14.0", "python": "3.12.10", "sqlite": "3.49.1"},
            "started": "2026-12-27T00:00:00Z",
            "completed": "2026-12-27T00:01:00Z",
            "reviewDate": None,
            "source": {"url": records.CITATION, "paperSha256": records.PAPER},
            "evidence": {
                "export": {"bytes": 100, "sha256": "2" * 64, "git_commit": REV},
                "protocol": {"bytes": 100, "sha256": "3" * 64, "git_commit": REV},
            },
            "panel": [],
            "result": {
                "verdict": "accepted",
                "mean_delta": "925/1032",
                "range": ["1/2", "1"],
                "leave_one_out_range": ["1/2", "1"],
                "prefix_means": ["1/2", "3/4", "925/1032"],
                "fixture_delta": "41/49",
                "counterexamples_to_strict_dominance": [],
            },
        }
        cls.keydir = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.keydir.cleanup)
        cls.keys = {}
        for role in ("scientist", "publisher", "release"):
            key = Path(cls.keydir.name, role)
            subprocess.run(
                [authority.utility(), "-q", "-t", "ed25519", "-N", "", "-f", key],
                check=True,
                capture_output=True,
                timeout=15,
            )
            cls.keys[role] = " ".join(key.with_suffix(".pub").read_text().split()[:2])

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name).resolve()
        self.site = LocalFixture(self.root)
        self.db = store.connect(self.root / "private")
        self.addCleanup(lambda: self.db.close())
        self.db.execute("INSERT INTO authority VALUES(1,?)", (encode(self.keys),))

        def projection(commit, round_id):
            if round_id == FIRST + "-R01":
                return copy.deepcopy(self.sample_report)
            if round_id == FIRST + "-R02":
                return dict(copy.deepcopy(self.sample_report), round=round_id)
            raise AssertionError(round_id)

        p1 = patch.object(store, "project", side_effect=projection)
        p2 = patch.object(events, "ingest", return_value=None)
        p3 = patch.object(delivery, "clean_head", return_value=REV)
        for p in (p1, p2, p3):
            p.start()
            self.addCleanup(p.stop)
        self.wait = lambda _: None

    def sign(self, role, message):
        return subprocess.run(
            [authority.utility(), "-Y", "sign", "-n", authority.NAMESPACE, "-f", Path(self.keydir.name, role)],
            input=message,
            capture_output=True,
            check=True,
            timeout=10,
        ).stdout

    def decide(self, action, role=None):
        row = store.subject(self.db, FIRST, action)
        msg = authority.decision(row, action)
        sig = self.sign(role or authority.ROLE[action], msg)
        return store.decide(self.db, FIRST, action, sig)

    def test_stage_review_approve_revise_and_withdraw(self):
        with store.transaction(self.db):
            store.stage(self.db, REV, FIRST + "-R01")
            store.decide(self.db, FIRST, "submit")
            with self.assertRaises(Invalid):
                self.decide("review", "publisher")
            self.decide("review")
            revision = self.decide("approve")
        self.assertEqual(delivery.drain(self.db, self.site, wait=self.wait), "verified")
        self.assertEqual(store.latest(self.db, FIRST)["status"], "published")
        catalog = parse(self.site.path.read_bytes())
        self.assertEqual(catalog["revision"], revision)
        self.assertEqual(len(catalog["editions"]), 1)

        with store.transaction(self.db):
            store.stage(self.db, REV, FIRST + "-R02", "updated-evidence")
            store.decide(self.db, FIRST, "submit")
            self.decide("review")
            self.decide("approve")
        self.assertEqual(delivery.drain(self.db, self.site, wait=self.wait), "verified")
        self.assertEqual(store.latest(self.db, FIRST)["version"], 2)

        with store.transaction(self.db):
            self.decide("withdraw")
        self.assertEqual(delivery.drain(self.db, self.site, wait=self.wait), "verified")
        self.assertEqual(store.latest(self.db, FIRST)["status"], "withdrawn")
        withdrawn_catalog = parse(self.site.path.read_bytes())
        self.assertEqual(len(withdrawn_catalog["editions"]), 1)
        self.assertEqual(withdrawn_catalog["editions"][0]["report"]["status"], "withdrawn")
        self.assertEqual(len(withdrawn_catalog["editions"][0]["removed"]), 2)

    def test_reject_stays_private_and_interrupted_dispatch_requires_reconcile(self):
        with store.transaction(self.db):
            store.stage(self.db, REV, FIRST + "-R01")
            store.decide(self.db, FIRST, "submit")
            self.decide("reject")
        self.assertEqual(store.latest(self.db, FIRST)["status"], "private")
        self.assertEqual(store.latest(self.db, FIRST)["action"], "reject")

        with store.transaction(self.db):
            store.stage(self.db, REV, FIRST + "-R01", "correction")
            store.decide(self.db, FIRST, "submit")
            self.decide("review")
            rev = self.decide("approve")
        delivery.drain(self.db, self.site, wait=self.wait)

        promote_msg = authority.release_action("promote", rev, REV)
        promote_sig = self.sign("release", promote_msg)
        with store.transaction(self.db):
            delivery.promote(self.db, promote_sig)
        self.site.fault = "dispatch"
        with self.assertRaises(Invalid):
            delivery.drain(self.db, self.site, wait=self.wait)
        job = store.pending(self.db)
        self.assertEqual(job["phase"], "dispatching")

        rec_msg = delivery.reconciliation(self.db, job, UUID)
        rec_sig = self.sign("release", rec_msg)
        delivery.reconcile(self.db, UUID, rec_sig)
        self.site.fault = ""
        self.assertEqual(delivery.drain(self.db, self.site, wait=self.wait), "verified")
        self.assertEqual(self.site.deploys, 1)

    def test_retry_redacts_internal_errors_and_lock_excludes_overlap(self):
        with store.transaction(self.db):
            store.stage(self.db, REV, FIRST + "-R01")
            store.decide(self.db, FIRST, "submit")
            self.decide("review")
            self.decide("approve")
        self.site.fault = "build"
        with self.assertRaises(Invalid):
            delivery.drain(self.db, self.site, wait=self.wait)
        attempts = store.dashboard(self.db)["attempts"]
        self.assertNotIn("private log", str(attempts))
        with delivery.register_lock(self.db):
            with self.assertRaisesRegex(Invalid, "already running"):
                with delivery.register_lock(self.db):
                    pass

    def test_bind_disabled_ledger_and_reject_duplicate_keys(self):
        with self.assertRaises(Invalid):
            authority.validate_keys({"scientist": self.keys["scientist"], "publisher": self.keys["scientist"]})
        engine_db = self.root / "research.sqlite"
        conn = ledger.connect(engine_db)
        conn.close()
        self.assertEqual(events.bind(engine_db), 0)
        self.assertEqual(events.bind(engine_db), 0)
        self.assertEqual(digest({"a": 1}), digest({"a": 1}))


class CleanHeadCheck(unittest.TestCase):
    def test_clean_head_allows_expected_catalog_only_during_preview(self):
        catalog_rel = delivery.CATALOG.relative_to(records.ROOT).as_posix()

        def fake_git(status_output):
            def _run(*args):
                if args[0] == "status":
                    return status_output.encode("utf-8")
                if args[0] == "rev-parse":
                    return (REV + "\n").encode("utf-8")
                raise AssertionError(args)

            return _run

        with patch.object(delivery, "git", side_effect=fake_git(f" M {catalog_rel}\n")):
            self.assertEqual(delivery.clean_head(allow_catalog=True), REV)
            with self.assertRaises(Invalid):
                delivery.clean_head()

        with patch.object(
            delivery, "git", side_effect=fake_git(f" M {catalog_rel}\n M README.md\n")
        ):
            with self.assertRaises(Invalid):
                delivery.clean_head(allow_catalog=True)

        with patch.object(delivery, "git", side_effect=fake_git("?? extra.txt\n")):
            with self.assertRaises(Invalid):
                delivery.clean_head(allow_catalog=True)

    def test_materialize_bootstraps_shipped_proposed_catalog_and_rejects_unexpected_published(self):
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder).resolve() / "catalog.json"
            shipped = delivery.CATALOG.read_bytes()
            target.write_bytes(shipped)

            approved = {
                "schema": 1,
                "revision": "a" * 64,
                "editions": [
                    {
                        "version": 1,
                        "issued": "2026-12-27T00:00:00Z",
                        "notice": "initial",
                        "sha256": "b" * 64,
                        "report": {"id": FIRST, "status": "completed"},
                    }
                ],
            }
            delivery.materialize(target, approved, None)
            self.assertEqual(encode(parse(target.read_bytes())), encode(approved))

            other = {
                "schema": 1,
                "revision": "c" * 64,
                "editions": [
                    {
                        "version": 2,
                        "issued": "2026-12-28T00:00:00Z",
                        "notice": "updated-evidence",
                        "sha256": "d" * 64,
                        "report": {"id": FIRST, "status": "completed"},
                    }
                ],
            }
            with self.assertRaisesRegex(Invalid, "unexpected catalog, reconcile before writing"):
                delivery.materialize(target, other, None)

            with self.assertRaisesRegex(Invalid, "unexpected catalog, reconcile before writing"):
                delivery.materialize(target, other, encode({"schema": 1, "editions": []}))


if __name__ == "__main__":
    unittest.main()
