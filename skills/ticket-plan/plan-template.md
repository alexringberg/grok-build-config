# AB#<id>: <ticket title>

**Status:** Draft
**Ticket:** <ADO URL> · **Parent:** <Feature AB#id: title> · **Branch:** feature/AB<id>-<short-slug>

<!-- Status is Draft until the user explicitly approves the plan in chat. Then /ticket-plan
     changes the line to "**Status:** Approved YYYY-MM-DD". /implement refuses to start on a Draft.
     Keep every "## " heading below exactly as written: /implement, /handoff, and /migration-check
     find sections by name. Write "None" under a heading that doesn't apply instead of deleting it. -->

## Ticket Summary & Acceptance Criteria
<1–2 sentences: the user/business problem, in GLOSSARY.md terms.>

- [ ] AC1: <acceptance criterion, quoted or tightly paraphrased from ADO>
- [ ] AC2: <…>

## Decisions & Assumptions
**Decisions** (from the grill)
- <question> → <answer>

**Assumptions** (decided without asking; the user can veto)
- <assumption>

**Still open**
- <question> — owner: <PO / team / person>

## Proposed Approach
<The design in a short paragraph or bullets, in GLOSSARY.md terms. Name the gold-standard reference files it mirrors, with their last-change dates.>

**Rejected alternatives:** <alternative → why not, or "None">

## Build Slices
<!-- Thin end-to-end behaviors in build order, riskiest first. /implement ticks these off. -->
- [ ] 1. <behavior> — covers AC<n> — proven by `<test name or file>`
- [ ] 2. <…>

## File-by-File Change Map
| File | Change | Slice |
| :--- | :--- | :--- |
| `<path>` | <new / edit: what changes> | <n> |

## Risk, Migration & Observability Notes
- **Breaking changes (API / GraphQL / schema):** <… or None>
- **Database migrations:** <zero-downtime notes, or None>
- **AWS IaC / IAM:** <… or None>
- **Datadog (logs, spans, metrics, monitors):** <… or None>
- **Deprecation gate:** <deprecation-scan result for the touched paths; deprecated code this relies on or supersedes>
- **Legacy gate:** <reference files older than 1 year and what the user decided, or None>

## Verification & Test Plan
### Automated
- Backend: `<exact dotnet build / dotnet test command from AGENTS.md>`
- Frontend: `<exact typecheck / lint / test commands>`
- IaC: `<cdk diff / terraform plan>`, or None

### Dev Testing
- <manual steps on a local/dev environment, and the expected result>

### Non-Prod Testing
- <steps against non-prod data and integrations, and the expected result>

### Smoke Testing
- <post-deploy checks: endpoints or screens to exercise, Datadog dashboards/monitors to watch>

<!-- /handoff adds a "Handoff" section below this line when a chat hands over. Leave it at the end. -->
