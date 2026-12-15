---
name: self-review
description: Run an isolated, cross-model adversarial review of the current branch against origin/main and ADO acceptance criteria before opening a PR.
disable-model-invocation: true
argument-hint: "[ADO_WORK_ITEM_ID]"
---

# Pre-PR Adversarial Self-Review

1. **Do NOT review the diff inside this main chat context.**
2. Spawn the `adversarial-reviewer` subagent (isolated fresh context, cross-model) with:
   - The active ADO work item ID (from arguments or `plan.md`).
   - Instructions to run `git status` and `git diff origin/main...HEAD` (adjust default branch if needed) and re-fetch the ADO acceptance criteria via `ado` MCP.
   - Instructions to inspect all .NET, TypeScript/React/AG Grid, AWS IaC, Datadog observability, and test changes.
3. Present the subagent's prioritized findings directly to the user (`file:line` citations):
   - **🔴 Must Fix Before PR**
   - **🟡 Should Consider**
   - **🟢 Verification Status**
4. Ask which items to address, apply fixes in this chat, and re-run affected tests (`dotnet test`, `typecheck`, frontend tests).
