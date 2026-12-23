# Release status for a dashboard tile. Dot-sourced by deploy.ps1; format and reader rules
# in DEVELOPMENT.md ("Release status file"). Display only: every function swallows its own
# errors, so a full disk or a locked file can never fail a release.
# Keep this file pure ASCII (see deploy.ps1).

$ReleaseSteps = @('quick', 'github')   # this run's steps, in order; set by Start-ReleaseStatus
$ReleaseAllSteps = @('quick', 'visual', 'visual-webkit', 'emulator', 'github')
$ReleaseStatusDir  = Join-Path $PSScriptRoot '..\artifacts'
$ReleaseStatusFile = Join-Path $ReleaseStatusDir 'release-status.json'
$ReleaseTimingFile = Join-Path $ReleaseStatusDir 'release-timings.json'   # ours only: {step: {secs: [...], checks: n}}
$ReleaseRun = $null

function Get-ReleaseUnix { [DateTimeOffset]::UtcNow.ToUnixTimeSeconds() }

function Write-ReleaseJson([string]$file, $value, [int]$tries = 1) {
    # Whole-file swap, so a reader never sees half a file, nor (as Move-Item -Force
    # allows) a moment without one. A reader holding it open can block the swap: -tries.
    $tmp = "$file.$PID.tmp"
    [IO.File]::WriteAllText($tmp, ($value | ConvertTo-Json -Depth 6 -Compress))
    for ($i = 1; ; $i++) {
        try {
            if ([IO.File]::Exists($file)) { [IO.File]::Replace($tmp, $file, [NullString]::Value) }
            else { [IO.File]::Move($tmp, $file) }
            return
        } catch { if ($i -ge $tries) { throw }; Start-Sleep -Milliseconds 100 }
    }
}

function Write-ReleaseStatus([int]$tries = 1) {
    $r = $script:ReleaseRun
    $now = Get-ReleaseUnix
    $step = $null; $pct = $null; $eta = $null
    if ($r.Step) {
        $i = [array]::IndexOf($ReleaseSteps, $r.Step)
        $t = $r.Timings[$r.Step]
        $step = [ordered]@{ name = $r.Step; index = $i + 1; count = $ReleaseSteps.Count; since = $r.StepSince
                            done = $r.Done; total = $(if ($t -and $t.checks) { [math]::Max([int]$t.checks, $r.Done) } else { $null }) }
        # Time-based, from the median of each step's last passes: checks vary from
        # milliseconds to seconds, so a count makes a poor clock. Unknown until every
        # step has passed once.
        $all = 0.0; $before = 0.0; $known = $true
        foreach ($s in $ReleaseSteps) {
            if (-not $r.Timings[$s]) { $known = $false; break }
            $v = @($r.Timings[$s].secs | Sort-Object); $m = [double]$v[[math]::Floor(($v.Count - 1) / 2)]
            $all += $m
            if ([array]::IndexOf($ReleaseSteps, $s) -lt $i) { $before += $m }
            if ($s -eq $r.Step) { $mine = $m }
        }
        if ($known -and $all -gt 0) {
            $spent = if ($r.State -eq 'running') { [math]::Min($now - $r.StepSince, $mine) } else { 0 }
            $pct = [int][math]::Min(99, [math]::Floor(100 * ($before + $spent) / $all))
            if ($r.State -eq 'running') { $eta = [long]($now + [math]::Ceiling($all - $before - $spent)) }
        }
    }
    Write-ReleaseJson $ReleaseStatusFile ([ordered]@{
        v = 1; project = 'disneytrivia'; state = $r.State; version = $r.Version; dry_run = $r.DryRun
        pid = $PID; pid_start = $r.PidStart; since = $r.Since; updated = $now
        step = $step; pct = $pct; eta = $eta; last = $r.Last; released = $r.Released }) $tries
    $r.Written = $now
}

