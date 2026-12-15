<#
.SYNOPSIS
Syncs personal Grok Build skills, model-pinned read-only subagents, and tools into
~/.cursor/ (Grok Build Desktop App) on Windows (or pwsh on macOS/Linux).
Pass -IncludeLegacyGrokCli only if you also use the standalone legacy `grok` TUI (~/.grok/).

Each target root keeps a manifest (.grok-build-config.manifest) of what this script installed,
so anything later renamed or deleted in this repo is removed on the next run. Items you created
yourself are never touched, and folders not synced on a run (e.g. rules without -IncludeRules)
keep their entries.

.EXAMPLE
.\scripts\sync-global.ps1
.\scripts\sync-global.ps1 -IncludeRules
.\scripts\sync-global.ps1 -IncludeLegacyGrokCli
.\scripts\sync-global.ps1 -DryRun
#>
param(
    [switch]$IncludeRules,
    [switch]$IncludeLegacyGrokCli,
    [switch]$DryRun
)

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
$userHome = if ($env:USERPROFILE) { $env:USERPROFILE } else { $HOME }
$cursorHome = Join-Path $userHome ".cursor"
$grokHome = Join-Path $userHome ".grok"
$manifestName = ".grok-build-config.manifest"
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

function Write-Utf8NoBom {
    param([string]$FilePath, [string]$Content)
    $parentDir = Split-Path -Parent $FilePath
    if ($parentDir -and (-not (Test-Path -LiteralPath $parentDir -PathType Container))) {
        New-Item -ItemType Directory -Force -Path $parentDir | Out-Null
    }
    [System.IO.File]::WriteAllText($FilePath, $Content, $utf8NoBom)
}

function Remove-SyncedItem {
    param([string]$Path)
    $item = Get-Item -LiteralPath $Path -Force -ErrorAction SilentlyContinue
    if (-not $item) { return }
    if ($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) {
        # Delete the link itself: Windows PowerShell 5.1's Remove-Item -Recurse follows it into the target.
        if ($item.PSIsContainer) { [System.IO.Directory]::Delete($item.FullName) } else { [System.IO.File]::Delete($item.FullName) }
    } else {
        Remove-Item -LiteralPath $item.FullName -Recurse -Force
    }
}

function New-SyncState {
    return @{
        Installed = (New-Object 'System.Collections.Generic.List[string]')
        Dirs      = (New-Object 'System.Collections.Generic.List[string]')
    }
}

function Sync-Folder {
    param([string]$Source, [string]$Root, [string]$Sub, $State)
    $destination = Join-Path $Root $Sub
    $State.Dirs.Add($Sub)
    $items = @(Get-ChildItem -LiteralPath $Source)
    if ($DryRun) {
        Write-Host "[DryRun] Would sync $Sub : $Source -> $destination"
        foreach ($i in $items) { $State.Installed.Add("$Sub/$($i.Name)") }
        return
    }
    New-Item -ItemType Directory -Force -Path $destination | Out-Null
    foreach ($i in $items) {
        $target = Join-Path $destination $i.Name
        # Replace rather than merge, so files removed inside a skill folder do not linger.
        Remove-SyncedItem -Path $target
        Copy-Item -LiteralPath $i.FullName -Destination $target -Recurse -Force
        $State.Installed.Add("$Sub/$($i.Name)")
    }
    Write-Host "[OK] Synced $Sub -> $destination"
}

# Removes items the previous run installed that this repo no longer has, then rewrites the manifest.
function Save-Manifest {
    param([string]$Root, $State)
    $manifest = Join-Path $Root $manifestName
    $keep = New-Object 'System.Collections.Generic.List[string]'
    foreach ($x in $State.Installed) { $keep.Add($x) }
    if (Test-Path -LiteralPath $manifest -PathType Leaf) {
        foreach ($line in [System.IO.File]::ReadAllLines($manifest)) {
            $rel = $line.Trim()
            if (-not $rel) { continue }
            # Only ever touch plain <folder>/<item> entries inside the folders this script manages.
            if (($rel -cnotmatch '^(skills|agents|tools|rules)/[^/\\]+$') -or $rel.Contains('..')) { continue }
            $dir = $rel.Split('/')[0]
            if (-not $State.Dirs.Contains($dir)) { $keep.Add($rel); continue }
            if ($State.Installed.Contains($rel)) { continue }
            $target = Join-Path $Root $rel
            if (Get-Item -LiteralPath $target -Force -ErrorAction SilentlyContinue) {
                if ($DryRun) {
                    Write-Host "[DryRun] Would remove stale $target"
                } else {
                    Remove-SyncedItem -Path $target
                    Write-Host "[OK] Removed stale $target (no longer in grok-build-config)"
                }
            }
        }
    }
    if (-not $DryRun) {
        New-Item -ItemType Directory -Force -Path $Root | Out-Null
        $lines = @($keep | Sort-Object -Unique)
        [System.IO.File]::WriteAllLines($manifest, [string[]]$lines, $utf8NoBom)
    }
}

