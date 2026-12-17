# Grok Build Config

Portable setup for **Grok Build** (both the **Desktop App**—renamed Cursor—and the **`grok` CLI/TUI**) tailored for **.NET, AWS, TypeScript, React, AG Grid, Datadog, GitHub, and Azure DevOps (ADO)** on a **\$200/month Enterprise budget**.

> For deep-dive model economics, budget pacing, and session hygiene, see **[PLAYBOOK.md](./PLAYBOOK.md)**.

### How Grok Build Loads Configs (Important!)
Grok Build Desktop and the integrated CLI (`grok-build` / `cursor`) share `.cursor/` paths cleanly:
- **Grok Build Desktop & integrated CLI:** read `~/.cursor/mcp.json`, `~/.cursor/cli-config.json`, `~/.cursor/{skills,agents}/` (Desktop), project `.cursor/{rules/*.mdc,agents/*.md,hooks.json,mcp.json,BUGBOT.md}`, and root `AGENTS.md`.
- **Legacy standalone `grok` TUI (opt-in):** only it reads `.grok/rules/*.md`, and it loads every file there in full on every session (it ignores `globs`). So the scripts write nothing to `.grok/` unless you pass `-IncludeLegacyGrokCli` / `--include-legacy-grok-cli`, and even then mirror only the two core rules. The TUI also reads `.cursor/hooks.json`, after you run `/hooks-trust` once per repo.
- **Project-level subagents:** Because the CLI and cloud agents only read `<repo>/.cursor/agents/` (not `~/.cursor/agents/`), `init-repo.*` installs all 7 read-only subagents into `<repo>/.cursor/agents/` as well.

---

## Prerequisites

Install once on your machine:
- **Grok Build** (Desktop App and/or `grok` CLI)
- **Node.js 20+** (runs scoped ADO MCP, Chrome DevTools MCP, safety hooks, and `api-call.mjs`)
- **GitHub CLI (`gh`)** — replaces the heavy GitHub MCP server (saves 15k–55k tokens/turn)
- **Azure CLI (`az`)** — authenticates the scoped ADO Boards MCP server
- *(Optional)* **AWS CLI** (read-only SSO profile) and **Google Chrome 144+** (for `/ui-review`)

---

## Full Setup Guide (~10 Minutes)

### Step 1: Clone & Sync Global Skills, Subagents, and Tools
Installs your 15 skills, 7 model-pinned read-only subagents, and the `api-call.mjs`, `deprecation-scan.mjs`, and `migration-scan.mjs` tools into `~/.cursor/` (pass `-IncludeLegacyGrokCli` / `--include-legacy-grok-cli` if you also use the standalone `grok` TUI). Re-running it removes skills/agents that were renamed or deleted here (tracked in `~/.cursor/.grok-build-config.manifest`); anything you created yourself is left alone. Add `-DryRun` / `--dry-run` to preview.

**Windows (PowerShell):**
```powershell
git clone https://github.com/alexringberg/grok-build-config.git
cd grok-build-config
.\scripts\sync-global.ps1
```

**macOS / Linux:**
```bash
git clone https://github.com/alexringberg/grok-build-config.git
cd grok-build-config
./scripts/sync-global.sh
```
*(Pass `-IncludeRules` / `--include-rules` only if you want rules globally; normally rules are installed per-repo in Step 4.)*

---

### Step 2: Configure MCP Servers & Authenticate CLIs
1. **Desktop App (renamed Cursor):** copy `mcp.json.example` to `~/.cursor/mcp.json` and replace `YOUR_ADO_ORG_NAME`.
   - **Windows:** `Copy-Item .\mcp.json.example "$env:USERPROFILE\.cursor\mcp.json"`
   - **macOS/Linux:** `cp mcp.json.example ~/.cursor/mcp.json`
2. **`grok` Terminal CLI *(if you also use the TUI)*:** copy `config.toml.example` to `~/.grok/config.toml` and replace `YOUR_ADO_ORG_NAME`. *(Also enables native `[memory]`.)*
3. Log in to your CLIs:
   ```bash
   gh auth login
   az login
   ```
4. Restart Grok Build Desktop (and optionally run `grok mcp doctor` if using the CLI) to verify the scoped ADO server loads cleanly.

---

### Step 3: Connect Datadog MCP *(Optional — Recommended for Bug Tickets)*
Prerequisites: your Datadog admin must enable **Organization Settings → Preferences → MCP Access** (and your role needs `mcp_read`).

Add Datadog's official remote HTTP MCP server (substitute your region if not US1, e.g., `mcp.datadoghq.eu` or `mcp.us5.datadoghq.com`):
- **Desktop App (`~/.cursor/mcp.json`):** add inside `"mcpServers"`:
  ```json
  "datadog": {
    "type": "http",
    "url": "https://mcp.datadoghq.com/v1/mcp"
  }
  ```
