# Grok Build Engineering Playbook: Models, Skills & Review Pipeline (GitHub + ADO)

A practical reference for running **Grok Build** (the unified xAI platform combining the former Cursor desktop IDE and `grok` CLI/TUI) with **GitHub** (code & PRs) and **Azure DevOps** (tickets), tuned for a **\$200/month Enterprise spending cap** (~\$10/working day).

---

## 1. Model Selection & \$200/Month Budget Strategy

You do **not** need to sacrifice code quality to stay inside \$200/month—you just need to stop paying Opus output rates on routine loops and concentrate each model where it delivers the highest return.

### Real-World Model Comparison

| Model | Sticker Price (In / Out per 1M) | Cached Read (per 1M) | Role in Your Pipeline |
| :--- | :--- | :--- | :--- |
| **`Claude Sonnet 5.5`** | \$2.00 / \$10.00 | **\$0.10** | **Default daily code writer.** Delivers ~95% of Opus 5.5's coding quality at half the price, faster latency, and ultra-cheap prompt caching in multi-turn coding loops. |
| **`Claude Opus 5.5`** | \$4.00 / \$20.00 *(thinking billed as output)* | \$0.20 | **Heavyweight specialist.** Architecture planning, tricky legacy refactors, cursed bugs, critical security/PR reviews, and `/sprint-retro`. |
| **`Grok 4.7`** | \$2.00 / \$6.00 | \$0.50 | **Cross-model reviewer & native alternative.** Great for adversarial review of Claude-written code (`high`/`xhigh`), rapid UI/frontend work, or stretching first-party Enterprise pools. Watch verbosity at `high`/`xhigh`. |
| **`Composer 2.5`** | Fraction of frontier cost | Very low | **High-speed chores.** Zero-ambiguity boilerplate, repetitive unit tests, lint/type fixes, small 1–2 file edits, and PR description drafting. |

### Exact Model-to-Task Matrix

| Phase / Task | Primary Model | Escalation / Cross-Check | Why |
| :--- | :--- | :--- | :--- |
| **1. Ticket Planning (`/ticket-plan`)** | **`Claude Opus 5.5`** (`medium`/`high`) | `Grok 4.7 (high)` | Small token count, massive downstream leverage. Catching a bad design in the plan saves 500 lines of wrong code. |
| **2. Daily Implementation & Debugging** | **`Claude Sonnet 5.5`** *(Default)* | Escalate to **`Opus 5.5 (high)`** if stuck after 2 failed attempts | Best quality-per-dollar for multi-file SWE work; \$0.10/M cached reads keep multi-turn loops affordable. |
| **3. Chores, Boilerplate, Routine Tests, PR Drafts** | **`Composer 2.5`** | `Sonnet 5.5` | Instant feedback loops for pennies per task; "overthinks less" on tightly scoped edits. |
| **4. Pre-PR Self-Review (`/self-review`)** | **Opposite model family** (`Grok 4.7 xhigh` if Sonnet/Opus wrote it; `Opus 5.5 high` if Grok/Composer wrote it) | `GPT-6.3 Astra / GPT-6.2 Sol` | Eliminates same-model blind spots where a model rubber-stamps its own assumptions. |
| **5. Peer PR Reviews (`/review-pr`)** | **`Claude Opus 5.5`** (critical/complex PRs) or **`Grok 4.7 (high)`** (standard PRs) | Parallel read-only subagents | Needs deep caller/contract tracing and ticket-vs-diff fidelity, not raw generation speed. |
| **6. Biweekly `/sprint-retro`** | **`Claude Opus 5.5`** (`high`) | — | Runs once every 1–2 weeks (~\$1–\$2) to mine PR feedback and sharpen rules/skills. |

### \$200/Month Budget Pacing & 4 Silent Budget Killers

Target **≤ \$50/week** (~\$10/workday): ~45–50% **`Sonnet 5.5`** (daily coding), ~30–35% **`Opus 5.5`** (plans, hard bugs, critical reviews), ~10–15% **`Composer 2.5` / `Grok 4.7`** (chores & cross-model reviews).

> [!TIP]
> Check your Grok Build Enterprise billing page first to confirm whether **first-party models (`Grok 4.7`, `Composer 2.5`)** draw from a separate or discounted pool vs. third-party API credits (`Claude`, `GPT`). If subsidized, lean more on `Grok 4.7` for standard reviews and UI work to stretch your Claude pool.

