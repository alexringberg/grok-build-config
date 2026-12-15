# Grok Build Config

Portable setup for **Grok Build** (both the **Desktop App**—renamed Cursor—and the **`grok` CLI/TUI**) tailored for **.NET, AWS, TypeScript, React, AG Grid, Datadog, GitHub, and Azure DevOps (ADO)** on a **\$200/month Enterprise budget**.

> For deep-dive model economics, budget pacing, and session hygiene, see **[PLAYBOOK.md](./PLAYBOOK.md)**.

### How Grok Build Loads Configs (Important!)
Grok Build is two programs that read different paths—our scripts automatically populate **both**:
- **Desktop App (renamed Cursor):** reads `~/.cursor/mcp.json`, `~/.cursor/{skills,agents}/`, `.cursor/rules/*.mdc`, `.cursor/hooks.json`, and `.cursor/BUGBOT.md`.
- **`grok` Terminal CLI/TUI:** reads `~/.grok/config.toml`, `~/.grok/{skills,agents}/`, `.grok/rules/*.md` *(plain Markdown—it ignores `.mdc`)*, `.grok/hooks.json`, and root `AGENTS.md`.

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
Installs your 8 slash-command skills, 6 model-pinned subagents, and `api-call.mjs` into **both** `~/.cursor/` (Desktop App) and `~/.grok/` (CLI).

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
Installs Desktop rules (`.cursor/rules/*.mdc`), CLI core rules (`.grok/rules/*.md`), safety hooks, `api-call.mjs`, `.cursor/BUGBOT.md`, `.cursorignore`, `AGENTS.md`, and **automatically adds `.cursor/local/`, `.grok/local/`, and `.grok/retros/inbox.md` to `.gitignore` and `.git/info/exclude`**.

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
1. **Customize 2 files** for your repo:
   - `AGENTS.md`: set your exact `dotnet test`, `typecheck`, `lint`, and IaC diff commands.
   - `.cursor/rules/05-coding-standards.mdc`: paste 2–3 paths to your cleanest modern slices (REST, GraphQL, AG Grid) and one example of your team's deprecation attribute/tag syntax.
2. **Postman API calls (`/api-call`):** Export your Postman Environment JSON to `<repo>/.cursor/local/postman.env.json` (or `~/.cursor/local/postman.env.json`) and add an `ALLOWED_HOSTS` variable (e.g., `localhost,*.dev.yourcompany.com`).
   - *Security model:* `api-call.mjs` defaults strictly to `localhost`/`127.0.0.1`/`::1`, refuses requests to any unlisted host, disables automatic redirects (`redirect: "manual"`), redacts secret values from output, and blocks prod writes. `.cursorignore` + `safety-guard.mjs` act as additional tripwires against direct file reads.
3. **Real-Chrome UI review (`/ui-review`):** In Chrome (v144+), open `chrome://inspect/#remote-debugging`, enable remote debugging, sign into your corporate app normally, and click **Allow** once when Grok attaches.

> **Security Note:** Pre-tool hooks (`safety-guard.mjs`) are a **tripwire (defense-in-depth), not a hard OS sandbox**. Real safety comes from `api-call.mjs`'s strict `ALLOWED_HOSTS` allowlist, dev/staging-only tokens, read-only AWS SSO profiles, `.cursorignore`, and your Enterprise Grok Build permission policies.

---

## Daily Workflow Cheat Sheet

### How to Run a Ticket (The 2-Chat Hybrid)
1. **Chat 1 — Plan (`Claude Opus 5.5`):** Run `/ticket-plan <ADO_ID>` → review/edit `plan.md` → **close Chat 1**.
2. **Chat 2 — Build, Audit & PR (`Claude Sonnet 5.5`, or `Composer 2.5` for chores):**
   - Start a fresh chat: *"Read `plan.md` and implement step by step, running tests as we go."*
   - When tests pass, stay in Chat 2 and run `/self-review <ADO_ID>` *(spawns an isolated cross-model `Grok 4.7` subagent!)*.
   - Fix anything flagged, run `/ui-review <URL/view>` (if frontend) or `/api-call` (if API), then run `/create-pr <ADO_ID>`.

