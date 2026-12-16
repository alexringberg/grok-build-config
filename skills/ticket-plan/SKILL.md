---
name: ticket-plan
description: Fetch an Azure DevOps work item, inspect codebase (and Datadog telemetry if a bug), and produce an implementation & test plan before writing code.
disable-model-invocation: true
argument-hint: "<ADO_WORK_ITEM_ID>"
---

# Ticket-to-Plan Workflow

When given an ADO Work Item ID (or URL):

## 1. Gather Full Ticket Context (via `ado` MCP)
- Fetch the work item's title, description, acceptance criteria, state, tags, comments, and parent Feature/Epic.
- Read `GLOSSARY.md` (repo root, or the path `AGENTS.md` names) so the plan uses the team's domain terms.
- If the ticket is a production bug/performance issue mentioning a service, error, or monitor, query Datadog MCP for recent matching error logs/traces to ground the root cause before designing a fix.

## 2. Explore the Codebase (Read-Only)
- Spawn parallel read-only `explore` subagents (or delegate planning to `ticket-architect`) to map:
  - Backend (.NET Controllers, GraphQL Queries/Mutations, Services, Repositories, EF Core models/migrations, DI registrations).
  - Frontend (TypeScript types, React hooks/components, AG Grid `columnDefs`/`rowModel`/module registrations).
  - AWS IaC (CDK/Terraform resources, IAM permissions, env config) and Datadog instrumentation/monitors.
  - Existing unit/integration test files and test utilities.
- **Legacy Pattern Age Check (Mandatory):** For any existing file you propose mirroring as a reference pattern, check its last meaningful change date (`git log -1 --format="%cs %s" -- <path>`). Prefer patterns from the last 12 months. If the best reference is **older than 1 year** (or lives in a massive unsplit god-file), explicitly call it out and ask the user whether to follow it or build fresh with the modern `Controller / Query-Mutation → Service → Repository` split.

## 3. Flag Ambiguities & Risks
- Surface missing acceptance criteria, breaking API/schema/migration risks, AG Grid performance or Enterprise feature constraints, or IAM/observability impacts.
- **Deprecation Gate:** Run `node .cursor/tools/deprecation-scan.mjs <files/folders you plan to touch>` and list any expired or undated markers in the plan. Check whether the planned change touches or relies on deprecated code (or supersedes legacy code that should now be marked deprecated with an expiration date). If the requirement appears impossible *without* calling deprecated code, **explicitly alert the user** with the deprecated symbol, its expiration date, and options (extend modern replacement vs. approved temporary use).

## 4. Grill Before Locking the Plan
- Run the `grill` skill with the ambiguities, risks, and unfamiliar terms from steps 1–3 (and any questions `ticket-architect` returned). One question at a time, each with your recommended answer.
- Skip it only if nothing high-impact is open; say so explicitly ("No open decisions; assumptions: …") so the user can disagree.
- Keep the grill's decision record for the plan. Apply its approved `GLOSSARY.md` edits now (the glossary is committed with the ticket's PR).

## 5. Save the Plan to `.grok/plans/AB<id>.md` (Do NOT edit production code yet)
- Write the file yourself in this chat (`ticket-architect` is read-only, so it returns the plan text). One file per ticket keeps parallel worktrees and tickets from colliding.
- Run `git check-ignore -q .grok/plans/` first. If it reports the folder is *not* ignored, warn the user (re-running `init-repo` adds it) so the plan never lands in a PR.
- **Fill in [`plan-template.md`](plan-template.md) (in this skill's folder) exactly.** Keep every `## ` heading, in order and spelled as written, because `/implement`, `/handoff`, and `/migration-check` find sections by name. Write "None" under a heading that doesn't apply rather than deleting it. Replace every `<placeholder>`.

The template's sections:
1. **Ticket Summary & Acceptance Criteria** (`AB#<id>`, with an AC checklist)
2. **Decisions & Assumptions** (from the grill; plus anything still open and who owns it)
3. **Proposed Approach** (and rejected alternatives if non-trivial), in `GLOSSARY.md` terms
4. **Build Slices** (a `- [ ]` checklist of thin end-to-end behaviors in build order, riskiest first; each names the acceptance criterion it covers and the test that will prove it)
5. **File-by-File Change Map** (exact paths + what changes)
6. **Risk, Migration & Observability Notes** (DB zero-downtime, AWS IaC diff, Datadog logs/metrics, deprecation and legacy gates)
7. **Verification & Test Plan** (exact automated commands, then steps for the story's **Dev Testing**, **Non-Prod Testing**, and **Smoke Testing** tasks)

## 6. Get Approval and Record It
- Save the plan with `**Status:** Draft`, show the user its path and a short summary, and ask for explicit approval.
- If they ask for changes, edit the file and ask again. Status stays `Draft`.
- On a clear yes, change the line to `**Status:** Approved YYYY-MM-DD` (today's date). Only the user's approval sets it; never mark a plan approved on your own.
- Then tell the user to close this chat and run `/implement AB<id>` in a fresh one.
