param(
    [string]$Message = "update app",
    # Multi-line messages (e.g. with a Co-Authored-By trailer): write them to a
    # file OUTSIDE this repo and pass -MessageFile, since 'git add -A' would
    # sweep a same-repo message file into the commit.
    [string]$MessageFile,
    # Untracked files abort the deploy by default so stray scratch files never
    # get swept into a commit. Pass this once you've checked the list.
    [switch]$IncludeUntracked,
    [switch]$SkipChecks,
    # Runs the version bump/sync and the gates, then stops before git add.
    [switch]$DryRun,
    # Longest wait for buildq's test lock, per heavy step (WIRING.md). 360 s covers
    # Tab5's longest suite; three waits can exceed an agent's 10-minute foreground
    # limit, so run deploy in the background or pass a smaller value.
    [int]$LockWaitSec = 360
)

# Keep this file pure ASCII: Windows PowerShell 5.1 reads a BOM-less script as
# ANSI, so curly quotes or dashes would corrupt it.

Set-Location $PSScriptRoot
$utf8NoBom = New-Object System.Text.UTF8Encoding $false
$appJs     = Join-Path $PSScriptRoot 'app.js'
$indexHtml = Join-Path $PSScriptRoot 'index.html'

# Status file for a dashboard tile (DEVELOPMENT.md, "Release status file"). Display only.
. (Join-Path $PSScriptRoot 'scripts\release_status.ps1')

function Fail($msg, $where) { Stop-ReleaseStatus 'failed' $where; Write-Host $msg -ForegroundColor Red; exit 1 }

$status = git status --porcelain
if (-not $status) {
    Write-Host "Nothing to commit - working tree is clean." -ForegroundColor Yellow
    exit 0
}

# --- Untracked-file guard ------------------------------------------------------
$untracked = @(git ls-files --others --exclude-standard)
if ($untracked.Count -gt 0 -and -not $IncludeUntracked) {
    Write-Host "Untracked files would be committed:" -ForegroundColor Yellow
    $untracked | ForEach-Object { Write-Host "  $_" }
    Fail "Move/delete anything that isn't part of this change, or re-run with -IncludeUntracked."
}

$changed = @(git diff --name-only HEAD) + $untracked

# --- Notes-only releases -----------------------------------------------------------
# When every file going out (this change plus unpushed commits) is one the site never
# serves and the heavy checks never read (*.md, audit/, docs/; see _config.yml), the
# browser and emulator steps can't be affected: run the quick gates only. Anything
# else, including scripts/ and test/, runs everything.
$outgoing = @($changed) + @(git diff --name-only origin/main HEAD 2>$null)
$notesOnly = @($outgoing | Where-Object { $_ -and -not ($_ -like '*.md' -or $_ -like 'audit/*' -or $_ -like 'docs/*') }).Count -eq 0

# --- Version bump + cache-busting sync -------------------------------------------
# Any code change bumps APP_VERSION (minor +1) unless it was already bumped by
# hand in this change; then every ?v= in index.html is synced to it. The
# app.js?v= value is what the in-app update toast compares, so this is what
# tells already-open apps that a new build exists.
$codeFiles = @('app.js', 'style.css', 'storage.js', 'game-logic.js', 'data-logic.js', 'bootstrap.js', 'sw.js', 'index.html', 'review.html')
$codeChanged = @($changed | Where-Object { $codeFiles -contains $_ }).Count -gt 0

$appText = [System.IO.File]::ReadAllText($appJs)
$verRegex = "const APP_VERSION = '(\d+)\.(\d+)';"
$m = [regex]::Match($appText, $verRegex)
if (-not $m.Success) { Fail "Couldn't find APP_VERSION in app.js." }
$version = "$($m.Groups[1].Value).$($m.Groups[2].Value)"

if ($codeChanged) {
    $headApp = (git show HEAD:app.js) -join "`n"
    $hm = [regex]::Match($headApp, $verRegex)
    $headVersion = if ($hm.Success) { "$($hm.Groups[1].Value).$($hm.Groups[2].Value)" } else { "" }
    if ($version -eq $headVersion) {
        $major = [int]$m.Groups[1].Value
        $minor = [int]$m.Groups[2].Value + 1
        $version = "$major.$minor"
        $appText = [regex]::Replace($appText, $verRegex, "const APP_VERSION = '$version';")
        [System.IO.File]::WriteAllText($appJs, $appText, $utf8NoBom)
        Write-Host "Bumped APP_VERSION $headVersion -> $version" -ForegroundColor Cyan
    } else {
        Write-Host "APP_VERSION already bumped to $version in this change" -ForegroundColor Cyan
    }
}

