<#
.SYNOPSIS
Syncs personal Grok Build skills, model-pinned subagents, and tools into BOTH
~/.cursor/ (Grok Build Desktop App) and ~/.grok/ (grok CLI/TUI) on Windows.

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
$cursorHome = Join-Path $env:USERPROFILE ".cursor"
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

function Strip-Frontmatter {
    param([string]$Content)
    return ($Content -replace '(?s)\A---\r?\n.*?\r?\n---\r?\n*', '').TrimStart()
}

# Sync to BOTH Desktop App (~/.cursor/) and CLI (~/.grok/)
foreach ($targetRoot in @($cursorHome, $grokHome)) {
    Sync-Folder -Source (Join-Path $repoRoot "skills") -Destination (Join-Path $targetRoot "skills") -Label "skills"
    Sync-Folder -Source (Join-Path $repoRoot "agents") -Destination (Join-Path $targetRoot "agents") -Label "agents"
    Sync-Folder -Source (Join-Path $repoRoot "tools") -Destination (Join-Path $targetRoot "tools") -Label "tools"
}

if ($IncludeRules) {
    # Desktop App reads .mdc with YAML frontmatter
    Sync-Folder -Source (Join-Path $repoRoot "rules") -Destination (Join-Path $cursorHome "rules") -Label "rules (.mdc)"

    # grok CLI reads plain *.md (ignores .mdc); mirror only the 2 small core rules to avoid token bloat
    $grokRulesDir = Join-Path $grokHome "rules"
    if ($DryRun) {
        Write-Host "[DryRun] Would convert core rules (.md) -> $grokRulesDir"
    } else {
        New-Item -ItemType Directory -Force -Path $grokRulesDir | Out-Null
        foreach ($coreFile in @("00-workflow-core.mdc", "05-coding-standards.mdc")) {
            $srcPath = Join-Path (Join-Path $repoRoot "rules") $coreFile
            $dstName = [System.IO.Path]::ChangeExtension($coreFile, ".md")
            $dstPath = Join-Path $grokRulesDir $dstName
            $plain = Strip-Frontmatter (Get-Content -Raw -Path $srcPath)
            Set-Content -Path $dstPath -Value $plain -Encoding UTF8
        }
        Write-Host "[OK] Synced core CLI rules (.md) -> $grokRulesDir"
    }
}

$desktopMcp = Join-Path $cursorHome "mcp.json"
$cliConfig = Join-Path $grokHome "config.toml"
if (-not (Test-Path $desktopMcp)) {
    Write-Host ""
    Write-Host "[Next Step - Desktop App] No $desktopMcp found yet."
    Write-Host "Copy mcp.json.example to $desktopMcp and set YOUR_ADO_ORG_NAME."
}
if (-not (Test-Path $cliConfig)) {
    Write-Host ""
    Write-Host "[Next Step - grok CLI] No $cliConfig found yet."
    Write-Host "Copy config.toml.example to $cliConfig and set YOUR_ADO_ORG_NAME."
}