- **`grok` CLI (`~/.grok/config.toml`):** uncomment the `[mcp_servers.datadog]` block.

Restart and complete OAuth when prompted (or pass `DD_API_KEY` / `DD_APPLICATION_KEY` headers if your org uses key auth).

---

### Step 4: Bootstrap Any Work Repository
Installs Desktop & CLI rules (`.cursor/rules/*.mdc`), project subagents (`.cursor/agents/*.md`), `preToolUse` safety hooks (`.cursor/hooks.json` + `.cursor/hooks/safety-guard.mjs`), `api-call.mjs`, `deprecation-scan.mjs`, `migration-scan.mjs`, `.cursor/BUGBOT.md`, `.cursorignore`, `AGENTS.md`, `GLOSSARY.md` (created once, never overwritten), `.grok/retros/inbox.md`, and **automatically adds `.cursor/local/`, `.grok/local/`, `.grok/plans/`, and `.grok/retros/inbox.md` to `.gitignore` and `.git/info/exclude`** (worktree-safe).

**Windows (PowerShell):**
```powershell
# Backend repo (.NET / AWS):
.\scripts\init-repo.ps1 -TargetRepo C:\path\to\your-backend-repo

# Frontend repo (React / AG Grid — also adds frontend-only Chrome DevTools MCP):
.\scripts\init-repo.ps1 -TargetRepo C:\path\to\your-frontend-repo -IncludeChromeMcp
```

**macOS / Linux:**
```bash
# Backend repo (.NET / AWS):
./scripts/init-repo.sh /path/to/your-backend-repo

# Frontend repo (React / AG Grid — also adds frontend-only Chrome DevTools MCP):
./scripts/init-repo.sh /path/to/your-frontend-repo --include-chrome-mcp
```

Then do these **3 quick repo customizations**:
1. **Customize `AGENTS.md`** (the only per-repo file you edit; `init-repo` never overwrites it): set your exact `dotnet test`, `typecheck`, `lint`, and IaC diff commands, paste 2–3 paths to your cleanest modern slices (REST, GraphQL, AG Grid), and one real example of your team's deprecation attribute/tag syntax.
   - **Seed `GLOSSARY.md`** with 5–10 core business terms and commit it. `/grill` proposes more as tickets surface them, and the reviewers flag code that uses a listed *Avoid* synonym. `init-repo` creates it once and never overwrites it, even with `-Force`; a repo that keeps one at `docs/GLOSSARY.md` is left alone.
   - `.cursor/rules/` and `.cursor/agents/` are **managed files**: `init-repo` overwrites them on every run, so change them here in `grok-build-config` and re-run it.
   - *Repos set up before this change:* copy the *Gold-Standard Reference Examples* and *Deprecation Syntax* sections from `templates/AGENTS.md` (and now *Domain Glossary* and *Database Migrations*) into the repo's `AGENTS.md`, and move anything you added to `05-coding-standards.mdc` there **before** re-running `init-repo`.
