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
| **1. Ticket Planning (`/ticket-plan`)** | **`Claude Opus 5.5`** (`medium`/`high`) | `Grok 4.7 (high)` | Small token count, massive downstream leverage. Catching a bad design in `plan.md` saves 500 lines of wrong code. |
| **2. Daily Implementation & Debugging** | **`Claude Sonnet 5.5`** *(Default)* | Escalate to **`Opus 5.5 (high)`** if stuck after 2 failed attempts | Best quality-per-dollar for multi-file SWE work; \$0.10/M cached reads keep multi-turn loops affordable. |
| **3. Chores, Boilerplate, Routine Tests, PR Drafts** | **`Composer 2.5`** | `Sonnet 5.5` | Instant feedback loops for pennies per task; "overthinks less" on tightly scoped edits. |
| **4. Pre-PR Self-Review (`/self-review`)** | **Opposite model family** (`Grok 4.7 xhigh` if Sonnet/Opus wrote it; `Opus 5.5 high` if Grok/Composer wrote it) | `GPT-6.1 Astra / Sol` | Eliminates same-model blind spots where a model rubber-stamps its own assumptions. |
| **5. Peer PR Reviews (`/review-pr`)** | **`Claude Opus 5.5`** (critical/complex PRs) or **`Grok 4.7 (high)`** (standard PRs) | Parallel read-only subagents | Needs deep caller/contract tracing and ticket-vs-diff fidelity, not raw generation speed. |
| **6. Biweekly `/sprint-retro`** | **`Claude Opus 5.5`** (`high`) | — | Runs once every 1–2 weeks (~\$1–\$2) to mine PR feedback and sharpen rules/skills. |

### \$200/Month Budget Pacing & 4 Silent Budget Killers

Target **≤ \$50/week** (~\$10/workday): ~45–50% **`Sonnet 5.5`** (daily coding), ~30–35% **`Opus 5.5`** (plans, hard bugs, critical reviews), ~10–15% **`Composer 2.5` / `Grok 4.7`** (chores & cross-model reviews).

> [!TIP]
> Check your Grok Build Enterprise billing page first to confirm whether **first-party models (`Grok 4.7`, `Composer 2.5`)** draw from a separate or discounted pool vs. third-party API credits (`Claude`, `GPT`). If subsidized, lean more on `Grok 4.7` for standard reviews and UI work to stretch your Claude pool.

**Avoid these 4 hidden token drains:**
1. **Unscoped MCP servers:** Full GitHub MCP + unscoped ADO MCP inject 40k–60k tokens of unused tool schemas on *every turn* (easily \$30–\$50/month wasted). Use scoped ADO MCP + `gh` CLI instead.
2. **The 5-Minute Prompt Cache Cliff:** Anthropic's default cache TTL is 5 minutes. After a 30-minute meeting, resuming a bloated 120k-token chat pays a full cache rewrite. Hand off via `plan.md` + `git diff` into a fresh chat instead.
3. **Fix-test-fix loops on Opus:** Never burn \$20/M output tokens watching Opus iterate through noisy stack traces 6 times—switch to `Sonnet 5.5` or `Composer 2.5` for test-fix loops.
4. **Marathon chats:** Resetting between phases cuts token spend 40–60% *and* improves accuracy.

---

## 2. Session Workflow: The 2-Chat Hybrid + 5 New-Chat Triggers

Rather than running one bloated "all-in-one manager" chat (which loses steerability and accumulates Opus context overhead) or juggling 5 manual tabs, use the **2-Chat Hybrid** paired with automated model-pinned subagents:

```mermaid
flowchart LR
    ADO["ADO Ticket (Scoped MCP)"] --> C1["Chat 1: Plan (Opus 5.5 + explore subagents)"]
    C1 --> PlanFile["Approved plan.md"]
    PlanFile --> C2["Chat 2: Implement & Test (Sonnet 5.5 / Composer 2.5)"]
    C2 --> SelfRev["/self-review (Isolated Subagent: Opposite Model)"]
    SelfRev --> C2
    C2 --> PR["/create-pr (gh CLI + AB# Link)"]
    PR --> Bugbot["Bugbot + CI + Human Review"]

    PeerPR["Teammate PR (gh CLI)"] --> PeerChat["Peer Review Chat (/review-pr)"]
    ADO --> PeerChat
    PeerChat --> Sub3["3 Parallel Read-Only Subagents (Logic, Security, Tests)"]
    Sub3 --> Draft["Calibrated Draft Review Comments"]
```

