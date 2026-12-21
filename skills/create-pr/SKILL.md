---
name: create-pr
description: Draft a high-signal, reviewer-friendly GitHub PR description linked to an ADO ticket (AB#) and open it via gh CLI.
disable-model-invocation: true
argument-hint: "<ADO_WORK_ITEM_ID>"
---

# Create Pull Request Workflow

## 1. Inspect Changes & Ticket
- Run `git log origin/main..HEAD --oneline` and `git diff --stat origin/main...HEAD` (use `origin/master` if the repo's default branch is `master`).
- Check the current branch name. Standard format is `<type>/<ado-id>-<slug>` (for example `feat/36558-external-seed-tou-followup` or `fix/48047-update-entry-types`). If creating a new branch from the default branch, use this format.
- Fetch the ADO ticket via `ado` MCP for exact title, business goal, and acceptance criteria.
- If `.github/pull_request_template.md` exists, preserve its required headings.

## 2. Draft the PR Title & Description (Signal Over Fluff)
- **Title:** `ADO <ado-id>: <concise summary>` (for example `ADO 36558: Accept External Seed TOU for held lines via follow-up job`).
- **Body:** Always use the standardized sections below across every repo. Do not invent repo-specific extra headings.

```markdown
## Summary [AB#<id>](<ADO work item URL>)
<!-- Link the work item in the heading. Prefix "Resolves " only if merging should close the item. -->
- **Why:** <1-2 sentences on the user/business problem from ADO>
- **What:** <concise bullets of concrete .NET / React / AG Grid / AWS / Datadog changes>

## Reviewer Guide
- **Start here:** `<key-file-1>`, `<key-file-2>`
- **Scrutinize closely:** <migrations, IAM diffs, AG Grid perf/rowId, auth/tenancy, trade-offs>

## Database Migrations <!-- only if the PR adds or edits migrations -->
- **Verdict (`/migration-check`):** <✅ / ⚠️ conditions / 🔴 release plan>
- **Non-Prod Testing:** <script duration, locks, backfill result>
```

- Do not add a `## Testing` or `## Verification` section. CI reports build and test results, and dev testing notes go on the ADO ticket via the ticket skill.
- Do not add deploy order notes. Devs decide deploy order.
- In **What**, call out anything that changes the response shape a client sees (for example `items` vs `nodes`, a different `pageInfo`, a new result type) and why, so consumers do not discover it in testing.

## 3. Confirm, Create & Wait for SonarQube
- Present the proposed PR title, base branch, draft vs. ready flag, and full body for user approval.
- Open with `gh pr create --title "..." --body-file -` (add `--draft` if CI or manual QA is pending).
- **Wait for Sonar before declaring the PR ready:** poll `gh pr checks` until any Sonar check (`SonarQube Code Analysis`, `SonarCloud Code Analysis`, or `SonarQube`) completes. If the repo has no Sonar workflow, continue once checks have registered.
  - If Sonar fails, read the Sonar PR comment (`gh pr view --json comments`) and check-run annotations (`gh api repos/{owner}/{repo}/check-runs/{id}/annotations`). Fix clear issues (such as cognitive complexity or uncovered new lines), run the repo's local verification, push, and wait for Sonar to pass. If a Sonar finding requires a product or design decision, stop and ask.
- Once Sonar passes, return the PR URL with the Quality Gate result and ask if the user wants the ADO work item state updated or commented with the PR link.
