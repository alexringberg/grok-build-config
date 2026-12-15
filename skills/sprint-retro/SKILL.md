---
name: sprint-retro
description: Audit the last 14 days of GitHub PR review comments, fixup commits, and correction notes to upgrade rules, skills, hooks, and BUGBOT.md while pruning stale instructions.
disable-model-invocation: true
---

# Agent Sprint Retrospective

Run biweekly on `Claude Opus 5.5 (high)`. Do NOT apply edits until the user approves proposed diffs.

## 1. Gather Ground-Truth Evidence (Last 14 Days)
1. **GitHub PR Feedback (`gh` CLI):**
   - `gh pr list --author @me --state all --limit 20 --json number,title,url,createdAt`
   - Fetch review threads and Bugbot comments (`gh pr view <num> --comments` and `gh api repos/{owner}/{repo}/pulls/<num>/comments`).
2. **Rework / Fixup Commits:**
   - `git log --author="$(git config user.name)" --since="14 days ago" --oneline` to find fixups, reverts, or repeated churn on the same files.
3. **Captured Friction Notes & Existing Config:**
   - Read `.grok/retros/inbox.md` (if present) plus `.cursor/rules/`, `.cursor/agents/`, `.cursor/hooks.json`, `.cursor/BUGBOT.md`, and global `~/.cursor/skills/` + `~/.cursor/agents/`.

## 2. Cluster Recurring Root Causes
Group into actionable patterns (ignore one-off typos/subjective style nits):
- **Planning gaps** (missed requirements, callers, EF migrations, AWS IAM/IaC, AG Grid constraints)
- **Implementation gaps** (wrong .NET/React/AG Grid idioms, missing error handling, weak tests)
- **Review gaps** (issues teammates or Bugbot caught that `/self-review` missed)
- **Workflow / Budget friction** (slow loops, noisy commands, context bloat)

## 3. Apply the Strict Fix Escalation Ladder
Always choose the **lowest-token, highest-enforcement** tier:
1. **Tier 1 — Linter / Test / `.cursor/hooks.json`** (deterministic, 0 prompt tokens)
2. **Tier 2 — Glob-scoped `.cursor/rules/*.mdc`** (loads only for matching file paths in Desktop)
3. **Tier 3 — Specific `SKILL.md` or `.cursor/BUGBOT.md` item** (loads on demand)
4. **Tier 4 — `AGENTS.md` / `00-workflow-core.mdc`** (last resort only)

## 4. Mandatory Pruning Pass (Anti-Bloat Check)
Flag existing rules now enforced by CI/linters (delete), redundant instructions (merge/compress), or any always-on file exceeding ~100 lines.

## 5. Present Retro Report & Proposed Diffs
Output Top 3–5 lessons (with exact PR/commit links), concrete proposed diffs across rules/skills/hooks/BUGBOT.md, and net lines added vs. pruned. Apply only approved upgrades and clear processed items from `.grok/retros/inbox.md`.