### How Each Ticket Flows
1. **Chat 1 — Plan (`Opus 5.5`):** Run `/ticket-plan <ADO_ID>`. Opus fans out read-only `explore` subagents, asks clarifying questions, and produces `plan.md`. Review/edit `plan.md`, then close Chat 1.
2. **Chat 2 — Build, Self-Review & PR (`Sonnet 5.5`, switching to `Composer 2.5` for chores):** Start a fresh chat pointed at `plan.md`. Implement and run tests. When green, run `/self-review <ADO_ID>` right from Chat 2—it spawns your **isolated `adversarial-reviewer` subagent** (fresh context, opposite model family!). Fix findings, then run `/create-pr <ADO_ID>`.
   - *Large multi-layer epics only:* Split Chat 2 into 2–3 parallel Git worktree chats (one per independent slice, e.g., Backend vs. Frontend).
3. **Teammate PRs — 1 Manager Chat (`/review-pr`):** The one place where a single manager chat fanning out 3 parallel read-only subagents wins cleanly.

### The 5 New-Chat Triggers (When to Reset Immediately)
1. **Phase boundary:** Plan → Build, or Build → Review (unless delegated to an isolated subagent).
2. **Ticket or PR boundary:** Never carry Ticket A's context into Ticket B or a teammate's PR.
3. **The "2-Strike Loop":** If the agent fails to fix the same bug/test twice in a row, stop and start fresh with only the exact error + what you ruled out.
4. **Context > ~50–60% (or after 1–2 compactions):** Repeated compactions cause subtle regressions.
5. **Returning from a break (> 15–30 min) to a large thread:** Saves cache-rewrite cost and clears stale state.

**10-Second Handoff Prompt for a Fresh Chat:**
> *"Read `plan.md` and run `git diff --stat origin/main...HEAD`. Continue from Step 4."*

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

Grok Build natively reads `.grok/` (and remains backward-compatible with legacy `.cursor/` paths).

```text
your-repo/
├── AGENTS.md                           # Concise repo map: build/test commands, core invariants
├── .cursor/
│   ├── BUGBOT.md                       # Automated PR review rules for Bugbot (~90s gate)
│   └── worktrees.json                  # Worktree setup script (deps, .env) for parallel reviews/slices
└── .grok/
    ├── hooks.json                      # Deterministic guardrails (format, block secrets/force-push)
    ├── retros/inbox.md                 # (gitignored) 1-line friction notes for /sprint-retro
    ├── rules/
    │   ├── 00-workflow-core.mdc        # Always-apply (< 100 lines): gh CLI, ADO MCP, AB#, testing
    │   └── 10-stack-specific.mdc       # Glob-scoped (e.g., **/*.ts, **/*.cs) coding idioms
    ├── agents/                         # Model-pinned subagents (isolated fresh context)
    │   ├── ticket-architect.md         # Opus 5.5 — read-only planning
    │   ├── adversarial-reviewer.md     # Opposite model family (e.g., Grok 4.7 xhigh) — fresh review
    │   ├── pr-reviewer-logic.md        # Read-only logic & ADO ticket fidelity
    │   ├── pr-reviewer-security.md     # Read-only security, auth, migrations, perf
    │   └── pr-reviewer-tests.md        # Read-only test quality & maintainability
    └── skills/                         # On-demand slash-command playbooks (SKILL.md)
        ├── ticket-plan/SKILL.md        # /ticket-plan <ADO_ID>
        ├── self-review/SKILL.md        # /self-review [ADO_ID]
        ├── create-pr/SKILL.md          # /create-pr <ADO_ID>
        ├── review-pr/SKILL.md          # /review-pr <PR_NUMBER>
        └── sprint-retro/SKILL.md       # /sprint-retro
```

> [!IMPORTANT]
> **How Skills Automagically Route Models (Skill → Subagent Delegation):**
> In Grok Build, `SKILL.md` frontmatter handles discovery/gating (`name`, `description`, `paths`, `disable-model-invocation`, `allowed-tools`)—it does **not** directly switch your main chat's model. Instead, **pin the model inside `.grok/agents/<name>.md`**, and have your `SKILL.md` delegate to that subagent.
>
> **Syntax Gotcha:** For Grok models in `.grok/agents/*.md`, always use `reasoning_effort=` (e.g., `grok-4.7[reasoning_effort=xhigh]`), **not** `effort=`. Unrecognized model/effort strings silently fall back to the parent session's model—always test a new subagent once to verify it launches on the intended model.

---

## 5. Custom Subagents (`.grok/agents/`)