function Strip-Frontmatter {
    param([string]$Content)
    return ($Content -replace '(?s)\A---\r?\n.*?\r?\n---\r?\n*', '').TrimStart()
}

$cursorState = New-SyncState
Sync-Folder -Source (Join-Path $repoRoot "skills") -Root $cursorHome -Sub "skills" -State $cursorState
Sync-Folder -Source (Join-Path $repoRoot "agents") -Root $cursorHome -Sub "agents" -State $cursorState
Sync-Folder -Source (Join-Path $repoRoot "tools") -Root $cursorHome -Sub "tools" -State $cursorState

$grokState = New-SyncState
if ($IncludeLegacyGrokCli) {
    Sync-Folder -Source (Join-Path $repoRoot "skills") -Root $grokHome -Sub "skills" -State $grokState
    Sync-Folder -Source (Join-Path $repoRoot "agents") -Root $grokHome -Sub "agents" -State $grokState
    Sync-Folder -Source (Join-Path $repoRoot "tools") -Root $grokHome -Sub "tools" -State $grokState
}

if ($IncludeRules) {
    # Desktop App reads .mdc with YAML frontmatter
    Sync-Folder -Source (Join-Path $repoRoot "rules") -Root $cursorHome -Sub "rules" -State $cursorState

    # Only the standalone grok TUI reads plain *.md rules (in full, every session), so mirror the
    # two core rules into ~/.grok/rules only when opted in.
    if ($IncludeLegacyGrokCli) {
        $grokRulesDir = Join-Path $grokHome "rules"
        $grokState.Dirs.Add("rules")
        foreach ($coreFile in @("00-workflow-core.mdc", "05-coding-standards.mdc")) {
            $grokState.Installed.Add("rules/" + [System.IO.Path]::ChangeExtension($coreFile, ".md"))
        }
        if ($DryRun) {
            Write-Host "[DryRun] Would convert core rules (.md) -> $grokRulesDir"
        } else {
            New-Item -ItemType Directory -Force -Path $grokRulesDir | Out-Null
            foreach ($coreFile in @("00-workflow-core.mdc", "05-coding-standards.mdc")) {
                $srcPath = Join-Path (Join-Path $repoRoot "rules") $coreFile
                $dstPath = Join-Path $grokRulesDir ([System.IO.Path]::ChangeExtension($coreFile, ".md"))
                $plain = Strip-Frontmatter ([System.IO.File]::ReadAllText($srcPath))
                Write-Utf8NoBom -FilePath $dstPath -Content $plain
            }
            Write-Host "[OK] Synced core legacy CLI rules (.md) -> $grokRulesDir"
        }
    }
}

Save-Manifest -Root $cursorHome -State $cursorState
if ($IncludeLegacyGrokCli) {
    Save-Manifest -Root $grokHome -State $grokState
}

$desktopMcp = Join-Path $cursorHome "mcp.json"
if (-not (Test-Path -LiteralPath $desktopMcp)) {
    Write-Host ""
    Write-Host "[Next Step - Desktop App] No $desktopMcp found yet."
    Write-Host "Copy mcp.json.example to $desktopMcp and set YOUR_ADO_ORG_NAME."
}
if ($IncludeLegacyGrokCli) {
    $cliConfig = Join-Path $grokHome "config.toml"
    if (-not (Test-Path -LiteralPath $cliConfig)) {
        Write-Host ""
        Write-Host "[Next Step - Legacy grok CLI] No $cliConfig found yet."
        Write-Host "Copy config.toml.example to $cliConfig and set YOUR_ADO_ORG_NAME."
    }
}
