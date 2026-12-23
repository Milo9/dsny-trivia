"""scripts/release_github.ps1: only a commit GitHub passed reaches main. Runs against
throwaway repositories and a stubbed API; nothing leaves the machine."""
import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parent.parent / "scripts" / "release_github.ps1"
SHELL = shutil.which("powershell") or shutil.which("pwsh")

# Each case: runs GitHub already has, then what each later poll adds or changes.
DRIVER = r"""
. '%s'
$ReleasePollSec = 0
function Run($id, $status, $conclusion, $sha = $script:sha, $branch = 'release-test') {
    [pscustomobject]@{ id = $id; status = $status; conclusion = $conclusion; head_sha = $sha; head_branch = $branch; html_url = "run/$id" } }
function Invoke-GitHubApi([string]$path) {
    $i = [math]::Min($script:poll, $script:answers.Count - 1); $script:poll++
    if ($script:answers[$i] -is [string]) { throw $script:answers[$i] }
    [pscustomobject]@{ workflow_runs = @($script:answers[$i]) } }
function Case($name, $wait, $list) {
    $script:poll = 0; $script:answers = $list
    git push --quiet origin --delete release-test 2>$null
    if ($name -like 'retry*') { git push --quiet origin "${sha}:refs/heads/release-test" 2>$null }
    $r = Test-ReleaseOnGitHub $sha $wait
    $script:out[$name] = @{ outcome = $r.Outcome; id = $r.Id; resumed = $r.Resumed; branch = "$(git ls-remote origin refs/heads/release-test)".Split("`t")[0] } }
$sha = "$(git rev-parse HEAD)"; $other = "$(git rev-parse HEAD~1)"; $out = @{}
Case 'green' 1 @(@(), @(), @(Run 5 'in_progress' $null), @(Run 5 'completed' 'success'))
Case 'red' 1 @(@(), @(Run 5 'completed' 'failure'))
Case 'cancelled' 1 @(@(), @(Run 5 'completed' 'cancelled'))
Case 'hiccup' 1 @(@(), 'offline', @(Run 5 'completed' 'success'))
Case 'timeout' 0 @(@(), @(Run 5 'queued' $null))
Case 'other-commit' 0 @(@(), @((Run 6 'completed' 'success' $other), (Run 7 'completed' 'success' $sha 'main')))
Case 'already-green' 1 @(,@(Run 5 'completed' 'success'))
Case 'retry-after-red' 1 @(@(Run 5 'completed' 'failure'), @(Run 5 'completed' 'failure'), @((Run 5 'completed' 'failure'), (Run 8 'completed' 'success')))
# HEAD moves on during the wait: main still gets the tested commit, and never goes back.
git commit --quiet --allow-empty -m later
$out['publish'] = @{ ok = (Publish-ReleaseCommit $sha); main = "$(git ls-remote origin refs/heads/main)".Split("`t")[0] }
$out['backwards'] = @{ ok = (Publish-ReleaseCommit $other); main = "$(git ls-remote origin refs/heads/main)".Split("`t")[0] }
git remote set-url origin ./gone
$script:poll = 0; $script:answers = @(,@()); $out['no-push'] = @{ outcome = (Test-ReleaseOnGitHub $sha 1).Outcome }
$out['sha'] = $sha
'JSON' + ($out | ConvertTo-Json -Depth 4 -Compress)
"""


@unittest.skipUnless(SHELL, "needs PowerShell")
class ReleaseOnGitHub(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        root = Path(cls.tmp.name)
        work = root / "work"
        git = lambda *a: subprocess.run(["git", *a], cwd=work if work.exists() else root, check=True, capture_output=True)
        git("init", "--quiet", "--bare", "origin.git")
        git("init", "--quiet", "-b", "main", "work")
        for key, value in (("user.name", "Test"), ("user.email", "test@example.com"), ("commit.gpgsign", "false")):
            git("config", key, value)
        git("commit", "--quiet", "--allow-empty", "-m", "one")
        git("remote", "add", "origin", str(root / "origin.git"))
        git("push", "--quiet", "origin", "main")
        git("commit", "--quiet", "--allow-empty", "-m", "two")
        driver = root / "driver.ps1"
        driver.write_text(DRIVER % SCRIPT, encoding="ascii")
        done = subprocess.run([SHELL, "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(driver)],
                              cwd=work, capture_output=True, text=True, timeout=120)
        line = next((l for l in done.stdout.splitlines() if l.startswith("JSON")), None)
        assert line, done.stdout + done.stderr
        cls.out = json.loads(line[4:])

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def outcome(self, name):
        return self.out[name]["outcome"]

    def test_green_run_of_the_pushed_commit_passes(self):
        self.assertEqual(self.outcome("green"), "success")
        self.assertEqual(self.out["green"]["branch"], self.out["sha"])
        self.assertFalse(self.out["green"]["resumed"])

    def test_anything_but_green_does_not_pass(self):
        self.assertEqual([self.outcome(n) for n in ("red", "cancelled", "timeout", "no-push")],
                         ["failure", "cancelled", "timeout", "push"])

    def test_a_green_run_of_another_commit_or_branch_does_not_count(self):
        self.assertEqual(self.outcome("other-commit"), "timeout")

    def test_a_failed_lookup_is_retried(self):
        self.assertEqual(self.outcome("hiccup"), "success")

    def test_an_existing_green_run_is_used_without_a_push(self):
        self.assertEqual((self.outcome("already-green"), self.out["already-green"]["resumed"]), ("success", True))
        self.assertEqual(self.out["already-green"]["branch"], "")

    def test_retrying_a_red_commit_waits_for_a_new_run(self):
        self.assertEqual((self.outcome("retry-after-red"), self.out["retry-after-red"]["id"]), ("success", 8))

    def test_main_gets_the_tested_commit_and_is_never_forced_back(self):
        self.assertEqual(self.out["publish"], {"ok": True, "main": self.out["sha"]})
        self.assertEqual(self.out["backwards"], {"ok": False, "main": self.out["sha"]})


if __name__ == "__main__":
    unittest.main()
