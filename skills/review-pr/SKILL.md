---
name: review-pr
description: Perform a deep, ticket-aware review of a teammate's GitHub PR using gh CLI, ADO MCP, and 3 parallel specialized subagents.
disable-model-invocation: true
argument-hint: "<PR_NUMBER_OR_URL>"
---

# Deep Peer Code Review Workflow

## 1. Gather Full PR & Ticket Context
- Run:
  - `gh pr view <PR> --json title,body,author,baseRefName,headRefName,files,commits,comments,reviews`
  - `gh pr checks <PR>`
  - `gh pr diff <PR>`
- Extract any `AB#<id>` from the PR body (or ask the user) and fetch the linked ADO work item via `ado` MCP so you audit **intent vs. implementation**.

## 2. Fan Out 3 Parallel Specialized Subagents
- For large PRs, inspect full surrounding files/callers (or check out into a temporary Git worktree `git fetch origin pull/<PR>/head:pr-<PR>` so your active branch stays undisturbed).
- If the PR adds or edits migrations, run `node .cursor/tools/migration-scan.mjs --base origin/<baseRefName> --json` in the PR worktree and hand the output to `pr-reviewer-security`.
- Spawn in parallel:
  1. `pr-reviewer-logic` — ADO ticket fidelity, business logic, .NET async/DI/EF Core, React/AG Grid behavior.
  2. `pr-reviewer-security` — AuthN/AuthZ, AWS IAM/IaC safety, DB migrations, Datadog PII/cardinality, XSS.
  3. `pr-reviewer-tests` — Test quality, failure-path coverage, maintainability.

## 3. Synthesize a Calibrated Review (Signal Over Noise)
Filter out linter-level formatting nits and merge duplicate findings across subagents. Output:
1. **5-Bullet Executive Summary:** What the PR does, risk level (Low/Med/High), and whether it satisfies the ADO ticket.
2. **Walkthrough Map:** Ordered list of files for the human reviewer to read first.
3. **Prioritized Findings (`file:line`):**
   - **🔴 Blocker:** Concrete bug, security/IAM risk, broken requirement, or data-loss risk + suggested fix.
   - **🟡 Suggestion:** Strong design, perf (e.g., AG Grid/EF Core), or test-coverage improvement.
   - **🔵 Question / Nit:** Non-blocking clarifications.
4. **Draft GitHub Comments:** Concise, collaborative wording ready to post.

> **Never post comments or submit a GitHub review automatically.** Wait for user approval before running `gh pr review` or `gh api`.