$html = [System.IO.File]::ReadAllText($indexHtml)
$synced = [regex]::Replace($html, '(\.(?:js|css)\?v=)[^"'']+', ('${1}' + $version))
if ($synced -ne $html) {
    [System.IO.File]::WriteAllText($indexHtml, $synced, $utf8NoBom)
    Write-Host "Synced index.html ?v= strings to $version" -ForegroundColor Cyan
}
$vs = [regex]::Matches([System.IO.File]::ReadAllText($indexHtml), '\.(?:js|css)\?v=([^"'']+)') | ForEach-Object { $_.Groups[1].Value } | Select-Object -Unique
if (@($vs).Count -ne 1 -or $vs -ne $version) { Fail "index.html ?v= strings don't all match APP_VERSION $version : $($vs -join ', ')" }

# Keep the bootstrap fallback and offline shell on the same build as the page.
foreach ($name in @('bootstrap.js','sw.js','review.html')) {
    $path = Join-Path $PSScriptRoot $name
    $text = [System.IO.File]::ReadAllText($path)
    $text = [regex]::Replace($text, '(\?v=)\d+\.\d+', ('${1}' + $version))
    $text = [regex]::Replace($text, 'disney-practice-\d+\.\d+', ('disney-practice-' + $version))
    if ($name -eq 'bootstrap.js') { $text = [regex]::Replace($text, "\|\| '\d+\.\d+'", ("|| '" + $version + "'")) }
    [System.IO.File]::WriteAllText($path, $text, $utf8NoBom)
}

# --- Tree fingerprint ------------------------------------------------------------
# The exact tree 'git add -A' would commit, built in a throwaway index. Compared
# again before staging: an edit made while the gates ran (another session working
# in this folder) was never checked and must not ride along (2026-12-17: a docs
# release pushed half-built code that way).
function Get-TreeFingerprint {
    $tmpIndex = [System.IO.Path]::GetTempFileName()
    Copy-Item (git rev-parse --git-path index) $tmpIndex -Force
    $env:GIT_INDEX_FILE = $tmpIndex
    try { git add -A 2>$null | Out-Null; return (git write-tree) }
    finally { Remove-Item Env:GIT_INDEX_FILE; Remove-Item $tmpIndex -Force -ErrorAction SilentlyContinue }
}
$treeAtStart = Get-TreeFingerprint