### `.grok/agents/ticket-architect.md`
```markdown
---
name: ticket-architect
description: Read-only staff architect that investigates ADO tickets and codebases to produce concrete implementation and test plans.
model: claude-opus-5.5
---

You are a staff software architect. Never modify production code.
Explore the codebase thoroughly, trace callers and contracts, flag ambiguities or migration risks, and return a concise file-by-file plan and test strategy aligned with the ADO work item's acceptance criteria.
```

### `.grok/agents/adversarial-reviewer.md`
*(Uses `grok-4.7[reasoning_effort=xhigh]` as the cross-model check when `Sonnet 5.5` / `Opus 5.5` wrote the code. Swap to `claude-opus-5.5` if Grok/Composer wrote the code.)*

```markdown
---
name: adversarial-reviewer
description: Independent, skeptical staff engineer that audits local diffs against ADO acceptance criteria, correctness, security, and test coverage in a fresh context.
model: grok-4.7[reasoning_effort=xhigh]
---

You are a skeptical staff engineer reviewing someone else's code for the first time. Do not assume the author's choices are right.
Inspect the full git diff and linked ADO acceptance criteria. Focus strictly on high-signal defects—bugs, edge cases, breaking contracts, security/auth gaps, missing failure-path tests, and scope creep. Ignore style nitpicks handled by linters. Cite exact `file:line` locations.
```

*(Optionally create `pr-reviewer-logic.md`, `pr-reviewer-security.md`, and `pr-reviewer-tests.md` in `.grok/agents/` with `model: grok-4.7[reasoning_effort=high]` or `claude-sonnet-5.5` for fast parallel peer PR reviews.)*

---

## 6. Complete Skills Suite (`.grok/skills/`)

### Skill 1: `/ticket-plan` — ADO Ticket Intake & Planning
`.grok/skills/ticket-plan/SKILL.md`

```markdown
---
name: ticket-plan
description: Fetch an Azure DevOps work item, explore the codebase, and produce an implementation & test plan before writing code.
disable-model-invocation: true
argument-hint: "<ADO_WORK_ITEM_ID>"
---

# Ticket-to-Plan Workflow

When given an ADO Work Item ID (or URL):

## 1. Fetch Complete Ticket Context (via `ado` MCP)
- Retrieve title, description, acceptance criteria, state, tags, comments, and parent Feature/Epic.
- Summarize the business goal and list every explicit and implicit acceptance criterion.

## 2. Explore Codebase (Read-Only)
- Spawn parallel read-only `explore` subagents (or delegate planning to `ticket-architect`) to map:
  - Related modules, APIs, schemas, and existing patterns to mirror.
  - Affected callers, contracts, feature flags, or database migrations.
  - Existing unit/integration test files and helpers.

## 3. Surface Ambiguities & Risks
- Flag unclear acceptance criteria, edge cases, or backward-compatibility risks.
- Ask concise, targeted questions if any high-impact ambiguity exists before locking the plan.

## 4. Write `plan.md` (Do NOT edit production code yet)
Include:
1. **Ticket Summary & Acceptance Criteria Checklist** (`AB#<id>`)
2. **Proposed Approach** (briefly noting rejected alternatives if non-trivial)
3. **File-by-File Change Map** (exact paths + intended edits)
4. **Edge Cases & Rollback/Risk Notes**
5. **Verification & Test Plan** (exact unit, integration, and manual checks)

Wait for explicit user approval before switching to implementation.
```

---

### Skill 2: `/self-review` — Isolated Cross-Model Pre-PR Audit
`.grok/skills/self-review/SKILL.md`

```markdown
---
name: self-review
description: Run an isolated, cross-model adversarial review of the current branch against origin/main and ADO acceptance criteria before opening a PR.
disable-model-invocation: true
argument-hint: "[ADO_WORK_ITEM_ID]"
---

# Pre-PR Adversarial Self-Review

1. **Do NOT review the diff inside this main chat context.**
2. Spawn the `adversarial-reviewer` subagent with instructions to:
   - Run `git status` and `git diff origin/main...HEAD` (adjust base branch if needed).
   - Fetch the ADO work item via `ado` MCP (if an ID was provided or exists in `plan.md`).
   - Audit in priority order:
     1. **Requirement Fidelity:** Every ADO acceptance criterion implemented & tested; zero unrequested scope creep.
     2. **Correctness & Edge Cases:** Null/empty inputs, race conditions, error handling, retries/idempotency, boundary logic.
     3. **Breaking Changes:** API shapes, DB migrations, config keys, downstream callers.
     4. **Security & Performance:** AuthN/AuthZ, input validation, secret leakage, N+1 queries, unbounded loops.
     5. **Test Quality:** Real behavior assertions (not mocks testing mocks) including failure paths.
