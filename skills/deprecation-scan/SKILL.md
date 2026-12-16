---
name: deprecation-scan
description: Find deprecated C#/TS/GraphQL code past (or near) its expiration date, count its remaining callers, and propose removal, migration, or a justified extension, optionally as ADO tasks.
disable-model-invocation: true
argument-hint: "[paths...] [--soon <days>]"
---

# Expired-Deprecation Scan

Enforces the expiration half of the deprecation standard (`05-coding-standards.mdc` §4). Read-only until the user approves an action.

## 1. Run the Scanner (Deterministic, Cheap)
Use `.cursor/tools/deprecation-scan.mjs` (or `~/.cursor/tools/deprecation-scan.mjs` if the repo isn't initialized):
```bash
node .cursor/tools/deprecation-scan.mjs --json [paths...] [--soon 30]
```
It reports every `[Obsolete]`, `[GraphQLDeprecated]`/`.Deprecated(...)`, JSDoc `@deprecated`, and SDL `@deprecated` marker with `status` (`expired` / `expiring` / `undated` / `ok`), `expires`, `daysLeft`, `symbol` (best effort), and `hasReplacement`. Do not grep for markers yourself; trust the tool and only open the files it lists.

## 2. Measure Remaining Usage (Expired and Expiring Only)
For each `expired` / `expiring` item with a `symbol`:
- Count call sites outside the declaring file: `git grep -n -w "<symbol>" -- '*.cs' '*.ts' '*.tsx' '*.graphql'` (exclude tests in the count, but note them).
- For GraphQL fields, also check whether clients still query the field: the repo's persisted queries or Datadog APM/logs via MCP, if available. Say plainly when you could not check runtime usage.
- `git log -1 --format="%cs %an" -L<line>,<line>:<file>` shows who added the marker and when, for routing the task.

## 3. Report
Keep it to a table per section, most overdue first:
- **🔴 Expired** — `file:line`, symbol, expired date (days overdue), call sites (prod / test), replacement named?
- **🟡 Expiring within N days** — same columns.
- **⚪ No expiration date** — `file:line` and symbol; these violate the standard.

For each expired item, recommend exactly one action:
1. **Remove now:** zero production call sites. Name what to delete (symbol, tests, DI registration, GraphQL field).
2. **Migrate callers, then remove:** callers remain and a replacement exists. List the callers.
3. **Extend (needs explicit approval):** no viable replacement yet, or a client still depends on it. Propose a new date and the reason to put in the marker. Never extend silently.

## 4. Offer Follow-Ups (Ask First, One by One)
- Create ADO tasks via `ado` MCP (one per item or one per owning area, with `file:line`, callers, and the recommended action). Show the drafted titles and bodies and wait for approval before creating anything.
- For **undated** markers, offer a single small PR that adds `Expires YYYY-MM-DD` + replacement pointers in the format `AGENTS.md` → *Deprecation Syntax* shows.
- To enforce this in CI, the scanner exits non-zero with `--fail-on-expired`.

Do not delete code or edit markers in this skill; removal goes through `/ticket-plan` like any other change.