function Start-ReleaseStatus([string]$version, [bool]$dryRun, [string[]]$steps) {
    try {
        if ($steps) { $script:ReleaseSteps = $steps }
        [void](New-Item -ItemType Directory -Force $ReleaseStatusDir)
        $last = $null; $released = $null; $timings = @{}
        try {
            $old = Get-Content -Raw -ErrorAction Stop $ReleaseStatusFile | ConvertFrom-Json
            $last = $old.last; $released = $old.released
        } catch { }
        try {
            $saved = Get-Content -Raw -ErrorAction Stop $ReleaseTimingFile | ConvertFrom-Json
            foreach ($s in $ReleaseAllSteps) { if ($saved.$s) { $timings[$s] = @{ secs = @($saved.$s.secs); checks = $saved.$s.checks } } }
        } catch { }
        $start = [DateTimeOffset]::new((Get-Process -Id $PID).StartTime).ToUnixTimeSeconds()
        $script:ReleaseRun = @{ Version = $version; DryRun = $dryRun; State = 'running'; Since = (Get-ReleaseUnix); PidStart = $start
                                Step = $null; StepSince = $null; Done = 0; Waited = 0; Timings = $timings; Last = $last; Released = $released; Written = 0 }
        Write-ReleaseStatus
    } catch { }
}

# -Waiting: queued for buildq's test lock. Call again without it once the step really starts.
function Enter-ReleaseStep([string]$name, [switch]$Waiting) {
    try {
        $r = $script:ReleaseRun; if (-not $r) { return }
        $now = Get-ReleaseUnix
        if ($r.State -eq 'waiting') { $r.Waited += $now - $r.StepSince }
        $r.Step = $name; $r.StepSince = $now; $r.Done = 0
        $r.State = if ($Waiting) { 'waiting' } else { 'running' }
        Write-ReleaseStatus
    } catch { }
}

# One line of a step's output. Counts finished checks: "  PASS  ..." from visual_check.py,
# "... (12.3ms)" from node's test reporter. Writes at most once a second.
function Add-ReleaseLine([string]$line) {
    try {
        $r = $script:ReleaseRun; if (-not $r) { return }
        if ($line -match '^\s+(PASS|FAIL)\s' -or $line -match '\(\d+(\.\d+)?ms\)\s*$') { $r.Done++ }
        if ((Get-ReleaseUnix) -gt $r.Written) { Write-ReleaseStatus }
    } catch { }
}

# The current step passed: remember how long it took, for the next run's estimate.
# -NoTiming: it was partly done before this run, so its time says nothing.
function Complete-ReleaseStep([switch]$NoTiming) {
    try {
        $r = $script:ReleaseRun; if (-not $r -or -not $r.Step) { return }
        if ($NoTiming) { $r.Step = $null; return }
        $old = if ($r.Timings[$r.Step]) { @($r.Timings[$r.Step].secs) } else { @() }
        $r.Timings[$r.Step] = @{ secs = @(@((Get-ReleaseUnix) - $r.StepSince) + $old | Select-Object -First 5); checks = $r.Done }
        $r.Step = $null   # a failure from here to the next step is not this step's
        Write-ReleaseJson $ReleaseTimingFile $r.Timings
    } catch { }
}

# outcome: released | failed | queue-busy. A dry run releases nothing, so it leaves `last` alone.
# -Where names a failure outside the counted steps (commit, push); otherwise the current step.
function Stop-ReleaseStatus([string]$outcome, [string]$where) {
    try {
        $r = $script:ReleaseRun; if (-not $r) { return }
        $now = Get-ReleaseUnix
        if ($r.State -eq 'waiting') { $r.Waited += $now - $r.StepSince }
        if (-not $r.DryRun) { $r.Last = [ordered]@{ version = $r.Version; outcome = $outcome; end = $now; secs = $now - $r.Since; waited_secs = $r.Waited
                              step = $(if ($outcome -in 'failed', 'queue-busy') { if ($where) { $where } else { $r.Step } } else { $null }) } }
        if ($outcome -eq 'released') { $r.Released = [ordered]@{ version = $r.Version; end = $now } }
        $r.State = 'idle'; $r.Step = $null
        Write-ReleaseStatus 20   # this one must land: dropped, a finished run would look killed
        $script:ReleaseRun = $null
    } catch { }
}