2. **API calls (`/api-call`):** If the local **Ricochet CLI (`rico`)** is installed on your `PATH`, `/api-call` uses it automatically (discovering your active Ricochet workspace and running saved HTTP/GraphQL/gRPC requests or ad-hoc calls with `--safe`). Otherwise, it falls back to `api-call.mjs`: export your Postman Environment JSON to `<repo>/.cursor/local/postman.env.json` (or `~/.cursor/local/postman.env.json`) and add an `ALLOWED_HOSTS` variable (e.g., `localhost,*.dev.yourcompany.com`).
   - *Security model:* `rico --safe` and `api-call.mjs` enforce `ALLOWED_HOSTS` (with `api-call.mjs` defaulting strictly to `localhost`/`127.0.0.1`/`::1`), disable automatic redirects, redact secret values from output, and block prod writes. `.cursorignore` + `safety-guard.mjs` act as additional tripwires against direct file reads (the hook also guards Ricochet local stores/`environments/local.yaml` plus the `gh`, `az`, AWS SSO, .NET user-secrets, npm, NuGet, and Docker credential files, and blocks commands that print tokens or dump environment variables; see [PLAYBOOK.md → Guardrails](./PLAYBOOK.md#guardrails-hooks)).
3. **Real-Chrome UI review (`/ui-review`):** In Chrome (v144+), open `chrome://inspect/#remote-debugging`, enable remote debugging, sign into your corporate app normally, and click **Allow** once when Grok attaches.

> **Security Note:** Pre-tool hooks (`safety-guard.mjs`) are a **tripwire (defense-in-depth), not a hard OS sandbox**. Real safety comes from `api-call.mjs`'s strict `ALLOWED_HOSTS` allowlist, dev/staging-only tokens, read-only AWS SSO profiles, `.cursorignore`, and your Enterprise Grok Build permission policies.

---

## Daily Workflow Cheat Sheet

### How to Run a Ticket (The 2-Chat Hybrid)
1. **Chat 1 — Plan (`Claude Opus 5.5`):** Run `/ticket-plan <ADO_ID>` → answer its grilling questions one at a time (each comes with a recommended answer, so "yes" works) → review/edit the plan it saves to `.grok/plans/AB<id>.md` (gitignored, one per ticket, always in the same [template](skills/ticket-plan/plan-template.md)) → say yes, which sets its `**Status:**` line to `Approved` (`/implement` won't start on a `Draft`) → **close Chat 1**.
2. **Chat 2 — Build, Audit & PR (`Claude Sonnet 5.5`, or `Composer 2.5` for chores):**
   - Start a fresh chat and run `/implement <ADO_ID>`: it confirms the plan's build slices, then builds them one at a time test-first (`tdd`), ticking each off in the plan and stopping at scope, legacy, or deprecation gates and after two failed fixes.
   - When tests pass, stay in Chat 2 and run `/self-review <ADO_ID>` *(spawns an isolated reviewer from the other model family: Grok 4.7 for Claude-written code, Opus 5.5 for Grok/Composer-written code)*.
   - Fix anything flagged, run `/ui-review <URL/view>` (if frontend) or `/api-call` (if API), then run `/create-pr <ADO_ID>`.
3. **After review — Address Feedback (fresh chat, `Sonnet 5.5`):** Run `/address-comments <PR#>`. It triages every unresolved thread (fix / answer / push back / out of scope), fixes what you approve, re-runs verification, and drafts replies. Nothing is committed, pushed, posted, or resolved until you say so.

**Start a New Chat immediately when:** switching Plan → Build, switching tickets/PRs, hitting 2 failed fix attempts in a row, crossing ~50–60% context, or returning from a 15–30 min break on a big thread. Run `/handoff` first: it writes progress, dead ends, and the next step into `.grok/plans/AB<id>.md` and prints a one-line resume prompt for the new chat.

### Slash Commands & Models

| Command | Purpose | Model Used |
| :--- | :--- | :--- |
| `/ticket-plan <ADO_ID>` | Pull ADO ticket, check >1-yr legacy & deprecation gates, grill you on open decisions, save plan to `.grok/plans/AB<id>.md` | **`Opus 5.5`** (`ticket-architect` subagent) |
| `/implement <ADO_ID>` | Build the approved plan one vertical slice at a time, test-first; tick slices in the plan; full verification and an AC → test table at the end | **`Sonnet 5.5`** default / **`Composer 2.5`** chores |
| `/grill [topic]` | One-question-at-a-time interview until a plan or idea has no open decisions; keeps `GLOSSARY.md` honest. Also picked up automatically by the agent when requirements are unclear | Current chat model |
| `/self-review [ADO_ID]` | Isolated pre-PR audit against ADO acceptance criteria & standards | **`Grok 4.7 (xhigh)`** (`adversarial-reviewer`) for Claude-written code; **`Opus 5.5 (high)`** (`adversarial-reviewer-claude`) for Grok/Composer-written code |
| `/tdd` *(model-invoked)* | Red-green-refactor with the repo's own test frameworks; the agent also uses it on its own for testable changes, and `/implement` runs every slice through it | Current chat model |
| `/handoff [ADO_ID]` | Before a fresh chat: write branch state, verified progress, dead ends, and the next step into the plan file's `## Handoff` section; print a resume prompt | Current chat model |
| `/create-pr <ADO_ID>` | Draft high-signal PR description + `AB#` link and open via `gh` CLI | **`Composer 2.5`** / **`Sonnet 5.5`** |
| `/address-comments [PR#]` | On your own PR: triage unresolved reviewer + Bugbot threads, fix approved ones, verify, draft replies; out-of-scope asks become ADO follow-ups | **`Sonnet 5.5`** |
| `/review-pr <PR#>` | Peer PR review via `gh` + ADO ticket + 3 parallel read-only subagents | **`Opus 5.5`** or **`Grok 4.7 (high)`** |
| `/ui-review <URL/view>` | Scoped single-tab Chrome visual, AG Grid, console & network audit | **`Sonnet 5.5`** (`ui-reviewer` subagent) |
| `/api-call <request>` | Secret-safe REST, GraphQL & gRPC calls via Ricochet CLI (`rico`) when installed, falling back to `api-call.mjs` (`{{variables}}`) | **`Composer 2.5`** / **`Sonnet 5.5`** |
| `/debug-datadog <query>` | Pull live Datadog logs/APM traces/monitors and trace to code | **`Sonnet 5.5`** / **`Opus 5.5`** |
| `/deprecation-scan [paths]` | Find deprecated code past (or within 30 days of) its expiration date, count remaining callers, and recommend remove / migrate / extend; offers ADO tasks. Runs `deprecation-scan.mjs`, which also works as a CI gate with `--fail-on-expired` | **`Sonnet 5.5`** / **`Composer 2.5`** |
| `/migration-check [paths]` *(also model-invoked)* | Zero-downtime check of new/edited EF Core migrations and SQL scripts: scan, generate and read the real SQL, judge against your deploy order, verdict (✅ / ⚠️ / 🔴 expand-contract plan), and test steps for Dev / Non-Prod / Smoke Testing | **`Sonnet 5.5`** / **`Opus 5.5`** for 🔴 plans |
| `/sprint-retro` | Biweekly audit of last 14d PR comments to upgrade & prune rules | **`Opus 5.5 (high)`** |

---

## Keeping Machines & Team Rules in Sync

- **Pull latest personal skills/subagents on any computer:**
  ```powershell
  # Windows
  cd grok-build-config; git pull; .\scripts\sync-global.ps1
  ```
  ```bash
  # macOS / Linux
  cd grok-build-config && git pull && ./scripts/sync-global.sh
  ```
- **Changed the hook, a tool, or a script?** Run `node --test` from this repo (no install needed). CI runs the same tests on every push on Ubuntu, macOS (stock bash 3.2) and Windows (PowerShell 5.1).
- **Compound quality every 1–2 weeks:** Drop 1-line friction notes into `.grok/retros/inbox.md` as they happen, then run `/sprint-retro` to turn real PR review feedback into tighter rules/hooks while pruning stale instructions.

---

## Quick Troubleshooting

| Symptom | Fix |
| :--- | :--- |
| ADO MCP fails to fetch tickets | Run `az login`, verify `~/.cursor/mcp.json` (Desktop) or `~/.grok/config.toml` (CLI), and restart. |
| Custom subagent uses wrong model | Check exact model slug in `~/.grok/build-desktop/model-catalog.json` or the model picker (`Ctrl + /`). Use hyphenated catalog slugs like `grok-4.7-xhigh`, `grok-4.7-high`, `claude-opus-5-5`, `claude-opus-5-5-high`, and `claude-sonnet-5-5`; dot versions (`claude-opus-5.5`) are not valid. Bracket options (`[effort=high]`) are documented but their names vary by model family, so prefer the slugs. The catalog is per account, so check it on each machine; then confirm the model in the usage dashboard after one run. |
| `/ui-review` can't attach to Chrome | Confirm Chrome v144+, enable `chrome://inspect/#remote-debugging`, and click **Allow** on the prompt. |
| `/api-call` blocked a host | Add your dev/staging domain to `ALLOWED_HOSTS` inside `.cursor/local/postman.env.json` (run `--list-vars` to inspect). |
| `/api-call` redacts a value that isn't secret (or shows one that is) | `--list-vars` shows names only, with a `treatedAsSecret` list. Add comma-separated names to `PUBLIC_VARS` (never redacted, unless Postman marks them `secret`) or `SECRET_VARS` (always redacted) in the env file. |
| Safety hook blocks a command it shouldn't | Edit `hooks/safety-guard.mjs` here, add a case to `test/safety-guard.test.mjs`, run `node --test`, then re-run `init-repo`. |
| Hooks don't run in the standalone `grok` TUI | Run `/hooks-trust` once in that repo. |

---

## Repository Map

```text
grok-build-config/
├── PLAYBOOK.md            # Deep-dive model strategy, $200/mo budget math & workflows
├── mcp.json.example       # Template for Desktop App (~/.cursor/mcp.json)
├── config.toml.example    # Template for grok CLI (~/.grok/config.toml)
├── .gitattributes         # Enforces LF line endings on *.sh, *.mjs, *.mdc, *.md, and *.json
├── skills/                # 15 skills (<skill-name>/SKILL.md): 12 slash commands + the model-invoked /grill, /tdd and /migration-check
├── agents/                # 7 model-pinned read-only subagents synced to ~/.cursor/agents & repo .cursor/agents
├── rules/                 # 2 always-on rules + 5 glob-scoped stack rules (.mdc)
├── tools/                 # api-call.mjs (host-allowlisted, secret-safe Postman REST/GraphQL runner) + deprecation-scan.mjs (expired-deprecation finder) + migration-scan.mjs (zero-downtime migration checks)
├── hooks/                 # hooks.json + safety-guard.mjs (tripwire for secrets & destructive cmds)
├── templates/             # Per-repo templates (AGENTS.md, BUGBOT.md, .cursorignore, frontend MCPs)
├── scripts/               # sync-global.ps1/.sh and init-repo.ps1/.sh (Windows + macOS/Linux)
├── test/                  # node --test suites for safety-guard.mjs, the tools, and the install scripts
└── .github/workflows/     # CI: runs the tests on Ubuntu, macOS & Windows (Node 20 & 22)
```
