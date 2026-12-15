# Grok Build Config

Portable setup for **Grok Build** (formerly Cursor IDE + `grok` CLI/TUI) tailored for **.NET, AWS, TypeScript, React, AG Grid, Datadog, GitHub, and Azure DevOps (ADO)** on a **\$200/month Enterprise budget**.

> For deep-dive model economics, budget pacing, and session hygiene, see **[PLAYBOOK.md](./PLAYBOOK.md)**.

---

## Prerequisites

Install these once on your machine:
- **Grok Build** (Desktop App + `grok` CLI)
- **Node.js 20+** (runs scoped ADO MCP, Chrome DevTools MCP, safety hooks, and `api-call.mjs`)
- **GitHub CLI (`gh`)** — replaces the heavy GitHub MCP server (saves 15k–55k tokens/turn)
- **Azure CLI (`az`)** — authenticates the scoped ADO Boards MCP server
- *(Optional)* **AWS CLI** (read-only SSO profile) and **Google Chrome 144+** (for `/ui-review`)

---

## Full Setup Guide (~10 Minutes)

### Step 1: Clone & Sync Global Skills, Subagents, and Tools
This installs your slash-command skills, model-pinned subagents, and API runner into `~/.grok/` so they work in every repo on your machine.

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
*(Pass `-IncludeRules` / `--include-rules` only if you want your `.mdc` rules globally; normally rules are installed per-repo in Step 4.)*

---

### Step 2: Configure `~/.grok/config.toml` & Authenticate CLIs
1. Copy `config.toml.example` to your Grok home directory:
   - **Windows:** `Copy-Item .\config.toml.example "$env:USERPROFILE\.grok\config.toml"`
   - **macOS/Linux:** `cp config.toml.example ~/.grok/config.toml`
2. Open `~/.grok/config.toml` and replace `YOUR_ADO_ORG_NAME` with your Azure DevOps organization name. *(This enables native cross-session `[memory]` and scopes ADO MCP to `core`, `work`, and `work-items` only—skipping 60+ unused tools.)*
3. Log in to your CLIs:
   ```powershell
   gh auth login
   az login
   ```
4. Verify your MCP connection:
   ```powershell
   grok mcp doctor
   ```

---

### Step 3: Connect Datadog MCP *(Optional — Recommended for Bug Tickets)*
1. In Grok Build Desktop: **Settings → Plugins → install Datadog Plugin** *(or run `/plugin install datadog` in `grok` CLI)*.
2. In chat, run `/ddsetup` to pick your Datadog region and sign in.
3. Run **`/ddtoolsets`** and enable **only** `logs`, `traces/APM`, and `monitors` so unused Datadog schemas don't eat your token budget.

---

### Step 4: Bootstrap Any Work Repository
Run the repo initializer from inside `grok-build-config`:

```powershell
# Backend repo (.NET / AWS):
.\scripts\init-repo.ps1 -TargetRepo C:\path\to\your-backend-repo

# Frontend repo (React / AG Grid — also adds frontend-only Chrome DevTools MCP):
.\scripts\init-repo.ps1 -TargetRepo C:\path\to\your-frontend-repo -IncludeChromeMcp
```

Then do these **3 quick repo customizations**:
1. **Update `.gitignore`** in your work repo to keep local secrets/notes untracked:
   ```gitignore
   .grok/local/
   .grok/retros/inbox.md
   ```
2. **Tailor 2 files** to your repo:
   - `AGENTS.md`: set your exact `dotnet test`, `typecheck`, `lint`, and IaC diff commands.
   - `.grok/rules/05-coding-standards.mdc`: paste 2–3 paths to your cleanest modern slices (REST, GraphQL, AG Grid) and one example of your team's deprecation attribute/tag syntax.
3. **Optional local tooling (1 minute each):**
   - **Postman API calls (`/api-call`):** Export your Postman Environment JSON to `<repo>\.grok\local\postman.env.json` (or `~/.grok/local/postman.env.json`). `.cursorignore` and `safety-guard.mjs` automatically block Grok from ever reading the raw secrets—Grok only passes `{{placeholders}}` to `api-call.mjs`.
   - **Real-Chrome UI review (`/ui-review`):** In Chrome (v144+), open `chrome://inspect/#remote-debugging`, turn on remote debugging, sign into your corporate app normally, and click **Allow** once when Grok attaches.

---

## Daily Workflow Cheat Sheet

### How to Run a Ticket (The 2-Chat Hybrid)
1. **Chat 1 — Plan (`Claude Opus 5.5`):** Run `/ticket-plan <ADO_ID>` → review/edit `plan.md` → **close Chat 1**.
2. **Chat 2 — Build, Audit & PR (`Claude Sonnet 5.5`, or `Composer 2.5` for chores):**
   - Start a fresh chat: *"Read `plan.md` and implement step by step, running tests as we go."*
   - When tests pass, stay in Chat 2 and run `/self-review <ADO_ID>` *(automatically spawns an isolated cross-model `Grok 4.7 xhigh` subagent!)*.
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
  cd grok-build-config
  git pull
  .\scripts\sync-global.ps1
  ```
- **Compound quality every 1–2 weeks:** Drop 1-line friction notes into `.grok/retros/inbox.md` as they happen, then run `/sprint-retro` to turn real PR review feedback into tighter rules/hooks while pruning stale instructions.
- **Native memory maintenance:** Run `/memory` to view stored local notes and `/dream` to consolidate them.

---

## Quick Troubleshooting

| Symptom | Fix |
| :--- | :--- |
| ADO MCP fails to fetch tickets | Run `az login` in terminal, then verify with `grok mcp doctor`. |
| Custom subagent uses wrong model | Verify exact model ID in `~/.grok/agents/*.md` and use `reasoning_effort=` (not `effort=`) for Grok models. |
| `/ui-review` can't attach to Chrome | Confirm Chrome v144+, open `chrome://inspect/#remote-debugging`, enable it, and click **Allow** on the prompt. |
| `/api-call` says missing variable | Run `node .grok/tools/api-call.mjs --list-vars` to confirm your `.grok/local/postman.env.json` path and enabled keys. |

---

## Repository Map

```text
grok-build-config/
├── PLAYBOOK.md            # Deep-dive model strategy, $200/mo budget math & workflows
├── config.toml.example    # Template for ~/.grok/config.toml
├── skills/                # 8 slash-command skills (<skill-name>/SKILL.md)
├── agents/                # 6 model-pinned subagents synced to ~/.grok/agents/
├── rules/                 # 2 always-on rules + 5 glob-scoped stack rules (.mdc)
├── tools/                 # api-call.mjs (secret-safe Postman REST/GraphQL runner)
├── hooks/                 # hooks.json + safety-guard.mjs (blocks force-push, destroy, secret reads)
├── templates/             # Per-repo templates (AGENTS.md, BUGBOT.md, .cursorignore, frontend-config.toml)
└── scripts/               # sync-global.ps1, sync-global.sh, init-repo.ps1
```
