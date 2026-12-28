"""Release-gate tests. No provider traffic or credentials."""
import tempfile
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import openai_check as api


class Adapter(unittest.TestCase):
    def setUp(self):
        self.db = api.database(":memory:")
        self.addCleanup(self.db.close)
        self.identity = ("org-test", "proj_test")
        self.reply = ("account-label", "proj_test")
        self.config = dict.fromkeys(api.TERMS, True)
        self.config.update(
            organization="org-test",
            project="proj_test",
            project_name=api.PROJECT_NAME,
            role="planner",
            model=api.ROUTES["planner"][0],
            expires_utc=int(time.time()) + 300,
            rates_nano=[750, 75, 4500],
            limits_nano=dict.fromkeys(api.SCOPES, 10000000),
        )
        self.calls = []

    def send(self, path, pair=None, body=None):
        self.calls.append(path)
        if pair:
            self.assertEqual(pair, self.identity)
        if path == "models":
            return 200, self.reply, {"data": [{"id": m} for m, _ in api.ROUTES.values()]}
        if path.startswith("organization/projects/"):
            return 403, self.reply, {}
        if path == "responses/input_tokens":
            self.assertEqual(body["tools"], [])
            self.assertEqual(body["input"], api.PROMPT)
            return 200, self.reply, {"input_tokens": 31}
        self.assertEqual(path, "responses")
        self.assertEqual(body["max_output_tokens"], 32)
        self.assertFalse(body["store"])
        return (
            200,
            self.reply,
            {
                "id": "resp_test",
                "model": body["model"],
                "service_tier": "default",
                "status": "completed",
                "usage": {
                    "input_tokens": 31,
                    "output_tokens": 2,
                    "total_tokens": 33,
                    "input_tokens_details": {"cached_tokens": 10},
                },
                "output": [
                    {
                        "type": "message",
                        "role": "assistant",
                        "content": [{"type": "output_text", "text": "verified"}],
                    }
                ],
            },
        )

    def test_usage_and_reconciliation(self):
        result = api.verify(self.db, self.config, self.send)["run"]
        self.assertEqual(result["reserved"], 31 * 750 + 32 * 4500)
        self.assertEqual(result["computed"], 21 * 750 + 10 * 75 + 2 * 4500)
        self.assertEqual(api.reconcile(self.db, 25500)["run"]["status"], "matched")
        with self.assertRaises(api.Denied):
            api.verify(self.db, self.config, self.send)
        self.assertEqual(self.calls.count("responses"), 1)

    def test_capable_route_and_disputed_bill(self):
        model, rates = api.ROUTES["reviewer"]
        self.config.update(role="reviewer", model=model, rates_nano=rates)
        result = api.verify(self.db, self.config, self.send)
        self.assertEqual(result["run"]["model"], model)
        with self.assertRaises(api.Denied):
            api.reconcile(self.db, 1)
        self.assertEqual(api.report(self.db)["run"]["status"], "disputed")

    def test_reject_unauthorized(self):
        for change in (
            [{k: False} for k in api.TERMS]
            + [
                {"expires_utc": 0},
                {"model": "other"},
                {"rates_nano": [1, 1, 1]},
                {"project_name": "other"},
            ]
        ):
            with self.assertRaises(api.Denied):
                api.verify(self.db, dict(self.config, **change), self.send)
        self.assertEqual(self.calls, [])

    def test_project_or_organization_drift(self):
        for self.reply in [("org-other", "proj_test"), ("account-label", "proj_other")]:
            with self.assertRaises(api.Denied):
                api.verify(self.db, self.config, self.send)
        self.assertNotIn("responses/input_tokens", self.calls)

    def test_one_nanodollar_shortfall(self):
        self.config["limits_nano"]["request"] = 31 * 750 + 32 * 4500 - 1
        with self.assertRaisesRegex(api.Denied, "budget exhausted"):
            api.verify(self.db, self.config, self.send)
        self.assertEqual(api.report(self.db)["run"]["status"], "suspended")

    def test_scoped_header_change_blocked(self):
        def drift(path, pair=None, body=None):
            response = self.send(path, pair, body)
            if pair is not None:
                return 200, ("unexpected", "proj_test"), response[2]
            return response

        with self.assertRaises(api.Denied):
            api.verify(self.db, self.config, drift)
        self.assertNotIn("responses/input_tokens", self.calls)

    def test_individual_limits_suspend(self):
        for scope in api.SCOPES:
            db = api.database(":memory:")
            self.addCleanup(db.close)
            policy = self.config.copy()
            policy["limits_nano"] = dict(policy["limits_nano"], **{scope: 167249})
            with self.assertRaises(api.Denied):
                api.verify(db, policy, self.send)
            self.assertEqual(api.report(db)["run"]["status"], "suspended")
        self.assertNotIn("responses", self.calls)

    def test_emergency_during_count(self):
        def stop(path, pair=None, body=None):
            response = self.send(path, pair, body)
            if path == "responses/input_tokens":
                api.abort(self.db)
            return response

        with self.assertRaisesRegex(api.Denied, "emergency stop"):
            api.verify(self.db, self.config, stop)
        self.assertNotIn("responses", self.calls)
        self.assertEqual(api.report(self.db)["run"]["status"], "unknown")

    def test_concurrent_one_shot_contention(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "provider.sqlite"
            init = api.database(path)
            init.close()

            def run(_):
                conn = api.database(path)
                try:
                    return api.verify(conn, self.config, self.send)["run"]["status"]
                except api.Denied:
                    return "denied"
                finally:
                    conn.close()

            with ThreadPoolExecutor(max_workers=4) as pool:
                outcomes = list(pool.map(run, range(4)))
        self.assertEqual(outcomes.count("measured"), 1)
        self.assertEqual(outcomes.count("denied"), 3)


if __name__ == "__main__":
    unittest.main()
