<#
.SYNOPSIS
Installs project-scoped rules, safety hooks, Bugbot rules, and AGENTS.md into a target repository.

.EXAMPLE
.\scripts\init-repo.ps1 -TargetRepo C:\dev\my-work-repo
.\scripts\init-repo.ps1 -TargetRepo C:\dev\my-work-repo -Force
#>
param(
    [Parameter(Mandatory = $true)]
    [string]$TargetRepo,
    [switch]$Force
)

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot

if (-not (Test-Path $TargetRepo)) {
    throw "TargetRepo does not exist: $TargetRepo"
}

$targetGrok = Join-Path $TargetRepo ".grok"
$targetRules = Join-Path $targetGrok "rules"
$targetHooks = Join-Path $targetGrok "hooks"
$targetRetros = Join-Path $targetGrok "retros"
$targetCursor = Join-Path $TargetRepo ".cursor"

New-Item -ItemType Directory -Force -Path $targetRules, $targetHooks, $targetRetros, $targetCursor | Out-Null

# Rules & safety hooks (always safe to update)
Copy-Item -Path (Join-Path $repoRoot "rules\*") -Destination $targetRules -Force
Copy-Item -Path (Join-Path $repoRoot "hooks\hooks.json") -Destination (Join-Path $targetGrok "hooks.json") -Force
Copy-Item -Path (Join-Path $repoRoot "hooks\safety-guard.mjs") -Destination (Join-Path $targetHooks "safety-guard.mjs") -Force
Write-Host "[OK] Installed rules and safety hook -> $targetGrok"

# Preserve existing repo-specific templates unless -Force is passed
$templateCopies = @(
    @{ Src = "templates\AGENTS.md"; Dst = (Join-Path $TargetRepo "AGENTS.md") },
    @{ Src = "templates\BUGBOT.md"; Dst = (Join-Path $targetCursor "BUGBOT.md") },
    @{ Src = "templates\retro-inbox.md"; Dst = (Join-Path $targetRetros "inbox.md") }
)

foreach ($item in $templateCopies) {
    if ((Test-Path $item.Dst) -and (-not $Force)) {
        Write-Host "[SKIP] Already exists (pass -Force to overwrite): $($item.Dst)"
    } else {
        Copy-Item -Path (Join-Path $repoRoot $item.Src) -Destination $item.Dst -Force
        Write-Host "[OK] Created $($item.Dst)"
    }
}

Write-Host ""
Write-Host "[Reminder] Add '.grok/retros/inbox.md' to $TargetRepo\.gitignore and customize AGENTS.md + gold-standard paths in .grok/rules/05-coding-standards.mdc."
