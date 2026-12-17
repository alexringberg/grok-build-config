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
## Summary [AB#<id>](<ADO work item URL>)
<!-- Link the work item in the heading. Prefix "Resolves " only if merging should close the item. -->
- **Why:** <1–2 sentences on the user/business problem from ADO>
- **What:** <concise bullets of concrete .NET / React / AG Grid / AWS / Datadog changes>

## Reviewer Guide
- **Start here:** `<key-file-1>`, `<key-file-2>`
- **Scrutinize closely:** <migrations, IAM diffs, AG Grid perf/rowId, auth/tenancy, trade-offs>

## Database Migrations <!-- only if the PR adds or edits migrations -->
- **Verdict (`/migration-check`):** <✅ / ⚠️ conditions / 🔴 release plan>
- **Non-Prod Testing:** <script duration, locks, backfill result>
```

- Do not add a Verification section; CI reports build and test results.
- In **What**, call out anything that changes the response shape a client sees (e.g. `items` vs `nodes`, a different `pageInfo`, a new result type) and why, so consumers don't discover it in testing.

## 3. Confirm & Create via `gh` CLI
- Present the proposed PR title, base branch, draft vs. ready flag, and full body for user approval.
- Open with `gh pr create --title "..." --body-file -` (add `--draft` if CI or manual QA is pending).
- Return the PR URL and ask if the user wants the ADO work item state updated or commented with the PR link.
