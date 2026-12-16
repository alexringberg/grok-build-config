<#
.SYNOPSIS
Installs project-scoped rules, read-only subagents, safety hooks, API runner, Bugbot rules,
.cursorignore, and AGENTS.md into a target repository for Grok Build Desktop and integrated CLI (.cursor/).
Automatically updates .gitignore and git info/exclude (worktree-safe) so local secrets cannot be committed.
Pass -IncludeLegacyGrokCli only if you also use the standalone legacy `grok` TUI.

.EXAMPLE
.\scripts\init-repo.ps1 -TargetRepo C:\dev\my-dotnet-repo
.\scripts\init-repo.ps1 -TargetRepo C:\dev\my-react-repo -IncludeChromeMcp
.\scripts\init-repo.ps1 -TargetRepo C:\dev\my-work-repo -Force
.\scripts\init-repo.ps1 -TargetRepo C:\dev\my-work-repo -IncludeLegacyGrokCli
#>
param(
    [Parameter(Mandatory = $true)]
    [string]$TargetRepo,
    [switch]$IncludeChromeMcp,
    [switch]$IncludeLegacyGrokCli,
    [switch]$Force
)

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

if (-not (Test-Path -LiteralPath $TargetRepo -PathType Container)) {
    throw "TargetRepo does not exist or is not a directory: $TargetRepo"
}

$TargetRepo = (Resolve-Path -LiteralPath $TargetRepo).Path

function Write-Utf8NoBom {
    param([string]$FilePath, [string]$Content)
    $parentDir = Split-Path -Parent $FilePath
    if ($parentDir -and (-not (Test-Path -LiteralPath $parentDir -PathType Container))) {
        New-Item -ItemType Directory -Force -Path $parentDir | Out-Null
    }
    [System.IO.File]::WriteAllText($FilePath, $Content, $utf8NoBom)
}

function Strip-Frontmatter {
    param([string]$Content)
    return ($Content -replace '(?s)\A---\r?\n.*?\r?\n---\r?\n*', '').TrimStart()
}

function Ensure-IgnoreEntries {
    param([string]$FilePath, [string[]]$Entries)
    $raw = ""
    $existingLines = @()
    if (Test-Path -LiteralPath $FilePath -PathType Leaf) {
        $raw = [System.IO.File]::ReadAllText($FilePath)
        $existingLines = $raw -split "\r?\n"
    }
    $toAdd = @()
    foreach ($entry in $Entries) {
        $found = $false
        foreach ($line in $existingLines) {
            if ($line -ceq $entry) {
                $found = $true
                break
            }
        }
        if (-not $found) {
            $toAdd += $entry
        }
    }
    if ($toAdd.Count -gt 0) {
        $eol = if ($raw.Contains("`r`n")) { "`r`n" } else { "`n" }
        $prefix = ""
        if ($raw.Length -gt 0 -and (-not $raw.EndsWith("`n"))) {
            $prefix = $eol
        }
        $block = $prefix + $eol + "# Grok Build / Cursor local secrets, ticket plans & retro inbox" + $eol + ($toAdd -join $eol) + $eol
        Write-Utf8NoBom -FilePath $FilePath -Content ($raw + $block)
        Write-Host "[OK] Added ignore entries to $FilePath : $($toAdd -join ', ')"
    }
}

function Resolve-GitExcludePath {
    param([string]$RepoDir)
    $gitPath = Join-Path $RepoDir ".git"
    if (-not (Test-Path -LiteralPath $gitPath)) {
        return $null
    }
    $gitCmd = Get-Command git -ErrorAction SilentlyContinue
    if ($gitCmd) {
        $resolved = (& git -C $RepoDir rev-parse --git-path info/exclude 2>$null)
        if ($LASTEXITCODE -eq 0 -and $resolved) {
            $candidate = $resolved.Trim()
            if (-not [System.IO.Path]::IsPathRooted($candidate)) {
                $candidate = Join-Path $RepoDir $candidate
            }
            return $candidate
        }
    }
    if (Test-Path -LiteralPath $gitPath -PathType Container) {
        return Join-Path $gitPath "info\exclude"
    }
    return $null
}

# Target directories: Grok Build Desktop & integrated CLI (.cursor/) + retro inbox (.grok/retros/)
$targetCursor = Join-Path $TargetRepo ".cursor"
$targetCursorRules = Join-Path $targetCursor "rules"
$targetCursorAgents = Join-Path $targetCursor "agents"
$targetCursorHooks = Join-Path $targetCursor "hooks"
$targetCursorTools = Join-Path $targetCursor "tools"
$targetCursorLocal = Join-Path $targetCursor "local"

$targetGrok = Join-Path $TargetRepo ".grok"
$targetGrokRetros = Join-Path $targetGrok "retros"

New-Item -ItemType Directory -Force -Path `
    $targetCursorRules, $targetCursorAgents, $targetCursorHooks, $targetCursorTools, $targetCursorLocal, `
    $targetGrokRetros | Out-Null

# 1. Grok Build Desktop & CLI (.cursor/): .mdc rules, read-only project subagents, preToolUse hook, api-call tool.
#    These are MANAGED files and are overwritten on every run. Repo-specific content belongs in AGENTS.md.
Get-ChildItem -LiteralPath (Join-Path $repoRoot "rules") -Filter "*.mdc" -File | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $targetCursorRules $_.Name) -Force
}
Get-ChildItem -LiteralPath (Join-Path $repoRoot "agents") -Filter "*.md" -File | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $targetCursorAgents $_.Name) -Force
}
Copy-Item -LiteralPath (Join-Path $repoRoot "hooks\hooks.json") -Destination (Join-Path $targetCursor "hooks.json") -Force
Copy-Item -LiteralPath (Join-Path $repoRoot "hooks\safety-guard.mjs") -Destination (Join-Path $targetCursorHooks "safety-guard.mjs") -Force
Copy-Item -LiteralPath (Join-Path $repoRoot "tools\api-call.mjs") -Destination (Join-Path $targetCursorTools "api-call.mjs") -Force
Copy-Item -LiteralPath (Join-Path $repoRoot "tools\deprecation-scan.mjs") -Destination (Join-Path $targetCursorTools "deprecation-scan.mjs") -Force
Write-Host "[OK] Installed rules (.mdc), read-only subagents, safety hook, api-call.mjs, and deprecation-scan.mjs -> $targetCursor"