**Avoid these 4 hidden token drains:**
1. **Unscoped MCP servers:** Full GitHub MCP + unscoped ADO MCP inject 40k–60k tokens of unused tool schemas on *every turn* (easily \$30–\$50/month wasted). Use scoped ADO MCP + `gh` CLI instead.
2. **The 5-Minute Prompt Cache Cliff:** Anthropic's default cache TTL is 5 minutes. After a 30-minute meeting, resuming a bloated 120k-token chat pays a full cache rewrite. Hand off via the ticket plan (`.grok/plans/AB<id>.md`) + `git diff` into a fresh chat instead.
3. **Fix-test-fix loops on Opus:** Never burn \$20/M output tokens watching Opus iterate through noisy stack traces 6 times—switch to `Sonnet 5.5` or `Composer 2.5` for test-fix loops.
4. **Marathon chats:** Resetting between phases cuts token spend 40–60% *and* improves accuracy.

---

## 2. Session Workflow: The 2-Chat Hybrid + 5 New-Chat Triggers

Rather than running one bloated "all-in-one manager" chat (which loses steerability and accumulates Opus context overhead) or juggling 5 manual tabs, use the **2-Chat Hybrid** paired with automated model-pinned subagents:

```mermaid
flowchart LR
    ADO["ADO Ticket (Scoped MCP)"] --> C1["Chat 1: Plan (Opus 5.5 + explore subagents)"]
    C1 --> PlanFile["Approved plan (.grok/plans/AB#.md)"]
    PlanFile --> C2["Chat 2: /implement, slice by slice, test-first (Sonnet 5.5 / Composer 2.5)"]
    C2 --> SelfRev["/self-review (Isolated Subagent: Opposite Model)"]
    SelfRev --> C2
    C2 --> PR["/create-pr (gh CLI + AB# Link)"]
    PR --> Bugbot["Bugbot + CI + Human Review"]
    Bugbot --> AddrC["/address-comments (triage, fix, draft replies)"]
    AddrC --> Bugbot

    PeerPR["Teammate PR (gh CLI)"] --> PeerChat["Peer Review Chat (/review-pr)"]
    ADO --> PeerChat
    PeerChat --> Sub3["3 Parallel Read-Only Subagents (Logic, Security, Tests)"]
    Sub3 --> Draft["Calibrated Draft Review Comments"]
```

