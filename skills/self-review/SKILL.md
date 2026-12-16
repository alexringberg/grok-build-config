---
name: self-review
description: Run an isolated, cross-model adversarial review of the current branch against origin/main and ADO acceptance criteria before opening a PR.
disable-model-invocation: true
argument-hint: "[ADO_WORK_ITEM_ID]"
---

# Pre-PR Adversarial Self-Review

1. **Do NOT review the diff inside this main chat context.**
2. **Pick the reviewer from the opposite model family** to the one that wrote most of this branch (usually this chat's model):
   - Claude (Sonnet / Opus) wrote it → spawn `adversarial-reviewer` (Grok 4.7 xhigh).
   - Grok or Composer wrote it → spawn `adversarial-reviewer-claude` (Claude Opus 5.5 high).
   - Not sure → ask the user which model wrote the code before spawning.
3. Spawn the chosen subagent (isolated fresh context) with:
   - The active ADO work item ID (from arguments or `.grok/plans/AB<id>.md`).
   - Instructions to run `git status` and `git diff origin/main...HEAD` (adjust default branch if needed) and re-fetch the ADO acceptance criteria via `ado` MCP.
   - Instructions to inspect all .NET, TypeScript/React/AG Grid, AWS IaC, Datadog observability, and test changes.
   - If the diff touches migrations: the output of `node .cursor/tools/migration-scan.mjs --json` (run it yourself first), so the reviewer judges real findings.
4. Present the subagent's prioritized findings directly to the user (`file:line` citations):
   - **🔴 Must Fix Before PR**
   - **🟡 Should Consider**
   - **🟢 Verification Status**
5. Ask which items to address, apply fixes in this chat, and re-run affected tests (`dotnet test`, `typecheck`, frontend tests).
