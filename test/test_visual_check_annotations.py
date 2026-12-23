"""visual_check.py publishes failures as GitHub annotations, and only on GitHub."""
import ast
import contextlib
import io
import os
import unittest
from pathlib import Path
from unittest import mock

SOURCE = Path(__file__).resolve().parent.parent / "scripts" / "visual_check.py"


def load_ci_error():
    # The script imports Playwright, which this suite must not need.
    tree = ast.parse(SOURCE.read_text(encoding="utf-8"))
    node = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "ci_error")
    scope = {"os": os}
    exec(compile(ast.Module([node], []), str(SOURCE), "exec"), scope)
    return scope["ci_error"]


class Annotations(unittest.TestCase):
    def run_with(self, value):
        out = io.StringIO()
        with mock.patch.dict(os.environ, {"GITHUB_ACTIONS": value}), contextlib.redirect_stdout(out):
            load_ci_error()("100% wrong\nline two")
        return out.getvalue()

    def test_one_escaped_line_on_github(self):
        self.assertEqual(self.run_with("true"), "::error title=visual_check::100%25 wrong%0Aline two\n")

    def test_silent_elsewhere(self):
        self.assertEqual(self.run_with(""), "")


if __name__ == "__main__":
    unittest.main()
