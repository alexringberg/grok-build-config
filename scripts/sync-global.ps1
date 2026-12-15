<#
.SYNOPSIS
Syncs personal Grok Build skills and model-pinned subagents into ~/.grok/ on Windows.

.EXAMPLE
.\scripts\sync-global.ps1
.\scripts\sync-global.ps1 -IncludeRules
.\scripts\sync-global.ps1 -DryRun
#>
param(
    [switch]$IncludeRules,
    [switch]$DryRun
)

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
$grokHome = Join-Path $env:USERPROFILE ".grok"

function Sync-Folder {
    param([string]$Source, [string]$Destination, [string]$Label)
    if ($DryRun) {
        Write-Host "[DryRun] Would sync $Label : $Source -> $Destination"
        return
    }
    New-Item -ItemType Directory -Force -Path $Destination | Out-Null
    Copy-Item -Path (Join-Path $Source "*") -Destination $Destination -Recurse -Force
    Write-Host "[OK] Synced $Label -> $Destination"
}

Sync-Folder -Source (Join-Path $repoRoot "skills") -Destination (Join-Path $grokHome "skills") -Label "skills"
Sync-Folder -Source (Join-Path $repoRoot "agents") -Destination (Join-Path $grokHome "agents") -Label "agents"
Sync-Folder -Source (Join-Path $repoRoot "tools") -Destination (Join-Path $grokHome "tools") -Label "tools"

if ($IncludeRules) {
    Sync-Folder -Source (Join-Path $repoRoot "rules") -Destination (Join-Path $grokHome "rules") -Label "rules"
}

$configPath = Join-Path $grokHome "config.toml"
if (-not (Test-Path $configPath)) {
    Write-Host ""
    Write-Host "[Next Step] No $configPath found yet."
    Write-Host "Copy config.toml.example to $configPath and set YOUR_ADO_ORG_NAME."
}