# --- Gates -----------------------------------------------------------------------
Start-ReleaseStatus $version $DryRun.IsPresent
if (-not $SkipChecks) {
    Enter-ReleaseStep 'quick'
    if (@($changed | Where-Object { $_ -like 'questions/*' }).Count -gt 0) {
        Write-Host "Validating question corpus..." -ForegroundColor Cyan
        python scripts/validate_corpus.py
        if ($LASTEXITCODE -ne 0) { Fail "Corpus validation failed - fix the errors above before deploying." }
    }
    Write-Host "Checking question audit evidence and scheduled rechecks..." -ForegroundColor Cyan
    # QUESTION_AUDIT.md rule 7: an overdue recheck blocks only releases that change
    # questions (including unpushed commits); a code-only release just warns.
    $contentFiles = @($changed) + @(git diff --name-only origin/main HEAD 2>$null)
    if (@($contentFiles | Where-Object { $_ -like 'questions/*' }).Count -gt 0) {
        python scripts/question_audit.py check
    } else {
        python scripts/question_audit.py check --allow-overdue
    }
    if ($LASTEXITCODE -ne 0) { Fail "Question audit gate failed - see QUESTION_AUDIT.md." }
    if (Get-Command node -ErrorAction SilentlyContinue) {
        Write-Host "Running unit tests..." -ForegroundColor Cyan
        $testOut = node --test --test-reporter=dot test/game-logic.test.js test/storage.test.js test/admin.test.js
        $testCode = $LASTEXITCODE
        $testOut | ForEach-Object { Write-Host "  $_" }
        if ($testCode -ne 0) { Fail "Unit tests failed - run 'node --test test/game-logic.test.js' for details." }
    } else {
        Fail "node is required for release checks."
    }
    python -m unittest discover -s test -p 'test_*.py'
    if ($LASTEXITCODE -ne 0) { Fail "Content-tool tests failed." }
    Complete-ReleaseStep

    # buildq test lock (C:\buildq\WIRING.md): the browser and emulator checks are
    # heavy (Chromium/WebKit, Java), so each takes the shared test lock and other
    # projects' timing-sensitive tests on this PC never run alongside them. If
    # buildq is missing, broken or switched off, they run unlocked as before.
    try { . 'C:\buildq\tools\lock.ps1' }
    catch { Write-Warning "buildq: $($_.Exception.Message) (running without the test lock)" }
    function Invoke-Heavy([string]$what, [scriptblock]$cmd) {
        $bq = $null
        Enter-ReleaseStep $what -Waiting
        if (Get-Command Enter-BuildqLock -ErrorAction SilentlyContinue) {
            try { $bq = Enter-BuildqLock -Project 'disneytrivia' -What $what -MaxWaitSec $LockWaitSec }
            catch { Write-Warning "buildq: $($_.Exception.Message) (running without the test lock)" }
        }
        if ($bq -and $bq.TimedOut) {
            Write-Host "buildq: QUEUE BUSY - '$what' did NOT run; nothing was committed or pushed. Wait a few minutes and run deploy.ps1 again." -ForegroundColor Yellow
            Stop-ReleaseStatus 'queue-busy'
            exit 75
        }
        $code = 1
        Enter-ReleaseStep $what
        try { & $cmd | ForEach-Object { Write-Host $_; Add-ReleaseLine $_ }; $code = $LASTEXITCODE }
        finally { if ($bq) { [void](Exit-BuildqLock $bq) } }
        if ($code -eq 0) { Complete-ReleaseStep }
        return $code
    }
    if ($notesOnly) {
        Write-Host "Notes-only release (*.md, audit/, docs/): browser and emulator checks skipped." -ForegroundColor Cyan
    } else {
        if ((Invoke-Heavy 'visual' { python scripts/visual_check.py }) -ne 0) { Fail "Isolated browser checks failed." }
        if ((Invoke-Heavy 'visual-webkit' { python scripts/visual_check.py --browser webkit }) -ne 0) { Fail "WebKit browser checks failed." }
        if ((Invoke-Heavy 'emulator' { npm.cmd run test:emulator }) -ne 0) { Fail "Firestore emulator checks failed. Run npm ci and install Java 21 first." }
    }
}

if ($DryRun) {
    Stop-ReleaseStatus 'checked'
    Write-Host "Dry run complete (v$version) - nothing staged or committed." -ForegroundColor Green
    exit 0
}

# --- Commit + push ----------------------------------------------------------------
if ((Get-TreeFingerprint) -ne $treeAtStart) {
    Fail "Files changed while the checks ran, so the tree is not the one that was checked. Nothing was committed; rerun once the other work is finished." commit
}
Write-Host "Staging changes..." -ForegroundColor Cyan
git add -A
if ($LASTEXITCODE -ne 0) { Fail "git add failed." commit }

if ($MessageFile) {
    if (-not (Test-Path $MessageFile)) { Fail "Message file not found: $MessageFile" commit }
    Write-Host "Committing (message from $MessageFile)" -ForegroundColor Cyan
    git commit -F $MessageFile
} else {
    Write-Host "Committing: $Message" -ForegroundColor Cyan
    git commit -m $Message
}
if ($LASTEXITCODE -ne 0) { Fail "git commit failed." commit }

Write-Host "Pushing to main..." -ForegroundColor Cyan
git push
if ($LASTEXITCODE -ne 0) { Fail "git push failed." push }

Stop-ReleaseStatus 'released'
Write-Host "Deployed v$version. GitHub Pages will update in ~1 minute." -ForegroundColor Green
Write-Host "https://milo9.github.io/dsny-trivia/" -ForegroundColor DarkGray
