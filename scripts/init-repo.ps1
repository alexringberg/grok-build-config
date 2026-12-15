<#
.SYNOPSIS
Installs project-scoped rules, safety hooks, API runner, Bugbot rules, .cursorignore,
and AGENTS.md into a target repository for BOTH Grok Build Desktop (.cursor/) and grok CLI (.grok/).
Automatically updates .gitignore (and .git/info/exclude) so local secrets cannot be committed.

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

function Strip-Frontmatter {
    param([string]$Content)
    return ($Content -replace '(?s)\A---\r?\n.*?\r?\n---\r?\n*', '').TrimStart()
}

function Ensure-IgnoreEntries {
    param([string]$FilePath, [string[]]$Entries)
    $existing = @()
    if (Test-Path $FilePath) {
        $existing = Get-Content -Path $FilePath
    }
    $toAdd = @()
    foreach ($entry in $Entries) {
        if (-not ($existing -contains $entry)) {
            $toAdd += $entry
        }
    }
    if ($toAdd.Count -gt 0) {
        $parentDir = Split-Path -Parent $FilePath
        if ($parentDir -and (-not (Test-Path $parentDir))) {
            New-Item -ItemType Directory -Force -Path $parentDir | Out-Null
        }
        $block = @("", "# Grok Build / Cursor local secrets & retro inbox") + $toAdd
        Add-Content -Path $FilePath -Value $block -Encoding UTF8
        Write-Host "[OK] Added ignore entries to $FilePath : $($toAdd -join ', ')"
    }
}

# Target directories: Desktop App (.cursor/) AND grok CLI (.grok/)
$targetCursor = Join-Path $TargetRepo ".cursor"
$targetCursorRules = Join-Path $targetCursor "rules"
$targetCursorHooks = Join-Path $targetCursor "hooks"
$targetCursorTools = Join-Path $targetCursor "tools"
$targetCursorLocal = Join-Path $targetCursor "local"

$targetGrok = Join-Path $TargetRepo ".grok"
$targetGrokRules = Join-Path $targetGrok "rules"
$targetGrokHooks = Join-Path $targetGrok "hooks"
$targetGrokTools = Join-Path $targetGrok "tools"
$targetGrokLocal = Join-Path $targetGrok "local"
$targetGrokRetros = Join-Path $targetGrok "retros"

New-Item -ItemType Directory -Force -Path `
    $targetCursorRules, $targetCursorHooks, $targetCursorTools, $targetCursorLocal, `
    $targetGrokRules, $targetGrokHooks, $targetGrokTools, $targetGrokLocal, $targetGrokRetros | Out-Null

# 1. Grok Build Desktop (.cursor/): all 7 glob-scoped .mdc rules + hooks + api-call tool
Copy-Item -Path (Join-Path $repoRoot "rules\*") -Destination $targetCursorRules -Force
Copy-Item -Path (Join-Path $repoRoot "hooks\hooks.json") -Destination (Join-Path $targetCursor "hooks.json") -Force
Copy-Item -Path (Join-Path $repoRoot "hooks\safety-guard.mjs") -Destination (Join-Path $targetCursorHooks "safety-guard.mjs") -Force
Copy-Item -Path (Join-Path $repoRoot "tools\api-call.mjs") -Destination (Join-Path $targetCursorTools "api-call.mjs") -Force
Write-Host "[OK] Installed Desktop App rules (.mdc), safety hook, and api-call.mjs -> $targetCursor"

# 2. grok CLI (.grok/): plain .md core rules (frontmatter stripped) + hooks + api-call tool
foreach ($coreFile in @("00-workflow-core.mdc", "05-coding-standards.mdc")) {
    $srcPath = Join-Path (Join-Path $repoRoot "rules") $coreFile
    $dstName = [System.IO.Path]::ChangeExtension($coreFile, ".md")
    $plain = Strip-Frontmatter (Get-Content -Raw -Path $srcPath)
    Set-Content -Path (Join-Path $targetGrokRules $dstName) -Value $plain -Encoding UTF8
}
$cliHooks = (Get-Content -Raw -Path (Join-Path $repoRoot "hooks\hooks.json")).Replace(".cursor/hooks/safety-guard.mjs", ".grok/hooks/safety-guard.mjs")
Set-Content -Path (Join-Path $targetGrok "hooks.json") -Value $cliHooks -Encoding UTF8
Copy-Item -Path (Join-Path $repoRoot "hooks\safety-guard.mjs") -Destination (Join-Path $targetGrokHooks "safety-guard.mjs") -Force
Copy-Item -Path (Join-Path $repoRoot "tools\api-call.mjs") -Destination (Join-Path $targetGrokTools "api-call.mjs") -Force
Write-Host "[OK] Installed grok CLI core rules (.md), safety hook, and api-call.mjs -> $targetGrok"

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

# 4. Automatically protect local secrets from ever being committed to Git
$secretIgnores = @(".cursor/local/", ".grok/local/", ".grok/retros/inbox.md")
Ensure-IgnoreEntries -FilePath (Join-Path $TargetRepo ".gitignore") -Entries $secretIgnores
if (Test-Path (Join-Path $TargetRepo ".git")) {
    Ensure-IgnoreEntries -FilePath (Join-Path $TargetRepo ".git\info\exclude") -Entries $secretIgnores
}

Write-Host ""
Write-Host "[Next Steps]"
Write-Host "1. Drop your Postman Environment export at $TargetRepo\.cursor\local\postman.env.json and set ALLOWED_HOSTS inside it."
Write-Host "2. Customize AGENTS.md and add gold-standard paths + deprecation syntax to .cursor/rules/05-coding-standards.mdc."
if ($IncludeChromeMcp) {
    Write-Host "3. In Chrome (v144+), enable chrome://inspect/#remote-debugging so /ui-review can attach to your signed-in tab."
}
