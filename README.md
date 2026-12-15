# Grok Build Config (`.NET` + `AWS` + `TypeScript` + `React` + `AG Grid` + `Datadog` + `GitHub` + `ADO`)

Personal dotfiles and repo-template hub for syncing **Grok Build** (formerly Cursor IDE + `grok` CLI/TUI) workflows, model-pinned subagents, skills, rules, and safety hooks cleanly across computers.

See **[PLAYBOOK.md](./PLAYBOOK.md)** for the complete model-selection matrix (\$200/month Enterprise budget), 2-chat hybrid workflow, and new-chat triggers.

---

## Repository Structure

```text
grok-build-config/
├── PLAYBOOK.md                   # Model selection, $200/mo budget & session hygiene reference
├── config.toml.example           # Template for ~/.grok/config.toml (scoped ADO MCP + [memory])
├── skills/                       # Agent Skills standard: one subfolder per skill (<name>/SKILL.md)
│   ├── ticket-plan/SKILL.md      # /ticket-plan <ADO_ID> (includes 1-yr legacy & deprecation gates)
│   ├── self-review/SKILL.md      # /self-review [ADO_ID] (isolated cross-model adversarial review)
│   ├── create-pr/SKILL.md        # /create-pr <ADO_ID> (high-signal PR + AB# link via gh CLI)
│   ├── review-pr/SKILL.md        # /review-pr <PR#> (3 parallel read-only subagents + ADO intent)
│   ├── debug-datadog/SKILL.md    # /debug-datadog <query/ADO_ID> (live Datadog logs/traces -> code)
│   ├── ui-review/SKILL.md        # /ui-review <URL/view> (isolated real-Chrome usability audit)
│   ├── api-call/SKILL.md         # /api-call <endpoint/GQL> (secret-safe Postman {{var}} runner)
│   └── sprint-retro/SKILL.md     # /sprint-retro (mines last 14d PR comments & prunes rule bloat)
├── agents/                       # Model-pinned subagents synced to ~/.grok/agents/
│   ├── ticket-architect.md       # claude-opus-5.5
│   ├── adversarial-reviewer.md   # grok-4.7[reasoning_effort=xhigh] (cross-model check)
│   ├── ui-reviewer.md            # claude-sonnet-5.5 (scoped single-tab Chrome review)
│   ├── pr-reviewer-logic.md      # grok-4.7[reasoning_effort=high]
│   ├── pr-reviewer-security.md   # grok-4.7[reasoning_effort=high]
│   └── pr-reviewer-tests.md      # claude-sonnet-5.5
├── tools/
│   └── api-call.mjs              # Secret-safe REST & GraphQL runner with Postman env support
├── rules/                        # Always-on core + glob-scoped stack rules (.mdc)
│   ├── 00-workflow-core.mdc      # gh CLI, ADO MCP, AB#, verification, scope
│   ├── 05-coding-standards.mdc   # Layering, minimal comments, 1-yr legacy gate, deprecation/expiry
│   ├── 10-dotnet.mdc             # .NET / C# / EF Core / DI / CancellationToken
│   ├── 20-react-typescript.mdc   # Strict TS & React hooks/effects
│   ├── 30-ag-grid.mdc            # Memoization, getRowId, v33+ ModuleRegistry & Theming API
│   ├── 40-aws-iac.mdc            # Least-privilege IAM, stateful safety, CDK/Terraform
│   └── 50-datadog-observability.mdc # Metric cardinality, zero PII, trace-log correlation
├── hooks/                        # Deterministic PreToolUse safety guardrails
│   ├── hooks.json
│   └── safety-guard.mjs          # Blocks force-push, destroy cmds, and AI reads of .grok/local/*
├── templates/                    # Per-repo drop-ins (not global)
│   ├── AGENTS.md
│   ├── BUGBOT.md
│   ├── .cursorignore
│   ├── api-vars.example.json
│   ├── frontend-config.toml      # Frontend-only chrome-devtools-mcp --autoConnect config
│   └── retro-inbox.md
└── scripts/
    ├── sync-global.ps1           # Windows: syncs skills/ + agents/ into ~/.grok/
    ├── sync-global.sh            # macOS/Linux: symlinks or copies into ~/.grok/
    └── init-repo.ps1             # Installs project-scoped rules/hooks/Bugbot/AGENTS.md into a repo
```

---

## Moving to a New Computer (2-Minute Setup)

### 1. Clone & Sync Global Skills + Subagents
**Windows (PowerShell):**
```powershell
git clone https://github.com/alexringberg/grok-build-config.git
cd grok-build-config
.\scripts\sync-global.ps1
```
*(Pass `-IncludeRules` if you also want your `.mdc` rules globally; omit it if you prefer per-repo rules via `init-repo.ps1`.)*

**macOS / Linux:**
```bash
git clone https://github.com/alexringberg/grok-build-config.git
cd grok-build-config
./scripts/sync-global.sh
```

### 2. Configure Credentials & Scoped MCPs
1. Copy `config.toml.example` to `~/.grok/config.toml` and replace `YOUR_ADO_ORG_NAME`.
2. Authenticate local CLIs:
   - `gh auth login`
   - `az login`
   - `aws sso login` *(read-only profile recommended)*
3. Install the **Datadog Plugin** (Grok Build Settings → Plugins → Datadog, or `/plugin install datadog`), run `/ddsetup`, and run **`/ddtoolsets`** to enable only **logs**, **traces/APM**, and **monitors**.
4. Verify with `grok mcp doctor`.

### 3. Bootstrap Any Work Repository
```powershell
# Backend repo (.NET / AWS):
.\scripts\init-repo.ps1 -TargetRepo C:\path\to\your-backend-repo

# Frontend repo (React / AG Grid — also adds frontend-only Chrome DevTools MCP):
.\scripts\init-repo.ps1 -TargetRepo C:\path\to\your-frontend-repo -IncludeChromeMcp
```
Then:
1. Add `.grok/local/` and `.grok/retros/inbox.md` to the repo's `.gitignore`.
2. Export your Postman Environment JSON to `<repo>\.grok\local\postman.env.json` (or `~/.grok/local/postman.env.json`) so `/api-call` works via blind `{{placeholder}}` substitution.
3. For frontend repos using `/ui-review`, enable `chrome://inspect/#remote-debugging` in Chrome (v144+) and stay signed in to your app normally.
4. Customize `AGENTS.md` and drop 2–3 gold-standard modern paths into `.grok/rules/05-coding-standards.mdc`.
