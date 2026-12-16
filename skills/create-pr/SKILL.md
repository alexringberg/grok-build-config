---
name: create-pr
description: Draft a high-signal, reviewer-friendly GitHub PR description linked to an ADO ticket (AB#) and open it via gh CLI.
disable-model-invocation: true
argument-hint: "<ADO_WORK_ITEM_ID>"
---

# Create Pull Request Workflow

## 1. Inspect Changes & Ticket
- Run `git log origin/main..HEAD --oneline` and `git diff --stat origin/main...HEAD`.
- Fetch the ADO ticket via `ado` MCP for exact title, business goal, and acceptance criteria.
- If `.github/pull_request_template.md` exists, preserve its required headings.

## 2. Draft the PR Description (Signal Over Fluff)
```markdown
## Summary
- **Why:** <1–2 sentences on the user/business problem from ADO>
- **What:** <concise bullets of concrete .NET / React / AG Grid / AWS / Datadog changes>

## Azure DevOps
<!-- Use "Resolves AB#<id>" only if merging should close the item; otherwise "Related to AB#<id>" -->
Related to AB#<id>

## Reviewer Guide
- **Start here:** `<key-file-1>`, `<key-file-2>`
- **Scrutinize closely:** <migrations, IAM diffs, AG Grid perf/rowId, auth/tenancy, trade-offs>
- **Out of scope:** <anything intentionally deferred>

## Database Migrations <!-- only if the PR adds or edits migrations -->
- **Verdict (`/migration-check`):** <✅ / ⚠️ conditions / 🔴 release plan>
- **Non-Prod Testing:** <script duration, locks, backfill result>

## Verification
- [ ] Backend (`dotnet build` / `dotnet test`): `<exact command & result>`
- [ ] Frontend (`typecheck` / `lint` / tests): `<exact command & result>`
- [ ] AWS IaC (`cdk diff` / `terraform plan`) / Datadog checks (if applicable): `<notes>`
```

## 3. Confirm & Create via `gh` CLI
- Present the proposed PR title, base branch, draft vs. ready flag, and full body for user approval.
- Open with `gh pr create --title "..." --body-file -` (add `--draft` if CI or manual QA is pending).
- Return the PR URL and ask if the user wants the ADO work item state updated or commented with the PR link.
