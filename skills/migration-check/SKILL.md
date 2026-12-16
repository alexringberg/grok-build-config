---
name: migration-check
description: Check new or changed EF Core migrations (and SQL migration scripts) for zero-downtime safety. Scan them, generate and read the real SQL, judge each risk against how the team deploys, and produce a verdict, an expand/contract release plan when needed, and test steps for the story's Dev / Non-Prod / Smoke Testing tasks. Use whenever a change adds or edits a migration.
argument-hint: "[migration files/folders, or --base <ref>]"
---

# Zero-Downtime Migration Check

Read-only: never apply a migration to a shared database (dev, non-prod, prod). `dotnet ef database update` is only for a local database, after the user says yes (the safety hook also asks before it runs).

## 1. Scan (Deterministic)
```bash
node .cursor/tools/migration-scan.mjs --json            # migrations changed vs origin/main, incl. uncommitted
node .cursor/tools/migration-scan.mjs --json <paths>    # or specific files/folders
```
(Use `~/.cursor/tools/migration-scan.mjs` if the repo isn't initialized.) It flags drops, renames, NOT NULL without a real default, EF placeholder defaults, narrowing and type changes, index builds that lock writes, FK validation, unbounded UPDATE/DELETE, raw SQL, and **edits to migrations that already exist on the base branch**. No files in scope means nothing to check: say so and stop.

## 2. Know How This Repo Deploys
Read `AGENTS.md` → *Database Migrations*. If it's missing or incomplete, ask these once and offer to add the answers there:
1. Database engine (SQL Server / Azure SQL / PostgreSQL / Aurora…)?
2. When do migrations run: **before** the new app version rolls out, **after** it, or at app startup (`Database.Migrate()`)?
3. Which tables are large or hot (millions of rows, constant writes)?

During a rolling deploy, **old and new app versions run side by side**. If migrations run before the rollout, the *old* code must work against the *new* schema. If they run after, the *new* code must work against the *old* schema.

## 3. Read the Real SQL
- Generate the script for just the new migrations and scan it too:
  ```bash
  dotnet ef migrations script <MigrationBeforeTheNewOnes> <NewestMigration> --idempotent --project <DataProject> --startup-project <ApiProject> -o .grok/plans/AB<id>-migration.sql
  node .cursor/tools/migration-scan.mjs .grok/plans/AB<id>-migration.sql --json
  ```
  `.grok/plans/` is git-ignored. If the build or design-time `DbContext` fails, report that and judge from the migration code alone. Never guess the SQL.
- Check for model drift: `dotnet ef migrations has-pending-model-changes --project <DataProject> --startup-project <ApiProject>` (EF Core 8+). Pending changes mean a migration is missing.
- Read the SQL yourself for what patterns can't judge: table rebuilds, data conversions, cascades, triggers, and whether `Down()` really reverses `Up()`.

## 4. Judge Each Finding
For every high or medium finding, answer in one line: is it **safe under this repo's deploy order and table sizes**, and why? Ask for row counts of flagged tables if `AGENTS.md` doesn't list them. Don't query any database yourself.

## 5. Verdict and Release Plan
Give one verdict:
- ✅ **Safe as one release.**
- ⚠️ **Safe with conditions:** for example, an online index, an off-hours window, or a duplicates/orphans check first. List each condition.
- 🔴 **Split into releases (expand/contract).** Write the plan:
  - **Release 1 — Expand:** additive schema only (nullable or real-default columns, new tables or columns alongside the old ones), plus code that works with both shapes (dual-write when renaming).
  - **Backfill:** batched, idempotent, re-runnable (a migration `Sql()` in batches or a one-off job); note how long it ran on non-prod.
  - **Release 2 — Contract:** tighten NOT NULL, drop the old column or table, remove dual-writes. In Release 1, mark the old property/column `[Obsolete("Use X. Expires YYYY-MM-DD.")]` so `/deprecation-scan` tracks the cleanup.
- Edited migration already on the base branch → always 🔴: revert the edit and add a new migration.

## 6. Test Steps for the Story's Tasks
Map the checks onto the user story's standard tasks, and offer to add them to the plan's **Verification & Test Plan** section (under its matching `###` headings) and the PR's *Verification* section:
- **Dev Testing:** apply on a local/dev database; run `Down()` then `Up()` again; for split releases, run the old code against the new schema.
- **Non-Prod Testing:** run the idempotent script against non-prod data at realistic volume; record duration and any blocking/locks; verify the backfill completed.
- **Smoke Testing:** after deploy, confirm the `__EFMigrationsHistory` row, exercise the affected endpoints/grids, and watch Datadog error rate and latency for the affected services.

Code reviewers (Code Review 1/2) should see the verdict and release plan in the PR description; `/create-pr` should include it.
