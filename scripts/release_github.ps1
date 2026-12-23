# Tests a release commit on GitHub before main moves. Dot-sourced by deploy.ps1; how it
# works: DEVELOPMENT.md ("Verification"). Keep this file pure ASCII (see deploy.ps1).

$ReleaseRepo = 'Milo9/dsny-trivia'
$ReleaseTestBranch = 'release-test'   # ours alone, so it may be force-pushed; main never is
$ReleasePollSec = 20

# Signed in through gh when that works, else without an account (the repo is public;
# 60 requests an hour): an expired gh token must not stop a release.
function Invoke-GitHubApi([string]$path) {
    $gh = (Get-Command gh -ErrorAction SilentlyContinue).Source
    if (-not $gh) { $gh = 'C:\Program Files\GitHub CLI\gh.exe' }
    if (Test-Path $gh) {
        $out = & $gh api $path 2>$null
        if ($LASTEXITCODE -eq 0) { return (($out -join "`n") | ConvertFrom-Json) }
    }
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    return (Invoke-RestMethod "https://api.github.com/$path" -TimeoutSec 30 -UseBasicParsing)
}

# "App checks" runs of exactly this commit on the test branch, newest first.
function Get-ReleaseTestRuns([string]$sha) {
    $r = Invoke-GitHubApi "repos/$ReleaseRepo/actions/workflows/checks.yml/runs?head_sha=$sha&branch=$ReleaseTestBranch&event=push&per_page=20"
    return @($r.workflow_runs | Where-Object { $_ -and $_.head_sha -eq $sha -and $_.head_branch -eq $ReleaseTestBranch } | Sort-Object id -Descending)
}

# Returns @{ Outcome; Url; Id; Resumed }. Outcome: success, any other GitHub conclusion
# (failure, cancelled, ...), 'push' (the test branch could not be pushed) or 'timeout'.
# Only 'success' may be released. A run already going or green for this commit is used.
function Test-ReleaseOnGitHub([string]$sha, [int]$waitMin, [scriptblock]$onPoll = {}) {
    $old = @()
    try { $old = @(Get-ReleaseTestRuns $sha) } catch { Write-Warning "GitHub: $($_.Exception.Message)" }
    $use = @($old | Where-Object { $_.status -ne 'completed' -or $_.conclusion -eq 'success' })
    $spent = @($old | Where-Object { $_.status -eq 'completed' -and $_.conclusion -ne 'success' } | ForEach-Object { $_.id })
    $resumed = $use.Count -gt 0
    if (-not $resumed) {
        # Pushing a commit the branch already has starts nothing: delete the branch first.
        if ("$(git ls-remote origin "refs/heads/$ReleaseTestBranch")".StartsWith($sha)) { git push --quiet origin --delete $ReleaseTestBranch | Out-Host }
        git push --quiet --force origin "${sha}:refs/heads/$ReleaseTestBranch" | Out-Host
        if ($LASTEXITCODE -ne 0) { return @{ Outcome = 'push'; Url = $null; Id = $null; Resumed = $false } }
    }
    $end = (Get-Date).AddMinutes($waitMin); $run = $null; $told = $false
    while ($true) {
        try {
            $run = @(Get-ReleaseTestRuns $sha | Where-Object { $spent -notcontains $_.id })[0]
            if ($run -and -not $told) { Write-Host "  $($run.html_url)"; $told = $true }
            if ($run -and $run.status -eq 'completed') { return @{ Outcome = "$($run.conclusion)"; Url = $run.html_url; Id = $run.id; Resumed = $resumed } }
        } catch { Write-Warning "GitHub: $($_.Exception.Message) (still trying)" }
        if ((Get-Date) -ge $end) { return @{ Outcome = 'timeout'; Url = $run.html_url; Id = $run.id; Resumed = $resumed } }
        & $onPoll
        Start-Sleep -Seconds $ReleasePollSec
    }
}

# What failed, from the run's annotations (visual_check.py publishes its failed checks there).
function Show-ReleaseTestFailure($id) {
    try {
        foreach ($job in (Invoke-GitHubApi "repos/$ReleaseRepo/actions/runs/$id/jobs").jobs) {
            foreach ($s in $job.steps) { if ($s.conclusion -eq 'failure') { Write-Host "  failed step: $($s.name)" -ForegroundColor Red } }
            foreach ($a in (Invoke-GitHubApi "repos/$ReleaseRepo/check-runs/$($job.id)/annotations")) {
                if ($a.annotation_level -eq 'failure') { Write-Host "  $($a.message)" -ForegroundColor Red }
            }
        }
    } catch { Write-Warning "GitHub: $($_.Exception.Message)" }
}

# Moves main to this exact commit, whatever HEAD is by now. Never forced: if main has
# moved on in the meantime, git refuses and nothing changes.
function Publish-ReleaseCommit([string]$sha) {
    git push --quiet origin "${sha}:refs/heads/main" | Out-Host
    return ($LASTEXITCODE -eq 0)
}