### How Each Ticket Flows
1. **Chat 1 — Plan (`Opus 5.5`):** Run `/ticket-plan <ADO_ID>`. Opus fans out read-only `explore` subagents, then runs [`grill`](skills/grill/SKILL.md): one question per message, each with a recommended answer, until no high-impact decision is open (and it proposes `GLOSSARY.md` additions for new terms). It saves the plan, with the decisions and assumptions, to `.grok/plans/AB<id>.md` (gitignored, one file per ticket) using [`plan-template.md`](skills/ticket-plan/plan-template.md), so every plan has the same sections, including test steps for the story's Dev / Non-Prod / Smoke Testing tasks. The plan starts as `**Status:** Draft`; review/edit it, and your explicit yes sets `**Status:** Approved YYYY-MM-DD`. `/implement` refuses to start on a draft. Then close Chat 1.
2. **Chat 2 — Build, Self-Review & PR (`Sonnet 5.5`, switching to `Composer 2.5` for chores):** Start a fresh chat and run [`/implement <ADO_ID>`](skills/implement/SKILL.md). It turns the plan into thin vertical slices (or reuses the plan's **Build Slices**), builds each test-first via [`tdd`](skills/tdd/SKILL.md), runs the `AGENTS.md` checks, ticks the slice in the plan, and optionally commits it. It stops at the scope, legacy, and deprecation gates, and after two failed fixes it suggests `/handoff`. When green, run `/self-review <ADO_ID>` right from Chat 2—it spawns an **isolated reviewer from the opposite model family** (`adversarial-reviewer` on Grok 4.7 for Claude-written code, `adversarial-reviewer-claude` on Opus 5.5 for Grok/Composer-written code). Fix findings, then run `/create-pr <ADO_ID>`.
   - *When review comes back:* in a fresh chat, run `/address-comments <PR#>`. It triages every unresolved thread against the ticket, fixes only what you approve, pushes new commits (never a rewrite), and drafts replies for you to approve before posting.
   - *Large multi-layer epics only:* Split Chat 2 into 2–3 parallel Git worktree chats (one per independent slice, e.g., Backend vs. Frontend).
3. **Teammate PRs — 1 Manager Chat (`/review-pr`):** The one place where a single manager chat fanning out 3 parallel read-only subagents wins cleanly.

### The 5 New-Chat Triggers (When to Reset Immediately)
1. **Phase boundary:** Plan → Build, or Build → Review (unless delegated to an isolated subagent).
2. **Ticket or PR boundary:** Never carry Ticket A's context into Ticket B or a teammate's PR.
3. **The "2-Strike Loop":** If the agent fails to fix the same bug/test twice in a row, stop and start fresh with only the exact error + what you ruled out.
4. **Context > ~50–60% (or after 1–2 compactions):** Repeated compactions cause subtle regressions.
5. **Returning from a break (> 15–30 min) to a large thread:** Saves cache-rewrite cost and clears stale state.

**Handing off to a fresh chat:** run [`/handoff`](skills/handoff/SKILL.md) in the old chat. It reads the real state from git, ticks finished plan steps, and replaces a `## Handoff` section at the end of `.grok/plans/AB<id>.md`: Done (with the commands that verified it), In Progress, Next Step, Dead Ends (do not retry), Decisions, Gotchas, Open Questions. It then prints the one line to paste into the new chat:
> *"Read `.grok/plans/AB<id>.md` (start with **Handoff**), then run `git status` and `git diff --stat origin/main...HEAD`. Continue with Next Step 1."*

After a 2-strike loop, the handoff leads with the exact failing command and every ruled-out hypothesis, and suggests switching model family. The always-on core rule tells the agent to suggest `/handoff` when it hits a trigger.

---

## 3. Lean Tooling Config: Scoped ADO MCP + `gh` CLI + Native Memory

### `~/.grok/config.toml` (Global Setup)
1. **ADO via `@azure-devops/mcp` scoped strictly to Boards (`-d core work work-items`)** so you don't load 80+ unused Repos/Pipelines tools. Authenticate once via `az login` and verify with `grok mcp doctor`.
2. **Native cross-session memory enabled** (`[memory] enabled = true`) so Grok Build quietly stores durable personal/project notes in `~/.grok/memory/` (browse with `/memory`, consolidate with `/dream`).
3. **GitHub via `gh` CLI** (`gh auth login`) instead of the GitHub MCP server—saves 15k–55k tokens/turn and gives direct `gh pr view`, `gh pr diff`, `gh pr create`, and `gh api` access.

```toml
# ~/.grok/config.toml

[memory]
enabled = true

[mcp_servers.ado]
command = "npx"
args = [
  "-y",
  "@azure-devops/mcp",
  "YOUR_ADO_ORG_NAME",
  "-d",
  "core",
  "work",
  "work-items",
  "--authentication",
  "azcli"
]
startup_timeout_sec = 30
```

### ADO ↔ GitHub `AB#` Traceability Rules
- Put `AB#<id>` in the **PR description body** (Azure Boards ignores PR titles and PR comments for linking).
- Use **`Resolves AB#<id>`** only when merging should auto-close/resolve the work item; use **`Related to AB#<id>`** when QA verification or follow-up PRs remain.

---

## 4. Repository Layout & How Skills Control Models/Agents

Grok Build Desktop and the integrated CLI share `.cursor/` natively, so that is where everything is installed by default:
- **Grok Build Desktop & integrated CLI:** read `.cursor/rules/*.mdc`, `.cursor/agents/*.md`, `.cursor/hooks.json` (`preToolUse`), `~/.cursor/mcp.json`, `~/.cursor/cli-config.json`, and `~/.cursor/skills/`.
- **Legacy standalone `grok` TUI *(opt-in via `-IncludeLegacyGrokCli` / `--include-legacy-grok-cli`)*:** reads `.grok/rules/*.md` (every file, in full, on every session—it strips `globs`, so only the two core rules are mirrored there), `.cursor/hooks.json` (after `/hooks-trust` once per repo), `~/.grok/config.toml`, and `~/.grok/{skills,agents}/`. Run `grok inspect` in a repo to see exactly which files it loaded.

```text
your-repo/
├── AGENTS.md                           # Concise repo map: build/test commands, core invariants
├── GLOSSARY.md                         # Committed domain vocabulary; created once, never overwritten
├── .cursorignore                       # Blocks Desktop App from indexing local secrets/Postman exports
├── .cursor/                            # Grok Build Desktop & integrated CLI — PRIMARY
│   ├── BUGBOT.md                       # Automated PR review rules for Bugbot (~90s gate)
│   ├── hooks.json                      # preToolUse safety tripwire
│   ├── hooks/safety-guard.mjs
│   ├── tools/api-call.mjs              # Secret-safe host-allowlisted Postman API runner
│   ├── tools/deprecation-scan.mjs      # Finds expired / undated deprecations (/deprecation-scan, CI gate)
│   ├── tools/migration-scan.mjs        # Flags zero-downtime risks in EF migrations / SQL (/migration-check, CI gate)
│   ├── local/                          # (gitignored) postman.env.json
│   ├── agents/                         # Project-scoped read-only subagents (needed by CLI & cloud agents)
│   └── rules/
│       ├── 00-workflow-core.mdc        # Always-apply (< 100 lines): gh CLI, ADO MCP, AB#, testing
│       └── 10-stack-specific.mdc       # Glob-scoped (e.g., **/*.ts, **/*.cs) coding idioms
└── .grok/
    ├── plans/AB<id>.md                 # (gitignored) one ticket plan per work item, written by /ticket-plan
    └── retros/inbox.md                 # (gitignored) 1-line friction notes for /sprint-retro
```

> [!IMPORTANT]
> **How Skills Automatically Route Models (Skill → Subagent Delegation):**
> `SKILL.md` frontmatter handles discovery/gating (`name`, `description`, `paths`, `disable-model-invocation`, `allowed-tools`)—it does **not** directly switch your main chat's model. Instead, **pin the model inside `.cursor/agents/<name>.md` (and `~/.cursor/agents/<name>.md`)**, and have your `SKILL.md` delegate to that subagent.
>
> **Slug Syntax Note:** Use exact hyphenated catalog slugs from `~/.grok/build-desktop/model-catalog.json` (e.g., `claude-opus-5-5`, `claude-opus-5-5-high`, `claude-sonnet-5-5`, `grok-4.7-high`, `grok-4.7-xhigh`); they encode the effort level, so no extra options are needed. Dot versions (`claude-opus-5.5`) are not valid slugs. Bracket options are also documented (`model: claude-opus-5[effort=high]`), but the option names differ by model family (Grok 4.7 reportedly takes `reasoning_effort`), so the catalog slugs are the safer choice. An unrecognized string silently falls back to the parent model, so after changing a pin, run the skill once and confirm the model in the usage dashboard. The catalog lists models per account: check it on each machine/account you use. Add `readonly: true` to review/architect subagents so the runtime enforces read-only permissions.

---

## 5. Subagents, Skills & Rules (Source of Truth Lives in the Files)

This playbook links to the real files instead of copying them, so the two can't drift apart. Edit the file, then re-run `sync-global` (personal) or `init-repo` (per repo).

### Subagents ([`agents/`](agents/)): installed to `~/.cursor/agents/` and `.cursor/agents/`

| Subagent | Model pin | Read-only | Spawned by | Job |
| :--- | :--- | :--- | :--- | :--- |
| [`ticket-architect`](agents/ticket-architect.md) | `claude-opus-5-5` | ✅ | `/ticket-plan` | File-by-file plan; the parent chat saves it to `.grok/plans/AB<id>.md` |
| [`adversarial-reviewer`](agents/adversarial-reviewer.md) | `grok-4.7-xhigh` | ✅ | `/self-review` | Cross-model audit of **Claude-written** branches |
| [`adversarial-reviewer-claude`](agents/adversarial-reviewer-claude.md) | `claude-opus-5-5-high` | ✅ | `/self-review` | Cross-model audit of **Grok/Composer-written** branches |
| [`pr-reviewer-logic`](agents/pr-reviewer-logic.md) | `grok-4.7-high` | ✅ | `/review-pr` | Correctness, contracts, callers |
| [`pr-reviewer-security`](agents/pr-reviewer-security.md) | `grok-4.7-high` | ✅ | `/review-pr` | AuthN/AuthZ, injection, secrets, IAM |
| [`pr-reviewer-tests`](agents/pr-reviewer-tests.md) | `claude-sonnet-5-5` | ✅ | `/review-pr` | Test coverage and quality |
| [`ui-reviewer`](agents/ui-reviewer.md) | `claude-sonnet-5-5` | ✅ | `/ui-review` | Scoped Chrome UI audit |

### Skills ([`skills/`](skills/)): installed to `~/.cursor/skills/`

| Command | What it does |
| :--- | :--- |
| [`/ticket-plan <id>`](skills/ticket-plan/SKILL.md) | ADO ticket + codebase (+ Datadog for bugs) → plan saved to `.grok/plans/AB<id>.md` from [`plan-template.md`](skills/ticket-plan/plan-template.md) (fixed section headings that `/implement`, `/handoff`, and `/migration-check` rely on; a test checks they match); `**Status:** Draft` until you approve, then `Approved YYYY-MM-DD`; no code until then |
| [`/grill [topic]`](skills/grill/SKILL.md) | **Model-invoked** (no `disable-model-invocation`): the agent also uses it on its own when requirements are unclear. One question at a time with a recommended answer; challenges terms against `GLOSSARY.md`; ends with decisions, assumptions, open items, and a proposed glossary diff. `/ticket-plan` calls it |
| [`/implement <id>`](skills/implement/SKILL.md) | Chat 2: resumes from a `## Handoff` if present; confirms build slices; per slice: `tdd` loop → targeted tests + build/typecheck → tick in plan → optional commit (never pushes); gates for scope, legacy, deprecation, glossary, and the 2-strike rule; finishes with full verification and an AC → test table |
| [`/tdd`](skills/tdd/SKILL.md) | **Model-invoked.** Red (seen failing) → green (smallest change) → refactor, one behavior at a time; uses the repo's existing test frameworks; behavior-level assertions; says when TDD doesn't fit (layout, IaC, migrations) instead of writing hollow tests |
| [`/self-review [id]`](skills/self-review/SKILL.md) | Isolated, opposite-model-family review of `origin/main...HEAD` against the ticket's acceptance criteria |
| [`/handoff [id]`](skills/handoff/SKILL.md) | Writes the session's state into the plan file's `## Handoff` section (from git, not memory; only tests actually run count as verified) and prints a resume prompt for the next chat |
| [`/create-pr <id>`](skills/create-pr/SKILL.md) | High-signal PR description with `AB#` link, opened via `gh` after you confirm |
| [`/address-comments [pr]`](skills/address-comments/SKILL.md) | Your own PR: one GraphQL call fetches unresolved threads; triage table (Fix / Already done / Answer / Push back / Out of scope) approved in one reply; minimal fixes + verification; new commits only; drafted replies posted only after approval; resolves threads only if your team lets authors do that; recurring feedback goes to the retro inbox |
| [`/review-pr <pr>`](skills/review-pr/SKILL.md) | Ticket-aware peer review with 3 parallel read-only reviewers; drafts calibrated comments |
| [`/debug-datadog`](skills/debug-datadog/SKILL.md) | Logs/traces/monitors → root-cause brief; offers to hand off to `/ticket-plan` |
| [`/ui-review`](skills/ui-review/SKILL.md) | Delegates a scoped UI check to `ui-reviewer` in your real Chrome |
| [`/api-call`](skills/api-call/SKILL.md) | REST/GraphQL/gRPC calls through the local Ricochet CLI (`rico --safe`) when installed (saved requests or ad-hoc calls), falling back to [`tools/api-call.mjs`](tools/api-call.mjs) with `{{placeholders}}`, so secrets never enter the chat |
| [`/deprecation-scan [paths]`](skills/deprecation-scan/SKILL.md) | Runs [`tools/deprecation-scan.mjs`](tools/deprecation-scan.mjs) over C# `[Obsolete]`/`[GraphQLDeprecated]`, JSDoc and SDL `@deprecated`; reports expired, expiring-soon and undated markers with caller counts and one recommended action each (remove / migrate / extend with approval); offers ADO tasks. `/ticket-plan`'s deprecation gate runs the same tool on the files it plans to touch. Add `node .cursor/tools/deprecation-scan.mjs --fail-on-expired` to CI to block merges while anything is expired |
| [`/migration-check [paths]`](skills/migration-check/SKILL.md) | **Model-invoked** (also `/migration-check`); `/implement` runs it on any slice that touches a migration. [`tools/migration-scan.mjs`](tools/migration-scan.mjs) flags drops, renames, NOT NULL without a real default, EF placeholder defaults, narrowing, locking index/FK builds, unbounded UPDATE/DELETE, and edits to migrations already on main. The skill then generates the idempotent SQL into `.grok/plans/`, checks model drift, judges each risk against `AGENTS.md` → *Database Migrations* (engine, deploy order, large tables), and gives a verdict with an expand/contract release plan and test steps for the story's Dev / Non-Prod / Smoke Testing tasks. `/self-review`, `/review-pr`, and `/create-pr` carry the result. CI gate: `migration-scan.mjs --fail-on high` |
| [`/sprint-retro`](skills/sprint-retro/SKILL.md) | Biweekly: mines PR feedback + `.grok/retros/inbox.md`, proposes the smallest rule/skill fix, prunes bloat |

### Rules ([`rules/`](rules/)): installed to `.cursor/rules/` by `init-repo`

| Rule | Loads | Covers |
| :--- | :--- | :--- |
| [`00-workflow-core`](rules/00-workflow-core.mdc) | Always | `gh` CLI, ADO MCP, `AB#` traceability, verification, scope discipline, when to suggest `/handoff` |
| [`05-coding-standards`](rules/05-coding-standards.mdc) | Always | Layering, legacy-age check, deprecation policy, domain language (`GLOSSARY.md` names); points at `AGENTS.md` for repo-specific paths |
| [`10-dotnet`](rules/10-dotnet.mdc) | `globs` | .NET idioms |
| [`20-react-typescript`](rules/20-react-typescript.mdc) | `globs` | React/TS idioms |
| [`30-ag-grid`](rules/30-ag-grid.mdc) | `globs` | AG Grid performance and module rules |
| [`40-aws-iac`](rules/40-aws-iac.mdc) | `globs` | CDK/Terraform safety, IAM |
| [`50-datadog-observability`](rules/50-datadog-observability.mdc) | `globs` | Structured logs, spans, low-cardinality metrics |

Per-repo facts (build/test commands, gold-standard example paths, the repo's deprecation syntax) go in [`templates/AGENTS.md`](templates/AGENTS.md) → each repo's `AGENTS.md`, which `init-repo` never overwrites. Bugbot rules start from [`templates/BUGBOT.md`](templates/BUGBOT.md).

### Guardrails ([`hooks/`](hooks/))
[`hooks/safety-guard.mjs`](hooks/safety-guard.mjs) runs before every tool call (`preToolUse` in [`hooks/hooks.json`](hooks/hooks.json)). It denies:
- force-pushes, `reset --hard`, `clean -f`, and destructive SQL, AWS, `rm -rf`, Azure CLI/ADO `delete`/`purge`, and `gh ... delete` commands; `gh pr merge --admin`, `gh api -X DELETE`, and making a repo public
- package publishing (`npm`/`pnpm`/`yarn publish`, `dotnet nuget push`)
- edits to the guardrail files themselves
- any access to local secrets: `.cursor/local/`, `.grok/local/`, `.env`, key files, Ricochet local data/credential stores (`.ricochet/`, `environments/local.yaml`, `%APPDATA%/dev.ricochet.app`, `Library/Application Support/dev.ricochet.app`, `~/.config/dev.ricochet.app`), and the credential stores of the CLIs this setup uses (`gh` `hosts.yml`, Azure CLI token cache, AWS SSO cache, .NET user secrets, `.npmrc`, user `NuGet.Config`, Docker `config.json`, `.git-credentials`)
- commands that print a credential (`gh auth token`, `az account get-access-token`, Key Vault/Secrets Manager/SSM-decrypted values, `dotnet user-secrets list`, `rico curl --include-secrets`, `rico secrets set/delete`) or dump every environment variable (`env`, `printenv`, `Get-ChildItem env:`)

It asks before `api-call.mjs --allow-prod-write`, `rico ... --allow-prod-write`, `gh pr merge`, pushing straight to `main`/`master`, applying EF migrations (`dotnet ef database update`, `Update-Database`; the target depends on the connection string, so approve only for a local database), and commands that reference a secret-named variable (`$GITHUB_TOKEN`, `$env:ApiKey`). It is a tripwire, not a sandbox: keep real secrets out of the repo and out of chat. Run `node --test` in this repo after changing it.
