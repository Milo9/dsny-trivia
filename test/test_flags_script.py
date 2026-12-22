import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import flags  # noqa: E402


class FlagsScriptTests(unittest.TestCase):
    def test_check_close_matches_rules(self):
        self.assertIsNone(flags.check_close("accepted", "Fine as is", ""))
        self.assertIsNone(flags.check_close("fixed", "Reworded", "https://github.com/x/y/commit/1"))
        self.assertIn("link", flags.check_close("fixed", "Reworded", ""))
        self.assertIn("https", flags.check_close("accepted", "ok", "http://example.com"))
        self.assertIn("reason", flags.check_close("accepted", "   ", ""))
        self.assertIn("outcome", flags.check_close("reopened", "x", ""))

    def test_close_commit_is_one_event_plus_pointer(self):
        body = flags.close_commit("F1", "2026-01-01T00:00:00Z", "accepted", " ok ", "", "E1", "2026-12-22T00:00:00.000Z")
        event, flag = body["writes"]
        self.assertTrue(event["update"]["name"].endswith("/flags/F1/resolutions/E1"))
        self.assertEqual(event["currentDocument"], {"exists": False})
        self.assertEqual(set(event["update"]["fields"]), {"at", "reviewer", "outcome", "reason", "reference"})
        self.assertEqual(event["update"]["fields"]["reason"], {"stringValue": "ok"})
        self.assertEqual(flag["updateMask"]["fieldPaths"], ["_resolved", "_resolutionId"])
        self.assertEqual(flag["currentDocument"], {"updateTime": "2026-01-01T00:00:00Z"})

    def test_open_flags_skips_resolved_and_sorts_oldest_first(self):
        def doc(i, at, resolved=None):
            f = {"questionId": {"integerValue": "5"}, "reportedBy": {"stringValue": "K"}}
            if resolved is not None:
                f["_resolved"] = {"booleanValue": resolved}
            return {"name": f"x/flags/{i}", "createTime": at, "fields": f}
        rows = flags.open_flags([doc("b", "2026-02"), doc("a", "2026-01", False), doc("c", "2026-03", True)])
        self.assertEqual([r["id"] for r in rows], ["a", "b"])


if __name__ == "__main__":
    unittest.main()