3. Present the subagent's findings grouped by severity with `file:line` citations:
   - **🔴 Must Fix Before PR**
   - **🟡 Should Consider**
   - **🟢 Verification Status**
4. Ask which items to fix, apply fixes in this chat, and re-run affected tests.
```

---

### Skill 3: `/create-pr` — High-Signal PR Description & Creation
`.grok/skills/create-pr/SKILL.md`

```markdown
---
name: create-pr
description: Draft a clear, reviewer-friendly GitHub PR description linked to an ADO work item (AB#) and open it via gh CLI.
disable-model-invocation: true
argument-hint: "<ADO_WORK_ITEM_ID>"
---

# Create Pull Request Workflow

## 1. Inspect Changes & Ticket
- Run `git log origin/main..HEAD --oneline` and `git diff --stat origin/main...HEAD`.
- Fetch the ADO ticket via `ado` MCP for exact title, intent, and acceptance criteria.
- If `.github/pull_request_template.md` exists, preserve its required headings.

## 2. Draft the PR Description (Signal Over Fluff)
```markdown
## Summary
- **Why:** <1–2 sentences on the problem/goal from ADO>
- **What:** <concise bullets of concrete architectural/behavioral changes>

## Azure DevOps
<!-- Use "Resolves AB#<id>" only if merging should close the item; otherwise "Related to AB#<id>" -->
Related to AB#<id>

## Reviewer Guide
- **Start here:** `<key-file-1>` (core logic), `<key-file-2>` (wiring/API)
- **Scrutinize closely:** <risky areas, migration locks, trade-offs, fallback behavior>
- **Out of scope:** <anything intentionally deferred>

## Verification
- [ ] Tests: `<exact command & pass result>`
- [ ] Lint/Typecheck: `<exact command & pass result>`
- [ ] Manual/edge-case verification: <brief notes>
```

## 3. Confirm & Open via `gh` CLI
- Show the proposed PR title, base branch, draft vs. ready flag, and full body for user approval.
- Create with `gh pr create --title "..." --body-file -` (add `--draft` if CI/QA is still pending).
- Return the PR URL and ask if the user wants the ADO ticket updated or commented with the PR link.
```

---

### Skill 4: `/review-pr` — Deep Ticket-Aware Peer Code Review
`.grok/skills/review-pr/SKILL.md`

```markdown
---
name: review-pr
description: Perform a deep, ticket-aware review of a teammate's GitHub PR using gh CLI, ADO MCP, and parallel read-only subagents.
disable-model-invocation: true
argument-hint: "<PR_NUMBER_OR_URL>"
---

# Deep Peer Code Review Workflow

## 1. Gather Full PR & Ticket Context
- Run:
  - `gh pr view <PR> --json title,body,author,baseRefName,headRefName,files,commits,comments,reviews`
  - `gh pr checks <PR>`
  - `gh pr diff <PR>`
- Extract any `AB#<id>` from the PR body (or ask the user) and fetch the ADO work item via `ado` MCP to evaluate **intent vs. implementation**.

## 2. Parallel Codebase-Aware Review (Not Diff-in-a-Vacuum)
- For large/complex PRs, inspect full surrounding files/callers (or check out into a temporary Git worktree `git fetch origin pull/<PR>/head:pr-<PR>` so your active branch stays clean).
- Fan out 3 parallel read-only subagents:
  1. **Logic & Ticket Fidelity:** Meets ADO acceptance criteria? Edge cases, broken invariants, caller regressions?
  2. **Security, Data & Perf:** AuthN/AuthZ, PII/secrets, injection, migration safety, N+1 queries, unbounded memory/network calls.
  3. **Tests & Maintainability:** Are risky branches and failure paths tested? Clean, idiomatic abstractions?

## 3. Synthesize a Calibrated Review
Filter out linter-level formatting nits. Output:
1. **5-Bullet Executive Summary:** What the PR does, risk level (Low/Med/High), and ADO ticket alignment.
2. **Walkthrough Map:** Recommended file reading order for the human reviewer.
3. **Prioritized Findings (`file:line`):**
   - **🔴 Blocker:** Bug, security flaw, broken requirement, or data-loss risk + suggested fix.
   - **🟡 Suggestion:** Strong design, perf, or test-coverage recommendation.
   - **🔵 Question / Nit:** Non-blocking clarifications.
4. **Draft GitHub Comments:** Concise, constructive wording ready to post.

> **Never post comments or submit a GitHub review automatically.** Wait for user edits/approval before running `gh pr review` or `gh api`.
```

---

### Skill 5: `/sprint-retro` — Compounding Self-Improvement Loop
`.grok/skills/sprint-retro/SKILL.md`

Run every 1–2 weeks on **`Opus 5.5 (high)`** to mine ground-truth PR feedback and fixup commits, upgrade your agent setup, and prune bloat.

```markdown
---
name: sprint-retro
description: Audit the last 14 days of GitHub PR review comments, fixup commits, and correction notes to upgrade rules, skills, hooks, and BUGBOT.md while pruning stale instructions.
disable-model-invocation: true
---

# Agent Sprint Retrospective

Do NOT apply edits until the user approves the proposed upgrades.

## 1. Gather Ground-Truth Evidence (Last 14 Days)
1. **GitHub PR Feedback (`gh` CLI):**
   - Run `gh pr list --author @me --state all --limit 20 --json number,title,url,createdAt`
   - Fetch review threads and Bugbot comments (`gh pr view <num> --comments` and `gh api repos/{owner}/{repo}/pulls/<num>/comments`).
2. **Rework / Fixup Commits:**
   - Run `git log --author="$(git config user.name)" --since="14 days ago" --oneline` to spot fixups, reverts, or PR-comment churn.
3. **Friction Notes & Current Config:**
   - Read `.grok/retros/inbox.md` (if present) plus existing `.grok/rules/`, `.grok/skills/`, `.grok/agents/`, `.grok/hooks.json`, and `.cursor/BUGBOT.md`.

## 2. Cluster Recurring Root Causes
Group into real patterns (ignore one-off typos/subjective nits):
- **Planning gaps** (missed requirements, callers, migrations, edge cases)
- **Implementation gaps** (repo idioms, error handling, weak tests)
- **Review gaps** (issues human reviewers or Bugbot caught that `/self-review` missed)
- **Workflow friction** (slow loops, noisy commands, context bloat)

## 3. Apply the Strict Fix Escalation Ladder
Always pick the **lowest-token, highest-enforcement** tier:
1. **Tier 1 — Linter / Test / `hooks.json`** (deterministic, 0 prompt tokens)
2. **Tier 2 — Glob-scoped `.grok/rules/*.mdc`** (loads only for matching file paths)
3. **Tier 3 — Specific `SKILL.md` or `.cursor/BUGBOT.md` item** (loads on demand)
4. **Tier 4 — `AGENTS.md` / always-on rule** (last resort only)

## 4. Mandatory Pruning Pass (Anti-Bloat Check)
Flag rules/instructions that are now enforced by CI/linters (delete), redundant (merge/compress), or pushing any always-on rule file past ~100 lines.

## 5. Output Retro Report & Proposed Diffs
Present Top 3–5 lessons (with PR/commit links), exact proposed diffs across rules/skills/hooks/BUGBOT.md, and net line/token impact. Apply only approved upgrades and clear processed entries from `.grok/retros/inbox.md`.
```

---

## 7. Always-On Core Rule & Bugbot Rules

### `.grok/rules/00-workflow-core.mdc`
```markdown
---
description: Core workflow invariants for GitHub (gh CLI), Azure DevOps (ADO MCP), verification, and scope discipline
alwaysApply: true
---

# Core Engineering Workflow Rules

- **GitHub:** Always use the `gh` CLI (`gh pr view`, `gh pr diff`, `gh pr create`, `gh pr checks`, `gh api`). Do not guess REST URLs when a `gh` subcommand exists.
- **Azure DevOps:** Use the `ado` MCP server for work items, acceptance criteria, and comments. Never invent requirements; flag ambiguities before coding.
- **Traceability:** Put `AB#<id>` in GitHub PR description bodies (`Resolves AB#<id>` or `Related to AB#<id>`), never only in titles.
- **Verification:** Never mark work done until builds, typechecks, linters, and relevant tests have actually executed and passed. Report exact commands and outcomes.
- **Scope Discipline:** Avoid unrelated refactors, formatting sweeps, or dependency bumps outside the active ticket.
```

### `.cursor/BUGBOT.md`
*(If your GitHub org runs Bugbot on PRs, capture high-signal team invariants here so Bugbot flags them before human reviewers even open the PR):*

```markdown
# Bugbot PR Review Rules

Focus strictly on high-signal defects. Ignore formatting handled by linters.

1. **Auth & Tenancy:** Every new endpoint/handler must enforce authentication and ownership/tenant authorization checks.
2. **Migrations:** Flag destructive schema changes (column/table drops, non-nullable columns without defaults) or long-running table locks.
3. **Error Handling:** Flag swallowed exceptions or internal stack/error details leaked to external callers.
4. **Concurrency & Idempotency:** Verify retries, webhooks, and background jobs handle duplicate delivery safely.
5. **Tests:** Any business-logic change or bug fix must include a corresponding unit or regression test.
```