# 2. Optional legacy standalone `grok` TUI mirror (.grok/rules/*.md, .grok/tools)
# Only the standalone TUI reads .grok/rules/*.md, and it loads every file in full on every session
# (it strips `globs`), so only the two core rules are mirrored, and only when opted in.
# No hook copy: the TUI already reads .cursor/hooks.json, and it never loads .grok/hooks.json.
if ($IncludeLegacyGrokCli) {
    $targetGrokRules = Join-Path $targetGrok "rules"
    $targetGrokTools = Join-Path $targetGrok "tools"
    $targetGrokLocal = Join-Path $targetGrok "local"
    New-Item -ItemType Directory -Force -Path $targetGrokRules, $targetGrokTools, $targetGrokLocal | Out-Null

    foreach ($coreFile in @("00-workflow-core.mdc", "05-coding-standards.mdc")) {
        $srcPath = Join-Path (Join-Path $repoRoot "rules") $coreFile
        $dstName = [System.IO.Path]::ChangeExtension($coreFile, ".md")
        $plain = Strip-Frontmatter ([System.IO.File]::ReadAllText($srcPath))
        Write-Utf8NoBom -FilePath (Join-Path $targetGrokRules $dstName) -Content $plain
    }
    Copy-Item -LiteralPath (Join-Path $repoRoot "tools\api-call.mjs") -Destination (Join-Path $targetGrokTools "api-call.mjs") -Force
    Write-Host "[OK] Installed legacy grok TUI mirror (.md core rules, api-call.mjs) -> $targetGrok"
}

# 3. Preserve existing repo-specific templates unless -Force is passed
$templateCopies = @(
    @{ Src = "templates\AGENTS.md"; Dst = (Join-Path $TargetRepo "AGENTS.md") },
    @{ Src = "templates\.cursorignore"; Dst = (Join-Path $TargetRepo ".cursorignore") },
    @{ Src = "templates\BUGBOT.md"; Dst = (Join-Path $targetCursor "BUGBOT.md") },
    @{ Src = "templates\api-vars.example.json"; Dst = (Join-Path $targetCursor "api-vars.example.json") },
    @{ Src = "templates\retro-inbox.md"; Dst = (Join-Path $targetGrokRetros "inbox.md") }
)

if ($IncludeChromeMcp) {
    $templateCopies += @{ Src = "templates\frontend-mcp.json"; Dst = (Join-Path $targetCursor "mcp.json") }
    if ($IncludeLegacyGrokCli) {
        $templateCopies += @{ Src = "templates\frontend-config.toml"; Dst = (Join-Path $targetGrok "config.toml") }
    }
}

foreach ($item in $templateCopies) {
    if ((Test-Path -LiteralPath $item.Dst) -and (-not $Force)) {
        Write-Host "[SKIP] Already exists (pass -Force to overwrite): $($item.Dst)"
    } else {
        Copy-Item -LiteralPath (Join-Path $repoRoot $item.Src) -Destination $item.Dst -Force
        Write-Host "[OK] Created $($item.Dst)"
    }
}

# The glossary is curated team knowledge: create it once, never overwrite it (not even with -Force).
$glossaryPath = Join-Path $TargetRepo "GLOSSARY.md"
if ((Test-Path -LiteralPath $glossaryPath) -or (Test-Path -LiteralPath (Join-Path $TargetRepo "docs\GLOSSARY.md"))) {
    Write-Host "[SKIP] GLOSSARY.md already exists (never overwritten)"
} else {
    Copy-Item -LiteralPath (Join-Path $repoRoot "templates\GLOSSARY.md") -Destination $glossaryPath
    Write-Host "[OK] Created $glossaryPath"
}

# 4. Automatically protect local secrets, ticket plans, and the retro inbox from being committed (worktree-safe)
$secretIgnores = @(".cursor/local/", ".grok/local/", ".grok/plans/", ".grok/retros/inbox.md")
Ensure-IgnoreEntries -FilePath (Join-Path $TargetRepo ".gitignore") -Entries $secretIgnores
$excludePath = Resolve-GitExcludePath -RepoDir $TargetRepo
if ($excludePath) {
    Ensure-IgnoreEntries -FilePath $excludePath -Entries $secretIgnores
}

Write-Host ""
Write-Host "[Next Steps]"
Write-Host "1. Drop your Postman Environment export at $TargetRepo\.cursor\local\postman.env.json and set ALLOWED_HOSTS inside it."
Write-Host "2. Customize AGENTS.md: verification commands, 2-3 gold-standard paths, and one deprecation example."
Write-Host "   (.cursor/rules and .cursor/agents are overwritten on every run; edit them in grok-build-config instead.)"
Write-Host "   Seed GLOSSARY.md with 5-10 core business terms (/grill adds more as tickets surface them), and commit it."
if ($IncludeChromeMcp) {
    Write-Host "3. In Chrome (v144+), enable chrome://inspect/#remote-debugging so /ui-review can attach to your signed-in tab."
}
if ($IncludeLegacyGrokCli) {
    Write-Host "Note: in the standalone grok TUI, run /hooks-trust once in this repo, or project hooks will not run."
}