**Start a New Chat immediately when:** switching Plan → Build, switching tickets/PRs, hitting 2 failed fix attempts in a row, crossing ~50–60% context, or returning from a 15–30 min break on a big thread.

### Slash Commands & Models

| Command | Purpose | Model Used |
| :--- | :--- | :--- |
| `/ticket-plan <ADO_ID>` | Pull ADO ticket, check >1-yr legacy & deprecation gates, write `plan.md` | **`Opus 5.5`** (`ticket-architect` subagent) |
| *(Daily coding chat)* | Implement `plan.md`, write tests, debug | **`Sonnet 5.5`** default / **`Composer 2.5`** chores |
| `/self-review [ADO_ID]` | Isolated pre-PR audit against ADO acceptance criteria & standards | **`Grok 4.7 (xhigh)`** (`adversarial-reviewer`) |
| `/create-pr <ADO_ID>` | Draft high-signal PR description + `AB#` link and open via `gh` CLI | **`Composer 2.5`** / **`Sonnet 5.5`** |
| `/review-pr <PR#>` | Peer PR review via `gh` + ADO ticket + 3 parallel read-only subagents | **`Opus 5.5`** or **`Grok 4.7 (high)`** |
| `/ui-review <URL/view>` | Scoped single-tab Chrome visual, AG Grid, console & network audit | **`Sonnet 5.5`** (`ui-reviewer` subagent) |
| `/api-call <request>` | Secret-safe REST & GraphQL calls using Postman `{{variables}}` | **`Composer 2.5`** / **`Sonnet 5.5`** |
| `/debug-datadog <query>` | Pull live Datadog logs/APM traces/monitors and trace to code | **`Sonnet 5.5`** / **`Opus 5.5`** |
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
- **Compound quality every 1–2 weeks:** Drop 1-line friction notes into `.grok/retros/inbox.md` as they happen, then run `/sprint-retro` to turn real PR review feedback into tighter rules/hooks while pruning stale instructions.

---

## Quick Troubleshooting

| Symptom | Fix |
| :--- | :--- |
| ADO MCP fails to fetch tickets | Run `az login`, verify `~/.cursor/mcp.json` (Desktop) or `~/.grok/config.toml` (CLI), and restart. |
| Custom subagent uses wrong model | Check exact model slug in the Grok Build model picker (`Ctrl + /`). Desktop subagents use `[effort=high]` (e.g., `grok-4.7[effort=xhigh]`); CLI `config.toml` personas use `reasoning_effort = "high"`. |
| `/ui-review` can't attach to Chrome | Confirm Chrome v144+, enable `chrome://inspect/#remote-debugging`, and click **Allow** on the prompt. |
| `/api-call` blocked a host | Add your dev/staging domain to `ALLOWED_HOSTS` inside `.cursor/local/postman.env.json` (run `--list-vars` to inspect). |

---

## Repository Map

```text
grok-build-config/
├── PLAYBOOK.md            # Deep-dive model strategy, $200/mo budget math & workflows
├── mcp.json.example       # Template for Desktop App (~/.cursor/mcp.json)
├── config.toml.example    # Template for grok CLI (~/.grok/config.toml)
├── .gitattributes         # Enforces LF line endings on *.sh and *.mjs for macOS/Linux
├── skills/                # 8 slash-command skills (<skill-name>/SKILL.md)
├── agents/                # 6 model-pinned subagents synced to ~/.cursor/agents & ~/.grok/agents
├── rules/                 # 2 always-on rules + 5 glob-scoped stack rules (.mdc)
├── tools/                 # api-call.mjs (host-allowlisted, secret-safe Postman REST/GraphQL runner)
├── hooks/                 # hooks.json + safety-guard.mjs (tripwire for secrets & destructive cmds)
├── templates/             # Per-repo templates (AGENTS.md, BUGBOT.md, .cursorignore, frontend MCPs)
└── scripts/               # sync-global.ps1/.sh and init-repo.ps1/.sh (Windows + macOS/Linux)
```
