<#
.SYNOPSIS
Installs project-scoped rules, safety hooks, API runner, Bugbot rules, .cursorignore, and AGENTS.md into a target repository.

.EXAMPLE
.\scripts\init-repo.ps1 -TargetRepo C:\dev\my-dotnet-repo
.\scripts\init-repo.ps1 -TargetRepo C:\dev\my-react-repo -IncludeChromeMcp
.\scripts\init-repo.ps1 -TargetRepo C:\dev\my-work-repo -Force
#>
param(
    [Parameter(Mandatory = $true)]
    [string]$TargetRepo,
    [switch]$IncludeChromeMcp,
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
$targetTools = Join-Path $targetGrok "tools"
$targetLocal = Join-Path $targetGrok "local"
$targetRetros = Join-Path $targetGrok "retros"
$targetCursor = Join-Path $TargetRepo ".cursor"

New-Item -ItemType Directory -Force -Path $targetRules, $targetHooks, $targetTools, $targetLocal, $targetRetros, $targetCursor | Out-Null

# Rules, safety hooks, and secret-safe API runner (always safe to update)
Copy-Item -Path (Join-Path $repoRoot "rules\*") -Destination $targetRules -Force
Copy-Item -Path (Join-Path $repoRoot "hooks\hooks.json") -Destination (Join-Path $targetGrok "hooks.json") -Force
Copy-Item -Path (Join-Path $repoRoot "hooks\safety-guard.mjs") -Destination (Join-Path $targetHooks "safety-guard.mjs") -Force
Copy-Item -Path (Join-Path $repoRoot "tools\api-call.mjs") -Destination (Join-Path $targetTools "api-call.mjs") -Force
Write-Host "[OK] Installed rules, safety hook, and api-call.mjs -> $targetGrok"

# Preserve existing repo-specific templates unless -Force is passed
$templateCopies = @(
    @{ Src = "templates\AGENTS.md"; Dst = (Join-Path $TargetRepo "AGENTS.md") },
    @{ Src = "templates\.cursorignore"; Dst = (Join-Path $TargetRepo ".cursorignore") },
    @{ Src = "templates\BUGBOT.md"; Dst = (Join-Path $targetCursor "BUGBOT.md") },
    @{ Src = "templates\api-vars.example.json"; Dst = (Join-Path $targetGrok "api-vars.example.json") },
    @{ Src = "templates\retro-inbox.md"; Dst = (Join-Path $targetRetros "inbox.md") }
)

if ($IncludeChromeMcp) {
    $templateCopies += @{ Src = "templates\frontend-config.toml"; Dst = (Join-Path $targetGrok "config.toml") }
}

foreach ($item in $templateCopies) {
    if ((Test-Path $item.Dst) -and (-not $Force)) {
        Write-Host "[SKIP] Already exists (pass -Force to overwrite): $($item.Dst)"
    } else {
        Copy-Item -Path (Join-Path $repoRoot $item.Src) -Destination $item.Dst -Force
        Write-Host "[OK] Created $($item.Dst)"
    }
}

Write-Host ""
Write-Host "[Reminders]"
Write-Host "1. Add '.grok/local/' and '.grok/retros/inbox.md' to $TargetRepo\.gitignore"
Write-Host "2. Drop your Postman Environment export at $TargetRepo\.grok\local\postman.env.json"
Write-Host "3. Customize AGENTS.md + gold-standard paths in .grok/rules/05-coding-standards.mdc"
if ($IncludeChromeMcp) {
    Write-Host "4. In Chrome (v144+), enable chrome://inspect/#remote-debugging so /ui-review can attach to your signed-in tab"
}
